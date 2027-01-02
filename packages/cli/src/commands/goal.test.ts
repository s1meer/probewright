import * as http from 'node:http';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseQaConfig, parseQaFile, type QaConfig } from '@probewright/core';
import { KNOWN_RULE_NAMES } from '@probewright/runner';
import {
  offerSaveAsTest,
  runGoal,
  slugifyGoal,
  synthesizeGoalQaMd,
  uniqueQaMdFilename,
} from './goal.js';
import { createPrompter } from './prompt.js';
import type { RunIO } from './run.js';

const TIMEOUT_MS = 30_000;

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

function collectingIO(): RunIO & { lines: string[]; errLines: string[] } {
  const lines: string[] = [];
  const errLines: string[] = [];
  return {
    lines,
    errLines,
    stdout: (line) => lines.push(line),
    stderr: (line) => errLines.push(line),
  };
}

function fakeConfig(baseUrl: string): QaConfig {
  return parseQaConfig({
    baseUrl,
    scope: { allowedHosts: ['127.0.0.1'], authorizedBy: 'tester' },
    budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
    models: {
      planner: { provider: 'fake', model: 'fake' },
      writer: { provider: 'fake', model: 'fake' },
      judge: { provider: 'fake', model: 'fake' },
    },
  });
}

describe('synthesizeGoalQaMd', () => {
  it('produces a parser-valid .qa.md with the goal as both title and the one step', () => {
    const content = synthesizeGoalQaMd('check login works');
    const qaFile = parseQaFile(content, { knownRuleNames: KNOWN_RULE_NAMES });

    expect(qaFile.tests).toHaveLength(1);
    expect(qaFile.tests[0]!.title).toBe('check login works');
    expect(qaFile.tests[0]!.steps).toHaveLength(1);
    expect(qaFile.tests[0]!.steps[0]!.text).toBe('1. check login works');
    expect(qaFile.tests[0]!.steps[0]!.expects).toEqual([]);
    expect(qaFile.tests[0]!.steps[0]!.rules).toEqual([]);
  });
});

describe('slugifyGoal', () => {
  it('kebab-cases arbitrary English', () => {
    expect(slugifyGoal('Check login works!')).toBe('check-login-works');
  });

  it('falls back to "goal" when nothing alphanumeric survives', () => {
    expect(slugifyGoal('???')).toBe('goal');
  });

  it('caps length at 40 chars with no trailing dash', () => {
    const slug = slugifyGoal(
      'this is a very long goal that definitely exceeds forty characters in length',
    );
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug.endsWith('-')).toBe(false);
  });
});

describe('uniqueQaMdFilename', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'probewright-goal-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('returns "<base>.qa.md" when nothing collides', () => {
    expect(uniqueQaMdFilename(dir, 'check-login')).toBe('check-login.qa.md');
  });

  it('suffixes -2, -3, ... past existing files', () => {
    writeFileSync(join(dir, 'check-login.qa.md'), '');
    writeFileSync(join(dir, 'check-login-2.qa.md'), '');
    expect(uniqueQaMdFilename(dir, 'check-login')).toBe('check-login-3.qa.md');
  });
});

describe('runGoal', () => {
  let server: http.Server;
  let port: number;

  beforeEach(async () => {
    server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<!doctype html><title>Home</title>ok');
    });
    port = await listen(server);
  });

  afterEach(async () => {
    await close(server);
  });

  // Not asserted via a directory-listing count: other test files can
  // run in parallel worker processes, each minting/removing their own
  // "probewright-goal-*" scratch dirs under the same shared OS tmp
  // root at the same time, which makes any before/after count of that
  // prefix inherently racy across files. The scratch dir's own
  // try/finally(rmSync) is simple enough to verify by reading goal.ts
  // directly; these tests stick to runGoal's actual contract —
  // the summary and what reached io.

  it(
    'runs a recognized instruction through the fake adapter',
    async () => {
      const io = collectingIO();
      const config = fakeConfig(`http://127.0.0.1:${port}`);

      const summary = await runGoal('Navigate to /', config, false, io);

      expect(summary?.status).toBe('UNVERIFIED'); // no Expect:/rule: lines at all
      expect(summary?.title).toBe('Navigate to /');
      expect(io.lines.join('')).toContain('Using model: fake/fake');
    },
    TIMEOUT_MS,
  );

  it(
    'reports FAIL for an instruction the model cannot act on',
    async () => {
      const io = collectingIO();
      const config = fakeConfig(`http://127.0.0.1:${port}`);

      const summary = await runGoal('check login works', config, false, io);

      expect(summary?.status).toBe('FAIL');
      expect(summary?.error).toContain('unrecognized instruction');
    },
    TIMEOUT_MS,
  );

  it('returns undefined when runCommand never gets far enough to write a result (e.g. a missing real-model key)', async () => {
    delete process.env.PROBEWRIGHT_MODEL_API_KEY;
    const io = collectingIO();
    const config = parseQaConfig({
      baseUrl: `http://127.0.0.1:${port}`,
      scope: { allowedHosts: ['127.0.0.1'], authorizedBy: 'tester' },
      budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
      models: {
        planner: { provider: 'anthropic', model: 'claude-sonnet-5' },
        writer: { provider: 'anthropic', model: 'claude-sonnet-5' },
        judge: { provider: 'anthropic', model: 'claude-sonnet-5' },
      },
    });

    const summary = await runGoal('Navigate to /', config, false, io);

    expect(summary).toBeUndefined();
    expect(io.errLines.join('')).toContain('PROBEWRIGHT_MODEL_API_KEY');
  });
});

describe('offerSaveAsTest', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'probewright-goal-save-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes nothing when declined (the default)', async () => {
    const io = collectingIO();
    const stdin = new PassThrough();
    stdin.end('\n');
    const prompter = createPrompter(stdin, io.stdout);

    await offerSaveAsTest(prompter, io, dir, 'check login works');

    expect(existsSync(join(dir, 'check-login-works.qa.md'))).toBe(false);
    prompter.close();
  });

  it('saves the exact content that was synthesized when accepted', async () => {
    const io = collectingIO();
    const stdin = new PassThrough();
    stdin.end('y\n');
    const prompter = createPrompter(stdin, io.stdout);

    await offerSaveAsTest(prompter, io, dir, 'check login works');

    const saved = readFileSync(join(dir, 'check-login-works.qa.md'), 'utf8');
    expect(saved).toBe(synthesizeGoalQaMd('check login works'));
    expect(io.lines.join('')).toContain('Saved as check-login-works.qa.md');
    prompter.close();
  });

  it('avoids clobbering an existing file with the same slug', async () => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'check-login-works.qa.md'), 'existing content');
    const io = collectingIO();
    const stdin = new PassThrough();
    stdin.end('y\n');
    const prompter = createPrompter(stdin, io.stdout);

    await offerSaveAsTest(prompter, io, dir, 'check login works');

    expect(readFileSync(join(dir, 'check-login-works.qa.md'), 'utf8')).toBe(
      'existing content',
    );
    expect(readFileSync(join(dir, 'check-login-works-2.qa.md'), 'utf8')).toBe(
      synthesizeGoalQaMd('check login works'),
    );
    prompter.close();
  });
});
