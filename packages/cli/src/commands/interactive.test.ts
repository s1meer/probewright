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
import { load } from 'js-yaml';
import { parseQaConfig } from '@probewright/core';
import { createServer } from '@probewright/demo-app';
import {
  applyNewTargetAnswers,
  buildAuthorizedBy,
  enterTarget,
  formatTargetSummary,
  listExampleFolders,
  matchExampleFolder,
  runInteractive,
  slugifyHost,
  type InteractiveIO,
  type LiveDecisions,
} from './interactive.js';
import { createPrompter } from './prompt.js';
import { initCommand } from './init.js';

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

// All answers pre-loaded in one write, matching a real
// `echo -e "a\nb\nc" | probewright` — prompt.ts's async-iterator-based
// createPrompter buffers correctly regardless of when each ask() call
// happens, unlike a naive rl.question()-per-call approach (see
// prompt.test.ts's own regression test for that).
function scriptedStdin(answers: string[]): PassThrough {
  const stream = new PassThrough();
  stream.end(answers.map((line) => `${line}\n`).join(''));
  return stream;
}

describe('pure helpers', () => {
  describe('listExampleFolders', () => {
    let parent: string;

    beforeEach(() => {
      parent = mkdtempSync(join(tmpdir(), 'probewright-interactive-'));
    });

    afterEach(() => {
      rmSync(parent, { recursive: true, force: true });
    });

    it('returns [] when examples/ does not exist', () => {
      expect(listExampleFolders(parent)).toEqual([]);
    });

    it('lists only directories, sorted, skipping loose files', () => {
      mkdirSync(join(parent, 'examples', 'zeta'), { recursive: true });
      mkdirSync(join(parent, 'examples', 'alpha'), { recursive: true });
      writeFileSync(join(parent, 'examples', 'loose.qa.md'), '---\n---\n');

      expect(listExampleFolders(parent)).toEqual(['alpha', 'zeta']);
    });
  });

  describe('matchExampleFolder', () => {
    const folders = ['alpha', 'beta'];

    it('matches by 1-based index', () => {
      expect(matchExampleFolder('1', folders)).toBe('alpha');
      expect(matchExampleFolder('2', folders)).toBe('beta');
    });

    it('matches by exact name', () => {
      expect(matchExampleFolder('beta', folders)).toBe('beta');
    });

    it('returns undefined for an out-of-range index, a non-matching name, or blank', () => {
      expect(matchExampleFolder('0', folders)).toBeUndefined();
      expect(matchExampleFolder('3', folders)).toBeUndefined();
      expect(matchExampleFolder('gamma', folders)).toBeUndefined();
      expect(matchExampleFolder('', folders)).toBeUndefined();
    });
  });

  describe('slugifyHost', () => {
    it('kebab-cases a hostname into a safe directory name', () => {
      expect(slugifyHost('codezoner.in')).toBe('codezoner-in');
      expect(slugifyHost('sameerray.com.np')).toBe('sameerray-com-np');
      expect(slugifyHost('127.0.0.1')).toBe('127-0-0-1');
    });
  });

  describe('buildAuthorizedBy', () => {
    it('includes the name and the date', () => {
      expect(buildAuthorizedBy('Jane Doe', '2027-01-02')).toBe(
        'Jane Doe, confirmed authorized via interactive prompt, 2027-01-02',
      );
    });
  });

  describe('formatTargetSummary', () => {
    it('includes baseUrl, allowedHosts, authorizedBy, model, and budgets', () => {
      const config = parseQaConfig({
        baseUrl: 'https://example.com',
        scope: { allowedHosts: ['example.com'], authorizedBy: 'Jane Doe' },
        budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
        models: {
          planner: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
          writer: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
          judge: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
        },
      });

      const summary = formatTargetSummary(config);

      expect(summary).toContain('Target: https://example.com');
      expect(summary).toContain('allowedHosts: example.com');
      expect(summary).toContain('authorizedBy: Jane Doe');
      expect(summary).toContain('Model: gemini/gemini-3.5-flash-lite');
      expect(summary).toContain('maxStepsPerRun=40');
      expect(summary).toContain('maxActionsPerBatch=8');
      expect(summary).toContain('Mode: off');
      expect(summary).not.toContain('subresourceHosts');
      expect(summary).not.toContain('maxTokensPerRun');
      expect(summary).not.toContain('maxCostUsd');
    });

    it('includes subresourceHosts, maxTokensPerRun, and maxCostUsd when set', () => {
      const config = parseQaConfig({
        baseUrl: 'https://example.com',
        scope: {
          allowedHosts: ['example.com'],
          authorizedBy: 'Jane Doe',
          subresourceHosts: ['fonts.example.com'],
        },
        budgets: {
          maxStepsPerRun: 40,
          maxActionsPerBatch: 8,
          maxTokensPerRun: 20000,
          maxCostUsd: 0.5,
        },
        models: {
          planner: {
            provider: 'gemini',
            model: 'gemini-3.5-flash-lite',
            costPerInputTokenUsd: 0.0000003,
            costPerOutputTokenUsd: 0.0000025,
          },
          writer: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
          judge: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
        },
      });

      const summary = formatTargetSummary(config);

      expect(summary).toContain('subresourceHosts: fonts.example.com');
      expect(summary).toContain('maxTokensPerRun=20000');
      expect(summary).toContain('maxCostUsd=0.5');
    });
  });

  describe('enterTarget', () => {
    let parent: string;

    beforeEach(() => {
      parent = mkdtempSync(join(tmpdir(), 'probewright-interactive-'));
    });

    afterEach(() => {
      rmSync(parent, { recursive: true, force: true });
    });

    it('reports cleanly when the target has no loadable config', async () => {
      const dir = join(parent, 'no-config');
      mkdirSync(dir, { recursive: true });
      const io = collectingIO();
      const prompter = createPrompter(new PassThrough(), io.stdout);
      const liveDecisions: LiveDecisions = new Map();

      const result = await enterTarget(prompter, io, dir, liveDecisions);

      expect(result).toBeUndefined();
      expect(io.errLines.join('')).toContain('probewright.config');
      prompter.close();
    });

    it('asks once per dir, then reuses the cached decision — including a cached decline — on re-entry', async () => {
      const dir = join(parent, 'examples', 'demo');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'probewright.config'),
        [
          'baseUrl: http://localhost.:1',
          'scope:',
          '  allowedHosts: ["localhost."]',
          '  authorizedBy: tester',
          'models:',
          '  planner: { provider: fake, model: fake }',
          '  writer: { provider: fake, model: fake }',
          '  judge: { provider: fake, model: fake }',
        ].join('\n'),
      );

      const io = collectingIO();
      const stdin = new PassThrough();
      stdin.end('n\n'); // only one answer queued — a 2nd ask would hang/EOF
      const prompter = createPrompter(stdin, io.stdout);
      const liveDecisions: LiveDecisions = new Map();

      const first = await enterTarget(prompter, io, dir, liveDecisions);
      expect(first).toBeUndefined(); // declined
      expect(io.lines.join('')).toContain(
        'Run live against this non-localhost target?',
      );

      io.lines.length = 0;
      io.errLines.length = 0;
      const second = await enterTarget(prompter, io, dir, liveDecisions);

      expect(second).toBeUndefined();
      // No second question asked — the decline is cached, re-entry just
      // reports it without touching the prompter again.
      expect(io.lines.join('')).not.toContain('Run live against');
      expect(io.errLines.join('')).toContain('already declined');
      prompter.close();
    });
  });

  describe('applyNewTargetAnswers', () => {
    let parent: string;

    beforeEach(() => {
      parent = mkdtempSync(join(tmpdir(), 'probewright-interactive-'));
    });

    afterEach(() => {
      rmSync(parent, { recursive: true, force: true });
    });

    it('rewrites baseUrl/allowedHosts/authorizedBy in every scaffolded file', () => {
      const dir = join(parent, 'target');
      initCommand(dir, {}, { stdout: () => {}, stderr: () => {} });

      applyNewTargetAnswers(dir, {
        url: 'https://example.com/',
        hostname: 'example.com',
        authorizedBy:
          'Jane "JD" Doe, confirmed authorized via interactive prompt, 2027-01-02',
      });

      const config = parseQaConfig(
        load(readFileSync(join(dir, 'probewright.config'), 'utf8')),
      );
      expect(config.baseUrl).toBe('https://example.com/');
      expect(config.scope.allowedHosts).toEqual(['example.com']);
      expect(config.scope.authorizedBy).toBe(
        'Jane "JD" Doe, confirmed authorized via interactive prompt, 2027-01-02',
      );

      const homeFrontMatter = readFileSync(join(dir, 'home.qa.md'), 'utf8');
      expect(homeFrontMatter).toContain('baseUrl: https://example.com/');
      expect(homeFrontMatter).toContain(
        'authorizedBy: "Jane \\"JD\\" Doe, confirmed authorized via interactive prompt, 2027-01-02"',
      );
    });
  });
});

