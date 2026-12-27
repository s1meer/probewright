import * as crypto from 'node:crypto';

export interface Session {
  email: string;
  pendingQuote?: { amount: number; fee: number };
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

export function setPendingQuote(
  id: string,
  quote: { amount: number; fee: number },
): void {
  const session = sessions.get(id);
  if (session === undefined) return;
  session.pendingQuote = quote;
}

export function clearPendingQuote(id: string): void {
  const session = sessions.get(id);
  if (session === undefined) return;
  session.pendingQuote = undefined;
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
