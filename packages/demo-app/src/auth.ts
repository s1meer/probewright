import * as crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import * as process from 'node:process';

export const SEEDED_USER_EMAIL = 'alice@example.com';
// Week 6 Round 2: a second seeded account, for the autonomous agent's
// authz worker (packages/runner/src/agent/authz.ts) — checking for an
// IDOR requires two genuinely distinct, legitimately-authenticated
// users, which a single-account demo app can't exercise at all. Gated
// by its own env var, independent of DEMO_LOGIN_PASSWORD, so existing
// tests that only ever configure the first account are unaffected.
export const SEEDED_USER_B_EMAIL = 'mallory@example.com';

function expectedPasswordFor(email: string): string | undefined {
  if (email === SEEDED_USER_EMAIL) return process.env.DEMO_LOGIN_PASSWORD;
  if (email === SEEDED_USER_B_EMAIL) return process.env.DEMO_LOGIN_PASSWORD_B;
  return undefined;
}

export function checkCredentials(email: string, password: string): boolean {
  const expected = expectedPasswordFor(email);
  if (!expected) return false;

  const expectedBuffer = Buffer.from(expected, 'utf8');
  const providedBuffer = Buffer.from(password, 'utf8');
  if (expectedBuffer.length !== providedBuffer.length) return false;
  return crypto.timingSafeEqual(expectedBuffer, providedBuffer);
}
