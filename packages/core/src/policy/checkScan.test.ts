import { describe, it, expect } from 'vitest';
import { checkScan } from './checkScan.js';
import { type ScanRequest } from './checkScan.js';

const allowedHosts = ['example.com', 'api.example.com'];

const cases: Array<{
  request: unknown;
  label: string;
  expectOk: boolean;
  expectReasonContains?: string;
}> = [
  {
    request: { mode: 'off', allowActive: false, targets: ['https://example.com'] },
    label: 'off scan with in-scope target is accepted',
    expectOk: true,
  },
  {
    request: { mode: 'passive', allowActive: false, targets: ['https://api.example.com'] },
    label: 'passive scan with in-scope target is accepted',
    expectOk: true,
  },
  {
    request: { mode: 'active', allowActive: true, targets: ['https://example.com'] },
    label: 'active scan with flag and in-scope target is accepted',
    expectOk: true,
  },
  {
    request: { mode: 'active', allowActive: false, targets: ['https://example.com'] },
    label: 'active scan without the flag is refused',
    expectOk: false,
    expectReasonContains: 'require allowActive=true',
  },
  {
    request: { mode: 'active', allowActive: true, targets: ['https://evil.com'] },
    label: 'active scan with out-of-scope target is refused',
    expectOk: false,
    expectReasonContains: 'outside allowed scope',
  },
  {
    request: { mode: 'passive', allowActive: false, targets: ['https://evil.com'] },
    label: 'passive scan with out-of-scope target is refused',
    expectOk: false,
    expectReasonContains: 'outside allowed scope',
  },
  {
    request: { mode: 'off', allowActive: false, targets: ['https://example.com.evil.io'] },
    label: 'off scan with look-alike target is refused',
    expectOk: false,
    expectReasonContains: 'outside allowed scope',
  },
  // Fail-closed cases
  {
    request: { mode: undefined, allowActive: true, targets: ['https://example.com'] },
    label: 'mode missing with allowActive true is refused',
    expectOk: false,
    expectReasonContains: 'invalid scan mode',
  },
  {
    request: { mode: 'ACTIVE', allowActive: true, targets: ['https://example.com'] },
    label: 'mode wrong case ACTIVE is refused',
    expectOk: false,
    expectReasonContains: 'invalid scan mode',
  },
  {
    request: { mode: 'active', allowActive: 'true', targets: ['https://example.com'] },
    label: 'allowActive string true with active mode is refused',
    expectOk: false,
    expectReasonContains: 'require allowActive=true',
  },
  {
    request: undefined,
    label: 'scan object missing is refused',
    expectOk: false,
    expectReasonContains: 'scan request is missing',
  },
  // Targets validation (fail closed, never throw)
  {
    request: { mode: 'off', allowActive: false },
    label: 'targets missing is refused',
    expectOk: false,
    expectReasonContains: 'scan targets must be a non-empty list of URLs',
  },
  {
    request: { mode: 'off', allowActive: false, targets: null },
    label: 'targets null is refused',
    expectOk: false,
    expectReasonContains: 'scan targets must be a non-empty list of URLs',
  },
  {
    request: { mode: 'off', allowActive: false, targets: 'https://example.com' },
    label: 'targets string not array is refused',
    expectOk: false,
    expectReasonContains: 'scan targets must be a non-empty list of URLs',
  },
  {
    request: { mode: 'off', allowActive: false, targets: [] },
    label: 'targets empty array is refused',
    expectOk: false,
    expectReasonContains: 'scan targets must be a non-empty list of URLs',
  },
  {
    request: { mode: 'off', allowActive: false, targets: [123] },
    label: 'targets containing non-string is refused',
    expectOk: false,
    expectReasonContains: 'scan targets must be a non-empty list of URLs',
  },
];

describe.each(cases)('checkScan', ({ request, label, expectOk, expectReasonContains }) => {
  it(label, () => {
    const result = checkScan(request as ScanRequest, allowedHosts);
    if (expectOk) {
      expect(result).toEqual({ ok: true });
    } else {
      expect(result.ok).toBe(false);
      if (expectReasonContains !== undefined) {
        expect((result as { reason: string }).reason).toContain(expectReasonContains);
      }
    }
  });
});
