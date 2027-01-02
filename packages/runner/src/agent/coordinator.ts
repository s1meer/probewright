import type { QaConfig } from '@probewright/core';
import {
  checkTokenAndCostBudget,
  type DriveTestResult,
  type TokenAndCostBudgetContext,
} from '../driveTest.js';
import type { ModelReply, ModelRequest } from '../model/types.js';
import type { AutonomousConfig, RunBoard } from './types.js';

const DEFAULT_MAX_CONCURRENCY = 2;
const MAX_CONCURRENCY_CAP = 3;

// Same default/cap every caller gets, whether or not they pass
// maxConcurrency explicitly — out-of-range or fractional input is
// clamped rather than rejected, since this only ever throttles how
// many workers run at once, never a correctness-affecting value.
export function resolveMaxConcurrency(requested?: number): number {
  if (requested === undefined || !Number.isFinite(requested)) {
    return DEFAULT_MAX_CONCURRENCY;
  }
  const truncated = Math.trunc(requested);
  return Math.max(1, Math.min(MAX_CONCURRENCY_CAP, truncated));
}

// Exported for its own direct unit test (same reasoning as cli/commands/
// run.ts's errorMessage) rather than relying on some integration
// scenario to throw a non-Error value just to cover that branch once.
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function emptyUsageState(): DriveTestResult {
  return {
    status: 'UNVERIFIED',
    stepsRun: 0,
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    warnings: [],
    checks: [],
  };
}

// What a worker task gets to act with — never the raw model or config
// directly, so every model call it makes is forced through callModel
// (the one place shared-budget accounting and the abort flag apply)
// and every per-agent step ceiling is enforced the same way for every
// task, regardless of what that task actually does with it.
export interface WorkerContext {
  readonly board: RunBoard;
  readonly qaConfig: QaConfig;
  // Advisory at this layer — the pool has no generic notion of a
  // "mutating action" to intercept, so it's on each task to check this
  // before doing anything that writes to the target. Defaults to true;
  // see agent/coordinator.ts's runWorkerPool for where that default is
  // applied.
  readonly readOnly: boolean;
  /** Throws once this task's own maxStepsPerAgent ceiling is used up —
   * independent of the pool-wide shared budget below. */
  callModel(request: ModelRequest): Promise<ModelReply>;
}

export type WorkerTask<T> = (ctx: WorkerContext) => Promise<T>;

export type WorkerOutcome<T> =
  { ok: true; value: T } | { ok: false; error: string };

// A bounded pool of workers, each running one task, all sharing exactly
// one TokenAndCostBudgetContext: every task's callModel adds its usage
// to the same state object and re-runs the existing post-call budget
// check against it, so the cap is enforced against the pool's combined
// spend, not per-worker. The moment any call's check fails, the shared
// abort flag flips — every task still in its loop is refused at its
// own very next callModel (including one already queued behind the
// pool's concurrency limit, which never starts at all — see the
// "before the next model call" note on callModel below for the one
// case that can't be prevented retroactively: calls already in flight
// when the flag flips.
export async function runWorkerPool<T>(
  tasks: Array<WorkerTask<T>>,
  config: AutonomousConfig,
  board: RunBoard,
): Promise<Array<WorkerOutcome<T>>> {
  const maxConcurrency = resolveMaxConcurrency(config.maxConcurrency);
  const readOnly = config.readOnly ?? true;
  const budgetCtx: TokenAndCostBudgetContext = {
    config: config.qaConfig,
    state: emptyUsageState(),
  };
  let aborted = false;
  let abortReason: string | undefined;

  // Exposed to every task via ctx.callModel — the only path a task has
  // to reach the model, so the shared accounting below can never be
  // bypassed by a task calling config.model.generate directly (it has
  // no other reference to the model at all).
  async function callModel(request: ModelRequest): Promise<ModelReply> {
    if (aborted) {
      throw new Error(`autonomous run aborted: ${abortReason}`);
    }
    const reply = await config.model.generate(request);
    if (aborted) {
      // Another worker's accounting tripped the cap while this call was
      // already in flight — it happened and can't be undone, but its
      // usage is never added to the shared total (that would let an
      // in-flight straggler push the reported spend arbitrarily far
      // past the cap), and it's reported as the same abort, not a
      // second, independent budget failure.
      throw new Error(`autonomous run aborted: ${abortReason}`);
    }
    budgetCtx.state.modelCalls += 1;
    budgetCtx.state.inputTokens += reply.usage.inputTokens;
    budgetCtx.state.outputTokens += reply.usage.outputTokens;
    try {
      checkTokenAndCostBudget(budgetCtx);
    } catch (error) {
      aborted = true;
      abortReason = describeError(error);
      throw error;
    }
    return reply;
  }

  function makeContext(): WorkerContext {
    let stepsRemaining = config.maxStepsPerAgent ?? Infinity;
    return {
      board,
      qaConfig: config.qaConfig,
      readOnly,
      async callModel(request) {
        if (stepsRemaining <= 0) {
          throw new Error(
            `exceeded maxStepsPerAgent (${String(config.maxStepsPerAgent)})`,
          );
        }
        stepsRemaining -= 1;
        return callModel(request);
      },
    };
  }

  const results: Array<WorkerOutcome<T>> = new Array(tasks.length);
  let nextIndex = 0;

  async function runOne(): Promise<void> {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= tasks.length) return;
      if (aborted) {
        results[index] = {
          ok: false,
          error: `autonomous run aborted: ${String(abortReason)}`,
        };
        continue;
      }
      try {
        const value = await tasks[index]!(makeContext());
        results[index] = { ok: true, value };
      } catch (error) {
        results[index] = { ok: false, error: describeError(error) };
      }
    }
  }

  const workerCount = Math.min(maxConcurrency, tasks.length);
  await Promise.all(Array.from({ length: workerCount }, () => runOne()));
  return results;
}

function isLocalHost(hostname: string): boolean {
  // URL#hostname renders a literal IPv6 address with its brackets kept
  // (e.g. "[::1]"), unlike the bare form most people type — same as
  // cli/commands/run.ts's liveRunRefusalReason.
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]'
  );
}

export interface AutonomousRunFlags {
  live: boolean;
  iAmAuthorized: boolean;
}

// An unsupervised, bounded pool of agents against a real, non-localhost
// target is a strictly bigger blast radius than one scripted/model-
// driven test (cli/commands/run.ts's liveRunRefusalReason, which only
// ever requires --live): every worker it runs can navigate and submit
// forms on its own, with no human reading each action before it
// happens. This requires both flags, explicit and on the record, the
// same way an active scan requires --i-am-authorized
// (packages/core/src/policy/checkScan.ts) — and unlike
// liveRunRefusalReason, there's no "unless the model is fake" escape
// hatch: a fake-model explorer still drives a real browser against the
// real host.
export function autonomousRunRefusalReason(
  baseUrl: string,
  flags: AutonomousRunFlags,
): string | undefined {
  // qaConfig.baseUrl is already schema-validated as a URL by the time
  // any caller reaches this point (parseQaConfig) — never invalid here.
  const hostname = new URL(baseUrl).hostname;
  if (isLocalHost(hostname)) return undefined;
  if (flags.live && flags.iAmAuthorized) return undefined;
  return (
    `Refusing an autonomous run: "${hostname}" is not localhost — a ` +
    'non-localhost target requires both --live and --i-am-authorized.'
  );
}
