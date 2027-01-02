import type { QaConfig } from '@probewright/core';
import { splitModelOverride, type RunTestSummary } from './run.js';
import {
  enterTarget,
  formatBudgetLine,
  formatTargetSummary,
  pickOrCreateTarget,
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

// Mutable for the session's lifetime: /target replaces dir/config/live
// in place; /model replaces config.models in place. liveDecisions/cwd/
// today persist across either unchanged. runs accumulates every goal
// run this session, for /runs.
interface ReplState {
  cwd: string;
  today: string;
  dir: string;
  config: QaConfig;
  live: boolean;
  liveDecisions: LiveDecisions;
  runs: RunTestSummary[];
}

const HELP_TEXT = `Commands:
  /help     Show this list
  /target   Switch to a different target, or create a new one
  /model    List this target's configured model adapters, switch for this session
  /budget   Show the current target's budgets
  /runs     Show this session's results so far
  /agent    Autonomous scanning (not yet available)
  /exit     End the session
Anything else is run as a plain-English goal against the current target.
`;

// Switches to a different target, or creates one — reusing the exact
// same pick-or-create flow session start uses (pickOrCreateTarget),
// then the same once-per-dir-per-session live gate (enterTarget,
// sharing this session's liveDecisions map: switching back to an
// already-decided target, including an already-declined one, never
// re-asks). A cancelled or failed switch (no dir picked, or the gate
// declines/the config can't load) leaves the session on whatever
// target it already had — never half-switched.
async function handleTargetCommand(
  state: ReplState,
  prompter: Prompter,
  io: InteractiveIO,
): Promise<void> {
  const dir = await pickOrCreateTarget(prompter, io, state.cwd, state.today);
  if (dir === undefined) return;

  const entered = await enterTarget(prompter, io, dir, state.liveDecisions);
  if (entered === undefined) return;

  state.dir = dir;
  state.config = entered.config;
  state.live = entered.live;
  io.stdout(formatTargetSummary(state.config));
}

// Lists the current target's own configured planner/writer/judge
// model settings, then offers a session-only override — the exact
// same provider/model merge "probewright run --model" already does
// (splitModelOverride, reused rather than reimplemented), just kept
// for the rest of this session instead of one run. Reads any key the
// chosen provider needs only from process.env, already populated by
// the existing .env.local loader at session start — this command
// itself never asks for or handles a key.
async function handleModelCommand(
  state: ReplState,
  prompter: Prompter,
  io: InteractiveIO,
): Promise<void> {
  const { planner, writer, judge } = state.config.models;
  io.stdout('Configured models:\n');
  io.stdout(`  planner: ${planner.provider}/${planner.model}\n`);
  io.stdout(`  writer: ${writer.provider}/${writer.model}\n`);
  io.stdout(`  judge: ${judge.provider}/${judge.model}\n`);

  const answer = (
    (await prompter.ask(
      'Switch to provider/model for this session (blank to keep current): ',
    )) ?? ''
  ).trim();
  if (answer === '') return;

  const override = splitModelOverride(answer);
  if (override === undefined) {
    io.stderr(`--model must be "provider/model", got "${answer}"\n`);
    return;
  }

  state.config = {
    ...state.config,
    models: {
      planner: { ...state.config.models.planner, ...override },
      writer: { ...state.config.models.writer, ...override },
      judge: { ...state.config.models.judge, ...override },
    },
  };
  io.stdout(
    `Switched to ${override.provider}/${override.model} for this session.\n`,
  );
}

function handleRunsCommand(state: ReplState, io: InteractiveIO): void {
  if (state.runs.length === 0) {
    io.stdout('No runs yet this session.\n');
    return;
  }
  state.runs.forEach((run, index) => {
    io.stdout(
      `${index + 1}. ${run.title} — ${run.status} (cost $${run.costUsd.toFixed(6)})\n`,
    );
  });
}

async function handleSlashCommand(
  command: string,
  state: ReplState,
  prompter: Prompter,
  io: InteractiveIO,
): Promise<boolean> {
  switch (command) {
    case '/exit':
      return true;
    case '/help':
      io.stdout(HELP_TEXT);
      return false;
    case '/target':
      await handleTargetCommand(state, prompter, io);
      return false;
    case '/model':
      await handleModelCommand(state, prompter, io);
      return false;
    case '/budget':
      io.stdout(formatBudgetLine(state.config));
      return false;
    case '/agent':
      // Registered on purpose, not a stub of anything: the autonomous
      // agent (packages/runner/src/agent/) doesn't have a scan/emit
      // entry point yet — R2 (worker roles) and R3 (emit + a
      // probewright scan CLI) land in later rounds. This just names
      // that, so /agent isn't "Unknown command" in the meantime.
      io.stdout('autonomous scan arrives after agent R3\n');
      return false;
    case '/runs':
      handleRunsCommand(state, io);
      return false;
    default:
      io.stderr(`Unknown command: ${command} (try /help)\n`);
      return false;
  }
}

// A plain-English line: runs it as one ad hoc goal through the
// existing runner (goal.ts's runGoal — which itself drives the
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
// and scan.mode — read-only) once at the start, and again after any
// successful /target switch.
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
      const shouldExit = await handleSlashCommand(trimmed, state, prompter, io);
      if (shouldExit) break;
      continue;
    }

    await handleGoal(trimmed, state, prompter, io);
  }

  return 0;
}
