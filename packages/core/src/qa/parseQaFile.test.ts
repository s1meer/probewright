import { describe, it, expect } from 'vitest';
import { parseQaFile } from './parseQaFile.js';

const threeTestsFile = [
  '---',
  'baseUrl: https://app.example.com',
  'authorizedBy: s1meer',
  '---',
  '## Login works',
  '',
  'Navigate to /login, fill the form, submit, see the dashboard.',
  '',
  '## Quote shows fee',
  '',
  'Navigate to /quote, enter an amount, see the fee line.',
  '',
  '## Policy page loads',
  '',
  'Navigate to /policy, see the policy text.',
  '',
].join('\n');

describe('parseQaFile', () => {
  it('parses front matter and three top-level headings in order', () => {
    expect(parseQaFile(threeTestsFile)).toEqual({
      frontMatter: {
        baseUrl: 'https://app.example.com',
        authorizedBy: 's1meer',
      },
      tests: [
        {
          title: 'Login works',
          body: 'Navigate to /login, fill the form, submit, see the dashboard.',
        },
        {
          title: 'Quote shows fee',
          body: 'Navigate to /quote, enter an amount, see the fee line.',
        },
        {
          title: 'Policy page loads',
          body: 'Navigate to /policy, see the policy text.',
        },
      ],
    });
  });

  it('round-trips front matter strings and nested values', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'nested:',
      '  enabled: true',
      '  count: 3',
      '  tags: [a, b]',
      '---',
      '## Login works',
      '',
      'Body.',
      '',
    ].join('\n');

    expect(parseQaFile(input)).toEqual({
      frontMatter: {
        baseUrl: 'https://app.example.com',
        nested: {
          enabled: true,
          count: 3,
          tags: ['a', 'b'],
        },
      },
      tests: [{ title: 'Login works', body: 'Body.' }],
    });
  });

  it('keeps subheadings and lookalike lines inside the enclosing body', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Login works',
      '',
      'Intro line.',
      '',
      '### Nested detail',
      '',
      'Detail line.',
      '##NotAHeading',
      '  ## Indented heading',
      '# Single hash text',
      '',
      '## Next test',
      '',
      'Second body.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      {
        title: 'Login works',
        body: [
          'Intro line.',
          '',
          '### Nested detail',
          '',
          'Detail line.',
          '##NotAHeading',
          '  ## Indented heading',
          '# Single hash text',
        ].join('\n'),
      },
      { title: 'Next test', body: 'Second body.' },
    ]);
  });

  it('does not split tests on ## lines inside backtick fenced code blocks', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Login works',
      '',
      'Before.',
      '```',
      '## Not a heading',
      'code line',
      '```',
      'After.',
      '',
      '## Next test',
      '',
      'Second body.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      {
        title: 'Login works',
        body: [
          'Before.',
          '```',
          '## Not a heading',
          'code line',
          '```',
          'After.',
        ].join('\n'),
      },
      { title: 'Next test', body: 'Second body.' },
    ]);
  });

  it('does not split tests on ## lines inside tilde fenced code blocks', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Login works',
      '',
      '~~~',
      '## Not a heading',
      'tilde code',
      '~~~',
      '',
      '## Next test',
      '',
      'Second body.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      {
        title: 'Login works',
        body: ['~~~', '## Not a heading', 'tilde code', '~~~'].join('\n'),
      },
      { title: 'Next test', body: 'Second body.' },
    ]);
  });

  it('rejects non-blank text before the first ## heading', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      'Stray prose before the first heading.',
      '',
      '## Login works',
      '',
      'Body.',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Unexpected text before the first ## heading',
    );
  });

  it('does not treat a fenced fake heading as the first top-level heading', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '',
      '```',
      '## Not a heading',
      '```',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow('No top-level ## headings found');
  });

  it('allows blank lines between front matter and the first ## heading', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '',
      '',
      '## Login works',
      '',
      'Body.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      { title: 'Login works', body: 'Body.' },
    ]);
  });

  it('does not close a longer fence on a shorter backtick line', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Login works',
      '',
      '````',
      '```',
      'code',
      '````',
      '',
      '## Next test',
      '',
      'Second body.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      {
        title: 'Login works',
        body: ['````', '```', 'code', '````'].join('\n'),
      },
      { title: 'Next test', body: 'Second body.' },
    ]);
  });

  it('closes a fence opened with an info string on a bare marker line', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Login works',
      '',
      '```js',
      'const x = 1;',
      '```',
      '',
      '## Next test',
      '',
      'Second body.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      {
        title: 'Login works',
        body: ['```js', 'const x = 1;', '```'].join('\n'),
      },
      { title: 'Next test', body: 'Second body.' },
    ]);
  });

  it('does not let an info-string line close an outer fence', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Test',
      '',
      '```md',
      '```js',
      'code',
      '```',
      '## Next test',
      '',
      'Second body.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      {
        title: 'Test',
        body: ['```md', '```js', 'code', '```'].join('\n'),
      },
      { title: 'Next test', body: 'Second body.' },
    ]);
  });

  it('does not treat a single leading backtick as a fence opener', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Test',
      '',
      '`inline` code at line start.',
      'More body text.',
      '',
      '## Next test',
      '',
      'Second body.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      {
        title: 'Test',
        body: ['`inline` code at line start.', 'More body text.'].join('\n'),
      },
      { title: 'Next test', body: 'Second body.' },
    ]);
  });

  it('does not treat a single leading tilde as a fence opener', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Test',
      '',
      '~approx~ value at line start.',
      'More body text.',
      '',
      '## Next test',
      '',
      'Second body.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      {
        title: 'Test',
        body: ['~approx~ value at line start.', 'More body text.'].join('\n'),
      },
      { title: 'Next test', body: 'Second body.' },
    ]);
  });

  it('does not treat a backtick line with a trailing backtick run as a fence opener', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Test',
      '',
      '```inline``` code span.',
      'More body text.',
      '',
      '## Next test',
      '',
      'Second body.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      {
        title: 'Test',
        body: ['```inline``` code span.', 'More body text.'].join('\n'),
      },
      { title: 'Next test', body: 'Second body.' },
    ]);
  });

  it('allows backticks in a tilde fence info string', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Test',
      '',
      '~~~`inline`',
      'code',
      '~~~',
      '',
      '## Next test',
      '',
      'Second body.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      {
        title: 'Test',
        body: ['~~~`inline`', 'code', '~~~'].join('\n'),
      },
      { title: 'Next test', body: 'Second body.' },
    ]);
  });

  it('handles CRLF line endings the same as LF', () => {
    expect(parseQaFile(threeTestsFile.replace(/\n/g, '\r\n'))).toEqual(
      parseQaFile(threeTestsFile),
    );
  });

  it('handles bare CR line endings the same as LF', () => {
    const bareCrInput = threeTestsFile.replace(/\n/g, '\r');
    expect(bareCrInput).not.toContain('\n');
    expect(parseQaFile(bareCrInput)).toEqual(parseQaFile(threeTestsFile));
  });

  it('trims heading titles and allows an empty final body', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '##   Spaced title  ',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      { title: 'Spaced title', body: '' },
    ]);
  });

  it('preserves duplicate titles in file order', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Same',
      '',
      'First.',
      '',
      '## Same',
      '',
      'Second.',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      { title: 'Same', body: 'First.' },
      { title: 'Same', body: 'Second.' },
    ]);
  });

  it('treats a closing delimiter line inside a body as ordinary text', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Only',
      '',
      'before',
      '---',
      'after',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      { title: 'Only', body: 'before\n---\nafter' },
    ]);
  });
});

