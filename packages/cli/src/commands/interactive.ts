import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { parseQaConfig, type QaConfig } from '@probewright/core';
import { createPrompter, type Prompter } from './prompt.js';
import { initCommand } from './init.js';
import { isLocalHost } from './run.js';
import { SCAFFOLD_FILES } from './initTemplates.js';
import { runReplSession } from './repl.js';

export interface InteractiveIO {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
}

// Directories only — examples/ also holds loose, non-runnable *.qa.md
// reference files directly inside it (no probewright.config of their
// own), which listing folders to "pick and run" should skip.
export function listExampleFolders(cwd: string): string[] {
  let entries;
  try {
    entries = readdirSync(join(cwd, 'examples'), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

// Accepts either the 1-based number printed next to a folder, or the
// folder's exact name typed out. Anything else (including a blank
// answer, e.g. from a closed/EOF'd prompter) is "no selection".
export function matchExampleFolder(
  answer: string,
  folders: string[],
): string | undefined {
  const byIndex = Number(answer);
  if (Number.isInteger(byIndex) && byIndex >= 1 && byIndex <= folders.length) {
    return folders[byIndex - 1];
  }
  return folders.includes(answer) ? answer : undefined;
}

async function pickExistingFolder(
  prompter: Prompter,
  io: InteractiveIO,
  cwd: string,
): Promise<string | undefined> {
  const folders = listExampleFolders(cwd);
  if (folders.length === 0) {
    io.stderr('No folders found under examples/.\n');
    return undefined;
  }
  io.stdout('Existing folders under examples/:\n');
  folders.forEach((name, index) => {
    io.stdout(`  ${index + 1}. ${name}\n`);
  });
  const answer = (await prompter.ask('Pick a number or type a name: ')) ?? '';
  const picked = matchExampleFolder(answer, folders);
  if (picked === undefined) {
    io.stderr(`"${answer}" does not match any folder listed above.\n`);
    return undefined;
  }
  // Absolute, not "examples/<picked>": runCommand/initCommand resolve
  // their own dir argument against the real process.cwd(), not this
  // function's cwd parameter (same as the rest of this package) — a
  // caller running with a different real cwd than the one passed in
  // would otherwise get a path that resolves nowhere.
  return join(cwd, 'examples', picked);
}

// kebab-cases a hostname into a directory name safe on every OS —
// "codezoner.in" -> "codezoner-in", "sameerray.com.np" ->
// "sameerray-com-np" (matching the manual "live-<slug>"/"<slug>"
// convention already used under examples/, minus the "live-" prefix
// this round doesn't ask for).
export function slugifyHost(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildAuthorizedBy(name: string, today: string): string {
  return `${name}, confirmed authorized via interactive prompt, ${today}`;
}

export interface NewTargetAnswers {
  url: string;
  hostname: string;
  authorizedBy: string;
}

// Every SCAFFOLD_FILES template uses these three exact placeholder
// strings (see initTemplates.ts) — replaced by plain substring match,
// not a YAML/Markdown re-parse, so every comment and all formatting
// around them survives untouched. authorizedBy is JSON.stringify'd
// (valid YAML double-quoted scalar syntax) since it carries free-form
// user text; url/hostname come from an already-parsed URL, never raw
// user input, so they need no escaping.
export function applyNewTargetAnswers(
  dir: string,
  answers: NewTargetAnswers,
): void {
  const authorizedByLiteral = JSON.stringify(answers.authorizedBy);
  for (const [name] of SCAFFOLD_FILES) {
    const path = join(dir, name);
    const contents = readFileSync(path, 'utf8')
      .replaceAll('http://localhost:3000', answers.url)
      .replaceAll('- localhost', `- ${answers.hostname}`)
      .replaceAll(
        'authorizedBy: CHANGE_ME',
        `authorizedBy: ${authorizedByLiteral}`,
      );
    writeFileSync(path, contents);
  }
}

function parseUrlOrUndefined(raw: string): URL | undefined {
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}

async function promptNewTarget(
  prompter: Prompter,
  io: InteractiveIO,
  cwd: string,
  today: string,
): Promise<string | undefined> {
  const rawUrl = (await prompter.ask('Site URL: ')) ?? '';
  const url = parseUrlOrUndefined(rawUrl);
  if (url === undefined) {
    io.stderr(`"${rawUrl}" is not a valid URL.\n`);
    return undefined;
  }

  const authorized = await prompter.askYesNo(
    'Is this your own site, or are you authorized to test it?',
    false,
  );
  if (!authorized) {
    io.stderr(
      'Probewright only tests sites you own or are authorized to test — stopping.\n',
    );
    return undefined;
  }

  const name =
    (await prompter.ask('Your name, for the authorizedBy record: ')) ?? '';
  const dir = join(cwd, 'examples', slugifyHost(url.hostname));
  const exitCode = initCommand(dir, { force: false }, io);
  if (exitCode !== 0) return undefined;

  applyNewTargetAnswers(dir, {
    url: url.toString(),
    hostname: url.hostname,
    authorizedBy: buildAuthorizedBy(name, today),
  });
  return dir;
}

// Reused by both the initial pick (runInteractive below) and /target
// mid-session (repl.ts) — "reuse the existing interactive flow" rather
// than a second copy of the new-vs-existing question.
export async function pickOrCreateTarget(
  prompter: Prompter,
  io: InteractiveIO,
  cwd: string,
  today: string,
): Promise<string | undefined> {
  const mode = (
    (await prompter.ask(
      'New target, or an existing examples/ folder? [new/existing] ',
    )) ?? ''
  ).toLowerCase();

  if (mode.startsWith('e')) {
    return pickExistingFolder(prompter, io, cwd);
  }
  if (mode.startsWith('n')) {
    return promptNewTarget(prompter, io, cwd, today);
  }
  io.stderr(`Unrecognized answer: "${mode}" (expected "new" or "existing").\n`);
  return undefined;
}

// Best-effort: failing to load/parse the target's config here isn't
// this function's problem to report — runCommand's own, already-
// tested error handling does that properly when a run is actually
// attempted against it.
export function tryLoadConfig(dir: string): QaConfig | undefined {
  try {
    const raw = load(readFileSync(join(dir, 'probewright.config'), 'utf8'));
    return parseQaConfig(raw);
  } catch {
    return undefined;
  }
}

// Reused by both the header (below) and the REPL's standalone /budget
// command (repl.ts), rather than that command re-deriving it.
export function formatBudgetLine(config: QaConfig): string {
  const { budgets } = config;
  const parts = [
    `maxStepsPerRun=${budgets.maxStepsPerRun}`,
    `maxActionsPerBatch=${budgets.maxActionsPerBatch}`,
    ...(budgets.maxTokensPerRun !== undefined
      ? [`maxTokensPerRun=${budgets.maxTokensPerRun}`]
      : []),
    ...(budgets.maxCostUsd !== undefined
      ? [`maxCostUsd=${budgets.maxCostUsd}`]
      : []),
  ];
  return `Budgets: ${parts.join(', ')}\n`;
}

export function formatTargetSummary(config: QaConfig): string {
  const { models, scope, scan } = config;
  const subresourceLine =
    scope.subresourceHosts.length > 0
      ? `\n  subresourceHosts: ${scope.subresourceHosts.join(', ')}`
      : '';
  return (
    `\nTarget: ${config.baseUrl}\n` +
    `  allowedHosts: ${scope.allowedHosts.join(', ')}\n` +
    `  authorizedBy: ${scope.authorizedBy}${subresourceLine}\n` +
    `Model: ${models.planner.provider}/${models.planner.model}\n` +
    formatBudgetLine(config) +
    `Mode: ${scan.mode}\n`
  );
}

export interface LiveDecision {
  live: boolean;
  proceed: boolean;
}

// Reuses run.ts's own isLocalHost (the same notion of "local" its
// liveRunRefusalReason checks) purely to decide whether to ask at all
// — the actual enforcement is still entirely liveRunRefusalReason's,
// run unchanged inside runCommand. proceed: false means runCommand
// must never be called at all: passing live: false through instead
// would not be equivalent, since that guard has its own "unless the
// model is fake" exception that a real browser session against a real
// host shouldn't get to ride through on this flow's behalf.
export async function decideLiveFlag(
  prompter: Prompter,
  io: InteractiveIO,
  config: QaConfig,
): Promise<LiveDecision> {
  if (isLocalHost(new URL(config.baseUrl).hostname)) {
    return { live: false, proceed: true };
  }

  io.stdout(formatTargetSummary(config));
  const proceed = await prompter.askYesNo(
    'Run live against this non-localhost target?',
    false,
  );
  if (!proceed) {
    io.stderr(
      'Not running live — stopping before touching a non-localhost target.\n',
    );
  }
  return { live: proceed, proceed };
}

export type LiveDecisions = Map<string, LiveDecision>;

// The "once per target per session" gate (item 5): asks at most once
// per dir for the session's whole lifetime — a decline is sticky too
// (re-entering the same target later in the session, e.g. via
// /target back and forth, never re-asks; starting a fresh REPL
// session does).
export async function enterTarget(
  prompter: Prompter,
  io: InteractiveIO,
  dir: string,
  liveDecisions: LiveDecisions,
): Promise<{ config: QaConfig; live: boolean } | undefined> {
  const config = tryLoadConfig(dir);
  if (config === undefined) {
    io.stderr(`Cannot read ${join(dir, 'probewright.config')}.\n`);
    return undefined;
  }

  let decision = liveDecisions.get(dir);
  if (decision === undefined) {
    decision = await decideLiveFlag(prompter, io, config);
    liveDecisions.set(dir, decision);
  } else if (!decision.proceed) {
    io.stderr(
      'Not running live against this target this session (already declined).\n',
    );
  }

  return decision.proceed ? { config, live: decision.live } : undefined;
}

export interface RunInteractiveOptions {
  cwd: string;
  io: InteractiveIO;
  stdin: NodeJS.ReadableStream;
  /** ISO date string for the authorizedBy record — injected so tests don't race the real clock. */
  today?: string;
}

export async function runInteractive(
  options: RunInteractiveOptions,
): Promise<number> {
  const { cwd, io, stdin } = options;
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const prompter = createPrompter(stdin, io.stdout);

  try {
    const dir = await pickOrCreateTarget(prompter, io, cwd, today);
    if (dir === undefined) return 1;

    const liveDecisions: LiveDecisions = new Map();
    const entered = await enterTarget(prompter, io, dir, liveDecisions);
    if (entered === undefined) return 1;

    return await runReplSession({
      prompter,
      io,
      cwd,
      today,
      dir,
      config: entered.config,
      live: entered.live,
      liveDecisions,
    });
  } finally {
    prompter.close();
  }
}
