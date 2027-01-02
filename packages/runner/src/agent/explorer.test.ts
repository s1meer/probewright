import * as http from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseQaConfig, type QaConfig } from '@probewright/core';
import { createServer } from '@probewright/demo-app';
import type { ModelElement } from '../model/types.js';
import { createRunBoard } from './board.js';
import {
  classifyElements,
  exploreSurface,
  resolveLinkUrl,
} from './explorer.js';

const TIMEOUT_MS = 30_000;

function minimalConfig(): QaConfig {
  return parseQaConfig({
    baseUrl: 'http://127.0.0.1:1/login',
    scope: { allowedHosts: ['127.0.0.1'], authorizedBy: 'tester' },
    budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
    models: {
      planner: { provider: 'fake', model: 'fake' },
      writer: { provider: 'fake', model: 'fake' },
      judge: { provider: 'fake', model: 'fake' },
    },
  });
}

describe('resolveLinkUrl', () => {
  it('resolves a relative href against the page base URL', () => {
    expect(resolveLinkUrl('/about', 'http://127.0.0.1:1/login')).toBe(
      'http://127.0.0.1:1/about',
    );
  });

  it('returns undefined for a genuinely malformed href', () => {
    expect(
      resolveLinkUrl('http://[invalid', 'http://127.0.0.1:1/login'),
    ).toBeUndefined();
  });
});

describe('classifyElements', () => {
  it('skips an anchor whose href is genuinely malformed', () => {
    const element: ModelElement = {
      ref: '[data-pw-ref="e0"]',
      tag: 'a',
      href: 'http://[invalid',
      text: 'Broken',
    };

    const { links, formFields } = classifyElements([element], minimalConfig());

    expect(links).toEqual([]);
    expect(formFields).toEqual([]);
  });
});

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

function configFor(path: string, port: number): QaConfig {
  return parseQaConfig({
    baseUrl: `http://127.0.0.1:${port}${path}`,
    scope: { allowedHosts: ['127.0.0.1'], authorizedBy: 'tester' },
    budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
    models: {
      planner: { provider: 'fake', model: 'fake' },
      writer: { provider: 'fake', model: 'fake' },
      judge: { provider: 'fake', model: 'fake' },
    },
  });
}

describe('exploreSurface (against @probewright/demo-app)', () => {
  let server: http.Server;
  let port: number;

  beforeEach(async () => {
    server = createServer();
    port = await listen(server);
  }, TIMEOUT_MS);

  afterEach(async () => {
    await close(server);
  }, TIMEOUT_MS);

  it(
    'maps the login page: two form fields, no links, one endpoint',
    async () => {
      const config = configFor('/login', port);
      const board = createRunBoard();

      const map = await exploreSurface(config, board);

      expect(map.pageTitle).toBe('Log in');
      expect(map.links).toEqual([]);
      expect(map.formFields).toHaveLength(2);
      expect(map.formFields.map((f) => f.type).sort()).toEqual([
        'email',
        'password',
      ]);
      expect(map.endpoints).toEqual([
        { method: 'GET', url: config.baseUrl, resourceType: 'document' },
      ]);

      expect(board.visitedUrls.has(config.baseUrl)).toBe(true);
      expect(
        board.exchanges.filter((e) => e.kind === 'form-field'),
      ).toHaveLength(2);
      expect(board.exchanges.filter((e) => e.kind === 'endpoint')).toHaveLength(
        1,
      );
      expect(board.exchanges.some((e) => e.kind === 'link')).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    'flags an off-scope link without recording it as an exchange',
    async () => {
      const config = configFor('/nav-link', port);
      const board = createRunBoard();

      const map = await exploreSurface(config, board);

      expect(map.links).toEqual([
        {
          url: 'https://evil.example/',
          text: 'Off-scope link',
          inScope: false,
        },
      ]);
      expect(map.formFields).toEqual([]);
      expect(board.exchanges.some((e) => e.kind === 'link')).toBe(false);
    },
    TIMEOUT_MS,
  );

  it(
    'collects in-scope same-page links and records each as an exchange',
    async () => {
      const config = configFor('/nav-anchors', port);
      const board = createRunBoard();

      const map = await exploreSurface(config, board);

      expect(map.links).toHaveLength(3);
      expect(map.links.every((l) => l.inScope)).toBe(true);
      expect(map.links.map((l) => l.text)).toEqual([
        'Projects',
        'Broken link',
        'New tab link',
      ]);

      const linkExchanges = board.exchanges.filter((e) => e.kind === 'link');
      expect(linkExchanges).toHaveLength(3);
      expect(linkExchanges.every((e) => e.role === 'explorer')).toBe(true);
    },
    TIMEOUT_MS,
  );

  it(
    'tryVisit on a shared board only claims the page once across two explorations',
    async () => {
      const config = configFor('/login', port);
      const board = createRunBoard();

      await exploreSurface(config, board);
      await exploreSurface(config, board);

      expect(board.visitedUrls.size).toBe(1);
      // Each exploration still re-navigates and re-records its own
      // endpoint/form-field exchanges (they're per-visit observations,
      // not a one-time claim like visitedUrls) — but recordExchange's
      // own dedupe still collapses the two explorations' identical
      // observations into one entry each.
      expect(
        board.exchanges.filter((e) => e.kind === 'form-field'),
      ).toHaveLength(2);
    },
    TIMEOUT_MS,
  );

  it(
    'maps a 404 page cleanly: no links, no form fields',
    async () => {
      const config = configFor('/this-path-does-not-exist', port);
      const board = createRunBoard();

      const map = await exploreSurface(config, board);

      expect(map.links).toEqual([]);
      expect(map.formFields).toEqual([]);
    },
    TIMEOUT_MS,
  );
});
