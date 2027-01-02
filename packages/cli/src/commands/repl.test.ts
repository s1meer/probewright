import {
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
  cwd = '/tmp/unused',
) {
  return {
    prompter: createPrompter(stdin, io.stdout),
    io,
    cwd,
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

  describe('/help', () => {
    it('lists every command', async () => {
      const io = collectingIO();
      const stdin = scriptedStdin(['/help', '/exit']);

      await runReplSession(baseOptions(io, stdin));

      const output = io.lines.join('');
      for (const command of [
        '/help',
        '/target',
        '/model',
        '/budget',
        '/runs',
        '/agent',
        '/exit',
      ]) {
        expect(output).toContain(command);
      }
    });
  });

  describe('/agent', () => {
    it('prints the fixed not-yet-available message and keeps the session open', async () => {
      const io = collectingIO();
      const stdin = scriptedStdin(['/agent', '/exit']);

      const code = await runReplSession(baseOptions(io, stdin));

      expect(code).toBe(0);
      expect(io.lines.join('')).toContain(
        'autonomous scan arrives after agent R3',
      );
      // No stub logic: nothing in errLines (no attempted/failed scan),
      // and no run recorded.
      expect(io.errLines.join('')).toEqual('');
    });
  });

  describe('/budget', () => {
    it('prints the current target budgets', async () => {
      const io = collectingIO();
      const stdin = scriptedStdin(['/budget', '/exit']);

      await runReplSession(baseOptions(io, stdin));

      expect(io.lines.join('')).toContain(
        'Budgets: maxStepsPerRun=40, maxActionsPerBatch=8',
      );
    });
  });

  describe('/runs', () => {
    it('reports no runs yet before anything has run', async () => {
      const io = collectingIO();
      const stdin = scriptedStdin(['/runs', '/exit']);

      await runReplSession(baseOptions(io, stdin));

      expect(io.lines.join('')).toContain('No runs yet this session.');
    });

    it('lists a prior run after one goal has completed', async () => {
      const io = collectingIO();
      const stdin = scriptedStdin(['Navigate to /', 'n', '/runs', '/exit']);

      await runReplSession(baseOptions(io, stdin));

      const output = io.lines.join('');
      expect(output).toContain('1. Navigate to /');
      expect(output).toMatch(/1\. Navigate to \/ — \w+ \(cost \$/);
    });
  });

  describe('/model', () => {
    it('lists the configured planner/writer/judge adapters', async () => {
      const io = collectingIO();
      const stdin = scriptedStdin(['/model', '', '/exit']);

      await runReplSession(baseOptions(io, stdin));

      const output = io.lines.join('');
      expect(output).toContain('planner: fake/fake');
      expect(output).toContain('writer: fake/fake');
      expect(output).toContain('judge: fake/fake');
    });

    it('switches the session model when given a valid provider/model', async () => {
      const io = collectingIO();
      const stdin = scriptedStdin([
        '/model',
        'gemini/gemini-3.5-flash-lite',
        '/model',
        '',
        '/exit',
      ]);

      await runReplSession(baseOptions(io, stdin));

      const output = io.lines.join('');
      expect(output).toContain(
        'Switched to gemini/gemini-3.5-flash-lite for this session.',
      );
      // The second /model's own listing proves the switch stuck.
      expect(output).toContain('planner: gemini/gemini-3.5-flash-lite');
      expect(output).toContain('writer: gemini/gemini-3.5-flash-lite');
      expect(output).toContain('judge: gemini/gemini-3.5-flash-lite');
    });

    it('rejects an invalid provider/model and keeps the current one', async () => {
      const io = collectingIO();
      const stdin = scriptedStdin(['/model', 'not-a-valid-format', '/exit']);

      await runReplSession(baseOptions(io, stdin));

      expect(io.errLines.join('')).toContain(
        '--model must be "provider/model"',
      );
    });

    it('keeps the current model on real EOF (Ctrl+D) with no answer typed at all', async () => {
      const io = collectingIO();
      const stdin = scriptedStdin(['/model']); // stream ends right after

      const code = await runReplSession(baseOptions(io, stdin));

      expect(code).toBe(0);
      expect(io.lines.join('')).not.toContain('Switched to');
    });
  });

  describe('safety (item 5)', () => {
    afterEach(() => {
      delete process.env.PROBEWRIGHT_MODEL_API_KEY;
    });

    it('refuses a goal against a non-localhost target with a real model even when an API key is present — a key never authorizes a live run on its own', async () => {
      process.env.PROBEWRIGHT_MODEL_API_KEY = 'present-but-irrelevant';
      const io = collectingIO();
      const config = fakeConfig({
        baseUrl: 'http://example.invalid',
        scope: {
          allowedHosts: ['example.invalid'],
          authorizedBy: 'tester',
          subresourceHosts: [],
        },
        models: {
          planner: { provider: 'anthropic', model: 'claude-sonnet-5' },
          writer: { provider: 'anthropic', model: 'claude-sonnet-5' },
          judge: { provider: 'anthropic', model: 'claude-sonnet-5' },
        },
      });
      const stdin = scriptedStdin(['Navigate to /', '/exit']);

      const code = await runReplSession(baseOptions(io, stdin, config));

      expect(code).toBe(0);
      expect(io.errLines.join('')).toContain('Refusing a live run');
      expect(io.errLines.join('')).not.toContain(
        'missing PROBEWRIGHT_MODEL_API_KEY',
      );
      // Refused before any result existed: no save offer, no run recorded.
      expect(io.lines.join('')).not.toContain('Save as test?');
    });

    it('a target granted live once is never re-asked across multiple goal runs in the same session', async () => {
      const io = collectingIO();
      const config = fakeConfig({ baseUrl: 'http://127.0.0.1:1' });
      const stdin = scriptedStdin([
        'Navigate to /',
        'n',
        'Navigate to /',
        'n',
        '/exit',
      ]);

      await runReplSession({ ...baseOptions(io, stdin, config), live: true });

      // Two goal runs, but the live-confirmation question itself
      // ("Run live against this non-localhost target?") never
      // appears — entering the target (not covered by this
      // session-scoped helper) is the only place that ever asks it.
      expect(io.lines.join('')).not.toContain(
        'Run live against this non-localhost target?',
      );
      expect(io.lines.join('').match(/Using model: fake\/fake/g)).toHaveLength(
        2,
      );
    });
  });

  describe('/target', () => {
    let cwd: string;

    beforeEach(() => {
      cwd = mkdtempSync(join(tmpdir(), 'probewright-repl-target-'));
    });

    afterEach(() => {
      rmSync(cwd, { recursive: true, force: true });
    });

    function writeTarget(name: string, baseUrl: string): string {
      const dir = join(cwd, 'examples', name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'probewright.config'),
        [
          `baseUrl: ${baseUrl}`,
          'scope:',
          '  allowedHosts: ["127.0.0.1"]',
          '  authorizedBy: tester',
          'models:',
          '  planner: { provider: fake, model: fake }',
          '  writer: { provider: fake, model: fake }',
          '  judge: { provider: fake, model: fake }',
        ].join('\n'),
      );
      return dir;
    }

    it('switches to a different existing target and reprints the header', async () => {
      const firstDir = writeTarget('first', 'http://127.0.0.1:1');
      writeTarget('second', 'http://127.0.0.1:2');

      const io = collectingIO();
      const stdin = scriptedStdin(['/target', 'existing', 'second', '/exit']);

      await runReplSession(baseOptions(io, stdin, fakeConfig(), firstDir, cwd));

      const output = io.lines.join('');
      expect(output).toContain('Target: http://127.0.0.1:1');
      expect(output).toContain('Target: http://127.0.0.1:2');
    });

    it('keeps the current target when the switch is cancelled', async () => {
      const firstDir = writeTarget('first', 'http://127.0.0.1:1');

      const io = collectingIO();
      // "existing" with no folders matching the typed name: pickOrCreateTarget/
      // pickExistingFolder fails, /target leaves the session exactly where it was.
      const stdin = scriptedStdin([
        '/target',
        'existing',
        'does-not-exist',
        '/budget',
        '/exit',
      ]);

      await runReplSession(baseOptions(io, stdin, fakeConfig(), firstDir, cwd));

      expect(io.lines.join('')).toContain(
        'Budgets: maxStepsPerRun=40, maxActionsPerBatch=8',
      );
    });

    it('keeps the current target when the pick succeeds but the live gate is declined', async () => {
      const firstDir = writeTarget('first', 'http://127.0.0.1:1');
      // 'localhost.' (trailing dot) is a different string from
      // 'localhost', so isLocalHost treats it as non-local — the live
      // gate actually fires for it.
      writeTarget('second', 'http://localhost.:2');

      const io = collectingIO();
      const stdin = scriptedStdin([
        '/target',
        'existing',
        'second',
        'n', // declines "Run live against this non-localhost target?"
        '/budget',
        '/exit',
      ]);

      await runReplSession(baseOptions(io, stdin, fakeConfig(), firstDir, cwd));

      const output = io.lines.join('');
      // The second target's summary is shown once, as part of the
      // live-confirmation prompt itself (by design, so the user can
      // see what they're declining) — but a *successful* switch would
      // reprint it a second time right after (handleTargetCommand's
      // own confirmation header), which this decline never reaches.
      expect(output.match(/Target: http:\/\/localhost\.:2/g)).toHaveLength(1);
      expect(output).toContain('Target: http://127.0.0.1:1');
    });
  });
});