describe('runInteractive', () => {
  let cwd: string;

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'probewright-interactive-'));
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it(
    'existing: lists, picks by number, and enters the REPL session for it',
    async () => {
      const dir = join(cwd, 'examples', 'demo');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'probewright.config'),
        [
          'baseUrl: http://127.0.0.1:1',
          'scope:',
          '  allowedHosts: ["127.0.0.1"]',
          '  authorizedBy: tester',
          'models:',
          '  planner: { provider: fake, model: fake }',
          '  writer: { provider: fake, model: fake }',
          '  judge: { provider: fake, model: fake }',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'home.qa.md'),
        [
          '---',
          'vars:',
          '  x: "1"',
          '---',
          '## A test',
          '',
          '1. Navigate to /',
        ].join('\n'),
      );

      const io = collectingIO();
      // No run happens from picking a target alone anymore — that's
      // the REPL's own job (repl.test.ts) once a goal or a saved test
      // is actually run inside the session. /exit here just proves
      // the session was reached at all, with the right header.
      const stdin = scriptedStdin(['existing', '1', '/exit']);

      const code = await runInteractive({ cwd, io, stdin });

      expect(code).toBe(0);
      expect(io.lines.join('')).toContain('Target: http://127.0.0.1:1');
      expect(io.lines.join('')).toContain('Model: fake/fake');
      expect(io.lines.join('')).toContain('probewright> ');
    },
    TIMEOUT_MS,
  );

  it('existing: reports cleanly when examples/ has no folders', async () => {
    const io = collectingIO();
    const stdin = scriptedStdin(['existing']);

    const code = await runInteractive({ cwd, io, stdin });

    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('No folders found');
  });

  it('existing: reports cleanly on a pick that matches nothing', async () => {
    mkdirSync(join(cwd, 'examples', 'demo'), { recursive: true });
    const io = collectingIO();
    const stdin = scriptedStdin(['existing', 'not-a-real-folder']);

    const code = await runInteractive({ cwd, io, stdin });

    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain(
      '"not-a-real-folder" does not match',
    );
  });

  it('new: declining authorization stops before scaffolding anything', async () => {
    const io = collectingIO();
    const stdin = scriptedStdin(['new', 'https://example.com', 'n']);

    const code = await runInteractive({ cwd, io, stdin });

    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('only tests sites you own');
    expect(existsSync(join(cwd, 'examples'))).toBe(false);
  });

  it('new: rejects an invalid URL without scaffolding anything', async () => {
    const io = collectingIO();
    const stdin = scriptedStdin(['new', 'not a url']);

    const code = await runInteractive({ cwd, io, stdin });

    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('is not a valid URL');
    expect(existsSync(join(cwd, 'examples'))).toBe(false);
  });

  it('new: stops cleanly when the scaffold target already exists and is non-empty', async () => {
    const dir = join(cwd, 'examples', 'example-com');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'keep.txt'), 'pre-existing\n');

    const io = collectingIO();
    const stdin = scriptedStdin(['new', 'https://example.com', 'y', 'Jane']);

    const code = await runInteractive({ cwd, io, stdin });

    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('already exists and is not empty');
    // initCommand's own refusal, not overwritten by this flow.
    expect(readFileSync(join(dir, 'keep.txt'), 'utf8')).toBe('pre-existing\n');
  });

  it(
    'new: authorized flow scaffolds under examples/<slug> with the real answers, then enters the REPL',
    async () => {
      const server = createServer();
      const port = await listen(server);
      try {
        const io = collectingIO();
        const stdin = scriptedStdin([
          'new',
          `http://127.0.0.1:${port}`,
          'y',
          'Jane Doe',
          '/exit',
        ]);

        const code = await runInteractive({
          cwd,
          io,
          stdin,
          today: '2027-01-02',
        });

        const dir = join(cwd, 'examples', '127-0-0-1');
        const config = parseQaConfig(
          load(readFileSync(join(dir, 'probewright.config'), 'utf8')),
        );
        expect(config.baseUrl).toBe(`http://127.0.0.1:${port}/`);
        expect(config.scope.allowedHosts).toEqual(['127.0.0.1']);
        expect(config.scope.authorizedBy).toBe(
          'Jane Doe, confirmed authorized via interactive prompt, 2027-01-02',
        );
        // Reached the REPL session for the freshly-scaffolded target,
        // not just the scaffold step — and cleanly exited via /exit.
        expect(io.lines.join('')).toContain(`Target: http://127.0.0.1:${port}`);
        expect(code).toBe(0);
      } finally {
        await close(server);
      }
    },
    TIMEOUT_MS,
  );

  it('rejects an unrecognized top-level answer', async () => {
    const io = collectingIO();
    const stdin = scriptedStdin(['sideways']);

    const code = await runInteractive({ cwd, io, stdin });

    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('expected "new" or "existing"');
  });

  describe('live confirmation for a non-localhost target', () => {
    // 'localhost.' (trailing dot: an explicit, absolute FQDN) is a
    // different string from 'localhost', so run.ts's isLocalHost
    // treats it as non-local — while still resolving to the loopback
    // server below exactly like 'localhost' would, with no real
    // network touched. This is what lets the "accepts" test prove
    // live: true actually reaches a real run without depending on any
    // actual external host.
    function nonLocalConfig(baseUrl: string): string {
      return [
        `baseUrl: ${baseUrl}`,
        'scope:',
        '  allowedHosts: ["localhost."]',
        '  authorizedBy: tester',
        'models:',
        '  planner: { provider: fake, model: fake }',
        '  writer: { provider: fake, model: fake }',
        '  judge: { provider: fake, model: fake }',
      ].join('\n');
    }

    it('skips the gate and falls through to runCommand when the config cannot be loaded at all', async () => {
      const dir = join(cwd, 'examples', 'demo');
      mkdirSync(dir, { recursive: true });
      // No probewright.config at all — tryLoadConfig fails, so the
      // gate is skipped entirely (live stays false) and runCommand
      // itself is the one that reports this, the same as it always
      // has for a missing config.
      const io = collectingIO();
      const stdin = scriptedStdin(['existing', '1']);

      const code = await runInteractive({ cwd, io, stdin });

      expect(code).toBe(1);
      expect(io.lines.join('')).not.toContain('Run live against');
      expect(io.errLines.join('')).toContain('probewright.config');
    });

    it('declines cleanly: asks, says no, never calls runCommand at all', async () => {
      const dir = join(cwd, 'examples', 'demo');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'probewright.config'),
        nonLocalConfig('http://localhost.:1'),
      );
      writeFileSync(
        join(dir, 'home.qa.md'),
        '---\nauthorizedBy: tester\n---\n## A test\n\n1. Navigate to /\n',
      );

      const io = collectingIO();
      const stdin = scriptedStdin(['existing', '1', 'n']);

      const code = await runInteractive({ cwd, io, stdin });

      expect(code).toBe(1);
      expect(io.lines.join('')).toContain(
        'Run live against this non-localhost target?',
      );
      expect(io.lines.join('')).toContain('Target: http://localhost.:1');
      expect(io.errLines.join('')).toContain('Not running live');
      // The decisive check: runCommand's own "Using model:" line never
      // appears, proving it was never invoked at all for this dir.
      expect(io.lines.join('')).not.toContain('Using model:');
    });

    it(
      'accepts: asks, says yes, and enters the REPL session (live-threading into an actual run is repl.test.ts)',
      async () => {
        const dir = join(cwd, 'examples', 'demo');
        mkdirSync(dir, { recursive: true });
        writeFileSync(
          join(dir, 'probewright.config'),
          nonLocalConfig('http://localhost.:1'),
        );
        writeFileSync(
          join(dir, 'home.qa.md'),
          '---\nauthorizedBy: tester\n---\n## Login page loads\n\n1. Navigate to /login\n',
        );

        const io = collectingIO();
        const stdin = scriptedStdin(['existing', '1', 'y', '/exit']);

        const code = await runInteractive({ cwd, io, stdin });

        expect(io.lines.join('')).toContain(
          'Run live against this non-localhost target?',
        );
        expect(io.lines.join('')).toContain('probewright> ');
        expect(code).toBe(0);
      },
      TIMEOUT_MS,
    );

    it('skips the confirmation gate entirely for a localhost target', async () => {
      const dir = join(cwd, 'examples', 'demo');
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, 'probewright.config'),
        [
          'baseUrl: http://127.0.0.1:1',
          'scope:',
          '  allowedHosts: ["127.0.0.1"]',
          '  authorizedBy: tester',
          'models:',
          '  planner: { provider: fake, model: fake }',
          '  writer: { provider: fake, model: fake }',
          '  judge: { provider: fake, model: fake }',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'home.qa.md'),
        '---\nauthorizedBy: tester\n---\n## A test\n\n1. Navigate to /\n',
      );

      const io = collectingIO();
      // Only 2 answers queued: picking the target enters the REPL
      // session directly (no live-gate question in between for a
      // localhost target), and the session's first probewright> ask()
      // then hits EOF immediately and ends cleanly — never hangs.
      const stdin = scriptedStdin(['existing', '1']);

      const code = await runInteractive({ cwd, io, stdin });

      expect(code).toBe(0);
      expect(io.lines.join('')).not.toContain('Run live against');
      expect(io.lines.join('')).toContain('probewright> ');
    });
  });
});
