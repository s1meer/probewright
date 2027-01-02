import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { load } from 'js-yaml';
import { parseQaConfig, parseQaFile } from '@probewright/core';
import { KNOWN_RULE_NAMES } from '@probewright/runner';
import { initCommand, type InitIO } from './init.js';

function collectingIO(): InitIO & { lines: string[]; errLines: string[] } {
  const lines: string[] = [];
  const errLines: string[] = [];
  return {
    lines,
    errLines,
    stdout: (line) => lines.push(line),
    stderr: (line) => errLines.push(line),
  };
}

describe('initCommand', () => {
  let parent: string;

  beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), 'probewright-init-'));
  });

  afterEach(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  it('scaffolds a fresh, not-yet-existing directory', () => {
    const dir = join(parent, 'new-suite');
    const io = collectingIO();

    const code = initCommand(dir, {}, io);

    expect(code).toBe(0);
    expect(io.errLines).toEqual([]);
    const output = io.lines.join('');
    expect(output).toContain('probewright.config');
    expect(output).toContain('home.qa.md');
    expect(output).toContain('login.qa.md');
    expect(output).toContain(`probewright run ${dir}`);
  });

  it('writes a probewright.config that parses cleanly', () => {
    const dir = join(parent, 'config-check');
    initCommand(dir, {}, collectingIO());

    const raw = load(readFileSync(join(dir, 'probewright.config'), 'utf8'));
    const config = parseQaConfig(raw);
    expect(config.baseUrl).toBe('http://localhost:3000');
    expect(config.scope.allowedHosts).toEqual(['localhost']);
    expect(config.models.planner.provider).toBe('fake');
  });

  it('writes *.qa.md starter files that parse into real tests', () => {
    const dir = join(parent, 'qa-check');
    initCommand(dir, {}, collectingIO());

    const home = parseQaFile(readFileSync(join(dir, 'home.qa.md'), 'utf8'), {
      knownRuleNames: KNOWN_RULE_NAMES,
    });
    expect(home.tests).toHaveLength(1);
    expect(home.tests[0]!.steps.length).toBeGreaterThan(0);
    expect(home.tests[0]!.steps[0]!.expects.length).toBeGreaterThan(0);

    const login = parseQaFile(readFileSync(join(dir, 'login.qa.md'), 'utf8'), {
      knownRuleNames: KNOWN_RULE_NAMES,
    });
    expect(login.tests).toHaveLength(1);
    expect(login.tests[0]!.steps.length).toBeGreaterThan(0);
  });

  it('succeeds into an existing, empty directory without --force', () => {
    const dir = join(parent, 'empty-dir');
    mkdirSync(dir);
    const io = collectingIO();

    const code = initCommand(dir, {}, io);

    expect(code).toBe(0);
    expect(io.errLines).toEqual([]);
  });

  it('refuses an existing, non-empty directory without --force', () => {
    const dir = join(parent, 'occupied');
    mkdirSync(dir);
    writeFileSync(join(dir, 'keep.txt'), 'pre-existing\n');
    const io = collectingIO();

    const code = initCommand(dir, {}, io);

    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('already exists and is not empty');
    expect(io.errLines.join('')).toContain('--force');
    expect(io.lines).toEqual([]);
  });

  it('scaffolds into a non-empty directory when --force is given', () => {
    const dir = join(parent, 'occupied-forced');
    mkdirSync(dir);
    writeFileSync(join(dir, 'keep.txt'), 'pre-existing\n');
    const io = collectingIO();

    const code = initCommand(dir, { force: true }, io);

    expect(code).toBe(0);
    expect(readFileSync(join(dir, 'keep.txt'), 'utf8')).toBe('pre-existing\n');
    expect(readFileSync(join(dir, 'probewright.config'), 'utf8')).toContain(
      'baseUrl:',
    );
  });

  it('refuses when <dir> already exists as a file', () => {
    const filePath = join(parent, 'not-a-dir');
    writeFileSync(filePath, 'just a file\n');
    const io = collectingIO();

    const code = initCommand(filePath, {}, io);

    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain(
      'already exists and is not a directory',
    );
  });
});
