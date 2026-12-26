import { describe, it, expect } from 'vitest';
import { parseActions, actionSchema } from './actions.js';
import { type Action } from '../types.js';

const sampleBatch: Action[] = [
  { kind: 'navigate', url: 'https://app.example.com/login' },
  { kind: 'fill', ref: 'e1', value: 'alice@example.com' },
  { kind: 'fill', ref: 'e2', value: 'hunter2', secret: true },
  { kind: 'press', key: 'Tab' },
  { kind: 'select', ref: 'e3', option: 'admin' },
  { kind: 'click', ref: 'e4', why: 'Submit the login form' },
  { kind: 'wait', for: 'network-idle' },
  { kind: 'wait', for: 'text', text: 'Welcome', timeoutMs: 5000 },
  { kind: 'assert', check: { kind: 'text-visible', text: 'Welcome' } },
  { kind: 'assert', check: { kind: 'url-matches', pattern: '^/dashboard' } },
  {
    kind: 'assert',
    check: { kind: 'value-equals', variable: 'title', expected: 'Admin' },
  },
  {
    kind: 'assert',
    check: { kind: 'rule', rule: 'status-is-200', args: { path: '/api' } },
  },
  { kind: 'extract', ref: 'e5', as: 'title' },
  { kind: 'done', verdict: 'pass', reason: 'Login works' },
];

const validCases: Array<{ input: unknown; expected: Action[]; label: string }> =
  [
    {
      input: sampleBatch,
      expected: sampleBatch,
      label: 'valid batch of every action kind parses unchanged',
    },
    {
      input: { kind: 'navigate', url: 'https://example.com' },
      expected: [{ kind: 'navigate', url: 'https://example.com' }],
      label: 'single action object is wrapped in an array',
    },
    {
      input: [],
      expected: [],
      label: 'empty array parses to an empty array',
    },
  ];

describe.each(validCases)(
  'parseActions valid',
  ({ input, expected, label }) => {
    it(label, () => {
      expect(parseActions(input)).toEqual(expected);
    });
  },
);

const invalidCases: Array<{ input: unknown; label: string }> = [
  {
    input: [{ kind: 'bogus' }],
    label: 'unknown kind is rejected',
  },
  {
    input: { kind: 'navigate', url: 'https://example.com', extra: true },
    label: 'recognized kind with an extra key is rejected',
  },
  {
    input: [{ kind: 'click', ref: 'e1', why: 'click', silent: true }],
    label: 'extra key on click is rejected',
  },
  {
    input: [{ kind: 'navigate' }],
    label: 'navigate missing required url is rejected',
  },
  {
    input: [{ kind: 'click', ref: 'e1' }],
    label: 'click missing required why is rejected',
  },
  {
    input: [{ kind: 'fill', ref: 'e1' }],
    label: 'fill missing required value is rejected',
  },
  {
    input: [{ kind: 'press', key: 'Space' }],
    label: 'press with invalid key is rejected',
  },
  {
    input: [{ kind: 'wait', for: 'forever' }],
    label: 'wait with invalid for value is rejected',
  },
  {
    input: [{ kind: 'done', verdict: 'maybe', reason: 'x' }],
    label: 'done with invalid verdict is rejected',
  },
  {
    input: [{ kind: 'assert', check: { kind: 'bogus' } }],
    label: 'assert with unknown check kind is rejected',
  },
  {
    input: [
      {
        kind: 'assert',
        check: { kind: 'text-visible', text: 'hi', extra: true },
      },
    ],
    label: 'assert check with extra key is rejected',
  },
  {
    input: JSON.parse(
      '{"kind":"assert","check":{"kind":"rule","rule":"x","args":{"__proto__":"y","path":"/api"}}}',
    ),
    label: 'rule args containing a __proto__ key is rejected',
  },
  {
    input: JSON.parse(
      '{"kind":"assert","check":{"kind":"rule","rule":"x","args":{"constructor":"y","path":"/api"}}}',
    ),
    label: 'rule args containing a constructor key is rejected',
  },
  {
    input: JSON.parse(
      '{"kind":"assert","check":{"kind":"rule","rule":"x","args":{"prototype":"y","path":"/api"}}}',
    ),
    label: 'rule args containing a prototype key is rejected',
  },
  {
    input: JSON.parse(
      '{"kind":"navigate","url":"https://example.com","__proto__":"y"}',
    ),
    label: 'top-level action containing a __proto__ key is rejected',
  },
  {
    input: JSON.parse(
      '{"kind":"navigate","url":"https://example.com","constructor":"y"}',
    ),
    label: 'top-level action containing a constructor key is rejected',
  },
  {
    input: { kind: 'NAVIGATE', url: 'https://example.com' },
    label: 'top-level action with wrong-cased kind is rejected',
  },
  {
    input: null,
    label: 'null input is rejected',
  },
  {
    input: 42,
    label: 'numeric input is rejected',
  },
  {
    input: 'not an action',
    label: 'non-object input is rejected',
  },
];

describe.each(invalidCases)('parseActions invalid', ({ input, label }) => {
  it(label, () => {
    expect(() => parseActions(input)).toThrow();
  });
});

describe('actionSchema', () => {
  it('validates a single action directly', () => {
    const action: Action = { kind: 'extract', ref: 'e1', as: 'value' };
    expect(actionSchema.parse(action)).toEqual(action);
  });
});
