import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as http from 'node:http';
import * as crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { URLSearchParams } from 'node:url';
import { createServer } from './server.js';
import { SEEDED_USER_EMAIL } from './auth.js';

const testPassword = crypto.randomUUID();

interface TestResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('unexpected server address'));
        return;
      }
      resolve(address.port);
    });
  });
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

function request(
  port: number,
  method: string,
  path: string,
  options: { body?: string; cookie?: string } = {},
): Promise<TestResponse> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {};
    if (options.cookie !== undefined) headers.cookie = options.cookie;
    if (options.body !== undefined) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      headers['content-length'] = String(Buffer.byteLength(options.body));
    }

    const req = http.request(
      { hostname: '127.0.0.1', port, method, path, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

function formBody(email: string, password: string): string {
  return new URLSearchParams({ email, password }).toString();
}

function sessionIdFrom(setCookie: string | undefined): string {
  if (!setCookie) return '';
  return setCookie.split(';')[0]?.slice('session='.length) ?? '';
}

describe('demo app server', () => {
  let server: http.Server;
  let port: number;

  beforeEach(async () => {
    vi.stubEnv('DEMO_LOGIN_PASSWORD', testPassword);
    server = createServer();
    port = await listen(server);
  });

  afterEach(async () => {
    await close(server);
    vi.unstubAllEnvs();
  });

  it('serves the login form with the expected fields', async () => {
    const res = await request(port, 'GET', '/login');
    expect(res.status).toBe(200);
    expect(res.body).toContain(
      '<input type="email" name="email" id="email" />',
    );
    expect(res.body).toContain(
      '<input type="password" name="password" id="password" />',
    );
    expect(res.body).toContain(
      '<button type="submit" id="login-button">Log in</button>',
    );
    expect(res.body).not.toContain('login-error');
  });

  it('logs in with correct credentials, sets a cookie, and shows the dashboard', async () => {
    const login = await request(port, 'POST', '/login', {
      body: formBody(SEEDED_USER_EMAIL, testPassword),
    });
    expect(login.status).toBe(302);
    expect(login.headers.location).toBe('/dashboard');
    const setCookie = login.headers['set-cookie']?.[0];
    expect(setCookie).toMatch(
      /^session=[0-9a-f-]+; HttpOnly; Path=\/; SameSite=Lax$/,
    );

    const sessionId = sessionIdFrom(setCookie);
    expect(sessionId).not.toBe('');

    const dashboard = await request(port, 'GET', '/dashboard', {
      cookie: `session=${sessionId}`,
    });
    expect(dashboard.status).toBe(200);
    expect(dashboard.body).toContain(
      `<p id="welcome-banner">Welcome, ${SEEDED_USER_EMAIL}</p>`,
    );
    expect(dashboard.body).toContain('Dashboard');
  });

  it('re-renders the login page with a generic error on a wrong password', async () => {
    const res = await request(port, 'POST', '/login', {
      body: formBody(SEEDED_USER_EMAIL, `${testPassword}-wrong`),
    });
    expect(res.status).toBe(200);
    expect(res.body).toContain(
      '<p id="login-error">Invalid email or password.</p>',
    );
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body).not.toContain(`${testPassword}-wrong`);
    expect(res.body).not.toContain('value=');
  });

  it('renders byte-identical error responses for a wrong email and a wrong password', async () => {
    const wrongPassword = await request(port, 'POST', '/login', {
      body: formBody(SEEDED_USER_EMAIL, `${testPassword}-wrong`),
    });
    const wrongEmail = await request(port, 'POST', '/login', {
      body: formBody('bob@example.com', testPassword),
    });
    expect(wrongEmail.status).toBe(200);
    expect(wrongEmail.body).toBe(wrongPassword.body);
    expect(wrongEmail.headers['set-cookie']).toBeUndefined();
    expect(wrongEmail.body).not.toContain('bob@example.com');
    expect(wrongEmail.body).not.toContain(testPassword);
  });

  it('redirects to /login when /dashboard has no session cookie', async () => {
    const res = await request(port, 'GET', '/dashboard');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/login');
  });

  it('redirects to /login when /dashboard has a bogus session cookie', async () => {
    const res = await request(port, 'GET', '/dashboard', {
      cookie: 'session=bogus; theme=dark',
    });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/login');
  });

  it('returns 404 for unknown routes', async () => {
    const res = await request(port, 'GET', '/unknown');
    expect(res.status).toBe(404);
  });

  it('rejects an oversized login body with 413', async () => {
    const oversized = `email=${SEEDED_USER_EMAIL}&password=${'a'.repeat(64 * 1024)}`;
    const res = await request(port, 'POST', '/login', { body: oversized });
    expect(res.status).toBe(413);
  });
});
