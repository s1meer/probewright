import * as crypto from 'node:crypto';
import * as http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseQaConfig, type Action, type QaConfig } from '@probewright/core';
import { createServer, setTestOnlyFeeBug } from '@probewright/demo-app';
import { createRunBoard } from './board.js';
import { runLogicWorker } from './logic.js';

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

function submitQuoteActions(port: number, amount: string): Action[] {
  const base = `http://127.0.0.1:${port}`;
  return [
    { kind: 'navigate', url: `${base}/login` },
    { kind: 'fill', ref: '#email', value: userEmail },
    { kind: 'fill', ref: '#password', value: testPassword },
    { kind: 'click', ref: '#login-button', why: 'Log in' },
    { kind: 'navigate', url: `${base}/quote` },
    { kind: 'fill', ref: '#amount', value: amount },
    { kind: 'click', ref: '#calculate-button', why: 'Calculate the fee' },
  ];
}

describe('runLogicWorker (against @probewright/demo-app)', () => {
  let server: http.Server;
  let port: number;

  beforeEach(async () => {
    server = createServer();
    port = await listen(server);
    vi.stubEnv('DEMO_LOGIN_PASSWORD', testPassword);
  }, TIMEOUT_MS);

  afterEach(async () => {
    await close(server);
    vi.unstubAllEnvs();
    setTestOnlyFeeBug(false);
  }, TIMEOUT_MS);

  it(
    'runs fee-matches against the real quote page: PASS when the fee is correct',
    async () => {
      const config = configFor(port);
      const board = createRunBoard();

      const result = await runLogicWorker(
        {
          setupActions: submitQuoteActions(port, '100'),
          rules: [
            { name: 'fee-matches', args: { expected: '$2.50' }, line: 0 },
          ],
        },
        { qaConfig: config, board, readOnly: false },
      );

      expect(result).toEqual({ status: 'PASS', checksRun: 1 });
      expect(board.checks).toHaveLength(1);
      expect(board.checks[0]).toMatchObject({ kind: 'rule', status: 'PASS' });
    },
    TIMEOUT_MS,
  );

  it(
    'seeded failing case: calculateFee off by $1 (test-only flag) — FAIL, recorded on the board',
    async () => {
      setTestOnlyFeeBug(true);
      const config = configFor(port);
      const board = createRunBoard();

      const result = await runLogicWorker(
        {
          setupActions: submitQuoteActions(port, '100'),
          rules: [
            { name: 'fee-matches', args: { expected: '$2.50' }, line: 0 },
          ],
        },
        { qaConfig: config, board, readOnly: false },
      );

      expect(result.status).toBe('FAIL');
      expect(board.checks).toHaveLength(1);
      expect(board.checks[0]).toMatchObject({
        kind: 'rule',
        status: 'FAIL',
        expected: '$2.50',
        actual: '$3.50',
      });
    },
    TIMEOUT_MS,
  );

  it(
    "redacts a rule checker's own FAIL output against any passed secretNames — defense in depth, even though fee-matches itself never touches one",
    async () => {
      // A contrived secret value that happens to collide with the real
      // fee text below — proves redactCheck actually runs on a rule's
      // expected/actual, not just on Expect: outcomes.
      vi.stubEnv('A_SECRET', '$3.50');
      setTestOnlyFeeBug(true);
      const config = configFor(port);
      const board = createRunBoard();

      const result = await runLogicWorker(
        {
          setupActions: submitQuoteActions(port, '100'),
          rules: [
            { name: 'fee-matches', args: { expected: '$2.50' }, line: 0 },
          ],
          secretNames: ['A_SECRET'],
        },
        { qaConfig: config, board, readOnly: false },
      );

      expect(result.status).toBe('FAIL');
      expect(board.checks[0]).toMatchObject({
        status: 'FAIL',
        actual: '<redacted>',
      });
      expect(JSON.stringify(board.checks)).not.toContain('$3.50');
    },
    TIMEOUT_MS,
  );

  it(
    'an unregistered rule name stays UNVERIFIED, never guessed as PASS or FAIL',
    async () => {
      const config = configFor(port);
      const board = createRunBoard();

      const result = await runLogicWorker(
        {
          setupActions: submitQuoteActions(port, '100'),
          rules: [{ name: 'no-such-rule', args: {}, line: 0 }],
          // Exercises redactCheck with secretNames set against a check
          // that has neither expected nor actual (an UNVERIFIED with
          // just a reason) — both redaction branches must no-op, not
          // throw on the missing fields.
          secretNames: ['UNRELATED_SECRET'],
        },
        { qaConfig: config, board, readOnly: false },
      );

      expect(result.status).toBe('UNVERIFIED');
      expect(board.checks[0]).not.toHaveProperty('expected');
      expect(board.checks[0]).not.toHaveProperty('actual');
    },
    TIMEOUT_MS,
  );

  it('refuses an off-allowlist setup action without ever opening a session', async () => {
    const config = configFor(port);
    const board = createRunBoard();

    await expect(
      runLogicWorker(
        {
          setupActions: [{ kind: 'navigate', url: 'https://evil.example/' }],
          rules: [],
        },
        { qaConfig: config, board, readOnly: false },
      ),
    ).rejects.toThrow(/off-scope navigate/);
  });

  it('refuses to run under a read-only context — never opens a session at all', async () => {
    const config = configFor(port);
    const board = createRunBoard();

    await expect(
      runLogicWorker(
        { setupActions: submitQuoteActions(port, '100'), rules: [] },
        { qaConfig: config, board, readOnly: true },
      ),
    ).rejects.toThrow(/read-only/);
    expect(board.checks).toHaveLength(0);
  });

  it('refuses a setup script longer than maxStepsPerRun, atomically, before opening a session', async () => {
    const config = configFor(port); // maxStepsPerRun: 40
    const board = createRunBoard();
    const tooMany = Array.from({ length: 41 }, () => ({
      kind: 'navigate' as const,
      url: `http://127.0.0.1:${port}/login`,
    }));

    await expect(
      runLogicWorker(
        { setupActions: tooMany, rules: [] },
        { qaConfig: config, board, readOnly: false },
      ),
    ).rejects.toThrow(/exceeding maxStepsPerRun/);
    expect(board.checks).toHaveLength(0);
  });
});
