import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parseQaFile } from './parseQaFile.js';
import { TEST_KNOWN_RULE_NAMES } from './ruleNames.fixture.js';

const options = { knownRuleNames: TEST_KNOWN_RULE_NAMES };

const examplesDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../examples',
);

function readExample(name: string): string {
  return readFileSync(resolve(examplesDir, name), 'utf8');
}

describe('parseQaFile golden examples', () => {
  it('parses examples/login.qa.md exactly', () => {
    expect(parseQaFile(readExample('login.qa.md'), options)).toEqual({
      frontMatter: {
        baseUrl: 'https://app.example.com',
        authorizedBy: 's1meer',
        vars: { username: 'alice@example.com' },
        secrets: ['LOGIN_PASSWORD'],
      },
      tests: [
        {
          title: 'Login works',
          body: [
            '1. Navigate to /login',
            '2. Fill the email field with {{username}}',
            '3. Fill the password field with the login password',
            '4. Click the login button',
            'Expect: the dashboard page loads',
            'Expect: the welcome banner shows the signed-in email',
            '',
            'rule: credentials-not-logged {"password": "{{LOGIN_PASSWORD}}"}',
          ].join('\n'),
          steps: [
            {
              text: '1. Navigate to /login',
              line: 10,
              expects: [],
              rules: [],
            },
            {
              text: '2. Fill the email field with {{username}}',
              line: 11,
              expects: [],
              rules: [],
            },
            {
              text: '3. Fill the password field with the login password',
              line: 12,
              expects: [],
              rules: [],
            },
            {
              text: '4. Click the login button',
              line: 13,
              expects: [
                { text: 'the dashboard page loads', line: 14 },
                {
                  text: 'the welcome banner shows the signed-in email',
                  line: 15,
                },
              ],
              rules: [
                {
                  name: 'credentials-not-logged',
                  args: { password: { secret: 'LOGIN_PASSWORD' } },
                  line: 17,
                },
              ],
            },
          ],
        },
      ],
    });
  });

  it('parses examples/quote.qa.md exactly', () => {
    expect(parseQaFile(readExample('quote.qa.md'), options)).toEqual({
      frontMatter: {
        baseUrl: 'https://app.example.com',
        authorizedBy: 's1meer',
        vars: { amount: '100', expectedFee: '2.50' },
      },
      tests: [
        {
          title: 'Quote shows fee',
          body: [
            '1. Navigate to /quote',
            '2. Fill the amount field with {{amount}}',
            '3. Click calculate',
            'Expect: the fee line shows the computed amount',
            '',
            'rule: fee-matches {"expected": "{{expectedFee}}"}',
          ].join('\n'),
          steps: [
            {
              text: '1. Navigate to /quote',
              line: 10,
              expects: [],
              rules: [],
            },
            {
              text: '2. Fill the amount field with {{amount}}',
              line: 11,
              expects: [],
              rules: [],
            },
            {
              text: '3. Click calculate',
              line: 12,
              expects: [
                { text: 'the fee line shows the computed amount', line: 13 },
              ],
              rules: [
                {
                  name: 'fee-matches',
                  args: { expected: '2.50' },
                  line: 15,
                },
              ],
            },
          ],
        },
      ],
    });
  });

  it('parses examples/review-and-history.qa.md exactly', () => {
    expect(
      parseQaFile(readExample('review-and-history.qa.md'), options),
    ).toEqual({
      frontMatter: {
        baseUrl: 'https://app.example.com',
        authorizedBy: 's1meer',
        vars: { quoteId: 'Q-1001' },
      },
      tests: [
        {
          title: 'Review page shows the confirmed quote',
          body: [
            '1. Navigate to /review',
            '2. Click confirm',
            'Expect: a confirmation message appears',
          ].join('\n'),
          steps: [
            {
              text: '1. Navigate to /review',
              line: 9,
              expects: [],
              rules: [],
            },
            {
              text: '2. Click confirm',
              line: 10,
              expects: [{ text: 'a confirmation message appears', line: 11 }],
              rules: [],
            },
          ],
        },
        {
          title: 'History lists the confirmed quote',
          body: [
            '- Navigate to /history',
            '- Find the row for {{quoteId}}',
            'Expect: the row shows a confirmed status',
            '',
            'rule: history-shows-entry {"quoteId": "{{quoteId}}"}',
          ].join('\n'),
          steps: [
            {
              text: '- Navigate to /history',
              line: 15,
              expects: [],
              rules: [],
            },
            {
              text: '- Find the row for {{quoteId}}',
              line: 16,
              expects: [{ text: 'the row shows a confirmed status', line: 17 }],
              rules: [
                {
                  name: 'history-shows-entry',
                  args: { quoteId: 'Q-1001' },
                  line: 19,
                },
              ],
            },
          ],
        },
      ],
    });
  });
});
