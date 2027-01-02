import {
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { SCAFFOLD_FILES } from './initTemplates.js';

export interface InitOptions {
  force?: boolean;
}

export interface InitIO {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
}

export function initCommand(
  dirArg: string,
  options: InitOptions,
  io: InitIO,
): number {
  const dir = resolve(dirArg);

  if (existsSync(dir)) {
    if (!statSync(dir).isDirectory()) {
      io.stderr(`${dir} already exists and is not a directory.\n`);
      return 1;
    }
    if (readdirSync(dir).length > 0 && options.force !== true) {
      io.stderr(
        `${dir} already exists and is not empty. Use --force to scaffold into it anyway.\n`,
      );
      return 1;
    }
  }

  mkdirSync(dir, { recursive: true });
  for (const [name, contents] of SCAFFOLD_FILES) {
    writeFileSync(join(dir, name), contents);
  }

  io.stdout(`Scaffolded a Probewright test folder at ${dir}:\n`);
  for (const [name] of SCAFFOLD_FILES) {
    io.stdout(`  ${name}\n`);
  }
  io.stdout(
    `\nEdit probewright.config's baseUrl/allowedHosts/authorizedBy, then run:\n  probewright run ${dirArg}\n`,
  );

  return 0;
}
