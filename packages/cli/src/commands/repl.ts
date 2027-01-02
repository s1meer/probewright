import type { QaConfig } from '@probewright/core';
import {
  formatTargetSummary,
  type InteractiveIO,
  type LiveDecisions,
} from './interactive.js';
import type { Prompter } from './prompt.js';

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
// across that switch unchanged.
interface ReplState {
  cwd: string;
  today: string;
  dir: string;
  config: QaConfig;
  live: boolean;
  liveDecisions: LiveDecisions;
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

// The persistent probewright> loop (item 1): stays open until /exit
// or Ctrl+D (EOF — prompter.ask returns null, distinct from a typed
// blank line, which just re-prompts). Slash commands beyond /exit and
// plain-English goal handling land in later commits within this same
// round; this one's scope is exactly the loop, the header, and a
// clean way out.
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

    io.stdout(
      'Plain-English goals land in a later commit this round — /exit to leave for now.\n',
    );
  }

  return 0;
}
