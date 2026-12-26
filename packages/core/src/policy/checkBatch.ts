import { hostAllowed } from './hostAllowed.js';
import { type Action } from '../types.js';

export type BatchResult =
  | { ok: true }
  | { ok: false; index: number; reason: string };

const MAX_BATCH = 8;

const KNOWN_KINDS: Action['kind'][] = [
  'navigate',
  'click',
  'fill',
  'select',
  'press',
  'wait',
  'assert',
  'extract',
  'done',
];

export function checkBatch(
  actions: Action[],
  allowedHosts: string[],
): BatchResult {
  if (actions.length > MAX_BATCH) {
    return { ok: false, index: actions.length, reason: 'batch exceeds 8 actions' };
  }

  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (!action) {
      return { ok: false, index: i, reason: 'missing action at index' };
    }
    if (!KNOWN_KINDS.includes(action.kind)) {
      return {
        ok: false,
        index: i,
        reason: `unknown action kind: ${String(action.kind)}`,
      };
    }
    if (action.kind === 'navigate' && !hostAllowed(action.url, allowedHosts)) {
      return {
        ok: false,
        index: i,
        reason: `off-scope navigate: ${action.url}`,
      };
    }
  }

  return { ok: true };
}
