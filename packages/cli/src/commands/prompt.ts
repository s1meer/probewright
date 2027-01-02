import * as readline from 'node:readline';
import { Writable } from 'node:stream';

export interface Prompter {
  ask(question: string): Promise<string>;
  /** Appends "[Y/n] " or "[y/N] " (per defaultYes) to the question itself. */
  askYesNo(question: string, defaultYes: boolean): Promise<boolean>;
  close(): void;
}

// readline.createInterface wants a real Writable for its `output` —
// wrapping the CliIO-style `stdout` callback in one keeps every prompt
// and info line flowing through the same sink callers already use,
// rather than writing straight to process.stdout (which a test can't
// observe without mocking the global).
function toWritable(write: (chunk: string) => void): Writable {
  return new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      write(chunk.toString());
      callback();
    },
  });
}

// Built-in node:readline only — no prompt library dependency. `input`
// closing (EOF on a piped/mocked stdin) resolves any still-pending
// ask() with '' rather than hanging forever: a flow built on this
// always terminates even if the input stream runs out mid-question.
export function createPrompter(
  input: NodeJS.ReadableStream,
  stdout: (line: string) => void,
): Prompter {
  const rl = readline.createInterface({
    input,
    output: toWritable(stdout),
    terminal: false,
  });

  // Tracked ourselves rather than read off rl.closed: that property
  // exists at runtime (Node 15+) but isn't in this repo's installed
  // @types/node, and the 'close' event we already need a listener for
  // tells us the same thing.
  let closed = false;
  let resolvePending: (() => void) | undefined;
  rl.on('close', () => {
    closed = true;
    resolvePending?.();
  });

  const prompter: Prompter = {
    ask(question) {
      // Once the underlying input has ended, readline fires 'close' and
      // rl.question() throws synchronously if called again — checked
      // up front so a second ask() after EOF resolves with '', the same
      // outcome as the still-pending case the 'close' listener covers.
      if (closed) return Promise.resolve('');
      return new Promise((resolve) => {
        resolvePending = () => resolve('');
        rl.question(question, (answer) => {
          resolvePending = undefined;
          resolve(answer.trim());
        });
      });
    },
    async askYesNo(question, defaultYes) {
      const suffix = defaultYes ? '[Y/n]' : '[y/N]';
      const raw = (await prompter.ask(`${question} ${suffix} `)).toLowerCase();
      if (raw === '') return defaultYes;
      return raw === 'y' || raw === 'yes';
    },
    close() {
      rl.close();
    },
  };
  return prompter;
}
