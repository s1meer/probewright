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
    expect(dashboard.body).toContain(
      '<a href="/quote" id="quote-link">Get a quote</a>',
    );
    expect(dashboard.body).toContain(
      '<a href="/history" id="history-link">View history</a>',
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

  it('redirects to /login when /quote has no session or a bogus cookie', async () => {
    const noCookie = await request(port, 'GET', '/quote');
    expect(noCookie.status).toBe(302);
    expect(noCookie.headers.location).toBe('/login');
    const bogus = await request(port, 'GET', '/quote', {
      cookie: 'session=bogus',
    });
    expect(bogus.status).toBe(302);
    expect(bogus.headers.location).toBe('/login');
    const postNoCookie = await request(port, 'POST', '/quote', {
      body: new URLSearchParams({ amount: '100' }).toString(),
    });
    expect(postNoCookie.status).toBe(302);
    expect(postNoCookie.headers.location).toBe('/login');
  });

  it('shows the quote form to a session holder', async () => {
    const login = await request(port, 'POST', '/login', {
      body: formBody(SEEDED_USER_EMAIL, testPassword),
    });
    const sessionId = sessionIdFrom(login.headers['set-cookie']?.[0]);

    const res = await request(port, 'GET', '/quote', {
      cookie: `session=${sessionId}`,
    });
    expect(res.status).toBe(200);
    expect(res.body).toContain(
      '<input type="text" name="amount" id="amount" />',
    );
    expect(res.body).toContain(
      '<button type="submit" id="calculate-button">Calculate</button>',
    );
    expect(res.body).not.toContain('fee-line');
    expect(res.body).not.toContain('quote-error');
  });

  it('calculates a fee for 100 and keeps it on a later GET /quote', async () => {
    const login = await request(port, 'POST', '/login', {
      body: formBody(SEEDED_USER_EMAIL, testPassword),
    });
    const sessionId = sessionIdFrom(login.headers['set-cookie']?.[0]);

    const post = await request(port, 'POST', '/quote', {
      cookie: `session=${sessionId}`,
      body: new URLSearchParams({ amount: '100' }).toString(),
    });
    expect(post.status).toBe(200);
    expect(post.body).toContain('<p id="fee-line">Fee: $2.50</p>');
    expect(post.body).toContain(
      '<a href="/review" id="review-link">Continue to review</a>',
    );
    expect(post.body).not.toContain('quote-error');

    const revisit = await request(port, 'GET', '/quote', {
      cookie: `session=${sessionId}`,
    });
    expect(revisit.status).toBe(200);
    expect(revisit.body).toContain('<p id="fee-line">Fee: $2.50</p>');
  });

  it('re-renders /quote with a validation error for invalid amounts', async () => {
    const login = await request(port, 'POST', '/login', {
      body: formBody(SEEDED_USER_EMAIL, testPassword),
    });
    const sessionId = sessionIdFrom(login.headers['set-cookie']?.[0]);

    for (const raw of ['notanumber', '-5', '-0.01']) {
      const res = await request(port, 'POST', '/quote', {
        cookie: `session=${sessionId}`,
        body: new URLSearchParams({ amount: raw }).toString(),
      });
      expect(res.status).toBe(200);
      expect(res.body).toContain(
        '<p id="quote-error">Enter a valid amount.</p>',
      );
      expect(res.body).not.toContain('fee-line');
      expect(res.body).not.toContain(raw);
      expect(res.body).not.toContain('value=');
    }
  });

  it('redirects to /login when review and history routes have no session or a bogus cookie', async () => {
    for (const [method, path] of [
      ['GET', '/review'],
      ['POST', '/review/confirm'],
      ['GET', '/history'],
    ] as const) {
      const noCookie = await request(port, method, path);
      expect(noCookie.status).toBe(302);
      expect(noCookie.headers.location).toBe('/login');
      const bogus = await request(port, method, path, {
        cookie: 'session=bogus',
      });
      expect(bogus.status).toBe(302);
      expect(bogus.headers.location).toBe('/login');
    }
  });

  it('shows nothing to review and an empty history before any quote is confirmed', async () => {
    const login = await request(port, 'POST', '/login', {
      body: formBody(SEEDED_USER_EMAIL, testPassword),
    });
    const sessionId = sessionIdFrom(login.headers['set-cookie']?.[0]);

    const review = await request(port, 'GET', '/review', {
      cookie: `session=${sessionId}`,
    });
    expect(review.status).toBe(200);
    expect(review.body).toContain('Nothing to review yet.');
    expect(review.body).toContain(
      '<a href="/quote" id="quote-link">Get a quote</a>',
    );
    expect(review.body).not.toContain('confirm-button');

    const history = await request(port, 'GET', '/history', {
      cookie: `session=${sessionId}`,
    });
    expect(history.status).toBe(200);
    expect(history.body).toContain('<table>');
    expect(history.body).toContain('<tbody>');
    expect(history.body).not.toContain('data-quote-id');
  });

  it('confirms a pending quote, clears it, and lists it in history', async () => {
    const login = await request(port, 'POST', '/login', {
      body: formBody(SEEDED_USER_EMAIL, testPassword),
    });
    const sessionId = sessionIdFrom(login.headers['set-cookie']?.[0]);
    const cookie = `session=${sessionId}`;

    await request(port, 'POST', '/quote', {
      cookie,
      body: new URLSearchParams({ amount: '100' }).toString(),
    });

    const review = await request(port, 'GET', '/review', { cookie });
    expect(review.status).toBe(200);
    expect(review.body).toContain(
      '<p id="quote-summary">Amount: $100.00 — Fee: $2.50</p>',
    );
    expect(review.body).toContain(
      '<form method="post" action="/review/confirm"><button type="submit" id="confirm-button">Confirm</button></form>',
    );

    const confirm = await request(port, 'POST', '/review/confirm', { cookie });
    expect(confirm.status).toBe(200);
    expect(confirm.body).toContain(
      '<p id="confirmation-message">Quote confirmed (Q-1001).</p>',
    );

    const revisit = await request(port, 'GET', '/review', { cookie });
    expect(revisit.status).toBe(200);
    expect(revisit.body).toContain('Nothing to review yet.');
    expect(revisit.body).not.toContain('confirm-button');

    const stale = await request(port, 'POST', '/review/confirm', { cookie });
    expect(stale.status).toBe(200);
    expect(stale.body).toContain('Nothing to review yet.');
    expect(stale.body).not.toContain('confirmation-message');

    const history = await request(port, 'GET', '/history', { cookie });
    expect(history.status).toBe(200);
    expect(history.body).toContain(
      '<tr data-quote-id="Q-1001"><td>Q-1001</td><td>confirmed</td></tr>',
    );
    expect(history.body.match(/data-quote-id/g)).toHaveLength(1);
  });

  it('renders the off-scope navigation test pages', async () => {
    const link = await request(port, 'GET', '/nav-link');
    expect(link.status).toBe(200);
    expect(link.body).toContain('id="off-scope-link"');

    const popup = await request(port, 'GET', '/nav-popup');
    expect(popup.status).toBe(200);
    expect(popup.body).toContain('id="popup-button"');

    const iframe = await request(port, 'GET', '/nav-iframe');
    expect(iframe.status).toBe(200);
    expect(iframe.body).toContain('id="off-scope-iframe"');
  });

  it('renders /nav-anchors with id-less nav anchors (Week 5 Round 3c)', async () => {
    const res = await request(port, 'GET', '/nav-anchors');
    expect(res.status).toBe(200);
    expect(res.body).toContain('<a href="#projects">Projects</a>');
    expect(res.body).toContain('id="projects"');
    expect(res.body).not.toMatch(/<a[^>]*\bid=/);
  });

  it('includes an id-less target="_blank" anchor on /nav-anchors (Week 5 Round 3d)', async () => {
    const res = await request(port, 'GET', '/nav-anchors');
    expect(res.body).toContain(
      '<a href="#newtab" target="_blank" rel="noopener">New tab link</a>',
    );
  });

  it('redirects /redirect-off-scope off-scope with a 302', async () => {
    const res = await request(port, 'GET', '/redirect-off-scope');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://evil.example/');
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
