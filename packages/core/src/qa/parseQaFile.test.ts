import { describe, it, expect, vi } from 'vitest';
import { parseQaFile } from './parseQaFile.js';
import { TEST_KNOWN_RULE_NAMES } from './ruleNames.fixture.js';

const options = { knownRuleNames: TEST_KNOWN_RULE_NAMES };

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
          steps: [],
        },
        {
          title: 'Quote shows fee',
          body: 'Navigate to /quote, enter an amount, see the fee line.',
          steps: [],
        },
        {
          title: 'Policy page loads',
          body: 'Navigate to /policy, see the policy text.',
          steps: [],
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
      tests: [{ title: 'Login works', body: 'Body.', steps: [] }],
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
        steps: [],
      },
      { title: 'Next test', body: 'Second body.', steps: [] },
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
        steps: [],
      },
      { title: 'Next test', body: 'Second body.', steps: [] },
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
        steps: [],
      },
      { title: 'Next test', body: 'Second body.', steps: [] },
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
      { title: 'Login works', body: 'Body.', steps: [] },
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
        steps: [],
      },
      { title: 'Next test', body: 'Second body.', steps: [] },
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
        steps: [],
      },
      { title: 'Next test', body: 'Second body.', steps: [] },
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
        steps: [],
      },
      { title: 'Next test', body: 'Second body.', steps: [] },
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
        steps: [],
      },
      { title: 'Next test', body: 'Second body.', steps: [] },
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
        steps: [],
      },
      { title: 'Next test', body: 'Second body.', steps: [] },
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
        steps: [],
      },
      { title: 'Next test', body: 'Second body.', steps: [] },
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
        steps: [],
      },
      { title: 'Next test', body: 'Second body.', steps: [] },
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
      { title: 'Spaced title', body: '', steps: [] },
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
      { title: 'Same', body: 'First.', steps: [] },
      { title: 'Same', body: 'Second.', steps: [] },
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
      { title: 'Only', body: 'before\n---\nafter', steps: [] },
    ]);
  });

  it('extracts numbered steps with absolute line numbers accounting for front matter', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'authorizedBy: s1meer',
      'vars:',
      '  username: alice@example.com',
      '---',
      '## Checkout',
      '',
      '1. Navigate to /cart',
      '2. Fill in the coupon',
      '3. Confirm the order',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests[0]!.steps).toEqual([
      { text: '1. Navigate to /cart', line: 9, expects: [], rules: [] },
      { text: '2. Fill in the coupon', line: 10, expects: [], rules: [] },
      { text: '3. Confirm the order', line: 11, expects: [], rules: [] },
    ]);
  });

  it('extracts dash steps with raw text and absolute line numbers', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## History',
      '',
      '- Navigate to /history',
      '-   Find the row',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests[0]!.steps).toEqual([
      { text: '- Navigate to /history', line: 6, expects: [], rules: [] },
      { text: '-   Find the row', line: 7, expects: [], rules: [] },
    ]);
  });

  it('orders non-sequential step numbers by file position', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Ordering',
      '',
      '1. First',
      '3. Third',
      '2. Second',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests[0]!.steps).toEqual([
      { text: '1. First', line: 6, expects: [], rules: [] },
      { text: '3. Third', line: 7, expects: [], rules: [] },
      { text: '2. Second', line: 8, expects: [], rules: [] },
    ]);
  });

  it('ignores step-like lines inside a fenced code block', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Fenced',
      '',
      '```',
      '1. Not a step',
      '- Also not a step',
      '```',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests[0]!.steps).toEqual([]);
  });

  it('does not treat step lookalikes as steps', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Lookalikes',
      '',
      '1) Parenthesized number',
      '* Star bullet',
      '+ Plus bullet',
      '  1. Indented number',
      '  - Indented dash',
      '1.',
      '- ',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests[0]!.steps).toEqual([]);
  });

  it('attaches an Expect line to the step above it', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Login',
      '',
      '1. Enter the password',
      'Expect:   the dashboard loads  ',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests[0]!.steps).toEqual([
      {
        text: '1. Enter the password',
        line: 6,
        expects: [{ text: 'the dashboard loads', line: 7 }],
        rules: [],
      },
    ]);
  });

  it('attaches multiple consecutive Expect lines to the same step in order', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Login',
      '',
      '1. Click the button',
      'Expect: first outcome',
      'Expect: second outcome',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests[0]!.steps).toEqual([
      {
        text: '1. Click the button',
        line: 6,
        expects: [
          { text: 'first outcome', line: 7 },
          { text: 'second outcome', line: 8 },
        ],
        rules: [],
      },
    ]);
  });

  it('rejects an Expect line with no preceding step in the test', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## First',
      '',
      'Expect: nothing before me',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Expect without a preceding step (line 6)',
    );
  });

  it('does not attach an Expect line across a heading boundary', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## First',
      '',
      '1. First step',
      '',
      '## Second',
      '',
      'Expect: belongs to no step',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Expect without a preceding step (line 10)',
    );
  });

  it('ignores Expect-like lines inside a fenced code block', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Fenced',
      '',
      '```',
      'Expect: not a real expect',
      '```',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests[0]!.steps).toEqual([]);
  });

  it('parses a rule with JSON args and attaches it to the step above', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Quote',
      '',
      '1. Click calculate',
      'rule: fee-matches {"expected":"2.50"}',
      '',
    ].join('\n');

    expect(parseQaFile(input, options).tests[0]!.steps).toEqual([
      {
        text: '1. Click calculate',
        line: 6,
        expects: [],
        rules: [
          {
            name: 'fee-matches',
            args: { expected: '2.50' },
            line: 7,
          },
        ],
      },
    ]);
  });

  it('parses a rule with no args as an empty args object', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Login',
      '',
      '1. Enter credentials',
      'rule: credentials-not-logged',
      '',
    ].join('\n');

    expect(parseQaFile(input, options).tests[0]!.steps).toEqual([
      {
        text: '1. Enter credentials',
        line: 6,
        expects: [],
        rules: [{ name: 'credentials-not-logged', args: {}, line: 7 }],
      },
    ]);
  });

  it('rejects a rule name by default when no knownRuleNames are passed', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Quote',
      '',
      '1. Click calculate',
      'rule: fee-matches {"expected":"2.50"}',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Unknown rule "fee-matches" (line 7)',
    );
  });

  it('rejects an unknown rule name with the rule line number', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Quote',
      '',
      '1. Click calculate',
      'rule: mystery-rule {"expected":"2.50"}',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Unknown rule "mystery-rule" (line 7)',
    );
  });

  it('rejects malformed JSON in rule arguments', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Quote',
      '',
      '1. Click calculate',
      'rule: fee-matches {"expected":',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Invalid JSON in rule arguments (line 7)',
    );
  });

  it('rejects non-object rule args via assertionSchema', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Quote',
      '',
      '1. Click calculate',
      'rule: fee-matches ["expected"]',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      /^Invalid rule arguments: .+ \(line 7\)$/,
    );
  });

  it('rejects non-string rule arg values via assertionSchema', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Quote',
      '',
      '1. Click calculate',
      'rule: fee-matches {"expected": 2}',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      /^Invalid rule arguments: .+ \(line 7\)$/,
    );
  });

  it.each(['__proto__', 'constructor', 'prototype'])(
    'rejects a %s key in rule args',
    (key) => {
      const input = [
        '---',
        'baseUrl: https://app.example.com',
        '---',
        '## Quote',
        '',
        '1. Click calculate',
        `rule: fee-matches {"${key}": "y"}`,
        '',
      ].join('\n');

      expect(() => parseQaFile(input)).toThrow(
        /^Invalid rule arguments: .+ \(line 7\)$/,
      );
    },
  );

  it('rejects a rule line with no preceding step in the test', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Quote',
      '',
      'rule: fee-matches',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Rule without a preceding step (line 6)',
    );
  });

  it('ignores rule-like lines inside a fenced code block', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Fenced',
      '',
      '```',
      'rule: fee-matches {"expected":"2.50"}',
      '```',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests[0]!.steps).toEqual([]);
  });

  it('ignores indented Expect and rule lookalikes', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Indented',
      '',
      '  Expect: indented',
      '  rule: fee-matches',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests[0]!.steps).toEqual([]);
  });

  it('resolves a var token inside a rule arg', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'vars:',
      '  amount: "100"',
      '---',
      '## Quote',
      '',
      '1. Fill amount',
      'rule: fee-matches {"expected":"{{amount}}"}',
      '',
    ].join('\n');

    expect(parseQaFile(input, options).tests[0]!.steps[0]!.rules).toEqual([
      {
        name: 'fee-matches',
        args: { expected: '100' },
        line: 9,
      },
    ]);
  });

  it('resolves the same var twice in one rule arg value', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'vars:',
      '  amount: "7"',
      '---',
      '## Quote',
      '',
      '1. Fill amount',
      'rule: fee-matches {"summary":"from {{amount}} to {{amount}}"}',
      '',
    ].join('\n');

    expect(parseQaFile(input, options).tests[0]!.steps[0]!.rules).toEqual([
      {
        name: 'fee-matches',
        args: { summary: 'from 7 to 7' },
        line: 9,
      },
    ]);
  });

  it('rejects an undefined var token in a step even though steps stay raw', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'vars:',
      '  known: yes',
      '---',
      '## Test',
      '',
      '1. Fill {{undefinedVar}}',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Undefined variable "undefinedVar" (line 8)',
    );
  });

  it('rejects an undefined var token in an Expect line', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Test',
      '',
      '1. Click',
      'Expect: shows {{missing}}',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Undefined variable "missing" (line 7)',
    );
  });

  it('rejects an undefined var token in a rule arg', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Quote',
      '',
      '1. Click',
      'rule: fee-matches {"expected":"{{missing}}"}',
      '',
    ].join('\n');

    expect(() => parseQaFile(input, options)).toThrow(
      'Undefined variable "missing" (line 7)',
    );
  });

  it('rejects front matter vars with a non-string value', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'vars:',
      '  amount: 100',
      '---',
      '## Test',
      '',
      'Body.',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Front matter "vars" must be a mapping of strings',
    );
  });

  it('rejects front matter vars that is not a mapping', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'vars: just-a-string',
      '---',
      '## Test',
      '',
      'Body.',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Front matter "vars" must be a mapping of strings',
    );
  });

  it('never resolves vars from process.env', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      '---',
      '## Test',
      '',
      '1. Click',
      'Expect: shows {{ONLY_IN_ENV}}',
      '',
    ].join('\n');

    vi.stubEnv('ONLY_IN_ENV', 'value');
    try {
      expect(() => parseQaFile(input)).toThrow(
        'Undefined variable "ONLY_IN_ENV" (line 7)',
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('resolves a pure secret token in a rule arg to a secret reference', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'secrets: [LOGIN_PASSWORD]',
      '---',
      '## Login',
      '',
      '1. Fill in the password',
      'rule: credentials-not-logged {"password": "{{LOGIN_PASSWORD}}"}',
      '',
    ].join('\n');

    expect(parseQaFile(input, options).tests[0]!.steps[0]!.rules).toEqual([
      {
        name: 'credentials-not-logged',
        args: { password: { secret: 'LOGIN_PASSWORD' } },
        line: 8,
      },
    ]);
  });

  it('rejects a secret token combined with other text in a rule arg', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'secrets: [LOGIN_PASSWORD]',
      '---',
      '## Login',
      '',
      '1. Fill in the password',
      'rule: credentials-not-logged {"password": "prefix {{LOGIN_PASSWORD}}"}',
      '',
    ].join('\n');

    expect(() => parseQaFile(input, options)).toThrow(
      'Secret "LOGIN_PASSWORD" cannot be combined with other text (line 8)',
    );
  });

  it('rejects a secret token combined with another token in a rule arg', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'vars:',
      '  prefix: "x"',
      'secrets: [LOGIN_PASSWORD]',
      '---',
      '## Login',
      '',
      '1. Fill in the password',
      'rule: credentials-not-logged {"password": "{{prefix}}{{LOGIN_PASSWORD}}"}',
      '',
    ].join('\n');

    expect(() => parseQaFile(input, options)).toThrow(
      'Secret "LOGIN_PASSWORD" cannot be combined with other text (line 10)',
    );
  });

  it('accepts a known secret token in step text without rewriting it', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'secrets: [LOGIN_PASSWORD]',
      '---',
      '## Login',
      '',
      '1. Fill with {{LOGIN_PASSWORD}}',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests[0]!.steps).toEqual([
      {
        text: '1. Fill with {{LOGIN_PASSWORD}}',
        line: 7,
        expects: [],
        rules: [],
      },
    ]);
  });

  it('rejects front matter secrets that is not an array', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'secrets: LOGIN_PASSWORD',
      '---',
      '## Test',
      '',
      'Body.',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Front matter "secrets" must be a list of strings',
    );
  });

  it('rejects front matter secrets with a non-string element', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'secrets: [LOGIN_PASSWORD, 42]',
      '---',
      '## Test',
      '',
      'Body.',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Front matter "secrets" must be a list of strings',
    );
  });

  it('rejects front matter secrets with an empty string element', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'secrets: [""]',
      '---',
      '## Test',
      '',
      'Body.',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Front matter "secrets" must be a list of strings',
    );
  });

  it('rejects a name listed as both a var and a secret', () => {
    const input = [
      '---',
      'baseUrl: https://app.example.com',
      'vars:',
      '  LOGIN_PASSWORD: "x"',
      'secrets: [LOGIN_PASSWORD]',
      '---',
      '## Test',
      '',
      'Body.',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      '"LOGIN_PASSWORD" is listed as both a var and a secret',
    );
  });

  it('does not leak fence state from front-matter YAML into the body', () => {
    const input = [
      '---',
      'notes: |',
      '  ```',
      '---',
      '## Test',
      '',
      '1. Do something',
      '',
    ].join('\n');

    expect(parseQaFile(input).tests).toEqual([
      {
        title: 'Test',
        body: '1. Do something',
        steps: [
          {
            text: '1. Do something',
            line: 7,
            expects: [],
            rules: [],
          },
        ],
      },
    ]);
  });

  it('still reports genuine preamble text after a front-matter fence-like line', () => {
    const input = [
      '---',
      'notes: |',
      '  ```',
      '---',
      'Stray prose',
      '## Test',
      '',
      '1. Do something',
      '',
    ].join('\n');

    expect(() => parseQaFile(input)).toThrow(
      'Unexpected text before the first ## heading',
    );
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
