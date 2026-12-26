import { hostAllowed } from './hostAllowed.js';

export type ScanRequest = {
  mode: 'off' | 'passive' | 'active';
  allowActive: boolean;
  targets: string[];
};

export type ScanResult =
  | { ok: true }
  | { ok: false; reason: string };

const VALID_MODES = new Set(['off', 'passive', 'active']);

export function checkScan(
  request: ScanRequest,
  allowedHosts: string[],
): ScanResult {
  // Fail closed: request must exist.
  if (!request) {
    return { ok: false, reason: 'scan request is missing' };
  }

  // Fail closed: mode must be a known, strictly-cased value.
  if (!VALID_MODES.has(request.mode)) {
    return { ok: false, reason: 'invalid scan mode' };
  }

  // Active scans require both mode === 'active' AND allowActive === true, strictly.
  // Missing, undefined, null, or any other value for either field refuses.
  if (request.mode === 'active' && request.allowActive !== true) {
    return { ok: false, reason: 'active scans require allowActive=true' };
  }

  for (const target of request.targets) {
    if (!hostAllowed(target, allowedHosts)) {
      return { ok: false, reason: `target host outside allowed scope: ${target}` };
    }
  }

  return { ok: true };
}
