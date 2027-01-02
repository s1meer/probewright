import { describe, it, expect } from 'vitest';
import {
  version,
  openScopedSession,
  driveQaTest,
  getPartialUsage,
  createModelAdapter,
  KNOWN_RULE_NAMES,
  OffScopeRequestError,
} from './index.js';

describe('version', () => {
  it('is a non-empty string', () => {
    expect(typeof version).toBe('string');
    expect(version.length).toBeGreaterThan(0);
  });
});

describe('public API re-exports', () => {
  it('exposes the functions and values callers outside the package need', () => {
    expect(openScopedSession).toBeTypeOf('function');
    expect(driveQaTest).toBeTypeOf('function');
    expect(getPartialUsage).toBeTypeOf('function');
    expect(createModelAdapter).toBeTypeOf('function');
    expect(OffScopeRequestError).toBeTypeOf('function');
    expect(KNOWN_RULE_NAMES.has('fee-matches')).toBe(true);
  });
});
