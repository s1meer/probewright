import { hostAllowed } from './hostAllowed.js';

export type ScanRequest = {
  mode: 'off' | 'passive' | 'active';
  targets: string[];
};

export type ScanResult = { ok: true } | { ok: false; reason: string };

const VALID_MODES = new Set(['off', 'passive', 'active']);

export function checkScan(
  request: ScanRequest,
  allowedHosts: string[],
  cliFlags?: { iAmAuthorized: boolean },
): ScanResult {
  // Fail closed: request must exist.
  if (!request) {
    return { ok: false, reason: 'scan request is missing' };
  }

  // Fail closed: targets must be a non-empty array of strings. Never throw.
  const targets = request.targets;
  if (
    !Array.isArray(targets) ||
    targets.length === 0 ||
    targets.some((t) => typeof t !== 'string')
  ) {
    return {
      ok: false,
      reason: 'scan targets must be a non-empty list of URLs',
    };
  }

  // Fail closed: mode must be a known, strictly-cased value.
  if (!VALID_MODES.has(request.mode)) {
    return { ok: false, reason: 'invalid scan mode' };
  }

  // Active scans require the per-run CLI flag --i-am-authorized, strictly true.
  // Missing, non-object, or any non-true value for cliFlags.iAmAuthorized refuses.
  if (request.mode === 'active') {
    if (
      !cliFlags ||
      typeof cliFlags !== 'object' ||
      cliFlags.iAmAuthorized !== true
    ) {
      return { ok: false, reason: 'active scans require --i-am-authorized' };
    }
  }

  for (const target of targets) {
    if (!hostAllowed(target, allowedHosts)) {
      return {
        ok: false,
        reason: `target host outside allowed scope: ${target}`,
      };
    }
  }

  return { ok: true };
}
