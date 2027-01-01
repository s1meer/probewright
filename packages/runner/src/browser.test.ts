import { Buffer } from 'node:buffer';
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as process from 'node:process';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { parseQaConfig, type Action, type QaConfig } from '@probewright/core';
import { createServer } from '@probewright/demo-app';
import {
  launchBrowser,
  openScopedSession,
  runActionsOnPage,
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
  let browser: Browser;
  let config: QaConfig;
  const pages: Page[] = [];
  let loginSetCookieResponses = 0;
  let loginPageResponses = 0;

  function createTestServer(): http.Server {
    const demoServer = createServer();
    const demoHandler = demoServer.listeners('request')[0];
    if (demoHandler === undefined) {
      throw new Error('demo server request handler missing');
    }
    return http.createServer((req, res) => {
      const { pathname } = new URL(req.url ?? '/', 'http://127.0.0.1');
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

  async function openPage(): Promise<Page> {
    const page = await browser.newPage();
    pages.push(page);
    return page;
  }

  function loginActions(): Action[] {
    return [
      { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
      { kind: 'fill', ref: '#email', value: userEmail },
      { kind: 'fill', ref: '#password', value: testPassword },
      { kind: 'click', ref: '#login-button', why: 'Log in' },
    ];
  }

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  }, TIMEOUT_MS);

  beforeEach(async () => {
    vi.stubEnv('DEMO_LOGIN_PASSWORD', testPassword);
    loginSetCookieResponses = 0;
    loginPageResponses = 0;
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
    while (pages.length > 0) {
      const page = pages.pop();
      if (page !== undefined) {
        await page.close();
      }
    }
    await close(server);
    vi.unstubAllEnvs();
  }, TIMEOUT_MS);

  afterAll(async () => {
    await browser.close();
  }, TIMEOUT_MS);

  it(
    'navigates to /login against the live server',
    async () => {
      const page = await openPage();

      await runActionsOnPage(
        page,
        [{ kind: 'navigate', url: `http://127.0.0.1:${port}/login` }],
        config,
      );

      expect(new URL(page.url()).pathname).toBe('/login');
      await page.locator('#login-button').waitFor({ state: 'visible' });
    },
    TIMEOUT_MS,
  );

  it(
    'refuses an off-scope navigate without calling page.goto',
    async () => {
      const page = await openPage();

      await expect(
        runActionsOnPage(
          page,
          [{ kind: 'navigate', url: 'https://evil.example' }],
          config,
        ),
      ).rejects.toThrow(/off-scope navigate/);
      expect(page.url()).toBe('about:blank');
    },
    TIMEOUT_MS,
  );

  it(
    'allows an in-scope navigate as the companion to the off-scope check',
    async () => {
      const page = await openPage();

      await runActionsOnPage(
        page,
        [{ kind: 'navigate', url: `http://127.0.0.1:${port}/login` }],
        config,
      );

      expect(page.url()).toBe(`http://127.0.0.1:${port}/login`);
    },
    TIMEOUT_MS,
  );

  it(
    'logs in with click and fill and lands on /dashboard',
    async () => {
      const page = await openPage();

      await runActionsOnPage(page, loginActions(), config);
      await page.waitForURL('**/dashboard');

      expect(new URL(page.url()).pathname).toBe('/dashboard');
      expect(await page.textContent('#welcome-banner')).toContain(userEmail);
    },
    TIMEOUT_MS,
  );

  it(
    'logs in with press Enter instead of clicking the submit button',
    async () => {
      const page = await openPage();

      await runActionsOnPage(
        page,
        [
          { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
          { kind: 'fill', ref: '#email', value: userEmail },
          { kind: 'fill', ref: '#password', value: testPassword },
          { kind: 'press', key: 'Enter' },
        ],
        config,
      );
      await page.waitForURL('**/dashboard');

      expect(new URL(page.url()).pathname).toBe('/dashboard');
      expect(await page.textContent('#welcome-banner')).toContain(userEmail);
    },
    TIMEOUT_MS,
  );

  it(
    'selects an option on a page with no host navigation',
    async () => {
      const page = await openPage();
      await page.setContent(
        '<select id="fruit"><option value="apple">Apple</option><option value="banana">Banana</option></select>',
      );

      await runActionsOnPage(
        page,
        [{ kind: 'select', ref: '#fruit', option: 'banana' }],
        config,
      );

      expect(await page.inputValue('#fruit')).toBe('banana');
      expect(page.url()).toBe('about:blank');
    },
    TIMEOUT_MS,
  );

  it(
    'waits for text on the quote error flow',
    async () => {
      const page = await openPage();

      await runActionsOnPage(
        page,
        [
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
        ],
        config,
      );

      expect(await page.textContent('#quote-error')).toBe(
        'Enter a valid amount.',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'rejects wait for text when text is missing',
    async () => {
      const page = await openPage();

      await expect(
        runActionsOnPage(page, [{ kind: 'wait', for: 'text' }], config),
      ).rejects.toThrow(/wait for text requires text/);
    },
    TIMEOUT_MS,
  );

  it(
    'waits for network idle after navigating to /login',
    async () => {
      const page = await openPage();

      await runActionsOnPage(
        page,
        [
          { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
          { kind: 'wait', for: 'network-idle', timeoutMs: 5000 },
        ],
        config,
      );

      expect(new URL(page.url()).pathname).toBe('/login');
    },
    TIMEOUT_MS,
  );

  it(
    'passes a text-visible assertion when the text is visible',
    async () => {
      const page = await openPage();
      await page.setContent('<p>Order confirmed</p>');

      await expect(
        runActionsOnPage(
          page,
          [
            {
              kind: 'assert',
              check: { kind: 'text-visible', text: 'Order confirmed' },
            },
          ],
          config,
        ),
      ).resolves.toBeUndefined();
    },
    TIMEOUT_MS,
  );

  it(
    'fails a text-visible assertion when the text is hidden or missing',
    async () => {
      const page = await openPage();
      await page.setContent('<p style="display:none">Hidden text</p>');

      await expect(
        runActionsOnPage(
          page,
          [
            {
              kind: 'assert',
              check: { kind: 'text-visible', text: 'Hidden text' },
            },
          ],
          config,
        ),
      ).rejects.toThrow(
        'assertion failed: text not visible (missing or hidden): Hidden text',
      );
    },
    TIMEOUT_MS,
  );

  it(
    'passes a url-matches assertion against the full page URL',
    async () => {
      const page = await openPage();

      await runActionsOnPage(
        page,
        [
          { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
          {
            kind: 'assert',
            check: { kind: 'url-matches', pattern: '/login$' },
          },
        ],
        config,
      );

      expect(new URL(page.url()).pathname).toBe('/login');
    },
    TIMEOUT_MS,
  );

  it(
    'fails a url-matches assertion with the URL and pattern',
    async () => {
      const page = await openPage();
      const loginUrl = `http://127.0.0.1:${port}/login`;
      await page.goto(loginUrl);

      await expect(
        runActionsOnPage(
          page,
          [
            {
              kind: 'assert',
              check: { kind: 'url-matches', pattern: 'dashboard$' },
            },
          ],
          config,
        ),
      ).rejects.toThrow(
        `assertion failed: url ${loginUrl} does not match /dashboard$/`,
      );
    },
    TIMEOUT_MS,
  );

  it(
    'fails a url-matches assertion on an invalid regex pattern',
    async () => {
      const page = await openPage();
      const loginUrl = `http://127.0.0.1:${port}/login`;
      await page.goto(loginUrl);

      await expect(
        runActionsOnPage(
          page,
          [
            {
              kind: 'assert',
              check: { kind: 'url-matches', pattern: '[' },
            },
          ],
          config,
        ),
      ).rejects.toThrow(`assertion failed: url ${loginUrl} does not match /[/`);
    },
    TIMEOUT_MS,
  );

  it(
    'passes a value-equals assertion after extract',
    async () => {
      const page = await openPage();
      await page.setContent('<p id="greeting">Hello, alice@example.com</p>');

      await expect(
        runActionsOnPage(
          page,
          [
            { kind: 'extract', ref: '#greeting', as: 'greeting' },
            {
              kind: 'assert',
              check: {
                kind: 'value-equals',
                variable: 'greeting',
                expected: 'Hello, alice@example.com',
              },
            },
          ],
          config,
        ),
      ).resolves.toBeUndefined();
    },
    TIMEOUT_MS,
  );

  it(
    'fails a value-equals assertion with variable, expected, and actual',
    async () => {
      const page = await openPage();
      await page.setContent('<p id="greeting">Hello, alice@example.com</p>');

      await expect(
        runActionsOnPage(
          page,
          [
            { kind: 'extract', ref: '#greeting', as: 'greeting' },
            {
              kind: 'assert',
              check: {
                kind: 'value-equals',
                variable: 'greeting',
                expected: 'Goodbye',
              },
            },
          ],
          config,
        ),
      ).rejects.toThrow(
        `assertion failed: greeting expected <redacted> but got <redacted, ${'Hello, alice@example.com'.length} chars>`,
      );
    },
    TIMEOUT_MS,
  );

  it(
    'fails a value-equals assertion when the variable was never extracted',
    async () => {
      const page = await openPage();

      await expect(
        runActionsOnPage(
          page,
          [
            {
              kind: 'assert',
              check: {
                kind: 'value-equals',
                variable: 'missing',
                expected: 'anything',
              },
            },
          ],
          config,
        ),
      ).rejects.toThrow('assertion failed: missing was never extracted');
    },
    TIMEOUT_MS,
  );

  it(
    'throws for a rule assertion without interpolating its argument values',
    async () => {
      const page = await openPage();
      const secretArg = crypto.randomUUID();
      let caught: unknown;

      try {
        await runActionsOnPage(
          page,
          [
            {
              kind: 'assert',
              check: {
                kind: 'rule',
                rule: 'credentials-not-logged',
                args: { password: secretArg },
              },
            },
          ],
          config,
        );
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
      const page = await openPage();
      await page.setContent('<div id="empty"></div>');

      await expect(
        runActionsOnPage(
          page,
          [
            { kind: 'extract', ref: '#empty', as: 'empty' },
            {
              kind: 'assert',
              check: {
                kind: 'value-equals',
                variable: 'empty',
                expected: '',
              },
            },
          ],
          config,
        ),
      ).resolves.toBeUndefined();
    },
    TIMEOUT_MS,
  );

  it(
    'extracts an empty string when textContent returns null',
    async () => {
      const fakePage = {
        locator: () => ({
          first: () => ({
            textContent: async () => null,
          }),
        }),
      } as unknown as Page;

      await expect(
        runActionsOnPage(
          fakePage,
          [
            { kind: 'extract', ref: '#missing', as: 'value' },
            {
              kind: 'assert',
              check: {
                kind: 'value-equals',
                variable: 'value',
                expected: '',
              },
            },
          ],
          config,
        ),
      ).resolves.toBeUndefined();
    },
    TIMEOUT_MS,
  );

  it(
    'throws a clear error for an unknown action kind',
    async () => {
      const page = await openPage();

      await expect(
        runActionsOnPage(
          page,
          [{ kind: 'bogus' } as unknown as Action],
          config,
        ),
      ).rejects.toThrow('unknown action kind: bogus');
    },
    TIMEOUT_MS,
  );

  it(
    'throws a clear error for an unknown assertion kind',
    async () => {
      const page = await openPage();

      await expect(
        runActionsOnPage(
          page,
          [
            {
              kind: 'assert',
              check: { kind: 'bogus' },
            } as unknown as Action,
          ],
          config,
        ),
      ).rejects.toThrow('unknown assertion kind: bogus');
    },
    TIMEOUT_MS,
  );

  it(
    'treats done as a no-op and continues with later actions',
    async () => {
      const page = await openPage();
      await page.setContent('<p id="after-done">still ran</p>');

      await expect(
        runActionsOnPage(
          page,
          [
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
          ],
          config,
        ),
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
    'launches Chromium, runs the live login flow, and closes it',
    async () => {
      await expect(
        launchBrowser(config, loginActions()),
      ).resolves.toBeUndefined();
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
