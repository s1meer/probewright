import type { IncomingMessage, ServerResponse } from 'node:http';
import { Buffer } from 'node:buffer';
import { URLSearchParams } from 'node:url';
import { checkCredentials } from '../auth.js';
import { createSession, sessionCookie } from '../session.js';

const MAX_BODY_BYTES = 64 * 1024;

function loginPageHtml(showError: boolean): string {
  const error = showError
    ? '    <p id="login-error">Invalid email or password.</p>\n'
    : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Log in</title>
</head>
<body>
  <main>
    <h1>Log in</h1>
${error}    <form method="post" action="/login">
      <label for="email">Email</label>
      <input type="email" name="email" id="email" />
      <label for="password">Password</label>
      <input type="password" name="password" id="password" />
      <button type="submit" id="login-button">Log in</button>
    </form>
  </main>
</body>
</html>
`;
}

export function renderLoginPage(res: ServerResponse, showError = false): void {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(loginPageHtml(showError));
}

function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;

    req.on('data', (chunk: Buffer) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        resolve(undefined);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!tooLarge) resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!tooLarge) reject(err);
    });
  });
}

export async function handleLoginSubmit(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const body = await readBody(req);
  if (body === undefined) {
    res.writeHead(413, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Payload Too Large');
    return;
  }

  const params = new URLSearchParams(body.toString('utf8'));
  const email = params.get('email') ?? '';
  const password = params.get('password') ?? '';

  if (!checkCredentials(email, password)) {
    renderLoginPage(res, true);
    return;
  }

  const sessionId = createSession(email);
  res.writeHead(302, {
    Location: '/dashboard',
    'Set-Cookie': sessionCookie(sessionId),
  });
  res.end();
}
