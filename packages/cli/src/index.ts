export const version = '0.1.0';

export { main } from './cli.js';
export type { CliIO } from './cli.js';
export { runCommand } from './commands/run.js';
export type { RunOptions, RunIO, RunTestSummary } from './commands/run.js';
export { initCommand } from './commands/init.js';
export type { InitOptions, InitIO } from './commands/init.js';
export { runInteractive } from './commands/interactive.js';
export type {
  InteractiveIO,
  RunInteractiveOptions,
} from './commands/interactive.js';
