import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createPrompter } from './prompt.js';

function collectingStdout(): {
  write: (line: string) => void;
  text(): string;
} {
  let text = '';
  return {
    write: (line) => {
      text += line;
    },
    text: () => text,
  };
}

// A real (non-ended) stream, answered one line at a time, each written
// only once the corresponding ask()/askYesNo() call is already pending
// — readline delivers every buffered 'line' event the instant a whole
// chunk arrives, with no queue for a caller that isn't listening yet,
// so pre-loading several answers before any ask() starts drops all but
// the first. Real interactive input behaves the same way (one line
// arrives only once the user has something to respond to), so this is
// the faithful shape to test against, not a workaround.
async function answerWith<T>(
  input: PassThrough,
  line: string,
  pending: Promise<T>,
): Promise<T> {
  input.write(`${line}\n`);
  return pending;
}

describe('createPrompter', () => {
  it('returns each answer trimmed, in order', async () => {
    const stdout = collectingStdout();
    const input = new PassThrough();
    const prompter = createPrompter(input, stdout.write);

    const first = await answerWith(input, '  first  ', prompter.ask('Q1: '));
    expect(first).toBe('first');

    const second = await answerWith(input, 'second', prompter.ask('Q2: '));
    expect(second).toBe('second');

    prompter.close();
  });

  it('delivers every answer even when all of them arrive in one chunk before the first ask() — the piped-CLI case', async () => {
    // This is the scenario a real `echo -e "a\\nb\\nc" | probewright`
    // hits: every line is already sitting in the stream before any
    // ask() call exists to consume it. rl.question() drops everything
    // but the first line here (confirmed by hand against bare
    // node:readline) — the async-iterator protocol this is built on
    // is what actually survives it.
    const stdout = collectingStdout();
    const input = new PassThrough();
    input.write('first\nsecond\nthird\n');
    const prompter = createPrompter(input, stdout.write);

    expect(await prompter.ask('Q1: ')).toBe('first');
    expect(await prompter.ask('Q2: ')).toBe('second');
    expect(await prompter.ask('Q3: ')).toBe('third');

    prompter.close();
  });

  it('writes the question text to the provided stdout sink', async () => {
    const stdout = collectingStdout();
    const input = new PassThrough();
    const prompter = createPrompter(input, stdout.write);

    await answerWith(input, 'answer', prompter.ask('What is it? '));

    expect(stdout.text()).toContain('What is it? ');
    prompter.close();
  });

  it('resolves a still-pending ask with null when the input stream ends', async () => {
    const stdout = collectingStdout();
    const input = new PassThrough();
    const prompter = createPrompter(input, stdout.write);

    const pending = prompter.ask('Anyone there? ');
    input.end();

    // null, not '' — a caller that needs to tell real EOF apart from
    // the user pressing enter on a blank line (the REPL loop) can.
    expect(await pending).toBeNull();
    prompter.close();
  });

  it('resolves null for every ask() once the stream has already ended', async () => {
    const stdout = collectingStdout();
    const input = new PassThrough();
    input.end();
    const prompter = createPrompter(input, stdout.write);

    // The async iterator is exhausted either way — first call and
    // every call after it both resolve {done: true}, never throwing
    // the "readline was closed" error a naive rl.question() re-call
    // would (see createPrompter's own comment on why it's built this
    // way instead).
    expect(await prompter.ask('Q1: ')).toBeNull();
    expect(await prompter.ask('Q2: ')).toBeNull();
    prompter.close();
  });

  describe('askYesNo', () => {
    async function oneAnswer(
      answer: string,
      defaultYes: boolean,
    ): Promise<boolean> {
      const stdout = collectingStdout();
      const input = new PassThrough();
      const prompter = createPrompter(input, stdout.write);
      const result = await answerWith(
        input,
        answer,
        prompter.askYesNo('Proceed?', defaultYes),
      );
      prompter.close();
      return result;
    }

    it('defaults to false on an empty answer', async () => {
      expect(await oneAnswer('', false)).toBe(false);
    });

    it('defaults on real EOF too (ask() resolves null, not just "")', async () => {
      const stdout = collectingStdout();
      const input = new PassThrough();
      input.end();
      const prompter = createPrompter(input, stdout.write);

      expect(await prompter.askYesNo('Proceed?', false)).toBe(false);
      expect(await prompter.askYesNo('Proceed?', true)).toBe(true);
      prompter.close();
    });

    it('defaults to true on an empty answer when defaultYes is true', async () => {
      expect(await oneAnswer('', true)).toBe(true);
    });

    it.each(['y', 'Y', 'yes', 'YES'])('accepts "%s" as true', async (raw) => {
      expect(await oneAnswer(raw, false)).toBe(true);
    });

    it.each(['n', 'no', 'maybe'])('treats "%s" as false', async (raw) => {
      expect(await oneAnswer(raw, true)).toBe(false);
    });

    it('shows [y/N] for a false default and [Y/n] for a true default', async () => {
      const stdout = collectingStdout();
      const input = new PassThrough();
      const prompter = createPrompter(input, stdout.write);

      await answerWith(input, '', prompter.askYesNo('Proceed?', false));
      expect(stdout.text()).toContain('[y/N]');

      await answerWith(input, '', prompter.askYesNo('Proceed?', true));
      expect(stdout.text()).toContain('[Y/n]');

      prompter.close();
    });
  });
});
