import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dump } from 'js-yaml';
import type { QaConfig } from '@probewright/core';
import { runCommand, type RunIO, type RunTestSummary } from './run.js';
import type { Prompter } from './prompt.js';

const GOAL_QA_FILENAME = 'goal.qa.md';

// A minimal, parser-valid .qa.md: front matter just needs to be a
// non-empty YAML mapping (an empty "---\n---\n" parses to undefined,
// not {}) — vars: {} satisfies that without claiming any actual
// vars/secrets the goal doesn't use. The whole typed line becomes
// both the test's title and its one step's instruction, verbatim —
// no splitting, no NLP: the model (real or fake) is what turns this
// one English instruction into one Action, exactly like any other
// .qa.md step already works.
export function synthesizeGoalQaMd(goal: string): string {
  return `---\nvars: {}\n---\n## ${goal}\n\n1. ${goal}\n`;
}

// kebab-cases arbitrary English into a filesystem-safe basename, same
// pattern as interactive.ts's slugifyHost — capped at 40 chars so a
// long goal doesn't produce an unwieldy filename, with any trailing
// dash that truncation left stripped too.
export function slugifyGoal(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug === '' ? 'goal' : slug;
}

// "<base>.qa.md", or "<base>-2.qa.md", "-3", ... for the first name
// not already present in dir.
export function uniqueQaMdFilename(dir: string, base: string): string {
  let candidate = `${base}.qa.md`;
  for (let n = 2; existsSync(join(dir, candidate)); n++) {
    candidate = `${base}-${n}.qa.md`;
  }
  return candidate;
}

// Runs one ad hoc English goal through the existing, unchanged runner:
// a fresh scratch directory gets the session's own config (serialized
// back to YAML — not the on-disk file, since a /model override this
// session only ever lives in memory) plus the one synthesized test,
// then runCommand runs it exactly as it would any saved *.qa.md file
// — "via the existing parser path... existing runner", not a second
// execution mechanism. --out is how the structured PASS/FAIL/
// UNVERIFIED + cost result comes back without scraping printed text.
// Always cleans up the scratch directory; returns undefined only if
// runCommand itself never got as far as writing a result at all (e.g.
// a real model's API key is missing) — it has already reported that
// error to io itself in that case.
export async function runGoal(
  goal: string,
  config: QaConfig,
  live: boolean,
  io: RunIO,
): Promise<RunTestSummary | undefined> {
  const scratchDir = mkdtempSync(join(tmpdir(), 'probewright-goal-'));
  try {
    writeFileSync(join(scratchDir, 'probewright.config'), dump(config));
    writeFileSync(join(scratchDir, GOAL_QA_FILENAME), synthesizeGoalQaMd(goal));
    const outDir = join(scratchDir, 'out');
    await runCommand(scratchDir, { live, out: outDir }, io);
    try {
      const raw = readFileSync(join(outDir, 'results.json'), 'utf8');
      const parsed = JSON.parse(raw) as { summaries: RunTestSummary[] };
      return parsed.summaries[0];
    } catch {
      return undefined;
    }
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
}

// Saves the exact content that was just run (byte-for-byte, via the
// same synthesizeGoalQaMd) into the real target dir — "save as test"
// means save what ran, not a reinterpreted or embellished version.
export async function offerSaveAsTest(
  prompter: Prompter,
  io: RunIO,
  dir: string,
  goal: string,
): Promise<void> {
  const save = await prompter.askYesNo('Save as test?', false);
  if (!save) return;
  const filename = uniqueQaMdFilename(dir, slugifyGoal(goal));
  writeFileSync(join(dir, filename), synthesizeGoalQaMd(goal));
  io.stdout(`Saved as ${filename}\n`);
}
