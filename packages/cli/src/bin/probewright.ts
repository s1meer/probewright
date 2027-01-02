#!/usr/bin/env node
import { main } from '../cli.js';

main(
  process.argv.slice(2),
  {
    stdout: (line) => process.stdout.write(line),
    stderr: (line) => process.stderr.write(line),
  },
  process.cwd(),
  process.stdin,
).then(
  (code) => process.exit(code),
  (error: unknown) => {
    process.stderr.write(
      `probewright: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  },
);
