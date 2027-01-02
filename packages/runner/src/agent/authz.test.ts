import * as crypto from 'node:crypto';
import * as http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseQaConfig, type Action, type QaConfig } from '@probewright/core';
import { createServer } from '@probewright/demo-app';
import { createRunBoard } from './board.js';
import { runAuthzWorker } from './authz.js';

const TIMEOUT_MS = 30_000;
const passwordA = crypto.randomUUID();
const passwordB = crypto.randomUUID();
const userA = 'alice@example.com';
const userB = 'mallory@example.com';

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

function configFor(port: number): QaConfig {
  return parseQaConfig({
    baseUrl: `http://127.0.0.1:${port}/login`,
    scope: { allowedHosts: ['127.0.0.1'], authorizedBy: 'tester' },
    budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
    models: {
      planner: { provider: 'fake', model: 'fake' },
      writer: { provider: 'fake', model: 'fake' },
      judge: { provider: 'fake', model: 'fake' },
    },
  });
}

function loginActions(port: number, email: string, password: string): Action[] {
  const base = `http://127.0.0.1:${port}`;
  return [
    { kind: 'navigate', url: `${base}/login` },
    { kind: 'fill', ref: '#email', value: email },
    { kind: 'fill', ref: '#password', value: password },
    { kind: 'click', ref: '#login-button', why: 'Log in' },
  ];
}

// Logs in as userA, submits and confirms a quote — creating exactly one
// private resource ("Quote confirmed (Q-NNNN)."), via demo-app's real
// login -> quote -> review -> confirm flow, never a test-only shortcut.
function confirmQuoteAsAActions(port: number): Action[] {
  return [
    ...loginActions(port, userA, passwordA),
    { kind: 'navigate', url: `http://127.0.0.1:${port}/quote` },
    { kind: 'fill', ref: '#amount', value: '100' },
    { kind: 'click', ref: '#calculate-button', why: 'Calculate the fee' },
    { kind: 'click', ref: '#review-link', why: 'Continue to review' },
    { kind: 'click', ref: '#confirm-button', why: 'Confirm the quote' },
  ];
}

function extractQuoteId(rawText: string): string | undefined {
  return /\((Q-\d+)\)/.exec(rawText)?.[1];
}

