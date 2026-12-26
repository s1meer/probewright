import { hostAllowed } from './hostAllowed.js';

export type ScanRequest = {
  mode: 'off' | 'passive' | 'active';
  allowActive: boolean;
  targets: string[];
};

export type ScanResult =
  | { ok: true }
  | { ok: false; reason: string };

export function checkScan(
  request: ScanRequest,
  allowedHosts: string[],
): ScanResult {
  if (request.mode === 'active' && request.allowActive !== true) {
    return {
      ok: false,
      reason: 'active scans require allowActive=true',
    };
  }

  for (const target of request.targets) {
    if (!hostAllowed(target, allowedHosts)) {
      return {
        ok: false,
        reason: `target host outside allowed scope: ${target}`,
      };
    }
  }

  return { ok: true };
}
