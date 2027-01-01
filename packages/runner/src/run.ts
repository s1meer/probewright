import type { Action, BatchResult, QaConfig } from '@probewright/core';
import { OffScopeRequestError } from './errors.js';
import { gateBatch } from './gate.js';
import { writeTrace } from './trace.js';

export type LaunchBrowser = (
  config: QaConfig,
  actions: Action[],
) => Promise<void>;

export interface RunBatchOptions {
  actions: Action[];
  config: QaConfig;
  traceDir: string;
  launchBrowser: LaunchBrowser;
}

export type RunBatchResult =
  | { status: 'refused'; index: number; reason: string; tracePath: string }
  | { status: 'accepted'; tracePath: string };

export async function runBatch(
  options: RunBatchOptions,
): Promise<RunBatchResult> {
  const { actions, config, traceDir } = options;

  let result: BatchResult;
  try {
    result = gateBatch(actions, config);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const reason = `policy gate error: ${message}`;
    const tracePath = await writeTrace(traceDir, {
      batch: 'refused',
      index: -1,
      reason,
    });
    return { status: 'refused', index: -1, reason, tracePath };
  }

  if (!result.ok) {
    const tracePath = await writeTrace(traceDir, {
      batch: 'refused',
      index: result.index,
      reason: result.reason,
    });
    return {
      status: 'refused',
      index: result.index,
      reason: result.reason,
      tracePath,
    };
  }

  const tracePath = await writeTrace(traceDir, { batch: 'accepted' });
  try {
    await options.launchBrowser(config, actions);
  } catch (error) {
    if (error instanceof OffScopeRequestError) {
      try {
        await writeTrace(traceDir, {
          batch: 'refused',
          index: -1,
          reason: error.message,
        });
      } catch {
        // Best-effort trace rewrite — never let a secondary failure here
        // mask the real violation below.
      }
    }
    throw error;
  }
  return { status: 'accepted', tracePath };
}
