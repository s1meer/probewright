import { loadEnvLocal } from './loadEnv.js';
import { runCommand } from './commands/run.js';
import { initCommand } from './commands/init.js';
import { runInteractive } from './commands/interactive.js';
import { CLI_VERSION, USAGE } from './help.js';

export interface CliIO {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
}

interface ParsedRunArgs {
  dir: string;
  model?: string;
  out?: string;
  live: boolean;
}

function parseRunArgs(args: string[]): ParsedRunArgs | undefined {
  let dir: string | undefined;
  let model: string | undefined;
  let out: string | undefined;
  let live = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === '--model') {
      model = args[++i];
      if (model === undefined) return undefined;
    } else if (arg === '--out') {
      out = args[++i];
      if (out === undefined) return undefined;
    } else if (arg === '--live') {
      live = true;
    } else if (!arg.startsWith('-') && dir === undefined) {
      dir = arg;
    } else {
      return undefined;
    }
  }

  if (dir === undefined) return undefined;
  return { dir, model, out, live };
}

interface ParsedInitArgs {
  dir: string;
  force: boolean;
}

function parseInitArgs(args: string[]): ParsedInitArgs | undefined {
  let dir: string | undefined;
  let force = false;

  for (const arg of args) {
    if (arg === '--force') {
      force = true;
    } else if (!arg.startsWith('-') && dir === undefined) {
      dir = arg;
    } else {
      return undefined;
    }
  }

  if (dir === undefined) return undefined;
  return { dir, force };
}

export async function main(
  argv: string[],
  io: CliIO,
  cwd: string,
  stdin: NodeJS.ReadableStream = process.stdin,
): Promise<number> {
  if (argv.length === 0) {
    loadEnvLocal(cwd);
    return runInteractive({ cwd, io, stdin });
  }

  const [command, ...rest] = argv;

  if (command === '--help' || command === '-h') {
    io.stdout(USAGE);
    return 0;
  }

  if (command === '--version' || command === '-v') {
    io.stdout(`${CLI_VERSION}\n`);
    return 0;
  }

  if (command === 'init') {
    const parsed = parseInitArgs(rest);
    if (!parsed) {
      io.stderr('Usage: probewright init <dir> [--force]\n');
      return 1;
    }
    return initCommand(parsed.dir, { force: parsed.force }, io);
  }

  if (command === 'run') {
    const parsed = parseRunArgs(rest);
    if (!parsed) {
      io.stderr(
        'Usage: probewright run <dir> [--model <provider/model>] [--out <dir>] [--live]\n',
      );
      return 1;
    }
    loadEnvLocal(cwd);
    return runCommand(
      parsed.dir,
      { model: parsed.model, out: parsed.out, live: parsed.live },
      io,
    );
  }

  io.stderr(
    `Unknown command "${command ?? ''}". Run "probewright run <dir>".\n`,
  );
  return 1;
}