const invalidFiles: Array<{ label: string; input: string }> = [
  {
    label: 'missing front matter when file does not start with ---',
    input: '## Login works\n\nBody.\n',
  },
  {
    label: 'malformed opening delimiter (----) is rejected',
    input: '----\nbaseUrl: https://app.example.com\n----\n## T\n\nB\n',
  },
  {
    label: 'unterminated front matter with no closing --- is rejected',
    input: '---\nbaseUrl: https://app.example.com\n## T\n\nB\n',
  },
  {
    label: 'malformed YAML in front matter is rejected',
    input: '---\nbaseUrl: [unclosed\n---\n## T\n\nB\n',
  },
  {
    label: 'front matter that parses to a YAML list is rejected',
    input: '---\n- one\n- two\n---\n## T\n\nB\n',
  },
  {
    label: 'front matter that parses to a scalar is rejected',
    input: '---\njust-a-string\n---\n## T\n\nB\n',
  },
  {
    label: 'front matter that parses to null is rejected',
    input: '---\nnull\n---\n## T\n\nB\n',
  },
  {
    label: 'empty front matter block is rejected',
    input: '---\n---\n## T\n\nB\n',
  },
  {
    label: 'zero top-level ## headings is rejected',
    input:
      '---\nbaseUrl: https://app.example.com\n---\nJust prose with no headings.\n',
  },
  {
    label: 'only ### subheadings leaves zero top-level headings and throws',
    input: '---\nbaseUrl: https://app.example.com\n---\n### Detail\n\nBody.\n',
  },
];

describe.each(invalidFiles)('parseQaFile invalid', ({ label, input }) => {
  it(label, () => {
    expect(() => parseQaFile(input)).toThrow();
  });
});
