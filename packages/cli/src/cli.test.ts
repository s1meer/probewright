import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main, type CliIO } from './cli.js';

function closedStdin(): PassThrough {
  const stream = new PassThrough();
  stream.end();
  return stream;
}

function collectingIO(): CliIO & { lines: string[]; errLines: string[] } {
  const lines: string[] = [];
  const errLines: string[] = [];
  return {
    lines,
    errLines,
    stdout: (line) => lines.push(line),
    stderr: (line) => errLines.push(line),
  };
}

describe('main', () => {
  let cwd: string;

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'probewright-cli-'));
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it('--help prints usage and exits 0', async () => {
    const io = collectingIO();
    const code = await main(['--help'], io, cwd);
    expect(code).toBe(0);
    expect(io.lines.join('')).toContain('Usage:');
    expect(io.lines.join('')).toContain('probewright run');
  });

  it('-h prints usage and exits 0', async () => {
    const io = collectingIO();
    const code = await main(['-h'], io, cwd);
    expect(code).toBe(0);
    expect(io.lines.join('')).toContain('Usage:');
  });

  it('--version prints the version and exits 0', async () => {
    const io = collectingIO();
    const code = await main(['--version'], io, cwd);
    expect(code).toBe(0);
    expect(io.lines.join('').trim()).toBe('0.1.0');
  });

  it('-v prints the version and exits 0', async () => {
    const io = collectingIO();
    const code = await main(['-v'], io, cwd);
    expect(code).toBe(0);
    expect(io.lines.join('').trim()).toBe('0.1.0');
  });

  it('rejects an unknown command', async () => {
    const io = collectingIO();
    const code = await main(['bogus'], io, cwd);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('Unknown command "bogus"');
  });

  it('launches interactive mode on no args at all, not "unknown command"', async () => {
    const io = collectingIO();
    const code = await main([], io, cwd, closedStdin());
    // Closed stdin means the interactive mode's first question gets an
    // empty answer immediately — this only asserts that empty argv
    // reaches runInteractive at all, not any deeper interactive
    // behavior (covered by interactive.test.ts).
    expect(code).toBe(1);
    expect(io.errLines.join('')).not.toContain('Unknown command');
    expect(io.errLines.join('')).toContain('expected "new" or "existing"');
  });

  it('rejects "run" with no directory argument', async () => {
    const io = collectingIO();
    const code = await main(['run'], io, cwd);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('Usage: probewright run');
  });

  it('rejects "run" with a dangling --model flag and no value', async () => {
    const io = collectingIO();
    const code = await main(['run', 'somedir', '--model'], io, cwd);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('Usage: probewright run');
  });

  it('rejects "run" with a dangling --out flag and no value', async () => {
    const io = collectingIO();
    const code = await main(['run', 'somedir', '--out'], io, cwd);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('Usage: probewright run');
  });

  it('accepts "run" with a --live flag (parses it, doesn\'t hit the usage error)', async () => {
    const io = collectingIO();
    const code = await main(['run', join(cwd, 'missing'), '--live'], io, cwd);
    // Fails later (no probewright.config at that path) — the point here
    // is only that --live itself parsed, never tripping "Usage: ...".
    expect(code).toBe(1);
    expect(io.errLines.join('')).not.toContain('Usage: probewright run');
    expect(io.errLines.join('')).toContain('probewright.config');
  });

  it('rejects "run" with an unrecognized flag', async () => {
    const io = collectingIO();
    const code = await main(['run', 'somedir', '--bogus'], io, cwd);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('Usage: probewright run');
  });

  it('rejects "run" with two positional directory arguments', async () => {
    const io = collectingIO();
    const code = await main(['run', 'dir-one', 'dir-two'], io, cwd);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('Usage: probewright run');
  });

  it('rejects "init" with no directory argument', async () => {
    const io = collectingIO();
    const code = await main(['init'], io, cwd);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('Usage: probewright init');
  });

  it('rejects "init" with an unrecognized flag', async () => {
    const io = collectingIO();
    const code = await main(['init', 'somedir', '--bogus'], io, cwd);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('Usage: probewright init');
  });

  it('rejects "init" with two positional directory arguments', async () => {
    const io = collectingIO();
    const code = await main(['init', 'dir-one', 'dir-two'], io, cwd);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('Usage: probewright init');
  });

  it('dispatches "init" with a directory argument and scaffolds it', async () => {
    const io = collectingIO();
    const dir = join(cwd, 'scaffolded');
    const code = await main(['init', dir], io, cwd);
    expect(code).toBe(0);
    expect(io.lines.join('')).toContain('probewright.config');
  });

  it('dispatches "init" with --force', async () => {
    const io = collectingIO();
    const dir = join(cwd, 'scaffolded-force');
    const code = await main(['init', dir, '--force'], io, cwd);
    expect(code).toBe(0);
    expect(io.lines.join('')).toContain('probewright.config');
  });

  it('loads .env.local from cwd before dispatching to "run"', async () => {
    writeFileSync(
      join(cwd, '.env.local'),
      'PROBEWRIGHT_TEST_CLI_LOAD_ENV=from-file\n',
    );
    delete process.env.PROBEWRIGHT_TEST_CLI_LOAD_ENV;

    const io = collectingIO();
    // Points "run" at a directory with no probewright.config — it'll
    // fail fast, which is fine: this test only cares that cwd's
    // .env.local was loaded into process.env before that happened.
    await main(['run', join(cwd, 'missing')], io, cwd);

    expect(process.env.PROBEWRIGHT_TEST_CLI_LOAD_ENV).toBe('from-file');
    delete process.env.PROBEWRIGHT_TEST_CLI_LOAD_ENV;
  });

  it('loads .env.local from cwd before dispatching to interactive mode too', async () => {
    writeFileSync(
      join(cwd, '.env.local'),
      'PROBEWRIGHT_TEST_CLI_LOAD_ENV=from-file\n',
    );
    delete process.env.PROBEWRIGHT_TEST_CLI_LOAD_ENV;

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
    const stdin = new PassThrough();
    stdin.end('existing\n1\n');

    // The run itself still fails (127.0.0.1:1 refuses the connection)
    // — irrelevant here. The point is that the env var from .env.local
    // is already in process.env by the time the interactive flow (and
    // the fake-adapter run it drives) runs at all, the same as "run"
    // above.
    await main([], io, cwd, stdin);

    expect(process.env.PROBEWRIGHT_TEST_CLI_LOAD_ENV).toBe('from-file');
    delete process.env.PROBEWRIGHT_TEST_CLI_LOAD_ENV;
  });
});
