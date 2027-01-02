import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface TraceSubresourceHit {
  host: string;
  count: number;
}

export type TraceEntry =
  | { batch: 'refused'; index: number; reason: string }
  | {
      batch: 'accepted';
      warnings?: string[];
      // Every subresourceHosts host actually contacted this run, with a
      // request count — an unexpected host shows up here even though
      // it's never a violation (Week 5 Round 3a).
      subresourceHosts?: TraceSubresourceHit[];
    };

export async function writeTrace(
  traceDir: string,
  entry: TraceEntry,
): Promise<string> {
  await mkdir(traceDir, { recursive: true });
  const tracePath = join(traceDir, 'trace.json');
  await writeFile(tracePath, JSON.stringify(entry, null, 2) + '\n');
  return tracePath;
}
