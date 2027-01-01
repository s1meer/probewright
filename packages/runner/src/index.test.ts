import { describe, it, expect } from 'vitest';
import { version } from './index.js';

describe('version', () => {
  it('is a non-empty string', () => {
    expect(typeof version).toBe('string');
    expect(version.length).toBeGreaterThan(0);
  });
});
