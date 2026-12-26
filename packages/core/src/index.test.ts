import { describe, it, expect } from 'vitest';
import { version, parseActions, actionSchema } from './index.js';

describe('version', () => {
  it('is a non-empty string', () => {
    expect(typeof version).toBe('string');
    expect(version.length).toBeGreaterThan(0);
  });
});

describe('parser re-exports', () => {
  it('exposes parseActions and actionSchema', () => {
    expect(
      parseActions({ kind: 'done', verdict: 'pass', reason: 'ok' }),
    ).toEqual([{ kind: 'done', verdict: 'pass', reason: 'ok' }]);
    expect(actionSchema.safeParse({ kind: 'nope' }).success).toBe(false);
  });
});
