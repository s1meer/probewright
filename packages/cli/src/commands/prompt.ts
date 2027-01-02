import * as readline from 'node:readline';

export interface Prompter {
  ask(question: string): Promise<string>;
  /** Appends "[Y/n] " or "[y/N] " (per defaultYes) to the question itself. */
  askYesNo(question: string, defaultYes: boolean): Promise<boolean>;
  close(): void;
}

// Built on readline's async-iterator protocol (node:readline only — no
// prompt library dependency), not rl.question(): question() registers
// its listener only once awaited, so if several answers arrive in one
// chunk (the common case for piped/scripted stdin, not just a test
// mock) every line past the first one being actively waited for at
// that exact synchronous instant is silently dropped — confirmed by
// hand, not a hypothetical. The async iterator's `next()` buffers
// correctly regardless of when each call happens, which is the whole
// reason it's used here instead.
export function createPrompter(
  input: NodeJS.ReadableStream,
  stdout: (line: string) => void,
): Prompter {
  const rl = readline.createInterface({ input, terminal: false });
  const lines = rl[Symbol.asyncIterator]();

  const prompter: Prompter = {
    async ask(question) {
      stdout(question);
      const { value, done } = await lines.next();
      // EOF (stream ended, no more lines) resolves '' rather than
      // hanging — a flow built on this always terminates even if the
      // input runs out mid-question.
      return done ? '' : value.trim();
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