describe('runAuthzWorker (against @probewright/demo-app)', () => {
  let server: http.Server;
  let port: number;

  beforeEach(async () => {
    server = createServer();
    port = await listen(server);
    vi.stubEnv('DEMO_LOGIN_PASSWORD', passwordA);
    vi.stubEnv('DEMO_LOGIN_PASSWORD_B', passwordB);
  }, TIMEOUT_MS);

  afterEach(async () => {
    await close(server);
    vi.unstubAllEnvs();
  }, TIMEOUT_MS);

  it(
    'seeded failing case: /history has no per-user filtering at all — user B sees the quote user A just confirmed (IDOR)',
    async () => {
      const config = configFor(port);
      const board = createRunBoard();

      const result = await runAuthzWorker(
        {
          createResourceActions: confirmQuoteAsAActions(port),
          markerSelector: '#confirmation-message',
          extractMarker: extractQuoteId,
          replayActions: [
            ...loginActions(port, userB, passwordB),
            { kind: 'navigate', url: `http://127.0.0.1:${port}/history` },
          ],
        },
        { qaConfig: config, board, readOnly: false },
      );

      expect(result.status).toBe('FAIL');
      expect(result.marker).toMatch(/^Q-\d+$/);
      expect(board.checks).toHaveLength(1);
      expect(board.checks[0]).toMatchObject({
        kind: 'rule',
        status: 'FAIL',
        actual: `found: ${result.marker}`,
      });
    },
    TIMEOUT_MS,
  );

  it(
    "PASSes when user B's replay genuinely never shows user A's marker",
    async () => {
      const config = configFor(port);
      const board = createRunBoard();

      const result = await runAuthzWorker(
        {
          createResourceActions: confirmQuoteAsAActions(port),
          markerSelector: '#confirmation-message',
          extractMarker: extractQuoteId,
          replayActions: [
            ...loginActions(port, userB, passwordB),
            { kind: 'navigate', url: `http://127.0.0.1:${port}/dashboard` },
          ],
        },
        { qaConfig: config, board, readOnly: false },
      );

      expect(result.status).toBe('PASS');
      expect(board.checks[0]).toMatchObject({ status: 'PASS' });
    },
    TIMEOUT_MS,
  );

  it(
    'UNVERIFIED when the marker could never be captured from user A at all — never guessed as PASS',
    async () => {
      const config = configFor(port);
      const board = createRunBoard();

      const result = await runAuthzWorker(
        {
          // Login only, no quote ever confirmed — #confirmation-message
          // never appears, so extractMarker has nothing to pull from.
          createResourceActions: loginActions(port, userA, passwordA),
          markerSelector: '#confirmation-message',
          extractMarker: extractQuoteId,
          replayActions: loginActions(port, userB, passwordB),
        },
        { qaConfig: config, board, readOnly: false },
      );

      expect(result.status).toBe('UNVERIFIED');
      expect(result.marker).toBeUndefined();
      expect(board.checks).toHaveLength(1);
      expect(board.checks[0]).toMatchObject({ status: 'UNVERIFIED' });
    },
    TIMEOUT_MS,
  );

  it('refuses an off-allowlist replay action without ever opening a session', async () => {
    const config = configFor(port);
    const board = createRunBoard();

    await expect(
      runAuthzWorker(
        {
          createResourceActions: loginActions(port, userA, passwordA),
          markerSelector: '#confirmation-message',
          extractMarker: extractQuoteId,
          replayActions: [{ kind: 'navigate', url: 'https://evil.example/' }],
        },
        { qaConfig: config, board, readOnly: false },
      ),
    ).rejects.toThrow(/off-scope navigate/);
  });

  it('refuses to run under a read-only context — never opens a session at all', async () => {
    const config = configFor(port);
    const board = createRunBoard();

    await expect(
      runAuthzWorker(
        {
          createResourceActions: loginActions(port, userA, passwordA),
          markerSelector: '#confirmation-message',
          extractMarker: extractQuoteId,
          replayActions: loginActions(port, userB, passwordB),
        },
        { qaConfig: config, board, readOnly: true },
      ),
    ).rejects.toThrow(/read-only/);
    expect(board.checks).toHaveLength(0);
  });

  it('refuses a replayActions script longer than maxStepsPerRun, atomically, before opening any session', async () => {
    const config = configFor(port); // maxStepsPerRun: 40
    const board = createRunBoard();
    const tooMany = Array.from({ length: 41 }, () => ({
      kind: 'navigate' as const,
      url: `http://127.0.0.1:${port}/login`,
    }));

    await expect(
      runAuthzWorker(
        {
          createResourceActions: loginActions(port, userA, passwordA),
          markerSelector: '#confirmation-message',
          extractMarker: extractQuoteId,
          replayActions: tooMany,
        },
        { qaConfig: config, board, readOnly: false },
      ),
    ).rejects.toThrow(/exceeding maxStepsPerRun/);
    expect(board.checks).toHaveLength(0);
  });

  it(
    "UNVERIFIED (never PASS) when user B's replay never actually authenticates — a wrong password bounces B back to /login, not /history",
    async () => {
      const config = configFor(port);
      const board = createRunBoard();

      const result = await runAuthzWorker(
        {
          createResourceActions: confirmQuoteAsAActions(port),
          markerSelector: '#confirmation-message',
          extractMarker: extractQuoteId,
          replayActions: [
            ...loginActions(port, userB, `${passwordB}-wrong`),
            { kind: 'navigate', url: `http://127.0.0.1:${port}/history` },
          ],
        },
        { qaConfig: config, board, readOnly: false },
      );

      expect(result.status).toBe('UNVERIFIED');
      expect(board.checks).toHaveLength(1);
      expect(board.checks[0]).toMatchObject({
        status: 'UNVERIFIED',
        reason: expect.stringContaining('never reached'),
      });
    },
    TIMEOUT_MS,
  );

  it('refuses a replayActions list with no navigate at all — there would be nothing to positive-control against', async () => {
    const config = configFor(port);
    const board = createRunBoard();

    await expect(
      runAuthzWorker(
        {
          createResourceActions: loginActions(port, userA, passwordA),
          markerSelector: '#confirmation-message',
          extractMarker: extractQuoteId,
          replayActions: [{ kind: 'wait', for: 'network-idle' }],
        },
        { qaConfig: config, board, readOnly: false },
      ),
    ).rejects.toThrow(/must contain at least one navigate/);
    expect(board.checks).toHaveLength(0);
  });

  it(
    'a marker that extracts to whitespace only is treated as uncaptured — UNVERIFIED, never a meaningless FAIL',
    async () => {
      const config = configFor(port);
      const board = createRunBoard();

      const result = await runAuthzWorker(
        {
          createResourceActions: confirmQuoteAsAActions(port),
          markerSelector: '#confirmation-message',
          extractMarker: () => '   ',
          replayActions: [
            ...loginActions(port, userB, passwordB),
            { kind: 'navigate', url: `http://127.0.0.1:${port}/history` },
          ],
        },
        { qaConfig: config, board, readOnly: false },
      );

      expect(result.status).toBe('UNVERIFIED');
      expect(result.marker).toBeUndefined();
    },
    TIMEOUT_MS,
  );
});
