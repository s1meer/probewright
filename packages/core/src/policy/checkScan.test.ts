import { describe, it, expect } from 'vitest';
import { checkScan } from './checkScan.js';

const allowedHosts = ['example.com', 'api.example.com'];

const cases: Array<{
  request: { mode: 'off' | 'passive' | 'active'; allowActive: boolean; targets: string[] };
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
];

describe.each(cases)('checkScan', ({ request, label, expectOk, expectReasonContains }) => {
  it(label, () => {
    const result = checkScan(request, allowedHosts);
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
