import { describe, it, expect } from 'vitest';
import { effectFor, EFFECTS, type Action, type Effect } from './types.js';

const cases: Array<{ action: Action; expected: Effect }> = [
  {
    action: { kind: 'navigate', url: 'https://example.com/page' },
    expected: { kind: 'navigate', host: 'example.com' },
  },
  {
    action: { kind: 'navigate', url: 'not a url' },
    expected: { kind: 'navigate', host: '' },
  },
  {
    action: { kind: 'navigate', url: '' },
    expected: { kind: 'navigate', host: '' },
  },
  {
    action: { kind: 'navigate', url: 'javascript:alert(1)' },
    expected: { kind: 'navigate', host: '' },
  },
  {
    action: { kind: 'navigate', url: 'http://' },
    expected: { kind: 'navigate', host: '' },
  },
  {
    action: { kind: 'navigate', url: 'ftp://example.com' },
    expected: { kind: 'navigate', host: '' },
  },
  {
    action: { kind: 'click', ref: 'btn-1', why: 'Submit the form' },
    expected: { kind: 'submit' },
  },
  {
    action: { kind: 'click', ref: 'btn-2', why: 'Pay now' },
    expected: { kind: 'submit' },
  },
  {
    action: { kind: 'click', ref: 'btn-3', why: 'Send data' },
    expected: { kind: 'submit' },
  },
  {
    action: { kind: 'click', ref: 'btn-4', why: 'Confirm order' },
    expected: { kind: 'submit' },
  },
  {
    action: { kind: 'click', ref: 'btn-5', why: 'just look around' },
    expected: { kind: 'submit' },
  },
  {
    action: { kind: 'click', ref: 'btn-6', why: 'SUBMIT' },
    expected: { kind: 'submit' },
  },
  {
    action: { kind: 'click', ref: 'btn-7', why: 'open details' },
    expected: { kind: 'submit' },
  },
  {
    action: { kind: 'fill', ref: 'input-1', value: 'alice', secret: true },
    expected: { kind: 'input', sensitive: true },
  },
  {
    action: { kind: 'fill', ref: 'input-2', value: 'alice' },
    expected: { kind: 'input', sensitive: false },
  },
  {
    action: { kind: 'fill', ref: 'input-3', value: 'alice', secret: false },
    expected: { kind: 'input', sensitive: false },
  },
  {
    action: { kind: 'select', ref: 'sel-1', option: 'a' },
    expected: { kind: 'read' },
  },
  {
    action: { kind: 'press', key: 'Enter' },
    expected: { kind: 'none' },
  },
  {
    action: { kind: 'press', key: 'Escape' },
    expected: { kind: 'none' },
  },
  {
    action: { kind: 'wait', for: 'network-idle' },
    expected: { kind: 'read' },
  },
  {
    action: { kind: 'wait', for: 'text', text: 'hello', timeoutMs: 5000 },
    expected: { kind: 'read' },
  },
  {
    action: { kind: 'assert', check: { kind: 'text-visible', text: 'hi' } },
    expected: { kind: 'read' },
  },
  {
    action: { kind: 'extract', ref: 'box-1', as: 'name' },
    expected: { kind: 'read' },
  },
  {
    action: { kind: 'done', verdict: 'pass', reason: 'all good' },
    expected: { kind: 'none' },
  },
  {
    action: { kind: 'done', verdict: 'fail', reason: 'missing element' },
    expected: { kind: 'none' },
  },
];

describe.each(cases)('effectFor', ({ action, expected }) => {
  it(`maps action "${action.kind}" to effect "${expected.kind}"`, () => {
    expect(effectFor(action)).toEqual(expected);
    expect(EFFECTS[action.kind](action)).toEqual(expected);
  });
});
