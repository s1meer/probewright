import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { parseQaConfig, type QaConfig } from '@probewright/core';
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
) {
  return {
    prompter: createPrompter(stdin, io.stdout),
    io,
    cwd: '/tmp/unused',
    today: '2027-01-02',
    dir: '/tmp/unused/examples/demo',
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

  it("a non-slash line gets this round's placeholder (English goals land in a later commit)", async () => {
    const io = collectingIO();
    const stdin = scriptedStdin(['check login works', '/exit']);

    const code = await runReplSession(baseOptions(io, stdin));

    expect(code).toBe(0);
    expect(io.lines.join('')).toContain('land in a later commit');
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
