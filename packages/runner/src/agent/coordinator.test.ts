import { describe, expect, it } from 'vitest';
import { parseQaConfig, type QaConfig } from '@probewright/core';
import { createFakeAdapter } from '../model/fakeAdapter.js';
import type { ModelAdapter, ModelRequest } from '../model/types.js';
import { createRunBoard } from './board.js';
import {
  autonomousRunRefusalReason,
  describeError,
  resolveMaxConcurrency,
  runWorkerPool,
  type WorkerTask,
} from './coordinator.js';
import type { AutonomousConfig } from './types.js';

function baseConfig(budgets: Partial<QaConfig['budgets']> = {}): QaConfig {
  return parseQaConfig({
    baseUrl: 'http://127.0.0.1:1',
    scope: { allowedHosts: ['127.0.0.1'], authorizedBy: 'tester' },
    budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8, ...budgets },
    models: {
      planner: { provider: 'fake', model: 'fake' },
      writer: { provider: 'fake', model: 'fake' },
      judge: { provider: 'fake', model: 'fake' },
    },
  });
}

function navigateRequest(qaConfig: QaConfig): ModelRequest {
  return {
    instruction: 'Navigate to /',
    pageBaseUrl: qaConfig.baseUrl,
    pageUrl: qaConfig.baseUrl,
    pageTitle: '',
    elements: [],
    secretNames: [],
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('describeError', () => {
  it('returns the message for an Error', () => {
    expect(describeError(new Error('boom'))).toBe('boom');
  });

  it('stringifies a non-Error throw', () => {
    expect(describeError('boom')).toBe('boom');
    expect(describeError(42)).toBe('42');
  });
});

describe('resolveMaxConcurrency', () => {
  it('defaults to 2 when nothing is requested', () => {
    expect(resolveMaxConcurrency(undefined)).toBe(2);
    expect(resolveMaxConcurrency(Number.NaN)).toBe(2);
  });

  it('passes through an in-range value unchanged', () => {
    expect(resolveMaxConcurrency(1)).toBe(1);
    expect(resolveMaxConcurrency(3)).toBe(3);
  });

  it('caps above 3 down to 3', () => {
    expect(resolveMaxConcurrency(5)).toBe(3);
    expect(resolveMaxConcurrency(100)).toBe(3);
  });

  it('floors zero/negative up to 1', () => {
    expect(resolveMaxConcurrency(0)).toBe(1);
    expect(resolveMaxConcurrency(-5)).toBe(1);
  });

  it('truncates a fractional value', () => {
    expect(resolveMaxConcurrency(2.9)).toBe(2);
  });
});

describe('runWorkerPool concurrency bound', () => {
  it('never runs more than maxConcurrency tasks at once, and actually reaches it', async () => {
    const config: AutonomousConfig = {
      qaConfig: baseConfig(),
      model: createFakeAdapter(),
      maxConcurrency: 2,
    };
    const board = createRunBoard();
    let current = 0;
    let maxObserved = 0;

    const tasks = Array.from({ length: 5 }, () => async () => {
      current += 1;
      maxObserved = Math.max(maxObserved, current);
      await delay(15);
      current -= 1;
      return 'done';
    });

    const results = await runWorkerPool(tasks, config, board);

    expect(results).toEqual(
      Array.from({ length: 5 }, () => ({ ok: true, value: 'done' })),
    );
    expect(maxObserved).toBe(2);
    expect(current).toBe(0);
  });

  it('defaults to 2 when maxConcurrency is not set', async () => {
    const config: AutonomousConfig = {
      qaConfig: baseConfig(),
      model: createFakeAdapter(),
    };
    const board = createRunBoard();
    let current = 0;
    let maxObserved = 0;

    const tasks = Array.from({ length: 4 }, () => async () => {
      current += 1;
      maxObserved = Math.max(maxObserved, current);
      await delay(15);
      current -= 1;
    });

    await runWorkerPool(tasks, config, board);

    expect(maxObserved).toBe(2);
  });
});

describe('runWorkerPool shared budget abort', () => {
  function countingAdapter(inner: ModelAdapter): {
    adapter: ModelAdapter;
    callCount: () => number;
  } {
    let calls = 0;
    return {
      adapter: {
        async generate(request) {
          calls += 1;
          return inner.generate(request);
        },
      },
      callCount: () => calls,
    };
  }

  it('aborts immediately once the shared cap is exceeded — no worker makes its next model call', async () => {
    // Each fake-adapter call reports a fixed 10 input + 5 output tokens
    // (15 total). maxTokensPerRun: 20 lets exactly one call through;
    // the second call's post-call check is what trips the abort.
    const config: AutonomousConfig = {
      qaConfig: baseConfig({ maxTokensPerRun: 20 }),
      model: createFakeAdapter(),
      maxConcurrency: 1,
    };
    const { adapter, callCount } = countingAdapter(config.model);
    const board = createRunBoard();

    const task: WorkerTask<unknown> = (ctx) =>
      ctx.callModel(navigateRequest(config.qaConfig));
    const tasks = Array.from({ length: 5 }, () => task);

    const results = await runWorkerPool(
      tasks,
      { ...config, model: adapter },
      board,
    );

    expect(callCount()).toBe(2);
    expect(results[0]).toMatchObject({ ok: true });
    expect(results[1]).toMatchObject({ ok: false });
    expect((results[1] as { ok: false; error: string }).error).toContain(
      'exceeded maxTokensPerRun',
    );
    for (const result of results.slice(2)) {
      expect(result.ok).toBe(false);
      expect((result as { ok: false; error: string }).error).toContain(
        'autonomous run aborted',
      );
    }
  });

  it('stops dispatching new tasks to the model once aborted, even with concurrency > 1', async () => {
    const config: AutonomousConfig = {
      qaConfig: baseConfig({ maxTokensPerRun: 20 }),
      model: createFakeAdapter(),
      maxConcurrency: 2,
    };
    const { adapter, callCount } = countingAdapter(config.model);
    const board = createRunBoard();

    const task: WorkerTask<unknown> = (ctx) =>
      ctx.callModel(navigateRequest(config.qaConfig));
    const tasks = Array.from({ length: 6 }, () => task);

    const results = await runWorkerPool(
      tasks,
      { ...config, model: adapter },
      board,
    );

    // At least one task never even reached the model once the pool
    // aborted, and at least one genuinely succeeded before it did.
    expect(callCount()).toBeLessThan(tasks.length);
    expect(results.some((r) => r.ok)).toBe(true);
    expect(
      results.some((r) => !r.ok && r.error.includes('autonomous run aborted')),
    ).toBe(true);
  });

  it("refuses an already-aborted task's next call without calling the model again", async () => {
    const config: AutonomousConfig = {
      qaConfig: baseConfig({ maxTokensPerRun: 20 }),
      model: createFakeAdapter(),
      maxConcurrency: 1,
    };
    const { adapter, callCount } = countingAdapter(config.model);
    const board = createRunBoard();

    const [result] = await runWorkerPool(
      [
        async (ctx) => {
          await ctx.callModel(navigateRequest(config.qaConfig)); // 15 tokens: ok
          try {
            await ctx.callModel(navigateRequest(config.qaConfig)); // 30 total: throws, sets aborted
          } catch {
            // swallowed on purpose — the point is the call after this one
          }
          // aborted is already true here, from this same task's own prior
          // call: callModel's entry check must refuse this without a
          // third call to the model at all.
          return ctx.callModel(navigateRequest(config.qaConfig));
        },
      ],
      { ...config, model: adapter },
      board,
    );

    expect(callCount()).toBe(2);
    expect(result).toMatchObject({ ok: false });
    expect((result as { ok: false; error: string }).error).toContain(
      'autonomous run aborted',
    );
  });

  it('refuses an in-flight call the instant it resolves, if another worker aborted first', async () => {
    let resolvePending!: (reply: {
      text: string;
      usage: { inputTokens: number; outputTokens: number };
    }) => void;
    const pending = new Promise<{
      text: string;
      usage: { inputTokens: number; outputTokens: number };
    }>((resolve) => {
      resolvePending = resolve;
    });

    const config: AutonomousConfig = {
      // One ordinary call's usage (15 tokens) alone already exceeds this —
      // taskB's single call trips the abort on its own, independent of
      // taskA's still-pending call below.
      qaConfig: baseConfig({ maxTokensPerRun: 10 }),
      model: {
        generate: (request) =>
          request.instruction === 'A'
            ? pending
            : createFakeAdapter().generate(request),
      },
      maxConcurrency: 2,
    };
    const board = createRunBoard();

    const taskA: WorkerTask<unknown> = (ctx) =>
      ctx.callModel({ ...navigateRequest(config.qaConfig), instruction: 'A' });
    const taskB: WorkerTask<unknown> = (ctx) =>
      ctx.callModel(navigateRequest(config.qaConfig));

    const resultsPromise = runWorkerPool([taskA, taskB], config, board);
    // Give taskB's real (immediately-resolving) call time to complete its
    // accounting and flip the shared abort flag before taskA's pending
    // call is ever let through.
    await delay(20);
    resolvePending({
      text: '{"kind":"done","verdict":"pass","reason":"x"}',
      usage: { inputTokens: 1, outputTokens: 1 },
    });

    const [resultA, resultB] = await resultsPromise;

    expect(resultB).toMatchObject({ ok: false });
    expect((resultB as { ok: false; error: string }).error).toContain(
      'exceeded maxTokensPerRun',
    );
    expect(resultA).toMatchObject({ ok: false });
    expect((resultA as { ok: false; error: string }).error).toContain(
      'autonomous run aborted',
    );
  });
});

describe('runWorkerPool per-agent step ceiling', () => {
  it('throws once a task exceeds its own maxStepsPerAgent, independent of the shared budget', async () => {
    const config: AutonomousConfig = {
      qaConfig: baseConfig(),
      model: createFakeAdapter(),
      maxConcurrency: 1,
      maxStepsPerAgent: 1,
    };
    const board = createRunBoard();

    const [result] = await runWorkerPool(
      [
        async (ctx) => {
          await ctx.callModel(navigateRequest(config.qaConfig));
          // Second call exceeds maxStepsPerAgent: 1.
          return ctx.callModel(navigateRequest(config.qaConfig));
        },
      ],
      config,
      board,
    );

    expect(result).toMatchObject({ ok: false });
    expect((result as { ok: false; error: string }).error).toContain(
      'exceeded maxStepsPerAgent',
    );
  });
});

describe('runWorkerPool readOnly default', () => {
  it('defaults readOnly to true on the context a task receives', async () => {
    const config: AutonomousConfig = {
      qaConfig: baseConfig(),
      model: createFakeAdapter(),
    };
    const board = createRunBoard();

    const [result] = await runWorkerPool(
      [async (ctx) => ctx.readOnly],
      config,
      board,
    );

    expect(result).toEqual({ ok: true, value: true });
  });

  it('honors an explicit readOnly: false', async () => {
    const config: AutonomousConfig = {
      qaConfig: baseConfig(),
      model: createFakeAdapter(),
      readOnly: false,
    };
    const board = createRunBoard();

    const [result] = await runWorkerPool(
      [async (ctx) => ctx.readOnly],
      config,
      board,
    );

    expect(result).toEqual({ ok: true, value: false });
  });
});

describe('autonomousRunRefusalReason', () => {
  it('allows localhost with neither flag set', () => {
    expect(
      autonomousRunRefusalReason('http://localhost:3000', {
        live: false,
        iAmAuthorized: false,
      }),
    ).toBeUndefined();
  });

  it('allows 127.0.0.1 and bracketed ::1 with neither flag set', () => {
    expect(
      autonomousRunRefusalReason('http://127.0.0.1:3000', {
        live: false,
        iAmAuthorized: false,
      }),
    ).toBeUndefined();
    expect(
      autonomousRunRefusalReason('http://[::1]:3000', {
        live: false,
        iAmAuthorized: false,
      }),
    ).toBeUndefined();
  });

  it('refuses a non-localhost target with neither flag set', () => {
    const reason = autonomousRunRefusalReason('https://example.com', {
      live: false,
      iAmAuthorized: false,
    });
    expect(reason).toContain('example.com');
    expect(reason).toContain('--live');
    expect(reason).toContain('--i-am-authorized');
  });

  it('refuses a non-localhost target with only --live set', () => {
    expect(
      autonomousRunRefusalReason('https://example.com', {
        live: true,
        iAmAuthorized: false,
      }),
    ).toBeDefined();
  });

  it('refuses a non-localhost target with only --i-am-authorized set', () => {
    expect(
      autonomousRunRefusalReason('https://example.com', {
        live: false,
        iAmAuthorized: true,
      }),
    ).toBeDefined();
  });

  it('allows a non-localhost target with both flags set', () => {
    expect(
      autonomousRunRefusalReason('https://example.com', {
        live: true,
        iAmAuthorized: true,
      }),
    ).toBeUndefined();
  });
});
