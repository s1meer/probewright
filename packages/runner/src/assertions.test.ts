import { chromium, type Browser, type Page } from 'playwright';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  executeDeterministicCheck,
  mapExpectToCheck,
  parseExactFeeCents,
  runExpect,
  runRule,
  RULE_REGISTRY,
  type CheckContext,
} from './assertions.js';

const TIMEOUT_MS = 30_000;

describe('mapExpectToCheck', () => {
  it('maps a page-title line', () => {
    expect(
      mapExpectToCheck('the page title is "Sameer Ray — AI Engineer"'),
    ).toEqual({
      kind: 'title-equals',
      expected: 'Sameer Ray — AI Engineer',
    });
  });

  it('maps a url-matches line', () => {
    expect(mapExpectToCheck('the url matches "/dashboard$"')).toEqual({
      kind: 'url-matches',
      pattern: '/dashboard$',
    });
  });

  it('maps an element-count line', () => {
    expect(mapExpectToCheck('there are 3 rows')).toEqual({
      kind: 'element-count',
      count: 3,
      text: 'rows',
    });
  });

  it('maps a value-equals line', () => {
    expect(mapExpectToCheck('quoteStatus equals "confirmed"')).toEqual({
      kind: 'value-equals',
      variable: 'quoteStatus',
      expected: 'confirmed',
    });
  });

  it('maps a quoted-text line with a visibility verb to text-visible', () => {
    expect(
      mapExpectToCheck('the welcome banner shows "Welcome, alice"'),
    ).toEqual({ kind: 'text-visible', text: 'Welcome, alice' });
  });

  it('leaves an unquoted, free-form line unmapped', () => {
    expect(mapExpectToCheck('the dashboard page loads')).toBeUndefined();
    expect(
      mapExpectToCheck('the welcome banner shows the signed-in email'),
    ).toBeUndefined();
  });

  describe('negation/hedged phrasing (Week 5 Round 5a follow-up)', () => {
    it('"is not visible" maps to text-hidden, never text-visible', () => {
      expect(
        mapExpectToCheck('the error message "Invalid password" is not visible'),
      ).toEqual({ kind: 'text-hidden', text: 'Invalid password' });
    });

    it('"no longer shows" maps to text-hidden, never text-visible', () => {
      // Contains the positive verb "shows" as a substring — the exact
      // case that would wrongly match TEXT_VISIBLE_VERB_PATTERN if
      // negation weren't checked first.
      expect(
        mapExpectToCheck('the banner no longer shows "Invalid password"'),
      ).toEqual({ kind: 'text-hidden', text: 'Invalid password' });
    });

    it('"should not contain" maps to text-hidden, never text-visible', () => {
      expect(
        mapExpectToCheck('the page should not contain "Invalid password"'),
      ).toEqual({ kind: 'text-hidden', text: 'Invalid password' });
    });

    it('"hidden" maps to text-hidden when quoted, else stays UNVERIFIED', () => {
      expect(mapExpectToCheck('"Invalid password" is hidden')).toEqual({
        kind: 'text-hidden',
        text: 'Invalid password',
      });
      expect(mapExpectToCheck('the error banner is hidden')).toBeUndefined();
    });

    it('"absent" maps to text-hidden when quoted, else stays UNVERIFIED', () => {
      expect(mapExpectToCheck('"Invalid password" is absent')).toEqual({
        kind: 'text-hidden',
        text: 'Invalid password',
      });
      expect(mapExpectToCheck('the error banner is absent')).toBeUndefined();
    });
  });
});

