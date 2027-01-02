import { Buffer } from 'node:buffer';
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as process from 'node:process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseQaConfig, type Action, type QaConfig } from '@probewright/core';
import { createServer } from '@probewright/demo-app';
import {
  classifyFrameNavigation,
  classifyRequest,
  launchBrowser,
  openScopedSession,
  type ScopedSession,
} from './browser.js';
import { OffScopeRequestError } from './errors.js';
import { runBatch, type RunBatchResult } from './run.js';

const TIMEOUT_MS = 30_000;
const testPassword = crypto.randomUUID();
const userEmail = 'alice@example.com';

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

describe('browser adapter', () => {
  let server: http.Server;
  let port: number;
  let config: QaConfig;
  const sessions: ScopedSession[] = [];
  let loginSetCookieResponses = 0;
  let loginPageResponses = 0;
  let selfRedirectHits = 0;

  function createTestServer(): http.Server {
    const demoServer = createServer();
    const demoHandler = demoServer.listeners('request')[0];
    if (demoHandler === undefined) {
      throw new Error('demo server request handler missing');
    }
    return http.createServer((req, res) => {
      const { pathname } = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (pathname === '/self-redirect-307') {
        selfRedirectHits += 1;
        res.writeHead(307, { Location: '/self-redirect-307' });
        res.end();
        return;
      }
      if (pathname === '/malformed-redirect') {
        res.writeHead(302, { Location: 'http://' });
        res.end();
        return;
      }
      if (req.method === 'GET' && pathname === '/post-redirect-form') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>POST off-scope redirect</title>
</head>
<body>
  <form method="post" action="/redirect-off-scope">
    <button type="submit" id="post-redirect-button">Submit</button>
  </form>
</body>
</html>
`);
        return;
      }
      if (
        pathname === '/login' &&
        (req.method === 'GET' || req.method === 'POST')
      ) {
        res.on('finish', () => {
          // The demo login's success response is the 302 that sets the
          // session cookie; observing it server-side is equivalent to
          // watching Set-Cookie responses via page.on('response').
          if (req.method === 'POST' && res.statusCode === 302) {
            loginSetCookieResponses += 1;
          }
          if (req.method === 'GET') {
            loginPageResponses += 1;
          }
        });
      }
      demoHandler(req, res);
    });
  }

  // Every test drives real actions through the real guarded path
  // (openScopedSession), not a raw unguarded page — see the Week 4 review's
  // finding M4: the old runActionsOnPage test helper ran actions directly
  // on a caller-supplied page with no scope guard at all, which is exactly
  // the class of bug this project exists to catch. Deleted, not worked
  // around.
  async function openSession(): Promise<ScopedSession> {
    const session = await openScopedSession(config);
    sessions.push(session);
    return session;
  }

  async function runActions(
    session: ScopedSession,
    actions: Action[],
  ): Promise<void> {
    for (const action of actions) {
      await session.runAction(action);
    }
  }

  function loginActions(): Action[] {
    return [
      { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
      { kind: 'fill', ref: '#email', value: userEmail },
      { kind: 'fill', ref: '#password', value: testPassword },
      { kind: 'click', ref: '#login-button', why: 'Log in' },
    ];
  }

  beforeEach(async () => {
    vi.stubEnv('DEMO_LOGIN_PASSWORD', testPassword);
    loginSetCookieResponses = 0;
    loginPageResponses = 0;
    selfRedirectHits = 0;
    server = createTestServer();
    port = await listen(server);
    config = parseQaConfig({
      baseUrl: `http://127.0.0.1:${port}`,
      scope: {
        allowedHosts: ['127.0.0.1'],
        authorizedBy: 'tester',
      },
      budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
      models: {
        planner: { provider: 'p', model: 'm' },
        writer: { provider: 'p', model: 'm' },
        judge: { provider: 'p', model: 'm' },
      },
    });
  }, TIMEOUT_MS);

  afterEach(async () => {
    while (sessions.length > 0) {
      const session = sessions.pop();
      if (session !== undefined) {
        await session.close();
      }
    }
    await close(server);
    vi.unstubAllEnvs();
  }, TIMEOUT_MS);

  it(
    'navigates to /login against the live server',
    async () => {
      const session = await openSession();
      const page = session.page;

      await runActions(session, [
        { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
      ]);

      expect(new URL(page.url()).pathname).toBe('/login');
      await page.locator('#login-button').waitFor({ state: 'visible' });
    },
    TIMEOUT_MS,
  );

  it(
    'refuses an off-scope navigate without calling page.goto',
    async () => {
      const session = await openSession();
      const page = session.page;

      await expect(
        runActions(session, [
          { kind: 'navigate', url: 'https://evil.example' },
        ]),
      ).rejects.toThrow(/off-scope navigate/);
      expect(page.url()).toBe('about:blank');
    },
    TIMEOUT_MS,
  );

  it(
    'allows an in-scope navigate as the companion to the off-scope check',
    async () => {
      const session = await openSession();
      const page = session.page;

      await runActions(session, [
        { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
      ]);

      expect(page.url()).toBe(`http://127.0.0.1:${port}/login`);
    },
    TIMEOUT_MS,
  );

  it(
    'logs in with click and fill and lands on /dashboard',
    async () => {
      const session = await openSession();
      const page = session.page;

      await runActions(session, loginActions());
      await page.waitForURL('**/dashboard');

      expect(new URL(page.url()).pathname).toBe('/dashboard');
      expect(await page.textContent('#welcome-banner')).toContain(userEmail);
    },
    TIMEOUT_MS,
  );

  it(
    'logs in with press Enter instead of clicking the submit button',
    async () => {
      const session = await openSession();
      const page = session.page;

      await runActions(session, [
        { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
        { kind: 'fill', ref: '#email', value: userEmail },
        { kind: 'fill', ref: '#password', value: testPassword },
        { kind: 'press', key: 'Enter' },
      ]);
      await page.waitForURL('**/dashboard');

      expect(new URL(page.url()).pathname).toBe('/dashboard');
      expect(await page.textContent('#welcome-banner')).toContain(userEmail);
    },
    TIMEOUT_MS,
  );

  it(
    'selects an option on a page with no host navigation',
    async () => {
      const session = await openSession();
      const page = session.page;
      await page.setContent(
        '<select id="fruit"><option value="apple">Apple</option><option value="banana">Banana</option></select>',
      );

      await runActions(session, [
        { kind: 'select', ref: '#fruit', option: 'banana' },
      ]);

      expect(await page.inputValue('#fruit')).toBe('banana');
      expect(page.url()).toBe('about:blank');
    },
    TIMEOUT_MS,
  );

  it(
    'waits for text on the quote error flow',
    async () => {
      const session = await openSession();
      const page = session.page;

      await runActions(session, [
        ...loginActions(),
        { kind: 'navigate', url: `http://127.0.0.1:${port}/quote` },
        { kind: 'fill', ref: '#amount', value: 'abc' },
        { kind: 'click', ref: '#calculate-button', why: 'Calculate' },
        {
          kind: 'wait',
          for: 'text',
          text: 'Enter a valid amount.',
          timeoutMs: 5000,
        },
      ]);

      expect(await page.textContent('#quote-error')).toBe(
        'Enter a valid amount.',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'rejects wait for text when text is missing',
    async () => {
      const session = await openSession();

      await expect(
        runActions(session, [{ kind: 'wait', for: 'text' }]),
      ).rejects.toThrow(/wait for text requires text/);
    },
    TIMEOUT_MS,
  );

  it(
    'waits for network idle after navigating to /login',
    async () => {
      const session = await openSession();
      const page = session.page;

      await runActions(session, [
        { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
        { kind: 'wait', for: 'network-idle', timeoutMs: 5000 },
      ]);

      expect(new URL(page.url()).pathname).toBe('/login');
    },
    TIMEOUT_MS,
  );

  it(
    'passes a text-visible assertion when the text is visible',
    async () => {
      const session = await openSession();
      await session.page.setContent('<p>Order confirmed</p>');

      await expect(
        runActions(session, [
          {
            kind: 'assert',
            check: { kind: 'text-visible', text: 'Order confirmed' },
          },
        ]),
      ).resolves.toBeUndefined();
    },
    TIMEOUT_MS,
  );

  it(
    'fails a text-visible assertion when the text is hidden or missing',
    async () => {
      const session = await openSession();
      await session.page.setContent('<p style="display:none">Hidden text</p>');

      await expect(
        runActions(session, [
          {
            kind: 'assert',
            check: { kind: 'text-visible', text: 'Hidden text' },
          },
        ]),
      ).rejects.toThrow(
        'assertion failed: text not visible (missing or hidden): Hidden text',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'passes a url-matches assertion against the full page URL',
    async () => {
      const session = await openSession();
      const page = session.page;

      await runActions(session, [
        { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
        {
          kind: 'assert',
          check: { kind: 'url-matches', pattern: '/login$' },
        },
      ]);

      expect(new URL(page.url()).pathname).toBe('/login');
    },
    TIMEOUT_MS,
  );

  it(
    'fails a url-matches assertion with the URL and pattern',
    async () => {
      const session = await openSession();
      const loginUrl = `http://127.0.0.1:${port}/login`;
      await session.page.goto(loginUrl);

      await expect(
        runActions(session, [
          {
            kind: 'assert',
            check: { kind: 'url-matches', pattern: 'dashboard$' },
          },
        ]),
      ).rejects.toThrow(
        `assertion failed: url ${loginUrl} does not match /dashboard$/`,
      );
    },
    TIMEOUT_MS,
  );

  it(
    'fails a url-matches assertion on an invalid regex pattern',
    async () => {
      const session = await openSession();
      const loginUrl = `http://127.0.0.1:${port}/login`;
      await session.page.goto(loginUrl);

      await expect(
        runActions(session, [
          {
            kind: 'assert',
            check: { kind: 'url-matches', pattern: '[' },
          },
        ]),
      ).rejects.toThrow(`assertion failed: url ${loginUrl} does not match /[/`);
    },
    TIMEOUT_MS,
  );

  it(
    'passes a value-equals assertion after extract',
    async () => {
      const session = await openSession();
      await session.page.setContent(
        '<p id="greeting">Hello, alice@example.com</p>',
      );

      await expect(
        runActions(session, [
          { kind: 'extract', ref: '#greeting', as: 'greeting' },
          {
            kind: 'assert',
            check: {
              kind: 'value-equals',
              variable: 'greeting',
              expected: 'Hello, alice@example.com',
            },
          },
        ]),
      ).resolves.toBeUndefined();
    },
    TIMEOUT_MS,
  );

  it(
    'fails a value-equals assertion with variable, expected, and actual',
    async () => {
      const session = await openSession();
      await session.page.setContent(
        '<p id="greeting">Hello, alice@example.com</p>',
      );

      await expect(
        runActions(session, [
          { kind: 'extract', ref: '#greeting', as: 'greeting' },
          {
            kind: 'assert',
            check: {
              kind: 'value-equals',
              variable: 'greeting',
              expected: 'Goodbye',
            },
          },
        ]),
      ).rejects.toThrow(
        `assertion failed: greeting expected <redacted> but got <redacted, ${'Hello, alice@example.com'.length} chars>`,
      );
    },
    TIMEOUT_MS,
  );

  it(
    'fails a value-equals assertion when the variable was never extracted',
    async () => {
      const session = await openSession();

      await expect(
        runActions(session, [
          {
            kind: 'assert',
            check: {
              kind: 'value-equals',
              variable: 'missing',
              expected: 'anything',
            },
          },
        ]),
      ).rejects.toThrow('assertion failed: missing was never extracted');
    },
    TIMEOUT_MS,
  );

  it(
    'throws for a rule assertion without interpolating its argument values',
    async () => {
      const session = await openSession();
      const secretArg = crypto.randomUUID();
      let caught: unknown;

      try {
        await runActions(session, [
          {
            kind: 'assert',
            check: {
              kind: 'rule',
              rule: 'credentials-not-logged',
              args: { password: secretArg },
            },
          },
        ]);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      const message = (caught as Error).message;
      expect(message).toBe(
        'assertion failed: rule assertions (credentials-not-logged) are out of scope until Week 5',
      );
      expect(message).not.toContain(secretArg);
    },
    TIMEOUT_MS,
  );

  it(
    'extracts an empty string from an empty element without throwing',
    async () => {
      const session = await openSession();
      await session.page.setContent('<div id="empty"></div>');

      await expect(
        runActions(session, [
          { kind: 'extract', ref: '#empty', as: 'empty' },
          {
            kind: 'assert',
            check: {
              kind: 'value-equals',
              variable: 'empty',
              expected: '',
            },
          },
        ]),
      ).resolves.toBeUndefined();
    },
    TIMEOUT_MS,
  );

  it(
    'throws a clear error for an unknown action kind',
    async () => {
      const session = await openSession();

      await expect(
        runActions(session, [{ kind: 'bogus' } as unknown as Action]),
      ).rejects.toThrow('unknown action kind: bogus');
    },
    TIMEOUT_MS,
  );

  it(
    'throws a clear error for an unknown assertion kind',
    async () => {
      const session = await openSession();

      await expect(
        runActions(session, [
          {
            kind: 'assert',
            check: { kind: 'bogus' },
          } as unknown as Action,
        ]),
      ).rejects.toThrow('unknown assertion kind: bogus');
    },
    TIMEOUT_MS,
  );

  it(
    'treats done as a no-op and continues with later actions',
    async () => {
      const session = await openSession();
      await session.page.setContent('<p id="after-done">still ran</p>');

      await expect(
        runActions(session, [
          { kind: 'done', verdict: 'pass', reason: 'ok' },
          { kind: 'done', verdict: 'fail', reason: 'not acted on yet' },
          { kind: 'extract', ref: '#after-done', as: 'after' },
          {
            kind: 'assert',
            check: {
              kind: 'value-equals',
              variable: 'after',
              expected: 'still ran',
            },
          },
        ]),
      ).resolves.toBeUndefined();
    },
    TIMEOUT_MS,
  );

  it(
    'runs an eight-action login through runBatch and launchBrowser without leaking the password',
    async () => {
      const traceDir = await mkdtemp(join(tmpdir(), 'probewright-login-'));
      const captured: string[] = [];
      const capture = ((chunk: string | Uint8Array): boolean => {
        captured.push(
          typeof chunk === 'string'
            ? chunk
            : Buffer.from(chunk).toString('utf8'),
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
        const actions: Action[] = [
          { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
          { kind: 'fill', ref: '#email', value: userEmail },
          {
            kind: 'fill',
            ref: '#password',
            value: testPassword,
            secret: true,
          },
          { kind: 'click', ref: '#login-button', why: 'Log in' },
          {
            kind: 'assert',
            check: { kind: 'url-matches', pattern: '/dashboard$' },
          },
          { kind: 'extract', ref: '#welcome-banner', as: 'banner' },
          {
            kind: 'assert',
            check: {
              kind: 'value-equals',
              variable: 'banner',
              expected: `Welcome, ${userEmail}`,
            },
          },
          { kind: 'done', verdict: 'pass', reason: 'Logged in' },
        ];
        expect(actions).toHaveLength(8);

        let result: RunBatchResult;
        try {
          result = await runBatch({
            actions,
            config,
            traceDir,
            launchBrowser,
          });
        } finally {
          stdoutSpy.mockRestore();
          stderrSpy.mockRestore();
        }

        expect(result.status).toBe('accepted');
        const traceText = await readFile(result.tracePath, 'utf8');
        expect(JSON.parse(traceText)).toEqual({ batch: 'accepted' });
        expect(traceText).not.toContain(testPassword);
        expect(captured.join('')).not.toContain(testPassword);
        expect(JSON.stringify(result)).not.toContain(testPassword);
      } finally {
        await rm(traceDir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it(
    'never leaks a secret fill value through a refused batch',
    async () => {
      const traceDir = await mkdtemp(join(tmpdir(), 'probewright-refused-'));
      try {
        const actions: Action[] = [
          { kind: 'fill', ref: '#password', value: testPassword, secret: true },
          { kind: 'navigate', url: 'https://evil.example' },
        ];

        const result = await runBatch({
          actions,
          config,
          traceDir,
          launchBrowser,
        });

        expect(result.status).toBe('refused');
        if (result.status === 'refused') {
          expect(result.index).toBe(1);
          expect(result.reason).toBe(
            'off-scope navigate: https://evil.example',
          );
          expect(result.reason).not.toContain(testPassword);
        }
        expect(JSON.stringify(result)).not.toContain(testPassword);
        const traceText = await readFile(result.tracePath, 'utf8');
        expect(traceText).not.toContain(testPassword);
        expect(JSON.parse(traceText)).toMatchObject({
          batch: 'refused',
          index: 1,
        });
      } finally {
        await rm(traceDir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it(
    'redacts a failing secret fill through the real pipeline',
    async () => {
      const traceDir = await mkdtemp(
        join(tmpdir(), 'probewright-secret-fill-'),
      );
      try {
        const actions: Action[] = [
          { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
          {
            kind: 'fill',
            ref: '#login-button',
            value: testPassword,
            secret: true,
          },
        ];

        let caught: unknown;
        try {
          await runBatch({ actions, config, traceDir, launchBrowser });
        } catch (error) {
          caught = error;
        }

        expect(caught).toBeInstanceOf(Error);
        const error = caught as Error;
        expect(error.message).toBe(
          'fill failed: #login-button (secret value redacted)',
        );
        expect(error.message).toMatch(/fill/);
        expect(error.message).toContain('#login-button');
        expect(error.message).not.toContain(testPassword);
        expect(error.cause).toBeUndefined();
        const causeText =
          error.cause instanceof Error
            ? `${error.cause.message} ${String(error.cause.stack ?? '')}`
            : String(error.cause ?? '');
        expect(causeText).not.toContain(testPassword);
        expect(String(error.stack ?? '')).not.toContain(testPassword);
        const traceText = await readFile(join(traceDir, 'trace.json'), 'utf8');
        expect(traceText).not.toContain(testPassword);
      } finally {
        await rm(traceDir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  async function expectOffScopeRejection(
    actions: Action[],
    expectedUrl: string,
  ): Promise<void> {
    const traceDir = await mkdtemp(join(tmpdir(), 'probewright-off-scope-'));
    try {
      let caught: unknown;
      try {
        await runBatch({ actions, config, traceDir, launchBrowser });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(OffScopeRequestError);
      const error = caught as OffScopeRequestError;
      expect(error.name).toBe('OffScopeRequestError');
      expect(error.url).toBe(expectedUrl);
      expect(error.message).toBe(`off-scope request: ${expectedUrl}`);
      expect(JSON.stringify(caught)).not.toContain(testPassword);

      const tracePath = join(traceDir, 'trace.json');
      const traceText = await readFile(tracePath, 'utf8');
      expect(traceText).not.toContain(testPassword);
      expect(traceText).toBe(
        JSON.stringify(
          {
            batch: 'refused',
            index: -1,
            reason: `off-scope request: ${expectedUrl}`,
          },
          null,
          2,
        ) + '\n',
      );
      expect(JSON.parse(traceText)).toEqual({
        batch: 'refused',
        index: -1,
        reason: `off-scope request: ${expectedUrl}`,
      });
    } finally {
      await rm(traceDir, { recursive: true, force: true });
    }
  }

  it(
    'rejects an off-scope link click with OffScopeRequestError and a refused trace',
    async () => {
      await expectOffScopeRejection(
        [
          { kind: 'navigate', url: `http://127.0.0.1:${port}/nav-link` },
          {
            kind: 'click',
            ref: '#off-scope-link',
            why: 'Follow off-scope link',
          },
        ],
        'https://evil.example/',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'rejects a same-origin redirect to an off-scope host with OffScopeRequestError',
    async () => {
      await expectOffScopeRejection(
        [
          {
            kind: 'navigate',
            url: `http://127.0.0.1:${port}/redirect-off-scope`,
          },
        ],
        'https://evil.example/',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'rejects a POST to an in-scope URL that 302s off-scope with OffScopeRequestError',
    async () => {
      await expectOffScopeRejection(
        [
          {
            kind: 'navigate',
            url: `http://127.0.0.1:${port}/post-redirect-form`,
          },
          {
            kind: 'click',
            ref: '#post-redirect-button',
            why: 'Submit redirecting form',
          },
        ],
        'https://evil.example/',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'rejects an off-scope popup with OffScopeRequestError and a refused trace',
    async () => {
      await expectOffScopeRejection(
        [
          { kind: 'navigate', url: `http://127.0.0.1:${port}/nav-popup` },
          { kind: 'click', ref: '#popup-button', why: 'Open popup' },
        ],
        'https://evil.example/',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'rejects an off-scope iframe with OffScopeRequestError and a refused trace',
    async () => {
      await expectOffScopeRejection(
        [
          {
            kind: 'navigate',
            url: `http://127.0.0.1:${port}/nav-iframe`,
          },
        ],
        'https://evil.example/',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'accepts an allowed same-origin redirect',
    async () => {
      const traceDir = await mkdtemp(join(tmpdir(), 'probewright-redirect-'));
      try {
        const result = await runBatch({
          actions: [
            { kind: 'navigate', url: `http://127.0.0.1:${port}/dashboard` },
          ],
          config,
          traceDir,
          launchBrowser,
        });

        expect(result.status).toBe('accepted');
        expect(JSON.parse(await readFile(result.tracePath, 'utf8'))).toEqual({
          batch: 'accepted',
        });
      } finally {
        await rm(traceDir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it(
    'executes the /login POST side effect exactly once during a scripted login',
    async () => {
      const traceDir = await mkdtemp(join(tmpdir(), 'probewright-login-once-'));
      try {
        const result = await runBatch({
          actions: loginActions(),
          config,
          traceDir,
          launchBrowser,
        });

        expect(result.status).toBe('accepted');
        expect(loginSetCookieResponses).toBe(1);
        expect(loginPageResponses).toBe(1);
      } finally {
        await rm(traceDir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it(
    'sends a 307 self-redirect to the same URL exactly once, then carries on instead of failing the step',
    async () => {
      const session = await openSession();

      await expect(
        runActions(session, [
          {
            kind: 'navigate',
            url: `http://127.0.0.1:${port}/self-redirect-307`,
          },
        ]),
      ).resolves.toBeUndefined();
      expect(selfRedirectHits).toBe(1);

      // Proves the session really carried on, not just "didn't throw" —
      // a later, unrelated action on the same session still works.
      await session.page.setContent('<p id="after">still alive</p>');
      await expect(
        runActions(session, [
          { kind: 'extract', ref: '#after', as: 'after' },
          {
            kind: 'assert',
            check: {
              kind: 'value-equals',
              variable: 'after',
              expected: 'still alive',
            },
          },
        ]),
      ).resolves.toBeUndefined();
    },
    TIMEOUT_MS,
  );

  it(
    'clicking an in-page anchor whose href matches the resulting hash succeeds (Week 5 Round 3c)',
    async () => {
      const session = await openSession();
      await session.page.setContent(
        '<a href="#details" class="good-link">Read more</a>' +
          '<section id="details">Details here</section>',
      );

      await expect(
        runActions(session, [
          { kind: 'click', ref: '.good-link', why: 'Read more' },
        ]),
      ).resolves.toBeUndefined();
      expect(new URL(session.page.url()).hash).toBe('#details');
    },
    TIMEOUT_MS,
  );

  it(
    "fails the step when a clicked anchor's href never lands in the hash (Week 5 Round 3c)",
    async () => {
      const session = await openSession();
      // The default action is prevented, so the href is never followed —
      // exactly what a model clicking the wrong element (or an anchor
      // whose click is intercepted) would look like from the outside.
      await session.page.setContent(
        '<a href="#details" onclick="event.preventDefault()" class="broken-link">Read more</a>' +
          '<section id="details">Details here</section>',
      );

      await expect(
        runActions(session, [
          { kind: 'click', ref: '.broken-link', why: 'Read more' },
        ]),
      ).rejects.toThrow("clicked the wrong element or anchor didn't scroll");
    },
    TIMEOUT_MS,
  );

  it(
    'records a warning on the session when a same-URL 307/308 is neutralized',
    async () => {
      const session = await openSession();
      await runActions(session, [
        { kind: 'navigate', url: `http://127.0.0.1:${port}/self-redirect-307` },
      ]);

      expect(session.warnings).toEqual([
        `server redirected GET http://127.0.0.1:${port}/self-redirect-307 to itself; request sent once, response replaced`,
      ]);
    },
    TIMEOUT_MS,
  );

  it(
    'never silently passes an assert against the neutralized response — the page is genuinely empty',
    async () => {
      const session = await openSession();
      await runActions(session, [
        { kind: 'navigate', url: `http://127.0.0.1:${port}/self-redirect-307` },
      ]);

      await expect(
        runActions(session, [
          {
            kind: 'assert',
            check: { kind: 'text-visible', text: 'anything' },
          },
        ]),
      ).rejects.toThrow(
        'assertion failed: text not visible (missing or hidden): anything',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'records the same-URL redirect warning in trace.json and the run summary',
    async () => {
      const traceDir = await mkdtemp(
        join(tmpdir(), 'probewright-redirect-warning-'),
      );
      try {
        const result = await runBatch({
          actions: [
            {
              kind: 'navigate',
              url: `http://127.0.0.1:${port}/self-redirect-307`,
            },
          ],
          config,
          traceDir,
          launchBrowser,
        });

        const expectedWarning = `server redirected GET http://127.0.0.1:${port}/self-redirect-307 to itself; request sent once, response replaced`;

        expect(result.status).toBe('accepted');
        if (result.status === 'accepted') {
          expect(result.warnings).toEqual([expectedWarning]);
        }

        const traceText = await readFile(result.tracePath, 'utf8');
        expect(JSON.parse(traceText)).toEqual({
          batch: 'accepted',
          warnings: [expectedWarning],
        });
      } finally {
        await rm(traceDir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it(
    'records a real subresourceHosts GET (host + count) in session.subresourceHits',
    async () => {
      // A second server on the SAME port, bound to the IPv6 loopback
      // (::1) instead of 127.0.0.1 — 'localhost' resolves to ::1 here,
      // so it's a genuinely different host per the scope guard while
      // still reaching a real, reachable server (proves the real
      // classifyRequest + recordSubresourceHit wiring, not just the
      // pure function or a mock route handler).
      const assetServer = http.createServer((_req, res) => {
        res.writeHead(200, {
          'Content-Type': 'application/javascript; charset=utf-8',
        });
        res.end('// ok\n');
      });
      await new Promise<void>((resolve, reject) => {
        assetServer.once('error', reject);
        assetServer.listen(port, '::1', () => resolve());
      });

      try {
        const subresourceConfig = parseQaConfig({
          ...config,
          scope: { ...config.scope, subresourceHosts: ['localhost'] },
        });
        const session = await openScopedSession(subresourceConfig);
        sessions.push(session);

        await runActions(session, [
          { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
        ]);
        await session.page.addScriptTag({
          url: `http://localhost:${port}/asset.js`,
        });
        await session.page.addScriptTag({
          url: `http://localhost:${port}/asset.js`,
        });

        expect(Object.fromEntries(session.subresourceHits)).toEqual({
          localhost: 2,
        });
      } finally {
        await new Promise<void>((resolve) =>
          assetServer.close(() => resolve()),
        );
      }
    },
    TIMEOUT_MS,
  );

  it(
    'fails a malformed redirect Location header fast and clearly, instead of hanging',
    async () => {
      const traceDir = await mkdtemp(
        join(tmpdir(), 'probewright-malformed-redirect-'),
      );
      try {
        const startedAt = Date.now();
        let caught: unknown;
        try {
          await runBatch({
            actions: [
              {
                kind: 'navigate',
                url: `http://127.0.0.1:${port}/malformed-redirect`,
              },
            ],
            config,
            traceDir,
            launchBrowser,
          });
        } catch (error) {
          caught = error;
        }
        const elapsedMs = Date.now() - startedAt;

        // Playwright's own navigation timeout is 30s+; failing this well
        // under that proves the step errored out instead of hanging on it.
        expect(elapsedMs).toBeLessThan(10_000);

        expect(caught).toBeInstanceOf(OffScopeRequestError);
        const error = caught as OffScopeRequestError;
        const requestUrl = `http://127.0.0.1:${port}/malformed-redirect`;
        expect(error.url).toBe(requestUrl);
        expect(error.message).toBe(
          `malformed redirect Location header on ${requestUrl}: "http://"`,
        );

        const traceText = await readFile(join(traceDir, 'trace.json'), 'utf8');
        expect(JSON.parse(traceText)).toEqual({
          batch: 'refused',
          index: -1,
          reason: `malformed redirect Location header on ${requestUrl}: "http://"`,
        });
      } finally {
        await rm(traceDir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it(
    'launches Chromium, runs the live login flow, and closes it',
    async () => {
      await expect(launchBrowser(config, loginActions())).resolves.toEqual({
        warnings: [],
        subresourceHosts: [],
      });
    },
    TIMEOUT_MS,
  );

  describe('openScopedSession', () => {
    it(
      'runs actions one at a time on the same page, preserving state across calls',
      async () => {
        const session = await openScopedSession(config);
        try {
          for (const action of loginActions()) {
            await session.runAction(action);
          }
          expect(session.page.url()).toContain('/dashboard');
          const banner = await session.page
            .locator('#welcome-banner')
            .textContent();
          expect(banner).toContain(userEmail);
        } finally {
          await session.close();
        }
      },
      TIMEOUT_MS,
    );

    it(
      'rejects a later action immediately, without running it, once a browser-level violation has fired',
      async () => {
        const session = await openScopedSession(config);
        try {
          // A real browser-level violation (popup to an off-scope host),
          // not the explicit navigate-action check — that one throws
          // locally inside runOneAction without touching the session-wide
          // violation promise, so it wouldn't poison later actions.
          await session.runAction({
            kind: 'navigate',
            url: `http://127.0.0.1:${port}/nav-popup`,
          });
          await expect(
            session.runAction({
              kind: 'click',
              ref: '#popup-button',
              why: 'Open popup',
            }),
          ).rejects.toBeInstanceOf(OffScopeRequestError);

          const urlBeforeThirdAction = session.page.url();
          await expect(
            session.runAction({
              kind: 'navigate',
              url: `http://127.0.0.1:${port}/login`,
            }),
          ).rejects.toBeInstanceOf(OffScopeRequestError);
          // The third, otherwise-valid action never actually ran.
          expect(session.page.url()).toBe(urlBeforeThirdAction);
        } finally {
          await session.close();
        }
      },
      TIMEOUT_MS,
    );

    it(
      'rejects further actions after close() instead of hanging',
      async () => {
        const session = await openScopedSession(config);
        await session.close();
        await expect(
          session.runAction({
            kind: 'navigate',
            url: `http://127.0.0.1:${port}/login`,
          }),
        ).rejects.toThrow();
      },
      TIMEOUT_MS,
    );
  });
});

describe('classifyFrameNavigation', () => {
  const allowedHosts = ['127.0.0.1'];

  it('ignores an in-scope main-frame URL', () => {
    expect(
      classifyFrameNavigation('http://127.0.0.1/dashboard', true, allowedHosts),
    ).toEqual({ kind: 'ignore' });
  });

  it('ignores an in-scope child-frame URL', () => {
    expect(
      classifyFrameNavigation('http://127.0.0.1/widget', false, allowedHosts),
    ).toEqual({ kind: 'ignore' });
  });

  it('ignores a non-http(s) URL regardless of frame', () => {
    expect(classifyFrameNavigation('about:blank', true, allowedHosts)).toEqual({
      kind: 'ignore',
    });
    expect(classifyFrameNavigation('about:blank', false, allowedHosts)).toEqual(
      { kind: 'ignore' },
    );
  });

  it('ignores an unparseable URL regardless of frame', () => {
    expect(classifyFrameNavigation('::', true, allowedHosts)).toEqual({
      kind: 'ignore',
    });
    expect(classifyFrameNavigation('::', false, allowedHosts)).toEqual({
      kind: 'ignore',
    });
  });

  it('reports an off-scope main-frame URL as a violation', () => {
    expect(
      classifyFrameNavigation('https://evil.example/', true, allowedHosts),
    ).toEqual({ kind: 'violation', url: 'https://evil.example/' });
  });

  it('reports an off-scope child-frame (iframe) URL as a warning, not a violation', () => {
    expect(
      classifyFrameNavigation('https://evil.example/', false, allowedHosts),
    ).toEqual({ kind: 'warning', url: 'https://evil.example/' });
  });
});

describe('classifyRequest', () => {
  const allowedHosts = ['127.0.0.1'];
  const subresourceHosts = ['cdn.example.test'];
  const subresourceTypes = ['script', 'stylesheet', 'font', 'image', 'media'];

  it('allows any method/resourceType on an allowedHosts host', () => {
    for (const method of ['GET', 'POST', 'HEAD']) {
      for (const resourceType of [
        'document',
        'fetch',
        'xhr',
        'websocket',
        'script',
      ]) {
        expect(
          classifyRequest(
            'http://127.0.0.1/page',
            method,
            resourceType,
            allowedHosts,
            subresourceHosts,
          ),
        ).toBe('allowed');
      }
    }
  });

  it.each(subresourceTypes)(
    'allows GET %s on a subresourceHosts-only host',
    (resourceType) => {
      expect(
        classifyRequest(
          'https://cdn.example.test/asset',
          'GET',
          resourceType,
          allowedHosts,
          subresourceHosts,
        ),
      ).toBe('allowed-subresource');
    },
  );

  it.each(subresourceTypes)(
    'still violates for POST %s on a subresourceHosts-only host',
    (resourceType) => {
      expect(
        classifyRequest(
          'https://cdn.example.test/asset',
          'POST',
          resourceType,
          allowedHosts,
          subresourceHosts,
        ),
      ).toBe('violation');
    },
  );

  it.each(['document', 'fetch', 'xhr', 'websocket', 'other'])(
    'violates for GET %s on a subresourceHosts-only host',
    (resourceType) => {
      expect(
        classifyRequest(
          'https://cdn.example.test/asset',
          'GET',
          resourceType,
          allowedHosts,
          subresourceHosts,
        ),
      ).toBe('violation');
    },
  );

  it('violates for a host in neither allowedHosts nor subresourceHosts', () => {
    expect(
      classifyRequest(
        'https://evil.example/asset.js',
        'GET',
        'script',
        allowedHosts,
        subresourceHosts,
      ),
    ).toBe('violation');
  });

  it('violates for a non-http(s) URL', () => {
    expect(
      classifyRequest(
        'data:text/html,ok',
        'GET',
        'script',
        allowedHosts,
        subresourceHosts,
      ),
    ).toBe('violation');
  });
});
