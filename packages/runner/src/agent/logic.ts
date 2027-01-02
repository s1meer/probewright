import { hostAllowed, type Action, type QaRule } from '@probewright/core';
import { openScopedSession } from '../browser.js';
import { runRule, type CheckContext, type CheckRecord } from '../assertions.js';
import { computeStatus, type DriveTestStatus } from '../driveTest.js';
import type { WorkerBoardContext } from './types.js';

// Validates every navigate action's host up front, atomically — nothing
// runs at all if any one of them is off-scope. Deliberately not
// checkBatch (and its maxActionsPerBatch cap): that cap bounds how many
// actions an untrusted single model call may propose at once, which has
// nothing to do with how many already-reviewed, worker-authored steps a
// deterministic setup/replay script may contain.
function assertActionsInScope(actions: Action[], allowedHosts: string[]): void {
  for (const action of actions) {
    if (action.kind === 'navigate' && !hostAllowed(action.url, allowedHosts)) {
      throw new Error(`off-scope navigate in worker script: ${action.url}`);
    }
  }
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
  assertActionsInScope(options.setupActions, ctx.qaConfig.scope.allowedHosts);

  const session = await openScopedSession(ctx.qaConfig);
  try {
    for (const action of options.setupActions) {
      await session.runAction(action);
    }

    const checkCtx: CheckContext = {
      page: session.page,
      extracted: session.extracted,
      secretNames: options.secretNames ?? [],
    };
    const checks: CheckRecord[] = [];
    for (const rule of options.rules) {
      const check = await runRule(rule, checkCtx);
      ctx.board.recordCheck(check);
      checks.push(check);
    }
    return { status: computeStatus(checks), checksRun: checks.length };
  } finally {
    await session.close();
  }
}
