import type { QaTest } from '@probewright/core';
import { openScopedSession } from '../browser.js';
import { driveQaTest, type DriveTestStatus } from '../driveTest.js';
import type { ModelAdapter } from '../model/types.js';
import type { WorkerContext } from './coordinator.js';
import { assertWriteAllowed } from './types.js';

export interface FlowWorkerResult {
  status: DriveTestStatus;
  stepsRun: number;
  checksRun: number;
}

// Drives one multi-step flow (e.g. login -> quote -> review) through the
// existing driveQaTest — the same deterministic Expect:/rule: engine any
// scripted .qa.md test uses. This worker supplies its own fresh session
// and a model routed through ctx.callModel (so every call counts against
// both this worker's own maxStepsPerAgent ceiling and the pool's shared
// budget — nothing new here, driveQaTest and the coordinator already
// enforce both) and writes every resulting CheckRecord to the shared
// board, the same way a scripted run would report them on its own.
export async function runFlowWorker(
  test: QaTest,
  frontMatter: Record<string, unknown>,
  ctx: WorkerContext,
): Promise<FlowWorkerResult> {
  // A flow's steps are driven by the model, one at a time — there's no
  // way to know up front whether any of them will submit a form, so
  // (like logic/authz) this worker refuses outright under a read-only
  // pool rather than trying to guess from the test's own text.
  assertWriteAllowed(ctx, 'flow');

  const session = await openScopedSession(ctx.qaConfig);
  try {
    const model: ModelAdapter = {
      generate: (request) => ctx.callModel(request),
    };
    const result = await driveQaTest({
      test,
      frontMatter,
      config: ctx.qaConfig,
      session,
      model,
    });
    for (const check of result.checks) {
      ctx.board.recordCheck(check);
    }
    return {
      status: result.status,
      stepsRun: result.stepsRun,
      checksRun: result.checks.length,
    };
  } finally {
    await session.close();
  }
}
