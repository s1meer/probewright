import { describe, it, expect } from 'vitest';
import { checkScan } from './checkScan.js';
import { type ScanRequest } from './checkScan.js';

const allowedHosts = ['example.com', 'api.example.com'];

const cases: Array<{
  request: unknown;
  cliFlags?: unknown;
  label: string;
  expectOk: boolean;
  expectReasonContains?: string;
}> = [
  {
    request: { mode: 'off', targets: ['https://example.com'] },
    label: 'off scan with in-scope target is accepted',
    expectOk: true,
  },
  {
    request: { mode: 'passive', targets: ['https://api.example.com'] },
    label: 'passive scan with in-scope target is accepted',
    expectOk: true,
  },
  {
    request: { mode: 'active', targets: ['https://example.com'] },
    cliFlags: { iAmAuthorized: true },
    label: 'active scan with the CLI flag and in-scope target is accepted',
    expectOk: true,
  },
  {
    request: { mode: 'active', targets: ['https://example.com'] },
    cliFlags: { iAmAuthorized: false },
    label: 'active scan without the CLI flag is refused',
    expectOk: false,
    expectReasonContains: 'require --i-am-authorized',
  },
  {
    request: { mode: 'active', targets: ['https://evil.com'] },
    cliFlags: { iAmAuthorized: true },
    label: 'active scan with out-of-scope target is refused',
    expectOk: false,
    expectReasonContains: 'outside allowed scope',
  },
  {
    request: { mode: 'passive', targets: ['https://evil.com'] },
    label: 'passive scan with out-of-scope target is refused',
    expectOk: false,
    expectReasonContains: 'outside allowed scope',
  },
  {
    request: { mode: 'off', targets: ['https://example.com.evil.io'] },
    label: 'off scan with look-alike target is refused',
    expectOk: false,
    expectReasonContains: 'outside allowed scope',
  },
  // Fail-closed cases
  {
    request: { mode: undefined, targets: ['https://example.com'] },
    cliFlags: { iAmAuthorized: true },
    label: 'mode missing is refused',
    expectOk: false,
    expectReasonContains: 'invalid scan mode',
  },
  {
    request: { mode: 'ACTIVE', targets: ['https://example.com'] },
    cliFlags: { iAmAuthorized: true },
    label: 'mode wrong case ACTIVE is refused',
    expectOk: false,
    expectReasonContains: 'invalid scan mode',
  },
  {
    request: { mode: 'active', targets: ['https://example.com'] },
    cliFlags: { iAmAuthorized: 'true' },
    label: 'non-boolean CLI flag with active mode is refused',
    expectOk: false,
    expectReasonContains: 'require --i-am-authorized',
  },
  {
    request: { mode: 'active', targets: ['https://example.com'] },
    label: 'active scan with missing CLI flag is refused',
    expectOk: false,
    expectReasonContains: 'require --i-am-authorized',
  },
  {
    request: undefined,
    label: 'scan object missing is refused',
    expectOk: false,
    expectReasonContains: 'scan request is missing',
  },
  // Targets validation (fail closed, never throw)
  {
    request: { mode: 'off' },
    label: 'targets missing is refused',
    expectOk: false,
    expectReasonContains: 'scan targets must be a non-empty list of URLs',
  },
  {
    request: { mode: 'off', targets: null },
    label: 'targets null is refused',
    expectOk: false,
    expectReasonContains: 'scan targets must be a non-empty list of URLs',
  },
  {
    request: { mode: 'off', targets: 'https://example.com' },
    label: 'targets string not array is refused',
    expectOk: false,
    expectReasonContains: 'scan targets must be a non-empty list of URLs',
  },
  {
    request: { mode: 'off', targets: [] },
    label: 'targets empty array is refused',
    expectOk: false,
    expectReasonContains: 'scan targets must be a non-empty list of URLs',
  },
  {
    request: { mode: 'off', targets: [123] },
    label: 'targets containing non-string is refused',
    expectOk: false,
    expectReasonContains: 'scan targets must be a non-empty list of URLs',
  },
];

describe.each(cases)(
  'checkScan',
  ({ request, cliFlags, label, expectOk, expectReasonContains }) => {
    it(label, () => {
      const result = checkScan(
        request as ScanRequest,
        allowedHosts,
        cliFlags as { iAmAuthorized: boolean } | undefined,
      );
      if (expectOk) {
        expect(result).toEqual({ ok: true });
      } else {
        expect(result.ok).toBe(false);
        if (expectReasonContains !== undefined) {
          expect((result as { reason: string }).reason).toContain(
            expectReasonContains,
          );
        }
      }
    });
  },
);
