import { describe, it, expect } from 'vitest';
import {
  createSession,
  getSession,
  readSessionId,
  sessionCookie,
} from './session.js';

describe('session', () => {
  it('creates a session retrievable by its id', () => {
    const id = createSession('alice@example.com');
    expect(getSession(id)).toEqual({ email: 'alice@example.com' });
  });

  it('returns undefined for an unknown or missing id', () => {
    expect(getSession(undefined)).toBeUndefined();
    expect(getSession('not-a-real-session')).toBeUndefined();
  });

  it('formats the session cookie without Secure', () => {
    expect(sessionCookie('abc')).toBe(
      'session=abc; HttpOnly; Path=/; SameSite=Lax',
    );
  });

  it('reads the session id from a cookie header', () => {
    expect(readSessionId('session=abc')).toBe('abc');
    expect(readSessionId('theme=dark; session=abc; other=1')).toBe('abc');
  });

  it('does not misparse lookalike cookie names or values', () => {
    expect(readSessionId(undefined)).toBeUndefined();
    expect(readSessionId('')).toBeUndefined();
    expect(readSessionId('xsession=abc')).toBeUndefined();
    expect(readSessionId('foo=session=abc')).toBeUndefined();
    expect(readSessionId('theme=dark')).toBeUndefined();
  });
});
