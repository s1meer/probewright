import { afterEach, describe, expect, it, vi } from 'vitest';
import { redactKnownSecrets, resolveVars } from './textHelpers.js';

describe('resolveVars', () => {
  it('replaces a declared var token with its value', () => {
    expect(resolveVars('hello {{name}}', { name: 'alice' })).toBe(
      'hello alice',
    );
  });

  it('leaves a token that is not a declared var literal', () => {
    expect(resolveVars('the secret is {{LOGIN_PASSWORD}}', {})).toBe(
      'the secret is {{LOGIN_PASSWORD}}',
    );
  });
});

describe('redactKnownSecrets', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('replaces every occurrence of a declared secret value', () => {
    vi.stubEnv('MY_SECRET', 'hunter2');
    expect(redactKnownSecrets('pw=hunter2 again hunter2', ['MY_SECRET'])).toBe(
      'pw=<redacted> again <redacted>',
    );
  });

  it('leaves text unchanged when the secret env var is unset', () => {
    expect(redactKnownSecrets('nothing to see', ['UNSET_SECRET'])).toBe(
      'nothing to see',
    );
  });
});
