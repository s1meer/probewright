import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPrompter, type Prompter } from './prompt.js';
import { initCommand } from './init.js';
import { runCommand } from './run.js';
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

    // Week 6 R1/R2/R3 (the autonomous agent) aren't wired in here yet —
    // this wraps the existing scripted "run" only, per this round's
    // explicit scope.
    return runCommand(dir, { live: false }, io);
  } finally {
    prompter.close();
  }
}