describe('parseExactFeeCents (Week 5 Round 5b)', () => {
  it('parses an exact amount to integer cents', () => {
    expect(parseExactFeeCents('2.50')).toBe(250);
  });

  it('off by 0.01 does not round away — the two amounts parse to different cents', () => {
    expect(parseExactFeeCents('2.50')).toBe(250);
    expect(parseExactFeeCents('2.51')).toBe(251);
  });

  it('off by 1 parses to a different whole-unit amount', () => {
    expect(parseExactFeeCents('2.50')).toBe(250);
    expect(parseExactFeeCents('3.50')).toBe(350);
  });

  it('strips a currency symbol/code and a thousands comma before a decimal', () => {
    expect(parseExactFeeCents('Rs 1,200.00')).toBe(120000);
  });

  it('strips a currency symbol with a thousands comma and no decimal part', () => {
    expect(parseExactFeeCents('$1,200')).toBe(120000);
  });

  it('rejects the reversed dot-thousands/comma-decimal format unless a locale is set', () => {
    expect(parseExactFeeCents('1.200,00')).toBeUndefined();
  });

  it('rejects an empty string', () => {
    expect(parseExactFeeCents('')).toBeUndefined();
    expect(parseExactFeeCents('   ')).toBeUndefined();
  });

  it('rejects non-numeric text', () => {
    expect(parseExactFeeCents('free')).toBeUndefined();
    expect(parseExactFeeCents('n/a')).toBeUndefined();
  });

  it('rejects an ambiguous comma that is not a valid 3-digit thousands group', () => {
    expect(parseExactFeeCents('1,20')).toBeUndefined();
  });

  it('accepts a bare decimal with no currency symbol or separators', () => {
    expect(parseExactFeeCents('100')).toBe(10000);
  });

  it('rejects more than two fractional digits rather than guessing a rounding', () => {
    expect(parseExactFeeCents('2.5000')).toBeUndefined();
  });
});

