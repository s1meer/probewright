import { describe, it, expect } from 'vitest';
import { version, main, runCommand } from './index.js';

describe('version', () => {
  it('is a non-empty string', () => {
    expect(typeof version).toBe('string');
    expect(version.length).toBeGreaterThan(0);
  });
});

describe('public API re-exports', () => {
  it('exposes main and runCommand for programmatic use', () => {
    expect(main).toBeTypeOf('function');
    expect(runCommand).toBeTypeOf('function');
  });
});
