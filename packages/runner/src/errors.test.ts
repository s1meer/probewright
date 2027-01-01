import { describe, expect, it } from 'vitest';
import { OffScopeRequestError } from './errors.js';

describe('OffScopeRequestError', () => {
  it('sets name, message, and url and is an Error', () => {
    const error = new OffScopeRequestError(
      'https://evil.example/',
      'off-scope request: https://evil.example/',
    );

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('OffScopeRequestError');
    expect(error.message).toBe('off-scope request: https://evil.example/');
    expect(error.url).toBe('https://evil.example/');
  });
});