describe('executeDeterministicCheck / runExpect / runRule', () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  }, TIMEOUT_MS);

  afterAll(async () => {
    await browser.close();
  }, TIMEOUT_MS);

  beforeEach(async () => {
    page = await browser.newPage();
  });

  afterEach(async () => {
    await page.close();
  });

  function ctx(overrides: Partial<CheckContext> = {}): CheckContext {
    return {
      page,
      extracted: new Map(),
      secretNames: [],
      ...overrides,
    };
  }

  it(
    'title-equals passes when the title matches',
    async () => {
      await page.setContent('<title>Widgets</title>');
      expect(
        await executeDeterministicCheck(
          { kind: 'title-equals', expected: 'Widgets' },
          ctx(),
        ),
      ).toEqual({ status: 'PASS' });
    },
    TIMEOUT_MS,
  );

  it(
    'title-equals fails with expected vs actual when it does not',
    async () => {
      await page.setContent('<title>Gadgets</title>');
      expect(
        await executeDeterministicCheck(
          { kind: 'title-equals', expected: 'Widgets' },
          ctx(),
        ),
      ).toEqual({ status: 'FAIL', expected: 'Widgets', actual: 'Gadgets' });
    },
    TIMEOUT_MS,
  );

  it(
    'text-visible passes when the text is on the page, fails with a reason when not',
    async () => {
      await page.setContent('<p>Welcome, alice</p>');
      expect(
        await executeDeterministicCheck(
          { kind: 'text-visible', text: 'Welcome, alice' },
          ctx(),
        ),
      ).toEqual({ status: 'PASS' });

      const fail = await executeDeterministicCheck(
        { kind: 'text-visible', text: 'Welcome, bob' },
        ctx(),
      );
      expect(fail.status).toBe('FAIL');
      if (fail.status === 'FAIL') {
        expect(fail.expected).toContain('Welcome, bob');
        expect(fail.actual).toContain('not visible');
      }
    },
    TIMEOUT_MS,
  );

  it(
    'url-matches passes/fails against the real page URL',
    async () => {
      await page.setContent('<p>ok</p>');
      const url = page.url();
      expect(
        await executeDeterministicCheck(
          { kind: 'url-matches', pattern: '^about:' },
          ctx(),
        ),
      ).toEqual({ status: 'PASS' });
      const fail = await executeDeterministicCheck(
        { kind: 'url-matches', pattern: '^https://never-matches\\.test' },
        ctx(),
      );
      expect(fail).toEqual({
        status: 'FAIL',
        expected: 'url matches /^https://never-matches\\.test/',
        actual: url,
      });
    },
    TIMEOUT_MS,
  );

  it(
    'url-matches fails closed (never throws) on an invalid regex pattern',
    async () => {
      await page.setContent('<p>ok</p>');
      const outcome = await executeDeterministicCheck(
        { kind: 'url-matches', pattern: '(' },
        ctx(),
      );
      expect(outcome.status).toBe('FAIL');
    },
    TIMEOUT_MS,
  );

  it(
    'value-equals is UNVERIFIED when never extracted, PASS/FAIL otherwise',
    async () => {
      await page.setContent('<p>ok</p>');
      expect(
        await executeDeterministicCheck(
          { kind: 'value-equals', variable: 'status', expected: 'confirmed' },
          ctx(),
        ),
      ).toEqual({
        status: 'UNVERIFIED',
        reason: '"status" was never extracted',
      });

      const extracted = new Map([['status', 'confirmed']]);
      expect(
        await executeDeterministicCheck(
          { kind: 'value-equals', variable: 'status', expected: 'confirmed' },
          ctx({ extracted }),
        ),
      ).toEqual({ status: 'PASS' });

      expect(
        await executeDeterministicCheck(
          { kind: 'value-equals', variable: 'status', expected: 'pending' },
          ctx({ extracted }),
        ),
      ).toEqual({ status: 'FAIL', expected: 'pending', actual: 'confirmed' });
    },
    TIMEOUT_MS,
  );

  it(
    'element-count passes/fails on the real DOM',
    async () => {
      await page.setContent('<p>apple</p><p>apple</p><p>apple</p>');
      expect(
        await executeDeterministicCheck(
          { kind: 'element-count', text: 'apple', count: 3 },
          ctx(),
        ),
      ).toEqual({ status: 'PASS' });
      expect(
        await executeDeterministicCheck(
          { kind: 'element-count', text: 'apple', count: 2 },
          ctx(),
        ),
      ).toEqual({
        status: 'FAIL',
        expected: '2 matching "apple"',
        actual: '3 matching "apple"',
      });
    },
    TIMEOUT_MS,
  );

  it(
    'text-hidden passes when the text is genuinely absent, fails when it is still visible',
    async () => {
      await page.setContent('<p>all clear</p>');
      expect(
        await executeDeterministicCheck(
          { kind: 'text-hidden', text: 'Invalid password' },
          ctx(),
        ),
      ).toEqual({ status: 'PASS' });

      await page.setContent('<p>Invalid password</p>');
      expect(
        await executeDeterministicCheck(
          { kind: 'text-hidden', text: 'Invalid password' },
          ctx(),
        ),
      ).toEqual({
        status: 'FAIL',
        expected: 'text hidden/absent: Invalid password',
        actual: 'still visible: Invalid password',
      });
    },
    TIMEOUT_MS,
  );

  it(
    'runExpect end to end: "no longer shows" is checked as hidden, not visible',
    async () => {
      await page.setContent('<p>all clear</p>');
      const record = await runExpect(
        {
          text: 'the banner no longer shows "Invalid password"',
          line: 4,
        },
        {},
        ctx(),
      );
      expect(record).toEqual({
        kind: 'expect',
        line: 4,
        sourceText: 'the banner no longer shows "Invalid password"',
        status: 'PASS',
      });
    },
    TIMEOUT_MS,
  );

  it(
    'runExpect redacts a secret value in expected/actual on a FAIL',
    async () => {
      vi.stubEnv('MY_SECRET', 'Gadgets');
      try {
        await page.setContent('<title>Gadgets</title>');
        const record = await runExpect(
          { text: 'the page title is "Widgets"', line: 3 },
          {},
          ctx({ secretNames: ['MY_SECRET'] }),
        );
        expect(record).toEqual({
          kind: 'expect',
          line: 3,
          sourceText: 'the page title is "Widgets"',
          status: 'FAIL',
          expected: 'Widgets',
          actual: '<redacted>',
        });
      } finally {
        vi.unstubAllEnvs();
      }
    },
    TIMEOUT_MS,
  );

  it('runExpect reports UNVERIFIED with a reason for an unmappable line', async () => {
    const record = await runExpect(
      { text: 'the dashboard page loads', line: 7 },
      {},
      ctx(),
    );
    expect(record).toEqual({
      kind: 'expect',
      line: 7,
      sourceText: 'the dashboard page loads',
      status: 'UNVERIFIED',
      reason: 'no deterministic check for this phrasing',
    });
  });

  it('runExpect resolves a declared {{var}} token before mapping', async () => {
    await page.setContent('<title>Widgets</title>');
    const record = await runExpect(
      { text: 'the page title is "{{expectedTitle}}"', line: 1 },
      { expectedTitle: 'Widgets' },
      ctx(),
    );
    expect(record.status).toBe('PASS');
  });

  it('runRule reports UNVERIFIED with a reason when no checker is registered', async () => {
    const record = await runRule(
      { name: 'unregistered-rule', args: {}, line: 9 },
      ctx(),
    );
    expect(record).toEqual({
      kind: 'rule',
      line: 9,
      sourceText: 'unregistered-rule',
      status: 'UNVERIFIED',
      reason: 'no deterministic check registered for rule "unregistered-rule"',
    });
  });

  it('runRule dispatches to a registered checker and reports its outcome', async () => {
    RULE_REGISTRY['test-only-rule'] = async (rule) => {
      const expected = rule.args.expected;
      return typeof expected === 'string' && expected === 'ok'
        ? { status: 'PASS' }
        : { status: 'FAIL', expected: 'ok', actual: String(expected) };
    };
    try {
      const pass = await runRule(
        { name: 'test-only-rule', args: { expected: 'ok' }, line: 11 },
        ctx(),
      );
      expect(pass).toEqual({
        kind: 'rule',
        line: 11,
        sourceText: 'test-only-rule',
        status: 'PASS',
      });

      const fail = await runRule(
        { name: 'test-only-rule', args: { expected: 'nope' }, line: 12 },
        ctx(),
      );
      expect(fail).toEqual({
        kind: 'rule',
        line: 12,
        sourceText: 'test-only-rule',
        status: 'FAIL',
        expected: 'ok',
        actual: 'nope',
      });
    } finally {
      delete RULE_REGISTRY['test-only-rule'];
    }
  });

  it('fee-matches passes when the DOM fee exactly matches expected', async () => {
    await page.setContent(
      '<p id="quote-summary">Amount: $100.00 — Fee: $2.50</p>',
    );
    const record = await runRule(
      { name: 'fee-matches', args: { expected: '2.50' }, line: 15 },
      ctx(),
    );
    expect(record).toEqual({
      kind: 'rule',
      line: 15,
      sourceText: 'fee-matches',
      status: 'PASS',
    });
  });

  it('fee-matches fails and shows expected vs actual when the DOM fee is off by 1', async () => {
    await page.setContent(
      '<p id="quote-summary">Amount: $100.00 — Fee: $3.50</p>',
    );
    const record = await runRule(
      { name: 'fee-matches', args: { expected: '2.50' }, line: 15 },
      ctx(),
    );
    expect(record).toEqual({
      kind: 'rule',
      line: 15,
      sourceText: 'fee-matches',
      status: 'FAIL',
      expected: '2.50',
      actual: '$3.50',
    });
  });

  it('fee-matches fails with the raw text, never PASS, when the DOM fee is unparseable', async () => {
    await page.setContent(
      '<p id="quote-summary">Amount: $100.00 — Fee: n/a</p>',
    );
    const record = await runRule(
      { name: 'fee-matches', args: { expected: '2.50' }, line: 15 },
      ctx(),
    );
    expect(record).toEqual({
      kind: 'rule',
      line: 15,
      sourceText: 'fee-matches',
      status: 'FAIL',
      expected: '2.50',
      actual: 'n/a',
    });
  });

  it('fee-matches fails when no element on the page shows a fee', async () => {
    await page.setContent('<p>nothing here</p>');
    const record = await runRule(
      { name: 'fee-matches', args: { expected: '2.50' }, line: 15 },
      ctx(),
    );
    expect(record).toEqual({
      kind: 'rule',
      line: 15,
      sourceText: 'fee-matches',
      status: 'FAIL',
      expected: '2.50',
      actual: 'no element containing "Fee:" found on the page',
    });
  });

  it('fee-matches stays UNVERIFIED when "expected" is missing or unparseable', async () => {
    await page.setContent(
      '<p id="quote-summary">Amount: $100.00 — Fee: $2.50</p>',
    );
    const missing = await runRule(
      { name: 'fee-matches', args: {}, line: 15 },
      ctx(),
    );
    expect(missing).toEqual({
      kind: 'rule',
      line: 15,
      sourceText: 'fee-matches',
      status: 'UNVERIFIED',
      reason: 'fee-matches requires a string "expected" argument',
    });

    const unparseable = await runRule(
      { name: 'fee-matches', args: { expected: 'n/a' }, line: 16 },
      ctx(),
    );
    expect(unparseable).toEqual({
      kind: 'rule',
      line: 16,
      sourceText: 'fee-matches',
      status: 'UNVERIFIED',
      reason:
        'fee-matches "expected" argument is not a parseable amount: "n/a"',
    });
  });
});
