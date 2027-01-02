import * as crypto from 'node:crypto';
import * as http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseQaConfig, parseQaFile, type QaConfig } from '@probewright/core';
import { createServer } from '@probewright/demo-app';
import { createFakeAdapter } from '../model/fakeAdapter.js';
import { KNOWN_RULE_NAMES } from '../assertions.js';
import { createRunBoard } from './board.js';
import { runWorkerPool } from './coordinator.js';
import type { AutonomousConfig } from './types.js';
import { runFlowWorker, type FlowWorkerResult } from './flow.js';

const TIMEOUT_MS = 30_000;
const testPassword = crypto.randomUUID();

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

const LOGIN_FLOW_QA_MD = `---
vars:
  username: alice@example.com
secrets: [LOGIN_PASSWORD]
---
## Login flow

1. Navigate to /login
2. Fill the email field with {{username}}
3. Fill the password field with the login password
4. Click the login button
Expect: the welcome banner shows "Welcome, alice@example.com"
`;

describe('runFlowWorker (against @probewright/demo-app)', () => {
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
  }, TIMEOUT_MS);

  it(
    'drives login -> dashboard through driveQaTest and writes the Expect check to the board: PASS',
    async () => {
      vi.stubEnv('LOGIN_PASSWORD', testPassword);
      const config = configFor(port);
      const qaFile = parseQaFile(LOGIN_FLOW_QA_MD, {
        knownRuleNames: KNOWN_RULE_NAMES,
      });
      const board = createRunBoard();
      const autonomousConfig: AutonomousConfig = {
        qaConfig: config,
        model: createFakeAdapter(),
        readOnly: false,
      };

      const [result] = await runWorkerPool<FlowWorkerResult>(
        [(ctx) => runFlowWorker(qaFile.tests[0]!, qaFile.frontMatter, ctx)],
        autonomousConfig,
        board,
      );

      expect(result).toMatchObject({ ok: true });
      const value = (result as { ok: true; value: FlowWorkerResult }).value;
      expect(value.status).toBe('PASS');
      expect(value.stepsRun).toBe(4);
      expect(board.checks).toHaveLength(1);
      expect(board.checks[0]).toMatchObject({ kind: 'expect', status: 'PASS' });
    },
    TIMEOUT_MS,
  );

  it(
    'seeded failing case: a wrong secret password never reaches the dashboard — FAIL, recorded on the board',
    async () => {
      vi.stubEnv('LOGIN_PASSWORD', `${testPassword}-wrong`);
      const config = configFor(port);
      const qaFile = parseQaFile(LOGIN_FLOW_QA_MD, {
        knownRuleNames: KNOWN_RULE_NAMES,
      });
      const board = createRunBoard();
      const autonomousConfig: AutonomousConfig = {
        qaConfig: config,
        model: createFakeAdapter(),
        readOnly: false,
      };

      const [result] = await runWorkerPool<FlowWorkerResult>(
        [(ctx) => runFlowWorker(qaFile.tests[0]!, qaFile.frontMatter, ctx)],
        autonomousConfig,
        board,
      );

      expect(result).toMatchObject({ ok: true });
      const value = (result as { ok: true; value: FlowWorkerResult }).value;
      expect(value.status).toBe('FAIL');
      expect(board.checks).toHaveLength(1);
      expect(board.checks[0]).toMatchObject({ kind: 'expect', status: 'FAIL' });
    },
    TIMEOUT_MS,
  );

  it(
    'refuses to run under a read-only pool (the default) — never submits the login form at all',
    async () => {
      vi.stubEnv('LOGIN_PASSWORD', testPassword);
      const config = configFor(port);
      const qaFile = parseQaFile(LOGIN_FLOW_QA_MD, {
        knownRuleNames: KNOWN_RULE_NAMES,
      });
      const board = createRunBoard();
      // No readOnly set at all: runWorkerPool defaults it to true.
      const autonomousConfig: AutonomousConfig = {
        qaConfig: config,
        model: createFakeAdapter(),
      };

      const [result] = await runWorkerPool<FlowWorkerResult>(
        [(ctx) => runFlowWorker(qaFile.tests[0]!, qaFile.frontMatter, ctx)],
        autonomousConfig,
        board,
      );

      expect(result).toMatchObject({ ok: false });
      expect((result as { ok: false; error: string }).error).toContain(
        'read-only',
      );
      expect(board.checks).toHaveLength(0);
    },
    TIMEOUT_MS,
  );

  it(
    "bounds itself by maxStepsPerAgent — a ceiling too low for this flow's own model calls throws, independent of the shared pool budget",
    async () => {
      vi.stubEnv('LOGIN_PASSWORD', testPassword);
      const config = configFor(port);
      const qaFile = parseQaFile(LOGIN_FLOW_QA_MD, {
        knownRuleNames: KNOWN_RULE_NAMES,
      });
      const board = createRunBoard();
      const autonomousConfig: AutonomousConfig = {
        qaConfig: config,
        model: createFakeAdapter(),
        maxStepsPerAgent: 1,
        readOnly: false,
      };

      const [result] = await runWorkerPool<FlowWorkerResult>(
        [(ctx) => runFlowWorker(qaFile.tests[0]!, qaFile.frontMatter, ctx)],
        autonomousConfig,
        board,
      );

      expect(result).toMatchObject({ ok: false });
      expect((result as { ok: false; error: string }).error).toContain(
        'exceeded maxStepsPerAgent',
      );
    },
    TIMEOUT_MS,
  );
});
