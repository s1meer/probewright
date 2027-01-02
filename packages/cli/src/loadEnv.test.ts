import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEnvLocal, parseEnvFile } from './loadEnv.js';

describe('parseEnvFile', () => {
  it('parses KEY=VALUE lines', () => {
    expect(parseEnvFile('FOO=bar\nBAZ=qux')).toEqual({
      FOO: 'bar',
      BAZ: 'qux',
    });
  });

  it('ignores blank lines and #-comments', () => {
    expect(
      parseEnvFile('# a comment\n\nFOO=bar\n  # indented comment\n'),
    ).toEqual({
      FOO: 'bar',
    });
  });

  it('strips matching single or double quotes from the value', () => {
    expect(parseEnvFile('FOO="bar"\nBAZ=\'qux\'')).toEqual({
      FOO: 'bar',
      BAZ: 'qux',
    });
  });

  it('ignores a line with no "=" or an invalid key', () => {
    expect(parseEnvFile('not a valid line\n1FOO=bar')).toEqual({});
  });
});

describe('loadEnvLocal', () => {
  let dir: string;

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    delete process.env.PROBEWRIGHT_TEST_LOAD_ENV;
  });

  it('sets a variable from .env.local when not already set', () => {
    dir = mkdtempSync(join(tmpdir(), 'probewright-loadenv-'));
    writeFileSync(
      join(dir, '.env.local'),
      'PROBEWRIGHT_TEST_LOAD_ENV=from-file\n',
    );
    delete process.env.PROBEWRIGHT_TEST_LOAD_ENV;

    loadEnvLocal(dir);

    expect(process.env.PROBEWRIGHT_TEST_LOAD_ENV).toBe('from-file');
  });

  it('never overwrites a variable already set in the environment', () => {
    dir = mkdtempSync(join(tmpdir(), 'probewright-loadenv-'));
    writeFileSync(
      join(dir, '.env.local'),
      'PROBEWRIGHT_TEST_LOAD_ENV=from-file\n',
    );
    process.env.PROBEWRIGHT_TEST_LOAD_ENV = 'from-real-env';

    loadEnvLocal(dir);

    expect(process.env.PROBEWRIGHT_TEST_LOAD_ENV).toBe('from-real-env');
  });

  it('does nothing when .env.local does not exist', () => {
    dir = mkdtempSync(join(tmpdir(), 'probewright-loadenv-'));
    delete process.env.PROBEWRIGHT_TEST_LOAD_ENV;

    expect(() => loadEnvLocal(dir)).not.toThrow();
    expect(process.env.PROBEWRIGHT_TEST_LOAD_ENV).toBeUndefined();
  });
});
