import { checkBatch, type Action, type QaRule } from '@probewright/core';
import { openScopedSession } from '../browser.js';
import { runRule, type CheckContext, type CheckRecord } from '../assertions.js';
import { computeStatus, type DriveTestStatus } from '../driveTest.js';
import type { WorkerBoardContext } from './types.js';

export interface LogicWorkerOptions {
  // Deterministic, worker-authored steps to reach the page state a rule
  // needs (e.g. log in, submit a quote) — never model-proposed, so this
  // worker makes zero model calls of its own and has nothing to bound
  // against maxStepsPerAgent. Still gated through the same checkBatch
  // every model-proposed batch goes through, for the same batch-size/
  // off-allowlist guarantee, even though nothing here is model output.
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
  const gate = checkBatch(
    options.setupActions,
    ctx.qaConfig.scope.allowedHosts,
    ctx.qaConfig.budgets.maxActionsPerBatch,
  );
  if (!gate.ok) {
    throw new Error(
      `policy gate refused the logic worker's setup: ${gate.reason}`,
    );
  }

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
