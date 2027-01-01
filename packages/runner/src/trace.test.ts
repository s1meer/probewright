import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it, expect } from 'vitest';
import { writeTrace } from './trace.js';

let baseDir: string;

async function makeBaseDir(): Promise<string> {
  baseDir = await mkdtemp(join(tmpdir(), 'probewright-trace-'));
  return baseDir;
}

afterEach(async () => {
  await rm(baseDir, { recursive: true, force: true });
});

describe('writeTrace', () => {
  it('creates the directory recursively and writes pretty JSON with a trailing newline', async () => {
    const base = await makeBaseDir();
    const traceDir = join(base, 'missing', 'nested-traces');
    const entry = {
      batch: 'refused' as const,
      index: 2,
      reason: 'off-scope navigate: https://evil.example',
    };

    const tracePath = await writeTrace(traceDir, entry);

    expect(tracePath).toBe(join(traceDir, 'trace.json'));
    expect(await readFile(tracePath, 'utf8')).toBe(
      JSON.stringify(entry, null, 2) + '\n',
    );
  });

  it('overwrites an existing trace on rerun', async () => {
    const base = await makeBaseDir();
    const traceDir = join(base, 'traces');

    await writeTrace(traceDir, {
      batch: 'refused',
      index: 1,
      reason: 'off-scope navigate: https://evil.example',
    });
    const tracePath = await writeTrace(traceDir, { batch: 'accepted' });

    expect(JSON.parse(await readFile(tracePath, 'utf8'))).toEqual({
      batch: 'accepted',
    });
  });
});
