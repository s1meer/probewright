import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { parseQaConfig, type QaConfig } from '@probewright/core';
import { createPrompter, type Prompter } from './prompt.js';
import { initCommand } from './init.js';
import { isLocalHost, runCommand } from './run.js';
import { SCAFFOLD_FILES } from './initTemplates.js';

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
  const answer = await prompter.ask('Pick a number or type a name: ');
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
  const rawUrl = await prompter.ask('Site URL: ');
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

  const name = await prompter.ask('Your name, for the authorizedBy record: ');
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

// Best-effort: failing to load/parse the target's config here isn't
// this function's problem to report — runCommand's own, already-
// tested error handling does that properly. undefined just means
// "skip the confirmation gate", falling through to runCommand exactly
// as before, which then fails the same way it always did.
function tryLoadConfig(dir: string): QaConfig | undefined {
  try {
    const raw = load(readFileSync(join(dir, 'probewright.config'), 'utf8'));
    return parseQaConfig(raw);
  } catch {
    return undefined;
  }
}

export function formatTargetSummary(config: QaConfig): string {
  const { budgets, models, scope } = config;
  const budgetParts = [
    `maxStepsPerRun=${budgets.maxStepsPerRun}`,
    `maxActionsPerBatch=${budgets.maxActionsPerBatch}`,
    ...(budgets.maxTokensPerRun !== undefined
      ? [`maxTokensPerRun=${budgets.maxTokensPerRun}`]
      : []),
    ...(budgets.maxCostUsd !== undefined
      ? [`maxCostUsd=${budgets.maxCostUsd}`]
      : []),
  ];
  const subresourceLine =
    scope.subresourceHosts.length > 0
      ? `\n  subresourceHosts: ${scope.subresourceHosts.join(', ')}`
      : '';
  return (
    `\nTarget: ${config.baseUrl}\n` +
    `  allowedHosts: ${scope.allowedHosts.join(', ')}\n` +
    `  authorizedBy: ${scope.authorizedBy}${subresourceLine}\n` +
    `Model: ${models.planner.provider}/${models.planner.model}\n` +
    `Budgets: ${budgetParts.join(', ')}\n`
  );
}

// Reuses run.ts's own isLocalHost (the same notion of "local" its
// liveRunRefusalReason checks) purely to decide whether to ask at all
// — the actual enforcement is still entirely liveRunRefusalReason's,
// run unchanged inside runCommand. proceed: false means runCommand
// must never be called at all: passing live: false through instead
// would not be equivalent, since that guard has its own "unless the
// model is fake" exception that a real browser session against a real
// host shouldn't get to ride through on this flow's behalf.
async function decideLiveFlag(
  prompter: Prompter,
  io: InteractiveIO,
  dir: string,
): Promise<{ live: boolean; proceed: boolean }> {
  const config = tryLoadConfig(dir);
  if (config === undefined || isLocalHost(new URL(config.baseUrl).hostname)) {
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
    const mode = (
      await prompter.ask(
        'New target, or an existing examples/ folder? [new/existing] ',
      )
    ).toLowerCase();

    let dir: string | undefined;
    if (mode.startsWith('e')) {
      dir = await pickExistingFolder(prompter, io, cwd);
    } else if (mode.startsWith('n')) {
      dir = await promptNewTarget(prompter, io, cwd, today);
    } else {
      io.stderr(
        `Unrecognized answer: "${mode}" (expected "new" or "existing").\n`,
      );
      return 1;
    }

    if (dir === undefined) return 1;

    const { live, proceed } = await decideLiveFlag(prompter, io, dir);
    if (!proceed) return 1;

    // Week 6 R1/R2/R3 (the autonomous agent) aren't wired in here yet
    // — this wraps the existing scripted "run" only, per this round's
    // explicit scope.
    return runCommand(dir, { live }, io);
  } finally {
    prompter.close();
  }
}
