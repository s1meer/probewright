import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { parseQaConfig, type Action, type QaConfig } from '@probewright/core';
import { OffScopeRequestError } from './errors.js';
import { runBatch } from './run.js';

let baseDir: string;

beforeEach(async () => {
  baseDir = await mkdtemp(join(tmpdir(), 'probewright-runner-'));
});

afterEach(async () => {
  await rm(baseDir, { recursive: true, force: true });
});

function makeConfig(maxActionsPerBatch = 8): QaConfig {
  return parseQaConfig({
    baseUrl: 'https://app.example.com',
    scope: {
      allowedHosts: ['app.example.com'],
      authorizedBy: 'tester',
    },
    budgets: { maxStepsPerRun: 40, maxActionsPerBatch },
    models: {
      planner: { provider: 'p', model: 'm' },
      writer: { provider: 'p', model: 'm' },
      judge: { provider: 'p', model: 'm' },
    },
  });
}

async function readTrace(tracePath: string): Promise<unknown> {
  return JSON.parse(await readFile(tracePath, 'utf8'));
}

describe('runBatch', () => {
  it('refuses an off-scope navigate with the checkBatch reason', async () => {
    const traceDir = join(baseDir, 'traces');
    const config = makeConfig();
    const actions: Action[] = [
      { kind: 'click', ref: 'b1', why: 'Continue' },
      { kind: 'navigate', url: 'https://evil.example' },
    ];
    const launchBrowser = vi.fn(async () => ({ warnings: [] }));

    const result = await runBatch({
      actions,
      config,
      traceDir,
      launchBrowser,
    });

    expect(result).toEqual({
      status: 'refused',
      index: 1,
      reason: 'off-scope navigate: https://evil.example',
      tracePath: join(traceDir, 'trace.json'),
    });
    expect(await readTrace(join(traceDir, 'trace.json'))).toEqual({
      batch: 'refused',
      index: 1,
      reason: 'off-scope navigate: https://evil.example',
    });
    expect(launchBrowser).not.toHaveBeenCalled();
  });

  it('accepts a valid in-scope batch and writes the accepted trace', async () => {
    const traceDir = join(baseDir, 'traces');
    const config = makeConfig();
    const actions: Action[] = [
      { kind: 'navigate', url: 'https://app.example.com/login' },
      { kind: 'fill', ref: 'email', value: 'alice@example.com' },
    ];
    const launchBrowser = vi.fn(async () => ({ warnings: [] }));

    const result = await runBatch({
      actions,
      config,
      traceDir,
      launchBrowser,
    });

    expect(result).toEqual({
      status: 'accepted',
      tracePath: join(traceDir, 'trace.json'),
    });
    expect(await readFile(join(traceDir, 'trace.json'), 'utf8')).toBe(
      JSON.stringify({ batch: 'accepted' }, null, 2) + '\n',
    );
    expect(launchBrowser).toHaveBeenCalledOnce();
    expect(launchBrowser).toHaveBeenCalledWith(config, actions);
  });

  it('refuses a batch over the actions budget with index === actions.length', async () => {
    const traceDir = join(baseDir, 'traces');
    const config = makeConfig(2);
    const actions: Action[] = [
      { kind: 'click', ref: 'b1', why: 'One' },
      { kind: 'click', ref: 'b2', why: 'Two' },
      { kind: 'click', ref: 'b3', why: 'Three' },
    ];
    const launchBrowser = vi.fn(async () => ({ warnings: [] }));

    const result = await runBatch({
      actions,
      config,
      traceDir,
      launchBrowser,
    });

    expect(result).toEqual({
      status: 'refused',
      index: actions.length,
      reason: 'batch exceeds 2 actions',
      tracePath: join(traceDir, 'trace.json'),
    });
    expect(await readTrace(join(traceDir, 'trace.json'))).toEqual({
      batch: 'refused',
      index: actions.length,
      reason: 'batch exceeds 2 actions',
    });
    expect(launchBrowser).not.toHaveBeenCalled();
  });

  it('accepts an empty action list', async () => {
    const traceDir = join(baseDir, 'traces');
    const config = makeConfig();
    const actions: Action[] = [];
    const launchBrowser = vi.fn(async () => ({ warnings: [] }));

    const result = await runBatch({
      actions,
      config,
      traceDir,
      launchBrowser,
    });

    expect(result).toEqual({
      status: 'accepted',
      tracePath: join(traceDir, 'trace.json'),
    });
    expect(await readTrace(join(traceDir, 'trace.json'))).toEqual({
      batch: 'accepted',
    });
    expect(launchBrowser).toHaveBeenCalledOnce();
    expect(launchBrowser).toHaveBeenCalledWith(config, actions);
  });

  it('creates a missing nested trace directory and writes trace.json inside it', async () => {
    const traceDir = join(baseDir, 'not', 'yet', 'created', 'traces');
    const launchBrowser = vi.fn(async () => ({ warnings: [] }));

    const result = await runBatch({
      actions: [],
      config: makeConfig(),
      traceDir,
      launchBrowser,
    });

    expect(result.status).toBe('accepted');
    expect(await readFile(join(traceDir, 'trace.json'), 'utf8')).toContain(
      '"batch": "accepted"',
    );
  });

  it('fails closed when the gate throws an Error', async () => {
    const traceDir = join(baseDir, 'traces');
    const launchBrowser = vi.fn(async () => ({ warnings: [] }));
    const actions = null as unknown as Action[];

    const result = await runBatch({
      actions,
      config: makeConfig(),
      traceDir,
      launchBrowser,
    });

    expect(result.status).toBe('refused');
    if (result.status === 'refused') {
      expect(result.index).toBe(-1);
      expect(result.reason).toContain('policy gate error:');
      expect(result.tracePath).toBe(join(traceDir, 'trace.json'));
      expect(await readTrace(result.tracePath)).toEqual({
        batch: 'refused',
        index: -1,
        reason: result.reason,
      });
    }
    expect(launchBrowser).not.toHaveBeenCalled();
  });

  it('fails closed when the gate throws a non-Error value', async () => {
    const traceDir = join(baseDir, 'traces');
    const launchBrowser = vi.fn(async () => ({ warnings: [] }));
    const actions = {} as Action[];
    Object.defineProperty(actions, 'length', {
      get() {
        throw 'gate exploded';
      },
    });

    const result = await runBatch({
      actions,
      config: makeConfig(),
      traceDir,
      launchBrowser,
    });

    expect(result).toEqual({
      status: 'refused',
      index: -1,
      reason: 'policy gate error: gate exploded',
      tracePath: join(traceDir, 'trace.json'),
    });
    expect(await readTrace(join(traceDir, 'trace.json'))).toEqual({
      batch: 'refused',
      index: -1,
      reason: 'policy gate error: gate exploded',
    });
    expect(launchBrowser).not.toHaveBeenCalled();
  });

  it('rejects without launching when the trace cannot be written', async () => {
    const traceDir = join(baseDir, 'not-a-directory');
    await writeFile(traceDir, 'occupied');
    const launchBrowser = vi.fn(async () => ({ warnings: [] }));

    await expect(
      runBatch({
        actions: [],
        config: makeConfig(),
        traceDir,
        launchBrowser,
      }),
    ).rejects.toThrow();
    expect(launchBrowser).not.toHaveBeenCalled();
  });

  it('rewrites the accepted trace to refused on an OffScopeRequestError', async () => {
    const traceDir = join(baseDir, 'traces');
    const config = makeConfig();
    const actions: Action[] = [
      { kind: 'navigate', url: 'https://app.example.com/login' },
    ];
    const thrown = new OffScopeRequestError(
      'https://evil.example/',
      'off-scope request: https://evil.example/',
    );
    const launchBrowser = vi.fn(async () => {
      throw thrown;
    });

    await expect(
      runBatch({ actions, config, traceDir, launchBrowser }),
    ).rejects.toBe(thrown);
    expect(await readTrace(join(traceDir, 'trace.json'))).toEqual({
      batch: 'refused',
      index: -1,
      reason: 'off-scope request: https://evil.example/',
    });
    expect(await readFile(join(traceDir, 'trace.json'), 'utf8')).toBe(
      JSON.stringify(
        {
          batch: 'refused',
          index: -1,
          reason: 'off-scope request: https://evil.example/',
        },
        null,
        2,
      ) + '\n',
    );
  });

  it('leaves the accepted trace unchanged on an unrelated launch error', async () => {
    const traceDir = join(baseDir, 'traces');
    const config = makeConfig();
    const actions: Action[] = [];
    const thrown = new Error('ordinary action failure');
    const launchBrowser = vi.fn(async () => {
      throw thrown;
    });

    await expect(
      runBatch({ actions, config, traceDir, launchBrowser }),
    ).rejects.toBe(thrown);
    expect(await readTrace(join(traceDir, 'trace.json'))).toEqual({
      batch: 'accepted',
    });
    expect(await readFile(join(traceDir, 'trace.json'), 'utf8')).toBe(
      JSON.stringify({ batch: 'accepted' }, null, 2) + '\n',
    );
  });

  it('records subresourceHosts (host + count) in the accepted trace and the result', async () => {
    const traceDir = join(baseDir, 'traces');
    const config = makeConfig();
    const actions: Action[] = [
      { kind: 'navigate', url: 'https://app.example.com/login' },
    ];
    const subresourceHosts = [
      { host: 'cdn.tailwindcss.com', count: 1 },
      { host: 'db.onlinewebfonts.com', count: 2 },
    ];
    const launchBrowser = vi.fn(async () => ({
      warnings: [],
      subresourceHosts,
    }));

    const result = await runBatch({ actions, config, traceDir, launchBrowser });

    expect(result).toEqual({
      status: 'accepted',
      tracePath: join(traceDir, 'trace.json'),
      subresourceHosts,
    });
    expect(await readTrace(join(traceDir, 'trace.json'))).toEqual({
      batch: 'accepted',
      subresourceHosts,
    });
  });

  it('omits subresourceHosts from the trace and result when nothing was contacted', async () => {
    const traceDir = join(baseDir, 'traces');
    const config = makeConfig();
    const actions: Action[] = [];
    const launchBrowser = vi.fn(async () => ({
      warnings: [],
      subresourceHosts: [],
    }));

    const result = await runBatch({ actions, config, traceDir, launchBrowser });

    expect(result).toEqual({
      status: 'accepted',
      tracePath: join(traceDir, 'trace.json'),
    });
    expect(await readTrace(join(traceDir, 'trace.json'))).toEqual({
      batch: 'accepted',
    });
  });

  it('still rejects with the original violation if the trace rewrite fails', async () => {
    const traceDir = join(baseDir, 'traces');
    const config = makeConfig();
    const actions: Action[] = [];
    const thrown = new OffScopeRequestError(
      'https://evil.example/',
      'off-scope request: https://evil.example/',
    );
    const launchBrowser = vi.fn(async () => {
      await rm(traceDir, { recursive: true, force: true });
      await writeFile(traceDir, 'occupied');
      throw thrown;
    });

    await expect(
      runBatch({ actions, config, traceDir, launchBrowser }),
    ).rejects.toBe(thrown);
  });
});
