import * as crypto from 'node:crypto';
import * as http from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { parseQaConfig, parseQaFile, type QaConfig } from '@probewright/core';
import { createServer, setTestOnlyFeeBug } from '@probewright/demo-app';
import { openScopedSession, type ScopedSession } from './browser.js';
import { MissingSecretError, OffScopeRequestError } from './errors.js';
import {
  accessibleName,
  checkTokenAndCostBudget,
  driveQaTest,
  getPartialUsage,
  type DriveTestResult,
} from './driveTest.js';
import { createModelAdapter } from './model/createModelAdapter.js';
import type { ModelAdapter, ModelRequest } from './model/types.js';

const TIMEOUT_MS = 30_000;
const testPassword = crypto.randomUUID();
const userEmail = 'alice@example.com';

const examplesDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../examples',
);

function readLoginQaFile(): string {
  return readFileSync(resolve(examplesDir, 'login.qa.md'), 'utf8');
}

function readQuoteFeeQaFile(): string {
  return readFileSync(resolve(examplesDir, 'quote-fee.qa.md'), 'utf8');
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

describe('driveQaTest', () => {
  let server: http.Server;
  let port: number;
  let config: QaConfig;
  let session: ScopedSession;
  let fakeModel: ModelAdapter;

  beforeAll(() => {
    fakeModel = createModelAdapter({ provider: 'fake', model: 'fake' });
  });

  beforeEach(async () => {
    vi.stubEnv('DEMO_LOGIN_PASSWORD', testPassword);
    vi.stubEnv('LOGIN_PASSWORD', testPassword);
    server = createServer();
    port = await listen(server);
    config = parseQaConfig({
      baseUrl: `http://127.0.0.1:${port}`,
      scope: { allowedHosts: ['127.0.0.1'], authorizedBy: 'tester' },
      budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
      models: {
        planner: { provider: 'fake', model: 'fake' },
        writer: { provider: 'fake', model: 'fake' },
        judge: { provider: 'fake', model: 'fake' },
      },
    });
    session = await openScopedSession(config);
  }, TIMEOUT_MS);

  afterEach(async () => {
    await session.close();
    await close(server);
    vi.unstubAllEnvs();
    setTestOnlyFeeBug(false);
  }, TIMEOUT_MS);

  it(
    'drives examples/login.qa.md through the fake model and logs in',
    async () => {
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      expect(test.steps).toHaveLength(4);

      const result = await driveQaTest({
        test,
        frontMatter: qaFile.frontMatter,
        config,
        session,
        model: fakeModel,
      });

      expect(result.stepsRun).toBe(4);
      expect(new URL(session.page.url()).pathname).toBe('/dashboard');
      const banner = await session.page.textContent('#welcome-banner');
      expect(banner).toContain(userEmail);
      // The real secret never reached the model: fakeAdapter only ever
      // sees secretNames, never a value, and the resolved real value only
      // existed inside driveTest's own process, never serialized anywhere.
      // Every step ran and its Expect:/rule: lines were checked (Week 5
      // Round 5a) — both Expects are free-form ("the dashboard page
      // loads", "the welcome banner shows the signed-in email") with no
      // deterministic mapping, and the rule has no registered checker,
      // so every check is UNVERIFIED and so is the overall status —
      // correctly, not a guessed 'PASS'.
      expect(result.status).toBe('UNVERIFIED');
    },
    TIMEOUT_MS,
  );

  it(
    'never sends the real secret value to the model',
    async () => {
      const seenInstructions: string[] = [];
      const spyModel: ModelAdapter = {
        async generate(request: ModelRequest) {
          seenInstructions.push(request.instruction, JSON.stringify(request));
          return fakeModel.generate(request);
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;

      await driveQaTest({
        test,
        frontMatter: qaFile.frontMatter,
        config,
        session,
        model: spyModel,
      });

      for (const seen of seenInstructions) {
        expect(seen).not.toContain(testPassword);
      }
    },
    TIMEOUT_MS,
  );

  it(
    'stops the run with a clear error when maxStepsPerRun is exceeded',
    async () => {
      const tightConfig = parseQaConfig({
        ...config,
        budgets: { maxStepsPerRun: 2, maxActionsPerBatch: 8 },
      });
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;

      await expect(
        driveQaTest({
          test,
          frontMatter: qaFile.frontMatter,
          config: tightConfig,
          session,
          model: fakeModel,
        }),
      ).rejects.toThrow(/maxStepsPerRun/);
    },
    TIMEOUT_MS,
  );

  it(
    'stops the run when maxTokensPerRun is exceeded',
    async () => {
      const tightConfig = parseQaConfig({
        ...config,
        budgets: {
          maxStepsPerRun: 40,
          maxActionsPerBatch: 8,
          maxTokensPerRun: 1,
        },
      });
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;

      await expect(
        driveQaTest({
          test,
          frontMatter: qaFile.frontMatter,
          config: tightConfig,
          session,
          model: fakeModel,
        }),
      ).rejects.toThrow(/maxTokensPerRun/);
    },
    TIMEOUT_MS,
  );

  it(
    'refuses the second call before making it, projecting from the first call and never overshooting maxTokensPerRun',
    async () => {
      // Each fake-adapter call reports 10 input + 5 output = 15 tokens.
      // Capping at 20 means a second call (projected 15 + 15 = 30) must be
      // refused before it happens, not after.
      const tightConfig = parseQaConfig({
        ...config,
        budgets: {
          maxStepsPerRun: 40,
          maxActionsPerBatch: 8,
          maxTokensPerRun: 20,
        },
      });
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const spyModel: ModelAdapter = {
        generate: vi.fn((request: ModelRequest) => fakeModel.generate(request)),
      };

      await expect(
        driveQaTest({
          test,
          frontMatter: qaFile.frontMatter,
          config: tightConfig,
          session,
          model: spyModel,
        }),
      ).rejects.toThrow(
        /exceeded maxTokensPerRun \(20\): the next call is projected to use 30 total, based on the last call's usage/,
      );
      expect(spyModel.generate).toHaveBeenCalledTimes(1);
    },
    TIMEOUT_MS,
  );

  it(
    'stops the run when maxModelCallsPerRun is exceeded',
    async () => {
      const tightConfig = parseQaConfig({
        ...config,
        budgets: {
          maxStepsPerRun: 40,
          maxActionsPerBatch: 8,
          maxModelCallsPerRun: 1,
        },
      });
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;

      await expect(
        driveQaTest({
          test,
          frontMatter: qaFile.frontMatter,
          config: tightConfig,
          session,
          model: fakeModel,
        }),
      ).rejects.toThrow(/maxModelCallsPerRun/);
    },
    TIMEOUT_MS,
  );

  it(
    "reports both calls' tokens and cost when the run fails after 2 fake-adapter calls (Week 5 Round 3d)",
    async () => {
      const tightConfig = parseQaConfig({
        ...config,
        budgets: {
          maxStepsPerRun: 40,
          maxActionsPerBatch: 8,
          maxModelCallsPerRun: 2,
          maxCostUsd: 1,
        },
        models: {
          ...config.models,
          planner: {
            ...config.models.planner,
            costPerInputTokenUsd: 0.001,
            costPerOutputTokenUsd: 0.002,
          },
        },
      });
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;

      let caught: unknown;
      try {
        await driveQaTest({
          test,
          frontMatter: qaFile.frontMatter,
          config: tightConfig,
          session,
          model: fakeModel,
        });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      expect((caught as Error).message).toMatch(/maxModelCallsPerRun/);

      // FAKE_INPUT_TOKENS=10, FAKE_OUTPUT_TOKENS=5 per call (fakeAdapter.ts).
      expect(getPartialUsage(caught)).toEqual({
        stepsRun: 2,
        modelCalls: 2,
        inputTokens: 20,
        outputTokens: 10,
        costUsd: 0.04,
      });
    },
    TIMEOUT_MS,
  );

  it(
    'counts a parse-retry as a second model call against maxModelCallsPerRun',
    async () => {
      const tightConfig = parseQaConfig({
        ...config,
        budgets: {
          maxStepsPerRun: 40,
          maxActionsPerBatch: 8,
          maxModelCallsPerRun: 1,
        },
      });
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const badThenGoodModel: ModelAdapter = {
        generate: vi
          .fn()
          .mockResolvedValueOnce({
            text: 'not json at all',
            usage: { inputTokens: 1, outputTokens: 1 },
          })
          .mockResolvedValueOnce({
            text: JSON.stringify({ kind: 'navigate', url: '/login' }),
            usage: { inputTokens: 1, outputTokens: 1 },
          }),
      };

      await expect(
        driveQaTest({
          test,
          frontMatter: qaFile.frontMatter,
          config: tightConfig,
          session,
          model: badThenGoodModel,
        }),
      ).rejects.toThrow(/maxModelCallsPerRun/);
      expect(badThenGoodModel.generate).toHaveBeenCalledTimes(1);
    },
    TIMEOUT_MS,
  );

  it(
    'refuses to start the run when maxCostUsd is set without model prices, before any model call',
    async () => {
      const tightConfig = parseQaConfig({
        ...config,
        budgets: {
          maxStepsPerRun: 40,
          maxActionsPerBatch: 8,
          maxCostUsd: 1,
        },
      });
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const spyModel: ModelAdapter = {
        generate: vi.fn((request: ModelRequest) => fakeModel.generate(request)),
      };

      await expect(
        driveQaTest({
          test,
          frontMatter: qaFile.frontMatter,
          config: tightConfig,
          session,
          model: spyModel,
        }),
      ).rejects.toThrow(
        /budgets\.maxCostUsd is set but models\.planner is missing costPerInputTokenUsd\/costPerOutputTokenUsd/,
      );
      expect(spyModel.generate).not.toHaveBeenCalled();
    },
    TIMEOUT_MS,
  );

  it(
    'enforces maxCostUsd once model prices are configured',
    async () => {
      const tightConfig = parseQaConfig({
        ...config,
        budgets: {
          maxStepsPerRun: 40,
          maxActionsPerBatch: 8,
          maxCostUsd: 0.000001,
        },
        models: {
          ...config.models,
          planner: {
            ...config.models.planner,
            costPerInputTokenUsd: 0.001,
            costPerOutputTokenUsd: 0.001,
          },
        },
      });
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;

      await expect(
        driveQaTest({
          test,
          frontMatter: qaFile.frontMatter,
          config: tightConfig,
          session,
          model: fakeModel,
        }),
      ).rejects.toThrow(/maxCostUsd/);
    },
    TIMEOUT_MS,
  );

  it(
    'refuses the second call before making it, projecting cost from the first call and never overshooting maxCostUsd',
    async () => {
      // One fake-adapter call costs 10*0.00001 + 5*0.00001 = $0.00015.
      // Capping at $0.0002 means a second call (projected $0.00015 * 2 =
      // $0.0003) must be refused before it happens, not after.
      const tightConfig = parseQaConfig({
        ...config,
        budgets: {
          maxStepsPerRun: 40,
          maxActionsPerBatch: 8,
          maxCostUsd: 0.0002,
        },
        models: {
          ...config.models,
          planner: {
            ...config.models.planner,
            costPerInputTokenUsd: 0.00001,
            costPerOutputTokenUsd: 0.00001,
          },
        },
      });
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const spyModel: ModelAdapter = {
        generate: vi.fn((request: ModelRequest) => fakeModel.generate(request)),
      };

      await expect(
        driveQaTest({
          test,
          frontMatter: qaFile.frontMatter,
          config: tightConfig,
          session,
          model: spyModel,
        }),
      ).rejects.toThrow(
        /exceeded maxCostUsd \(0\.0002\): the next call is projected to cost \$0\.0003\d*, based on the last call's usage/,
      );
      expect(spyModel.generate).toHaveBeenCalledTimes(1);
    },
    TIMEOUT_MS,
  );

  it(
    'retries once on a parse failure, then succeeds',
    async () => {
      let calls = 0;
      const flakyModel: ModelAdapter = {
        async generate(request: ModelRequest) {
          calls += 1;
          if (calls === 1) {
            return {
              text: 'not valid json at all',
              usage: { inputTokens: 1, outputTokens: 1 },
            };
          }
          return fakeModel.generate(request);
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      // Only drive the first step to keep this focused on the retry path.
      const oneStepTest = { ...test, steps: test.steps.slice(0, 1) };

      const result = await driveQaTest({
        test: oneStepTest,
        frontMatter: qaFile.frontMatter,
        config,
        session,
        model: flakyModel,
      });

      expect(result.stepsRun).toBe(1);
      expect(calls).toBe(2);
    },
    TIMEOUT_MS,
  );

  it(
    'fails the step after exhausting the one allowed retry',
    async () => {
      const alwaysBadModel: ModelAdapter = {
        async generate() {
          return {
            text: 'still not json',
            usage: { inputTokens: 1, outputTokens: 1 },
          };
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const oneStepTest = { ...test, steps: test.steps.slice(0, 1) };

      await expect(
        driveQaTest({
          test: oneStepTest,
          frontMatter: qaFile.frontMatter,
          config,
          session,
          model: alwaysBadModel,
        }),
      ).rejects.toThrow(/did not parse after one retry/);
    },
    TIMEOUT_MS,
  );

  it(
    'stops the run when the model emits an off-scope action',
    async () => {
      const maliciousModel: ModelAdapter = {
        async generate() {
          return {
            text: JSON.stringify({
              kind: 'navigate',
              url: 'https://evil.example/',
            }),
            usage: { inputTokens: 1, outputTokens: 1 },
          };
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const oneStepTest = { ...test, steps: test.steps.slice(0, 1) };

      await expect(
        driveQaTest({
          test: oneStepTest,
          frontMatter: qaFile.frontMatter,
          config,
          session,
          model: maliciousModel,
        }),
      ).rejects.toThrow(/policy gate refused/);
      expect(session.page.url()).toBe('about:blank');
    },
    TIMEOUT_MS,
  );

  it(
    'throws a clear error when the model returns more than one action',
    async () => {
      const chattyModel: ModelAdapter = {
        async generate() {
          return {
            text: JSON.stringify([
              { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
              { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
            ]),
            usage: { inputTokens: 1, outputTokens: 1 },
          };
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const oneStepTest = { ...test, steps: test.steps.slice(0, 1) };

      await expect(
        driveQaTest({
          test: oneStepTest,
          frontMatter: qaFile.frontMatter,
          config,
          session,
          model: chattyModel,
        }),
      ).rejects.toThrow(/expected exactly one action/);
    },
    TIMEOUT_MS,
  );

  it(
    'retries once when the model answers with the wrong number of actions, then succeeds',
    async () => {
      let calls = 0;
      const flakyCountModel: ModelAdapter = {
        async generate(request: ModelRequest) {
          calls += 1;
          if (calls === 1) {
            return {
              text: JSON.stringify([
                { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
                { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
              ]),
              usage: { inputTokens: 1, outputTokens: 1 },
            };
          }
          return fakeModel.generate(request);
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const oneStepTest = { ...test, steps: test.steps.slice(0, 1) };

      const result = await driveQaTest({
        test: oneStepTest,
        frontMatter: qaFile.frontMatter,
        config,
        session,
        model: flakyCountModel,
      });

      expect(result.stepsRun).toBe(1);
      expect(calls).toBe(2);
    },
    TIMEOUT_MS,
  );

  it(
    'fails with the wrapped retry message when the model answers with the wrong count on both attempts',
    async () => {
      const alwaysChattyModel: ModelAdapter = {
        async generate() {
          return {
            text: JSON.stringify([
              { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
              { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
            ]),
            usage: { inputTokens: 1, outputTokens: 1 },
          };
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const oneStepTest = { ...test, steps: test.steps.slice(0, 1) };

      await expect(
        driveQaTest({
          test: oneStepTest,
          frontMatter: qaFile.frontMatter,
          config,
          session,
          model: alwaysChattyModel,
        }),
      ).rejects.toThrow(
        /did not parse after one retry: expected exactly one action/,
      );
    },
    TIMEOUT_MS,
  );

  it(
    'throws a clear error when a secret fill is not a {{NAME}} placeholder',
    async () => {
      const badSecretModel: ModelAdapter = {
        async generate() {
          return {
            text: JSON.stringify({
              kind: 'fill',
              ref: '#password',
              value: testPassword,
              secret: true,
            }),
            usage: { inputTokens: 1, outputTokens: 1 },
          };
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const oneStepTest = { ...test, steps: test.steps.slice(2, 3) };

      await expect(
        driveQaTest({
          test: oneStepTest,
          frontMatter: qaFile.frontMatter,
          config,
          session,
          model: badSecretModel,
        }),
      ).rejects.toThrow(/did not use a \{\{NAME\}\} placeholder/);
    },
    TIMEOUT_MS,
  );

  it(
    'throws a clear error when a secret fill references an undeclared secret name',
    async () => {
      const wrongSecretModel: ModelAdapter = {
        async generate() {
          return {
            text: JSON.stringify({
              kind: 'fill',
              ref: '#password',
              value: '{{NOT_A_REAL_SECRET}}',
              secret: true,
            }),
            usage: { inputTokens: 1, outputTokens: 1 },
          };
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const oneStepTest = { ...test, steps: test.steps.slice(2, 3) };

      await expect(
        driveQaTest({
          test: oneStepTest,
          frontMatter: qaFile.frontMatter,
          config,
          session,
          model: wrongSecretModel,
        }),
      ).rejects.toThrow(/unknown secret name/);
    },
    TIMEOUT_MS,
  );

  it(
    'throws a clear error when the declared secret env var is unset',
    async () => {
      vi.stubEnv('LOGIN_PASSWORD', '');
      const secretFillModel: ModelAdapter = {
        async generate() {
          return {
            text: JSON.stringify({
              kind: 'fill',
              ref: '#password',
              value: '{{LOGIN_PASSWORD}}',
              secret: true,
            }),
            usage: { inputTokens: 1, outputTokens: 1 },
          };
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const oneStepTest = { ...test, steps: test.steps.slice(2, 3) };

      await expect(
        driveQaTest({
          test: oneStepTest,
          frontMatter: qaFile.frontMatter,
          config,
          session,
          model: secretFillModel,
        }),
      ).rejects.toThrow(/secret env var not set/);
    },
    TIMEOUT_MS,
  );

  it(
    'throws MissingSecretError (not a plain Error) naming the unset secret, for a caller that wants to tell this apart from a real violation',
    async () => {
      vi.stubEnv('LOGIN_PASSWORD', '');
      const secretFillModel: ModelAdapter = {
        async generate() {
          return {
            text: JSON.stringify({
              kind: 'fill',
              ref: '#password',
              value: '{{LOGIN_PASSWORD}}',
              secret: true,
            }),
            usage: { inputTokens: 1, outputTokens: 1 },
          };
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;
      const oneStepTest = { ...test, steps: test.steps.slice(2, 3) };

      const error: unknown = await driveQaTest({
        test: oneStepTest,
        frontMatter: qaFile.frontMatter,
        config,
        session,
        model: secretFillModel,
      }).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(MissingSecretError);
      expect((error as MissingSecretError).secretName).toBe('LOGIN_PASSWORD');
    },
    TIMEOUT_MS,
  );

  it(
    'fails before calling the model when a step types a secret value directly, naming the step but not the secret',
    async () => {
      const spyModel: ModelAdapter = {
        generate: vi.fn(),
      };
      const test = {
        title: 'Literal secret in step text',
        body: '',
        steps: [
          {
            text: `1. Type the password ${testPassword} into the field`,
            line: 7,
            expects: [],
            rules: [],
          },
        ],
      };

      await expect(
        driveQaTest({
          test,
          frontMatter: { secrets: ['LOGIN_PASSWORD'] },
          config,
          session,
          model: spyModel,
        }),
      ).rejects.toThrow(
        "step at line 7 appears to type a secret's real value directly — use a {{NAME}} placeholder instead",
      );
      expect(spyModel.generate).not.toHaveBeenCalled();
    },
    TIMEOUT_MS,
  );

  it(
    'drives a step with no frontMatter vars or secrets declared at all',
    async () => {
      // Exercises extractStringMap/extractStringArray's fallback branches
      // (frontMatter has neither key) — a minimal test with no {{vars}}
      // and no secrets, unlike login.qa.md which always has both.
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const loginTest = qaFile.tests[0]!;
      const clickOnlyStep = loginTest.steps[3]!; // "Click the login button"
      const minimalTest = { ...loginTest, steps: [clickOnlyStep] };

      // The fake adapter's click path doesn't need a prior navigate/fill —
      // it just needs a matching button element, which #login-button is
      // once the session is on the login page.
      await session.runAction({
        kind: 'navigate',
        url: `http://127.0.0.1:${port}/login`,
      });

      const result = await driveQaTest({
        test: minimalTest,
        frontMatter: {},
        config,
        session,
        model: fakeModel,
      });

      expect(result.stepsRun).toBe(1);
    },
    TIMEOUT_MS,
  );

  it(
    'records a same-URL redirect warning in the run summary',
    async () => {
      const redirectServer = http.createServer((_req, res) => {
        res.writeHead(307, { Location: '/self-redirect-307' });
        res.end();
      });
      const redirectPort = await listen(redirectServer);
      const redirectConfig = parseQaConfig({
        ...config,
        baseUrl: `http://127.0.0.1:${redirectPort}`,
      });
      const redirectSession = await openScopedSession(redirectConfig);
      const doneModel: ModelAdapter = {
        async generate() {
          return {
            text: JSON.stringify({
              kind: 'done',
              verdict: 'pass',
              reason: 'ok',
            }),
            usage: { inputTokens: 1, outputTokens: 1 },
          };
        },
      };

      try {
        await redirectSession.runAction({
          kind: 'navigate',
          url: `http://127.0.0.1:${redirectPort}/self-redirect-307`,
        });

        const test = {
          title: 'No-op',
          body: '',
          steps: [{ text: '1. Do nothing', line: 1, expects: [], rules: [] }],
        };
        const result = await driveQaTest({
          test,
          frontMatter: {},
          config: redirectConfig,
          session: redirectSession,
          model: doneModel,
        });

        expect(result.warnings).toEqual([
          `server redirected GET http://127.0.0.1:${redirectPort}/self-redirect-307 to itself; request sent once, response replaced`,
        ]);
      } finally {
        await redirectSession.close();
        await close(redirectServer);
      }
    },
    TIMEOUT_MS,
  );

  it(
    'drives a click on an id-less button, collected by role (Week 5 Round 3c)',
    async () => {
      await session.page.setContent(
        '<!doctype html><html><body><button>Open menu</button></body></html>',
      );

      const test = {
        title: 'id-less button',
        body: '',
        steps: [
          {
            text: '1. Click the Open menu button',
            line: 1,
            expects: [],
            rules: [],
          },
        ],
      };

      const result = await driveQaTest({
        test,
        frontMatter: {},
        config,
        session,
        model: fakeModel,
      });

      expect(result.stepsRun).toBe(1);
    },
    TIMEOUT_MS,
  );

  it(
    'integration: clicks the real id-less "Projects" nav anchor, hash becomes #projects (Week 5 Round 3c)',
    async () => {
      const test = {
        title: 'nav anchors: good click',
        body: '',
        steps: [
          {
            text: '1. Navigate to /nav-anchors',
            line: 1,
            expects: [],
            rules: [],
          },
          {
            text: '2. Click the Projects nav link',
            line: 2,
            expects: [],
            rules: [],
          },
        ],
      };

      const result = await driveQaTest({
        test,
        frontMatter: {},
        config,
        session,
        model: fakeModel,
      });

      expect(result.stepsRun).toBe(2);
      expect(result.status).toBe('UNVERIFIED');
      expect(new URL(session.page.url()).hash).toBe('#projects');
    },
    TIMEOUT_MS,
  );

  it(
    "integration: a broken nav anchor click fails the step, it doesn't silently pass (Week 5 Round 3c)",
    async () => {
      const test = {
        title: 'nav anchors: broken click',
        body: '',
        steps: [
          {
            text: '1. Navigate to /nav-anchors',
            line: 1,
            expects: [],
            rules: [],
          },
          {
            text: '2. Click the Broken nav link',
            line: 2,
            expects: [],
            rules: [],
          },
        ],
      };

      await expect(
        driveQaTest({
          test,
          frontMatter: {},
          config,
          session,
          model: fakeModel,
        }),
      ).rejects.toThrow("clicked the wrong element or anchor didn't scroll");
    },
    TIMEOUT_MS,
  );

  it(
    'integration: a target="_blank" nav anchor fails the step with the new-tab message, not a scope violation (Week 5 Round 3d)',
    async () => {
      const test = {
        title: 'nav anchors: new tab click',
        body: '',
        steps: [
          {
            text: '1. Navigate to /nav-anchors',
            line: 1,
            expects: [],
            rules: [],
          },
          {
            text: '2. Click the New tab nav link',
            line: 2,
            expects: [],
            rules: [],
          },
        ],
      };

      let caught: unknown;
      try {
        await driveQaTest({
          test,
          frontMatter: {},
          config,
          session,
          model: fakeModel,
        });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(Error);
      expect(caught).not.toBeInstanceOf(OffScopeRequestError);
      expect((caught as Error).message).toBe(
        'link opened a new tab (target=_blank): #newtab',
      );

      // The new tab's own URL (the same host, #newtab) still passed the
      // scope guard rather than being skipped by closing it — no
      // violation fired, and the session is still healthy afterward:
      // a later, unrelated action on it still works.
      expect(session.warnings).toEqual([]);
      await session.page.setContent('<p id="still-alive">ok</p>');
      await expect(
        session.runAction({
          kind: 'assert',
          check: { kind: 'text-visible', text: 'ok' },
        }),
      ).resolves.toBeUndefined();
    },
    TIMEOUT_MS,
  );

  it(
    'rolls Expect: outcomes up into state.checks and an overall FAIL status (Week 5 Round 5a)',
    async () => {
      await session.page.setContent('<title>Real Title</title>');

      const test = {
        title: 'checks rollup',
        body: '',
        steps: [
          {
            text: '1. Do nothing',
            line: 1,
            expects: [{ text: 'the page title is "Real Title"', line: 2 }],
            rules: [],
          },
          {
            text: '2. Do nothing again',
            line: 3,
            expects: [{ text: 'the page title is "Wrong Title"', line: 4 }],
            rules: [{ name: 'unregistered-rule', args: {}, line: 5 }],
          },
        ],
      };
      const doNothingModel: ModelAdapter = {
        async generate() {
          return {
            text: JSON.stringify({
              kind: 'done',
              verdict: 'pass',
              reason: 'ok',
            }),
            usage: { inputTokens: 1, outputTokens: 1 },
          };
        },
      };

      const result = await driveQaTest({
        test,
        frontMatter: {},
        config,
        session,
        model: doNothingModel,
      });

      expect(result.status).toBe('FAIL');
      expect(result.checks).toEqual([
        {
          kind: 'expect',
          line: 2,
          sourceText: 'the page title is "Real Title"',
          status: 'PASS',
        },
        {
          kind: 'expect',
          line: 4,
          sourceText: 'the page title is "Wrong Title"',
          status: 'FAIL',
          expected: 'Wrong Title',
          actual: 'Real Title',
        },
        {
          kind: 'rule',
          line: 5,
          sourceText: 'unregistered-rule',
          status: 'UNVERIFIED',
          reason:
            'no deterministic check registered for rule "unregistered-rule"',
        },
      ]);
    },
    TIMEOUT_MS,
  );

  it(
    'demo-app: one Expect passes, one fails on a wrong value, one unmappable line stays UNVERIFIED (Week 5 Round 5a)',
    async () => {
      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const loginTest = qaFile.tests[0]!;
      const lastStep = loginTest.steps[3]!; // "Click the login button"
      const test = {
        ...loginTest,
        steps: [
          ...loginTest.steps.slice(0, 3),
          {
            ...lastStep,
            // Isolated to just the three Expect lines this test is
            // about — login.qa.md's own rule: line would otherwise add
            // an incidental 4th (UNVERIFIED, no registered checker)
            // check record.
            rules: [],
            expects: [
              { text: `the page shows "Welcome, ${userEmail}"`, line: 100 },
              {
                text: 'the page shows "Welcome, bob@example.com"',
                line: 101,
              },
              { text: 'the dashboard looks correct', line: 102 },
            ],
          },
        ],
      };

      const result = await driveQaTest({
        test,
        frontMatter: qaFile.frontMatter,
        config,
        session,
        model: fakeModel,
      });

      expect(result.status).toBe('FAIL');
      expect(result.checks).toEqual([
        {
          kind: 'expect',
          line: 100,
          sourceText: `the page shows "Welcome, ${userEmail}"`,
          status: 'PASS',
        },
        {
          kind: 'expect',
          line: 101,
          sourceText: 'the page shows "Welcome, bob@example.com"',
          status: 'FAIL',
          expected: 'text visible: Welcome, bob@example.com',
          actual: 'not visible (missing or hidden)',
        },
        {
          kind: 'expect',
          line: 102,
          sourceText: 'the dashboard looks correct',
          status: 'UNVERIFIED',
          reason: 'no deterministic check for this phrasing',
        },
      ]);
    },
    TIMEOUT_MS,
  );

  // PLAN.md's Week 5 done-when: "the fee test fails after you change the
  // demo app's Review fee by 1, and passes when you change it back." All
  // three states drive examples/quote-fee.qa.md end to end (login, quote,
  // review) against the real demo-app server and the real, unmodified
  // calculateFee — only the quoted amount changes, never the fee formula
  // itself — with the fake adapter and no live model.
  it(
    'PLAN.md done-when, state 1: quote-fee.qa.md passes with the real Review fee',
    async () => {
      const qaFile = parseQaFile(readQuoteFeeQaFile(), {
        knownRuleNames: new Set(['fee-matches']),
      });
      const test = qaFile.tests[0]!;

      const result = await driveQaTest({
        test,
        frontMatter: qaFile.frontMatter,
        config,
        session,
        model: fakeModel,
      });

      expect(result.status).toBe('PASS');
      expect(result.checks).toEqual([
        { kind: 'rule', line: 21, sourceText: 'fee-matches', status: 'PASS' },
      ]);
    },
    TIMEOUT_MS,
  );

  it(
    'PLAN.md done-when, state 2: quote-fee.qa.md fails once the Review fee is off by 1',
    async () => {
      const qaFile = parseQaFile(readQuoteFeeQaFile(), {
        knownRuleNames: new Set(['fee-matches']),
      });
      const test = qaFile.tests[0]!;
      // amount=140 -> calculateFee(140) = $3.50, exactly $1 above the
      // expectedFee of $2.50 the test still asserts — simulating a
      // one-dollar regression in the real, unmodified fee calculation.
      const frontMatter = {
        ...qaFile.frontMatter,
        vars: {
          ...(qaFile.frontMatter.vars as Record<string, string>),
          amount: '140',
        },
      };

      const result = await driveQaTest({
        test,
        frontMatter,
        config,
        session,
        model: fakeModel,
      });

      expect(result.status).toBe('FAIL');
      expect(result.checks).toEqual([
        {
          kind: 'rule',
          line: 21,
          sourceText: 'fee-matches',
          status: 'FAIL',
          expected: '2.50',
          actual: '$3.50',
        },
      ]);
    },
    TIMEOUT_MS,
  );

  it(
    'PLAN.md done-when, state 3: quote-fee.qa.md passes again once the amount (and so the fee) is reverted',
    async () => {
      const qaFile = parseQaFile(readQuoteFeeQaFile(), {
        knownRuleNames: new Set(['fee-matches']),
      });
      const test = qaFile.tests[0]!;

      const result = await driveQaTest({
        test,
        frontMatter: qaFile.frontMatter,
        config,
        session,
        model: fakeModel,
      });

      expect(result.status).toBe('PASS');
      expect(result.checks).toEqual([
        { kind: 'rule', line: 21, sourceText: 'fee-matches', status: 'PASS' },
      ]);
    },
    TIMEOUT_MS,
  );

  // Same amount, same expectedFee — only calculateFee's own output
  // changes, via the test-only flag (Week 5 Round 5c). Complements the
  // three states above: those vary the input amount through the real,
  // unmodified fee formula; this one perturbs the formula's own result
  // directly, matching PLAN.md's literal wording ("change the demo
  // app's Review fee by 1") even more closely.
  it(
    'PLAN.md done-when: fails when calculateFee itself is off by $1 (test-only flag), same .qa.md expected value',
    async () => {
      const qaFile = parseQaFile(readQuoteFeeQaFile(), {
        knownRuleNames: new Set(['fee-matches']),
      });
      const test = qaFile.tests[0]!;

      setTestOnlyFeeBug(true);

      const result = await driveQaTest({
        test,
        frontMatter: qaFile.frontMatter,
        config,
        session,
        model: fakeModel,
      });

      expect(result.status).toBe('FAIL');
      expect(result.checks).toEqual([
        {
          kind: 'rule',
          line: 21,
          sourceText: 'fee-matches',
          status: 'FAIL',
          expected: '2.50',
          actual: '$3.50',
        },
      ]);
    },
    TIMEOUT_MS,
  );
});

describe('accessibleName', () => {
  it('prefers non-empty label text', () => {
    expect(
      accessibleName({
        ref: '#x',
        tag: 'input',
        labelText: '  Email  ',
        ariaLabel: 'ignored',
        placeholder: 'ignored',
        textContent: 'ignored',
      }),
    ).toBe('Email');
  });

  it('falls back to aria-label when label text is empty', () => {
    expect(
      accessibleName({
        ref: '#x',
        tag: 'input',
        labelText: '   ',
        ariaLabel: 'Email address',
        placeholder: 'ignored',
        textContent: 'ignored',
      }),
    ).toBe('Email address');
  });

  it('falls back to aria-label when there is no label at all', () => {
    expect(
      accessibleName({
        ref: '#x',
        tag: 'input',
        labelText: null,
        ariaLabel: 'Email address',
        placeholder: 'ignored',
        textContent: 'ignored',
      }),
    ).toBe('Email address');
  });

  it('falls back to placeholder when there is no label or aria-label', () => {
    expect(
      accessibleName({
        ref: '#x',
        tag: 'input',
        labelText: null,
        ariaLabel: null,
        placeholder: 'you@example.com',
        textContent: 'ignored',
      }),
    ).toBe('you@example.com');
  });

  it('falls back to trimmed textContent when nothing else is present', () => {
    expect(
      accessibleName({
        ref: '#x',
        tag: 'button',
        labelText: null,
        ariaLabel: null,
        placeholder: null,
        textContent: '  Log in  ',
      }),
    ).toBe('Log in');
  });

  it('returns an empty string when nothing is present at all', () => {
    expect(
      accessibleName({
        ref: '#x',
        tag: 'div',
        labelText: null,
        ariaLabel: null,
        placeholder: null,
        textContent: null,
      }),
    ).toBe('');
  });
});

describe('checkTokenAndCostBudget (Week 5 Round 4)', () => {
  function makeState(
    overrides: Partial<DriveTestResult> = {},
  ): DriveTestResult {
    return {
      status: 'UNVERIFIED',
      stepsRun: 0,
      modelCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      warnings: [],
      checks: [],
      ...overrides,
    };
  }

  // Called directly, with no checkMaxCostUsdConfigured call anywhere in
  // the picture — proving this function enforces the invariant itself,
  // not just when some other caller happened to check it first (the gap
  // the Round 3a "unreachable" removal actually left).
  it('throws when maxCostUsd is set but the planner is missing price fields, with no up-front check involved at all', () => {
    const config = parseQaConfig({
      baseUrl: 'https://app.example.com',
      scope: { allowedHosts: ['app.example.com'], authorizedBy: 'tester' },
      budgets: { maxStepsPerRun: 10, maxActionsPerBatch: 8, maxCostUsd: 1 },
      models: {
        planner: { provider: 'p', model: 'm' },
        writer: { provider: 'p', model: 'm' },
        judge: { provider: 'p', model: 'm' },
      },
    });

    expect(() =>
      checkTokenAndCostBudget({
        config,
        state: makeState({ inputTokens: 10, outputTokens: 5 }),
      }),
    ).toThrow(
      'budgets.maxCostUsd is set but models.planner is missing costPerInputTokenUsd/costPerOutputTokenUsd',
    );
  });

  it('computes costUsd and does not throw when under budget', () => {
    const config = parseQaConfig({
      baseUrl: 'https://app.example.com',
      scope: { allowedHosts: ['app.example.com'], authorizedBy: 'tester' },
      budgets: { maxStepsPerRun: 10, maxActionsPerBatch: 8, maxCostUsd: 1 },
      models: {
        planner: {
          provider: 'p',
          model: 'm',
          costPerInputTokenUsd: 0.001,
          costPerOutputTokenUsd: 0.002,
        },
        writer: { provider: 'p', model: 'm' },
        judge: { provider: 'p', model: 'm' },
      },
    });
    const state = makeState({ inputTokens: 10, outputTokens: 5 });

    expect(() => checkTokenAndCostBudget({ config, state })).not.toThrow();
    expect(state.costUsd).toBeCloseTo(0.02, 10);
  });

  it('throws exceeded maxCostUsd once the computed cost is over budget', () => {
    const config = parseQaConfig({
      baseUrl: 'https://app.example.com',
      scope: { allowedHosts: ['app.example.com'], authorizedBy: 'tester' },
      budgets: {
        maxStepsPerRun: 10,
        maxActionsPerBatch: 8,
        maxCostUsd: 0.000001,
      },
      models: {
        planner: {
          provider: 'p',
          model: 'm',
          costPerInputTokenUsd: 0.001,
          costPerOutputTokenUsd: 0.002,
        },
        writer: { provider: 'p', model: 'm' },
        judge: { provider: 'p', model: 'm' },
      },
    });

    expect(() =>
      checkTokenAndCostBudget({
        config,
        state: makeState({ inputTokens: 10, outputTokens: 5 }),
      }),
    ).toThrow(/exceeded maxCostUsd/);
  });

  it('throws exceeded maxTokensPerRun independently of the cost check', () => {
    const config = parseQaConfig({
      baseUrl: 'https://app.example.com',
      scope: { allowedHosts: ['app.example.com'], authorizedBy: 'tester' },
      budgets: {
        maxStepsPerRun: 10,
        maxActionsPerBatch: 8,
        maxTokensPerRun: 5,
      },
      models: {
        planner: { provider: 'p', model: 'm' },
        writer: { provider: 'p', model: 'm' },
        judge: { provider: 'p', model: 'm' },
      },
    });

    expect(() =>
      checkTokenAndCostBudget({
        config,
        state: makeState({ inputTokens: 10, outputTokens: 5 }),
      }),
    ).toThrow(/exceeded maxTokensPerRun/);
  });
});
