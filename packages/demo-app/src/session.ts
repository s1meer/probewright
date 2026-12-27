import * as crypto from 'node:crypto';

export interface Session {
  email: string;
}

const sessions = new Map<string, Session>();

export function createSession(email: string): string {
  const id = crypto.randomUUID();
  sessions.set(id, { email });
  return id;
}

export function getSession(id: string | undefined): Session | undefined {
  if (id === undefined) return undefined;
  return sessions.get(id);
}

export function readSessionId(
  cookieHeader: string | undefined,
): string | undefined {
  if (!cookieHeader) return undefined;
  for (const pair of cookieHeader.split('; ')) {
    if (pair.startsWith('session=')) {
      return pair.slice('session='.length);
    }
  }
  return undefined;
}

export function sessionCookie(id: string): string {
  return `session=${id}; HttpOnly; Path=/; SameSite=Lax`;
}
