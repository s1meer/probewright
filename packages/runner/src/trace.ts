import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export type TraceEntry =
  | { batch: 'refused'; index: number; reason: string }
  | { batch: 'accepted'; warnings?: string[] };

export async function writeTrace(
  traceDir: string,
  entry: TraceEntry,
): Promise<string> {
  await mkdir(traceDir, { recursive: true });
  const tracePath = join(traceDir, 'trace.json');
  await writeFile(tracePath, JSON.stringify(entry, null, 2) + '\n');
  return tracePath;
}
