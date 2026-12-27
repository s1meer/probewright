import * as crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import * as process from 'node:process';

export const SEEDED_USER_EMAIL = 'alice@example.com';

export function checkCredentials(email: string, password: string): boolean {
  const expected = process.env.DEMO_LOGIN_PASSWORD;
  if (!expected) return false;
  if (email !== SEEDED_USER_EMAIL) return false;

  const expectedBuffer = Buffer.from(expected, 'utf8');
  const providedBuffer = Buffer.from(password, 'utf8');
  if (expectedBuffer.length !== providedBuffer.length) return false;
  return crypto.timingSafeEqual(expectedBuffer, providedBuffer);
}
