import { hostAllowed } from './hostAllowed.js';
import { type Action } from '../types.js';

export type BatchResult =
  | { ok: true }
  | { ok: false; index: number; reason: string };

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

function parseNavigateHost(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  return parsed.hostname.toLowerCase();
}

export function checkBatch(
  actions: Action[],
  allowedHosts: string[],
  maxActionsPerBatch: number,
): BatchResult {
  if (actions.length > maxActionsPerBatch) {
    return {
      ok: false,
      index: actions.length,
      reason: `batch exceeds ${maxActionsPerBatch} actions`,
    };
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
    if (action.kind === 'navigate') {
      const host = parseNavigateHost(action.url);
      if (host === null) {
        return { ok: false, index: i, reason: 'invalid or non-http(s) URL' };
      }
      if (!hostAllowed(action.url, allowedHosts)) {
        return {
          ok: false,
          index: i,
          reason: `off-scope navigate: ${action.url}`,
        };
      }
    }
  }

  return { ok: true };
}
