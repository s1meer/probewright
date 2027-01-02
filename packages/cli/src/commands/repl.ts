import type { QaConfig } from '@probewright/core';
import type { RunTestSummary } from './run.js';
import {
  formatTargetSummary,
  type InteractiveIO,
  type LiveDecisions,
} from './interactive.js';
import type { Prompter } from './prompt.js';
import { offerSaveAsTest, runGoal } from './goal.js';

export interface RunReplSessionOptions {
  prompter: Prompter;
  io: InteractiveIO;
  cwd: string;
  /** ISO date string for authorizedBy on any /target-created target. */
  today: string;
  dir: string;
  config: QaConfig;
  live: boolean;
  liveDecisions: LiveDecisions;
}

// Mutable for the session's lifetime — /target (a later round's item)
// replaces dir/config/live in place; liveDecisions/cwd/today persist
// across that switch unchanged. runs accumulates every goal run this
// session, for a later round's /runs.
interface ReplState {
  cwd: string;
  today: string;
  dir: string;
  config: QaConfig;
  live: boolean;
  liveDecisions: LiveDecisions;
  runs: RunTestSummary[];
}

async function handleSlashCommand(
  command: string,
  io: InteractiveIO,
): Promise<boolean> {
  if (command === '/exit') {
    return true;
  }
  io.stderr(`Unknown command: ${command}\n`);
  return false;
}

// A plain-English line (item 2): runs it as one ad hoc goal through
// the existing runner (goal.ts's runGoal — which itself drives the
// existing parseQaFile/runCommand path, nothing new), records the
// result, then offers to save exactly what ran into the target
// folder. runGoal already reports the PASS/FAIL/UNVERIFIED + cost
// line itself (it's runCommand's own, unchanged output) — nothing
// else to print here on success. A run that never produced a result
// at all (e.g. a real model's API key missing; runCommand already
// reported that) skips both the recording and the save offer.
async function handleGoal(
  goal: string,
  state: ReplState,
  prompter: Prompter,
  io: InteractiveIO,
): Promise<void> {
  const summary = await runGoal(goal, state.config, state.live, io);
  if (summary === undefined) return;
  state.runs.push(summary);
  await offerSaveAsTest(prompter, io, state.dir, goal);
}

// The persistent probewright> loop: stays open until /exit or Ctrl+D
// (EOF — prompter.ask returns null, distinct from a typed blank line,
// which just re-prompts). Prints a header (target, model, budget,
// and scan.mode — read-only) once at the start.
export async function runReplSession(
  options: RunReplSessionOptions,
): Promise<number> {
  const { prompter, io } = options;
  const state: ReplState = {
    cwd: options.cwd,
    today: options.today,
    dir: options.dir,
    config: options.config,
    live: options.live,
    liveDecisions: options.liveDecisions,
    runs: [],
  };

  io.stdout(formatTargetSummary(state.config));

  for (;;) {
    const line = await prompter.ask('probewright> ');
    if (line === null) break;

    const trimmed = line.trim();
    if (trimmed === '') continue;

    if (trimmed.startsWith('/')) {
      const shouldExit = await handleSlashCommand(trimmed, io);
      if (shouldExit) break;
      continue;
    }

    await handleGoal(trimmed, state, prompter, io);
  }

  return 0;
}
