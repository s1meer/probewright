import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseQaConfig, type QaConfig } from '@probewright/core';
import { synthesizeGoalQaMd } from './goal.js';
import { createPrompter } from './prompt.js';
import { runReplSession } from './repl.js';
import type { InteractiveIO, LiveDecisions } from './interactive.js';

function collectingIO(): InteractiveIO & {
  lines: string[];
  errLines: string[];
} {
  const lines: string[] = [];
  const errLines: string[] = [];
  return {
    lines,
    errLines,
    stdout: (line) => lines.push(line),
    stderr: (line) => errLines.push(line),
  };
}

function scriptedStdin(answers: string[]): PassThrough {
  const stream = new PassThrough();
  stream.end(answers.map((line) => `${line}\n`).join(''));
  return stream;
}

function fakeConfig(overrides: Partial<QaConfig> = {}): QaConfig {
  return parseQaConfig({
    baseUrl: 'http://127.0.0.1:1',
    scope: { allowedHosts: ['127.0.0.1'], authorizedBy: 'tester' },
    budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
    models: {
      planner: { provider: 'fake', model: 'fake' },
      writer: { provider: 'fake', model: 'fake' },
      judge: { provider: 'fake', model: 'fake' },
    },
    ...overrides,
  });
}

function baseOptions(
  io: InteractiveIO,
  stdin: NodeJS.ReadableStream,
  config: QaConfig = fakeConfig(),
  dir = '/tmp/unused/examples/demo',
) {
  return {
    prompter: createPrompter(stdin, io.stdout),
    io,
    cwd: '/tmp/unused',
    today: '2027-01-02',
    dir,
    config,
    live: false,
    liveDecisions: new Map() as LiveDecisions,
  };
}

describe('runReplSession', () => {
  it('prints the header (target, model, budget, mode) once at the start', async () => {
    const io = collectingIO();
    const stdin = scriptedStdin(['/exit']);

    await runReplSession(baseOptions(io, stdin));

    const output = io.lines.join('');
    expect(output).toContain('Target: http://127.0.0.1:1');
    expect(output).toContain('Model: fake/fake');
    expect(output).toContain(
      'Budgets: maxStepsPerRun=40, maxActionsPerBatch=8',
    );
    expect(output).toContain('Mode: off');
  });

  it('shows the probewright> prompt', async () => {
    const io = collectingIO();
    const stdin = scriptedStdin(['/exit']);

    await runReplSession(baseOptions(io, stdin));

    expect(io.lines.join('')).toContain('probewright> ');
  });

  it('/exit ends the loop and returns 0', async () => {
    const io = collectingIO();
    const stdin = scriptedStdin(['/exit']);

    const code = await runReplSession(baseOptions(io, stdin));

    expect(code).toBe(0);
  });

  it('Ctrl+D (EOF, no /exit typed) ends the loop cleanly too', async () => {
    const io = collectingIO();
    const stdin = scriptedStdin([]); // ends immediately, no lines at all

    const code = await runReplSession(baseOptions(io, stdin));

    expect(code).toBe(0);
  });

  it('a blank line just re-prompts, without printing anything extra', async () => {
    const io = collectingIO();
    const stdin = scriptedStdin(['', '  ', '/exit']);

    const code = await runReplSession(baseOptions(io, stdin));

    expect(code).toBe(0);
    // Exactly two "probewright> " prompts beyond the header: the loop
    // never treats either blank line as a command or a goal.
    expect(io.lines.join('').match(/probewright> /g)).toHaveLength(3);
  });

  it('a non-slash line runs it as an ad hoc goal through the real runner, then offers to save it', async () => {
    const io = collectingIO();
    // 127.0.0.1:1 (baseOptions' default config) refuses the
    // connection fast and deterministically — the goal's own outcome
    // isn't this test's concern (goal.test.ts covers that end to
    // end); declining the save keeps this dir untouched.
    const stdin = scriptedStdin(['Navigate to /', 'n', '/exit']);

    const code = await runReplSession(baseOptions(io, stdin));

    expect(code).toBe(0);
    expect(io.lines.join('')).toContain('Using model: fake/fake');
    expect(io.lines.join('')).toContain('Save as test?');
  });

  describe('save as test', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'probewright-repl-save-'));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    it('accepting writes the exact goal content into the target dir', async () => {
      const io = collectingIO();
      const stdin = scriptedStdin(['Navigate to /', 'y', '/exit']);

      await runReplSession(baseOptions(io, stdin, fakeConfig(), dir));

      const saved = readFileSync(join(dir, 'navigate-to.qa.md'), 'utf8');
      expect(saved).toBe(synthesizeGoalQaMd('Navigate to /'));
      expect(io.lines.join('')).toContain('Saved as navigate-to.qa.md');
    });
  });

  it('never offers to save, or records a run, when the goal never produced a result', async () => {
    delete process.env.PROBEWRIGHT_MODEL_API_KEY;
    const io = collectingIO();
    const config = fakeConfig({
      models: {
        planner: { provider: 'anthropic', model: 'claude-sonnet-5' },
        writer: { provider: 'anthropic', model: 'claude-sonnet-5' },
        judge: { provider: 'anthropic', model: 'claude-sonnet-5' },
      },
    });
    const stdin = scriptedStdin(['Navigate to /', '/exit']);

    const code = await runReplSession(baseOptions(io, stdin, config));

    expect(code).toBe(0);
    expect(io.errLines.join('')).toContain('PROBEWRIGHT_MODEL_API_KEY');
    expect(io.lines.join('')).not.toContain('Save as test?');
  });

  it('an unrecognized slash command reports an error and keeps the session open', async () => {
    const io = collectingIO();
    const stdin = scriptedStdin(['/bogus', '/exit']);

    const code = await runReplSession(baseOptions(io, stdin));

    expect(code).toBe(0);
    expect(io.errLines.join('')).toContain('Unknown command: /bogus');
  });

  it('runs to completion on multiple iterations before /exit', async () => {
    const io = collectingIO();
    const stdin = scriptedStdin(['/bogus', '/also-bogus', '/exit']);

    const code = await runReplSession(baseOptions(io, stdin));

    expect(code).toBe(0);
    expect(io.errLines.join('')).toContain('Unknown command: /bogus');
    expect(io.errLines.join('')).toContain('Unknown command: /also-bogus');
  });
});
