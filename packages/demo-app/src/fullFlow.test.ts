import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as http from 'node:http';
import * as crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { URLSearchParams } from 'node:url';
import * as process from 'node:process';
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

function responseText(res: TestResponse): string {
  const headerValues = Object.values(res.headers)
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .filter((value): value is string => value !== undefined);
  return [res.body, ...headerValues].join('\n');
}

describe('demo app full flow', () => {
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

  it('walks login, quote, review, confirm, and history without leaking the password', async () => {
    const captured: string[] = [];
    const capture = ((chunk: string | Uint8Array): boolean => {
      captured.push(
        typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'),
      );
      return true;
    }) as typeof process.stdout.write;
    const stdoutSpy = vi
      .spyOn(process.stdout, 'write')
      .mockImplementation(capture);
    const stderrSpy = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation(capture);

    try {
      const responses: TestResponse[] = [];

      // 1. Login
      const login = await request(port, 'POST', '/login', {
        body: formBody(SEEDED_USER_EMAIL, testPassword),
      });
      responses.push(login);
      expect(login.status).toBe(302);
      expect(login.headers.location).toBe('/dashboard');
      const setCookie = login.headers['set-cookie']?.[0];
      expect(setCookie).toMatch(
        /^session=[0-9a-f-]+; HttpOnly; Path=\/; SameSite=Lax$/,
      );
      const sessionId = sessionIdFrom(setCookie);
      expect(sessionId).not.toBe('');
      const cookie = `session=${sessionId}`;

      // 2. Dashboard
      const dashboard = await request(port, 'GET', '/dashboard', { cookie });
      responses.push(dashboard);
      expect(dashboard.status).toBe(200);
      expect(dashboard.body).toContain(
        `<p id="welcome-banner">Welcome, ${SEEDED_USER_EMAIL}</p>`,
      );

      // 3. Quote
      const quote = await request(port, 'POST', '/quote', {
        cookie,
        body: new URLSearchParams({ amount: '100' }).toString(),
      });
      responses.push(quote);
      expect(quote.status).toBe(200);
      expect(quote.body).toContain('<p id="fee-line">Fee: $2.50</p>');

      // 4. Review
      const review = await request(port, 'GET', '/review', { cookie });
      responses.push(review);
      expect(review.status).toBe(200);
      expect(review.body).toContain(
        '<p id="quote-summary">Amount: $100.00 — Fee: $2.50</p>',
      );

      // 5. Confirm
      const confirm = await request(port, 'POST', '/review/confirm', {
        cookie,
      });
      responses.push(confirm);
      expect(confirm.status).toBe(200);
      expect(confirm.body).toContain(
        '<p id="confirmation-message">Quote confirmed (Q-1001).</p>',
      );

      // 6. History
      const history = await request(port, 'GET', '/history', { cookie });
      responses.push(history);
      expect(history.status).toBe(200);
      expect(history.body).toContain(
        '<tr data-quote-id="Q-1001"><td>Q-1001</td><td>confirmed</td></tr>',
      );

      // Never leak the test password in any response body or header.
      const allResponses = responses.map(responseText).join('\n');
      expect(allResponses).not.toContain(testPassword);

      // Never leak the test password in any log line.
      expect(captured.join('')).not.toContain(testPassword);
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    }
  });
});
