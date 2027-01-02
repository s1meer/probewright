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
  listExampleFolders,
  matchExampleFolder,
  runInteractive,
  slugifyHost,
  type InteractiveIO,
} from './interactive.js';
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

// Feeds one queued answer per setImmediate tick rather than writing
// them all up front: readline drops every buffered line past the
// first if several arrive before anything is listening for them (it
// processes a whole available chunk synchronously the instant data
// arrives, but runInteractive only calls the *next* ask() — which is
// what starts listening for the next line — after the previous one's
// promise microtask resolves, one tick sooner than setImmediate). One
// line per macrotask tick reliably lines each answer up with the
// question it's meant to answer, matching how a real human types one
// line at a time anyway.
function scriptedStdin(answers: string[]): PassThrough {
  const stream = new PassThrough();
  const queue = [...answers];
  function feedNext(): void {
    const next = queue.shift();
    if (next === undefined) return;
    stream.write(`${next}\n`);
    setImmediate(feedNext);
  }
  setImmediate(feedNext);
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
    'existing: lists, picks by number, and runs the chosen folder',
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
      const stdin = scriptedStdin(['existing', '1']);

      const code = await runInteractive({ cwd, io, stdin });

      // The run itself fails (127.0.0.1:1 refuses the connection), but
      // that's the existing "run" pipeline's own outcome, not this
      // flow's concern — the point here is that it actually dispatched
      // to runCommand against the picked folder at all.
      expect(code).toBe(1);
      expect(io.lines.join('')).toContain('Using model: fake/fake');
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
    'new: authorized flow scaffolds under examples/<slug> with the real answers, then runs it',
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
        // It actually ran against the real local server, not just
        // scaffolded: a model line proves driveQaTest was reached.
        expect(io.lines.join('')).toContain('Using model: fake/fake');
        expect(typeof code).toBe('number');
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
});
