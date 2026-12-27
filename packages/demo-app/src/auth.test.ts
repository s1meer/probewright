import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as crypto from 'node:crypto';
import { checkCredentials, SEEDED_USER_EMAIL } from './auth.js';

const testPassword = crypto.randomUUID();

describe('checkCredentials', () => {
  beforeEach(() => {
    vi.stubEnv('DEMO_LOGIN_PASSWORD', testPassword);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('accepts the seeded email with the configured password', () => {
    expect(checkCredentials(SEEDED_USER_EMAIL, testPassword)).toBe(true);
  });

  it('rejects a wrong password for the seeded email', () => {
    expect(checkCredentials(SEEDED_USER_EMAIL, `${testPassword}-wrong`)).toBe(
      false,
    );
  });

  it('rejects a wrong email even with the configured password', () => {
    expect(checkCredentials('bob@example.com', testPassword)).toBe(false);
  });

  it('rejects when the env var is unset', () => {
    vi.stubEnv('DEMO_LOGIN_PASSWORD', undefined);
    expect(checkCredentials(SEEDED_USER_EMAIL, testPassword)).toBe(false);
  });

  it('rejects when the env var is the empty string', () => {
    vi.stubEnv('DEMO_LOGIN_PASSWORD', '');
    expect(checkCredentials(SEEDED_USER_EMAIL, '')).toBe(false);
  });

  it('rejects when the env var is unset even for an empty password', () => {
    vi.stubEnv('DEMO_LOGIN_PASSWORD', undefined);
    expect(checkCredentials(SEEDED_USER_EMAIL, '')).toBe(false);
  });
});
