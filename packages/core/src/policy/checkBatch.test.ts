import { describe, it, expect } from 'vitest';
import { checkBatch } from './checkBatch.js';
import { type Action } from '../types.js';

const allowedHosts = ['example.com', 'api.example.com'];

const navigate = (url: string): Action => ({ kind: 'navigate', url });
const click = (ref: string, why: string): Action => ({
  kind: 'click',
  ref,
  why,
});

const cases: Array<{
  actions: Action[];
  label: string;
  expectOk: boolean;
  expectIndex?: number;
  expectReasonContains?: string;
}> = [
  {
    actions: [click('b1', 'Submit the form'), navigate('https://example.com')],
    label: 'valid batch is accepted',
    expectOk: true,
  },
  {
    actions: [],
    label: 'empty batch is accepted',
    expectOk: true,
  },
  {
    actions: Array.from({ length: 9 }, () => click('b', 'x')),
    label: 'batch longer than 8 is rejected',
    expectOk: false,
    expectIndex: 9,
    expectReasonContains: 'exceeds 8 actions',
  },
  {
    actions: [navigate('not a url')],
    label: 'malformed navigate "not a url" rejects the batch without throwing',
    expectOk: false,
    expectIndex: 0,
    expectReasonContains: 'invalid or non-http(s) URL',
  },
  {
    actions: [navigate('')],
    label: 'empty navigate url rejects the batch without throwing',
    expectOk: false,
    expectIndex: 0,
    expectReasonContains: 'invalid or non-http(s) URL',
  },
  {
    actions: [navigate('javascript:alert(1)')],
    label: 'javascript: navigate rejects the batch without throwing',
    expectOk: false,
    expectIndex: 0,
    expectReasonContains: 'invalid or non-http(s) URL',
  },
  {
    actions: [navigate('http://')],
    label: 'incomplete http:// navigate rejects the batch without throwing',
    expectOk: false,
    expectIndex: 0,
    expectReasonContains: 'invalid or non-http(s) URL',
  },
  {
    actions: [navigate('a'.repeat(5000))],
    label: '5000-char garbage navigate rejects the batch without throwing',
    expectOk: false,
    expectIndex: 0,
    expectReasonContains: 'invalid or non-http(s) URL',
  },
  {
    actions: [
      click('b1', 'x'),
      click('b2', 'x'),
      navigate('https://evil.com'),
      click('b3', 'x'),
    ],
    label: 'off-scope navigate in position 3 rejects the whole batch',
    expectOk: false,
    expectIndex: 2,
    expectReasonContains: 'off-scope navigate',
  },
  {
    actions: [{ kind: 'bogus' } as unknown as Action],
    label: 'unknown kind is rejected',
    expectOk: false,
    expectIndex: 0,
    expectReasonContains: 'unknown action kind',
  },
  {
    actions: Array.from({ length: 8 }, () => navigate('https://example.com')),
    label: 'in-scope batch of 8 navigates is accepted',
    expectOk: true,
  },
  {
    actions: [undefined as unknown as Action],
    label: 'missing action at an index is rejected',
    expectOk: false,
    expectIndex: 0,
    expectReasonContains: 'missing action at index',
  },
];

describe.each(cases)(
  'checkBatch',
  ({ actions, label, expectOk, expectIndex, expectReasonContains }) => {
    it(label, () => {
      const result = checkBatch(actions, allowedHosts, 8);
      if (expectOk) {
        expect(result).toEqual({ ok: true });
      } else {
        expect(result.ok).toBe(false);
        expect('index' in result).toBe(true);
        if (expectIndex !== undefined) {
          expect((result as { index: number }).index).toBe(expectIndex);
        }
        if (expectReasonContains !== undefined) {
          expect((result as { reason: string }).reason).toContain(
            expectReasonContains,
          );
        }
      }
    });
  },
);
