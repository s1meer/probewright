import { hostAllowed, type Action, type QaRule } from '@probewright/core';
import { openScopedSession } from '../browser.js';
import { runRule, type CheckContext, type CheckRecord } from '../assertions.js';
import { computeStatus, type DriveTestStatus } from '../driveTest.js';
import { redactKnownSecrets } from '../textHelpers.js';
import {
  assertWithinStepBudget,
  assertWriteAllowed,
  type WorkerBoardContext,
} from './types.js';

// Validates every navigate action's host up front, atomically — nothing
// runs at all if any one of them is off-scope. Deliberately not
// checkBatch (and its maxActionsPerBatch cap): that cap bounds how many
// actions an untrusted single model call may propose at once, which has
// nothing to do with how many already-reviewed, worker-authored steps a
// deterministic setup/replay script may contain (assertWithinStepBudget
// below covers that instead, against maxStepsPerRun).
function assertActionsInScope(actions: Action[], allowedHosts: string[]): void {
  for (const action of actions) {
    if (action.kind === 'navigate' && !hostAllowed(action.url, allowedHosts)) {
      throw new Error(`off-scope navigate in worker script: ${action.url}`);
    }
  }
}

// assertions.ts's runRule copies a checker's expected/actual verbatim —
// correct for the one registered checker today (fee-matches, which only
// ever reads a page's publicly-visible fee text), but this worker's own
// caller may pass secretNames for a future rule that does touch one.
// Redacting defensively here, the same way executeDeterministicCheck
// already does for every Expect: outcome, costs nothing when there's
// nothing to redact and closes the gap if that ever changes.
function redactCheck(check: CheckRecord, secretNames: string[]): CheckRecord {
  if (secretNames.length === 0) return check;
  return {
    ...check,
    ...(check.expected !== undefined
      ? { expected: redactKnownSecrets(check.expected, secretNames) }
      : {}),
    ...(check.actual !== undefined
      ? { actual: redactKnownSecrets(check.actual, secretNames) }
      : {}),
    ...(check.reason !== undefined
      ? { reason: redactKnownSecrets(check.reason, secretNames) }
      : {}),
  };
}

export interface LogicWorkerOptions {
  // Deterministic, worker-authored steps to reach the page state a rule
  // needs (e.g. log in, submit a quote) — never model-proposed, so this
  // worker makes zero model calls of its own. Every navigate target is
  // still checked against the target's own allowedHosts before any of
  // them run (assertActionsInScope above).
  setupActions: Action[];
  rules: QaRule[];
  secretNames?: string[];
}

export interface LogicWorkerResult {
  status: DriveTestStatus;
  checksRun: number;
}

// Runs registered RULE_REGISTRY business-logic rules (e.g. fee-matches)
// against a page this worker navigates to itself — the same
// deterministic checker assertions.ts's runRule already uses for a
// .qa.md's own rule: lines, just invoked directly rather than through a
// scripted test.
export async function runLogicWorker(
  options: LogicWorkerOptions,
  ctx: WorkerBoardContext,
): Promise<LogicWorkerResult> {
  assertWriteAllowed(ctx, 'logic');
  assertWithinStepBudget(
    options.setupActions.length,
    ctx.qaConfig,
    "logic worker's setupActions",
  );
  assertActionsInScope(options.setupActions, ctx.qaConfig.scope.allowedHosts);

  const secretNames = options.secretNames ?? [];
  const session = await openScopedSession(ctx.qaConfig);
  try {
    for (const action of options.setupActions) {
      await session.runAction(action);
    }

    const checkCtx: CheckContext = {
      page: session.page,
      extracted: session.extracted,
      secretNames,
    };
    const checks: CheckRecord[] = [];
    for (const rule of options.rules) {
      const check = redactCheck(await runRule(rule, checkCtx), secretNames);
      ctx.board.recordCheck(check);
      checks.push(check);
    }
    return { status: computeStatus(checks), checksRun: checks.length };
  } finally {
    await session.close();
  }
}
