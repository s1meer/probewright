import * as crypto from 'node:crypto';
import * as http from 'node:http';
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
import { launchBrowser, runActionsOnPage } from './browser.js';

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
    server = createServer();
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
    'throws for assert until Week 3 Round 4',
    async () => {
      const page = await openPage();

      await expect(
        runActionsOnPage(
          page,
          [{ kind: 'assert', check: { kind: 'text-visible', text: 'x' } }],
          config,
        ),
      ).rejects.toThrow('assert not implemented until Week 3 Round 4');
    },
    TIMEOUT_MS,
  );

  it(
    'throws for extract until Week 3 Round 4',
    async () => {
      const page = await openPage();

      await expect(
        runActionsOnPage(
          page,
          [{ kind: 'extract', ref: '#x', as: 'x' }],
          config,
        ),
      ).rejects.toThrow('extract not implemented until Week 3 Round 4');
    },
    TIMEOUT_MS,
  );

  it(
    'throws for done until Week 3 Round 4',
    async () => {
      const page = await openPage();

      await expect(
        runActionsOnPage(
          page,
          [{ kind: 'done', verdict: 'pass', reason: 'ok' }],
          config,
        ),
      ).rejects.toThrow('done not implemented until Week 3 Round 4');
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
});
