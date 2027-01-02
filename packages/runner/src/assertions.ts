import type { Page } from 'playwright';
import type { QaExpect, QaRule } from '@probewright/core';
import { redactKnownSecrets } from './textHelpers.js';

// Week 5 Round 5a: a real assertion engine for Expect:/rule: lines.
//
// Hard limits, by design:
// - rule: lines run deterministic code only — RULE_REGISTRY below, no
//   model anywhere in the pass/fail path.
// - Expect: lines map to one of a small set of deterministic checks
//   (title-equals, text-visible, text-hidden, url-matches,
//   value-equals, element-count) via plain pattern matching on the
//   line's own text — no model call to do the mapping either, in this
//   round. The check itself always runs in code against the DOM; there
//   is no "the model judged this visible" path. Text checks accept only
//   the sentence shapes listed below (VISIBLE_SENTENCES and
//   HIDDEN_SENTENCES) around one quoted literal; any other wording
//   stays UNVERIFIED.
// - An Expect: line (or a rule: name) that doesn't map to a registered
//   deterministic check stays UNVERIFIED with a reason. Never guessed
//   as PASS.

export type CheckStatus = 'PASS' | 'FAIL' | 'UNVERIFIED';

export interface CheckRecord {
  kind: 'expect' | 'rule';
  line: number;
  sourceText: string;
  status: CheckStatus;
  reason?: string;
  expected?: string;
  actual?: string;
}

export type DeterministicCheck =
  | { kind: 'title-equals'; expected: string }
  | { kind: 'text-visible'; text: string }
  | { kind: 'text-hidden'; text: string }
  | { kind: 'url-matches'; pattern: string }
  | { kind: 'value-equals'; variable: string; expected: string }
  | { kind: 'element-count'; text: string; count: number };

export type DeterministicOutcome =
  | { status: 'PASS' }
  | { status: 'FAIL'; expected: string; actual: string }
  | { status: 'UNVERIFIED'; reason: string };

// The only sentence shapes that become a text check, matched against the
// whole line with its quoted literal reduced to "". Anything else stays
// UNVERIFIED: listing what is accepted is safe where listing the ways to
// negate a sentence ("fails to show", "refuses to display") never ends.
const NOUN =
  '(?:page|screen|dashboard|banner|message|header|footer|form|table|list|row|line|title|heading|label|button|link|field|dialog|modal|alert|toast|notice|panel|card|section|entry|sidebar|menu)';
const SUBJECT = `(?:(?:the|a|an) )?(?:[\\w-]+ ){0,2}${NOUN}`;
const TARGET = `(?:(?:${SUBJECT}|the) )?""(?: (?:[\\w-]+ ){0,2}${NOUN})?`;
const VERB = '(?:shows?|displays?|contains?|says?)';

function sentence(body: string): RegExp {
  return new RegExp(`^${body}\\.?$`, 'i');
}

const VISIBLE_SENTENCES = [
  sentence(
    `(?:${SUBJECT} )?(?:(?:now|still|also|should|must) )?${VERB} (?:the )?""`,
  ),
  sentence(`${TARGET} (?:is|are|should be)(?: now| still| also)? visible`),
];

const HIDDEN_SENTENCES = [
  sentence(
    `(?:${SUBJECT} )?(?:no longer|never|(?:does|should|must)(?:n't| not)) ${VERB} (?:the )?""`,
  ),
  sentence(
    `${TARGET} (?:(?:is|are|should be) (?:not visible|hidden|absent)|(?:isn't|aren't) visible)`,
  ),
];

// Words that flip a sentence's meaning. A subject can't smuggle one in
// ("no error banner shows ..."): a visible check needs none of these, a
// hidden check exactly one.
const NEGATION_WORD_PATTERN =
  /\b(?:not|never|no|none|nothing|neither|nor|without|cannot|hidden|absent|missing|gone|disappears?|disappeared)\b|n't\b/gi;

// Ordered most-specific first — each returns as soon as it matches, so
// e.g. a title/url/count/equals line never also falls through to the
// generic quoted-text-visible fallback at the end.
export function mapExpectToCheck(text: string): DeterministicCheck | undefined {
  const trimmed = text.trim();

  const titleMatch = /^the page title is "([^"]+)"$/i.exec(trimmed);
  if (titleMatch) {
    return { kind: 'title-equals', expected: titleMatch[1]! };
  }

  const urlMatch = /^(?:the )?url (?:is|matches|contains) "([^"]+)"$/i.exec(
    trimmed,
  );
  if (urlMatch) {
    return { kind: 'url-matches', pattern: urlMatch[1]! };
  }

  const countMatch = /^there (?:is|are) (\d+) (.+)$/i.exec(trimmed);
  if (countMatch) {
    return {
      kind: 'element-count',
      count: Number(countMatch[1]),
      text: countMatch[2]!.trim(),
    };
  }

  // Negation is judged on the sentence around the quoted literals, so a
  // literal such as "Not found" doesn't count as one.
  const literals = [...trimmed.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  const prose = trimmed.replace(/"[^"]*"/g, '""').replace(/\u2019/g, "'");
  const negations = prose.match(NEGATION_WORD_PATTERN)?.length ?? 0;

  const equalsMatch = /^(.+?) equals "([^"]+)"$/i.exec(trimmed);
  if (equalsMatch && negations === 0) {
    return {
      kind: 'value-equals',
      variable: equalsMatch[1]!.trim(),
      expected: equalsMatch[2]!,
    };
  }

  // No literal to anchor the check, or several of which only one would be
  // checked: UNVERIFIED rather than a guess.
  const [literal, ...others] = literals;
  if (literal === undefined || others.length > 0) return undefined;

  const matches = (shape: RegExp) => shape.test(prose);
  if (negations === 0 && VISIBLE_SENTENCES.some(matches)) {
    return { kind: 'text-visible', text: literal };
  }
  if (negations === 1 && HIDDEN_SENTENCES.some(matches)) {
    return { kind: 'text-hidden', text: literal };
  }
  return undefined;
}

// Counts every visible match, not just the first: a hidden copy ahead of a
// visible one must not decide the result either way. A lookup that throws
// is reported as such, never read as "not visible".
async function countVisible(
  page: Page,
  text: string,
): Promise<number | undefined> {
  try {
    return await page
      .getByText(text, { exact: false })
      .filter({ visible: true })
      .count();
  } catch {
    return undefined;
  }
}

const LOOKUP_FAILED = {
  status: 'UNVERIFIED',
  reason: 'the page could not be queried',
} as const;

export interface CheckContext {
  page: Page;
  extracted: ReadonlyMap<string, string>;
  secretNames: string[];
}

export async function executeDeterministicCheck(
  check: DeterministicCheck,
  ctx: CheckContext,
): Promise<DeterministicOutcome> {
  switch (check.kind) {
    case 'title-equals': {
      const actual = await ctx.page.title();
      if (actual === check.expected) return { status: 'PASS' };
      return {
        status: 'FAIL',
        expected: redactKnownSecrets(check.expected, ctx.secretNames),
        actual: redactKnownSecrets(actual, ctx.secretNames),
      };
    }
    case 'text-visible': {
      const visible = await countVisible(ctx.page, check.text);
      if (visible === undefined) return LOOKUP_FAILED;
      if (visible > 0) return { status: 'PASS' };
      return {
        status: 'FAIL',
        expected: redactKnownSecrets(
          `text visible: ${check.text}`,
          ctx.secretNames,
        ),
        actual: 'not visible (missing or hidden)',
      };
    }
    case 'text-hidden': {
      const visible = await countVisible(ctx.page, check.text);
      if (visible === undefined) return LOOKUP_FAILED;
      if (visible === 0) return { status: 'PASS' };
      return {
        status: 'FAIL',
        expected: redactKnownSecrets(
          `text hidden/absent: ${check.text}`,
          ctx.secretNames,
        ),
        actual: redactKnownSecrets(
          `still visible: ${check.text}`,
          ctx.secretNames,
        ),
      };
    }
    case 'url-matches': {
      let matches = false;
      try {
        matches = new RegExp(check.pattern).test(ctx.page.url());
      } catch {
        matches = false;
      }
      if (matches) return { status: 'PASS' };
      return {
        status: 'FAIL',
        expected: `url matches /${check.pattern}/`,
        actual: redactKnownSecrets(ctx.page.url(), ctx.secretNames),
      };
    }
    case 'value-equals': {
      const actual = ctx.extracted.get(check.variable);
      if (actual === undefined) {
        return {
          status: 'UNVERIFIED',
          reason: `"${check.variable}" was never extracted`,
        };
      }
      if (actual === check.expected) return { status: 'PASS' };
      return {
        status: 'FAIL',
        expected: redactKnownSecrets(check.expected, ctx.secretNames),
        actual: redactKnownSecrets(actual, ctx.secretNames),
      };
    }
    case 'element-count': {
      const count = await ctx.page
        .getByText(check.text, { exact: false })
        .count();
      if (count === check.count) return { status: 'PASS' };
      return {
        status: 'FAIL',
        expected: `${check.count} matching "${check.text}"`,
        actual: `${count} matching "${check.text}"`,
      };
    }
  }
}

export async function runExpect(
  expect: QaExpect,
  vars: Record<string, string>,
  ctx: CheckContext,
): Promise<CheckRecord> {
  // Only non-secret vars ever reach an Expect's own text, same rule as
  // an instruction (a {{NAME}} that isn't a declared var is left
  // literal — it must be a declared secret instead, never resolved
  // here).
  const resolvedText = expect.text.replace(
    /\{\{([A-Za-z_][A-Za-z0-9_-]*)\}\}/g,
    (match, name: string) => vars[name] ?? match,
  );
  const check = mapExpectToCheck(resolvedText);
  if (!check) {
    return {
      kind: 'expect',
      line: expect.line,
      sourceText: expect.text,
      status: 'UNVERIFIED',
      reason: 'no deterministic check for this phrasing',
    };
  }
  const outcome = await executeDeterministicCheck(check, ctx);
  return {
    kind: 'expect',
    line: expect.line,
    sourceText: expect.text,
    status: outcome.status,
    ...(outcome.status === 'FAIL'
      ? { expected: outcome.expected, actual: outcome.actual }
      : {}),
    ...(outcome.status === 'UNVERIFIED' ? { reason: outcome.reason } : {}),
  };
}

export type RuleChecker = (
  rule: QaRule,
  ctx: CheckContext,
) => Promise<DeterministicOutcome>;

// Week 5 Round 5b: exact-decimal currency parsing for fee-matches.
// Returns integer cents — never a float — so "off by 0.01" can't be
// lost to floating-point rounding. Returns undefined for anything
// that isn't unambiguously parseable; callers must FAIL (never PASS)
// on undefined, surfacing the raw text.
export function parseExactFeeCents(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') return undefined;

  // Strip a leading/trailing currency symbol or code ("$", "Rs",
  // "NPR", whitespace) down to the bare digits/separators run.
  const match = /^[^\d]*(\d[\d.,]*\d|\d)[^\d]*$/.exec(trimmed);
  if (!match) return undefined;
  const numeric = match[1]!;

  const lastDot = numeric.lastIndexOf('.');
  const lastComma = numeric.lastIndexOf(',');
  let normalized: string;

  if (lastDot !== -1 && lastComma !== -1) {
    // Both separators present: only comma-thousands/dot-decimal
    // ("1,200.00") is unambiguous. The reversed, dot-thousands/
    // comma-decimal style ("1.200,00") is rejected rather than
    // guessed — there's no locale signal to disambiguate it here.
    if (lastComma > lastDot) return undefined;
    normalized = numeric.replace(/,/g, '');
  } else if (lastComma !== -1) {
    // Only commas: accept as thousands separators only when every
    // group after the first is exactly 3 digits ("1,200"); anything
    // else is ambiguous (could be a decimal comma) and rejected.
    const groups = numeric.split(',');
    if (!groups.slice(1).every((g) => g.length === 3)) return undefined;
    normalized = groups.join('');
  } else {
    normalized = numeric;
  }

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return undefined;
  const [intPart, fracPart = ''] = normalized.split('.');
  return Number(intPart) * 100 + Number(fracPart.padEnd(2, '0'));
}

async function readFeeText(page: Page): Promise<string | undefined> {
  const locator = page.getByText(/Fee:/i).first();
  const visible = await locator.isVisible().catch(() => false);
  if (!visible) return undefined;
  const full = (await locator.textContent().catch(() => null)) ?? '';
  const match = /Fee:\s*([^\n]*)$/i.exec(full);
  return (match ? match[1]! : full).trim();
}

// A rule with no registered checker stays UNVERIFIED with a clear
// reason, exactly like an unmappable Expect: line, rather than being
// silently skipped or guessed.
export const RULE_REGISTRY: Record<string, RuleChecker> = {
  'fee-matches': async (rule, ctx) => {
    const expectedArg = rule.args.expected;
    if (typeof expectedArg !== 'string') {
      return {
        status: 'UNVERIFIED',
        reason: 'fee-matches requires a string "expected" argument',
      };
    }
    const expectedCents = parseExactFeeCents(expectedArg);
    if (expectedCents === undefined) {
      return {
        status: 'UNVERIFIED',
        reason: `fee-matches "expected" argument is not a parseable amount: "${expectedArg}"`,
      };
    }

    const rawFeeText = await readFeeText(ctx.page);
    if (rawFeeText === undefined) {
      return {
        status: 'FAIL',
        expected: expectedArg,
        actual: 'no element containing "Fee:" found on the page',
      };
    }

    const actualCents = parseExactFeeCents(rawFeeText);
    if (actualCents === undefined || actualCents !== expectedCents) {
      return { status: 'FAIL', expected: expectedArg, actual: rawFeeText };
    }
    return { status: 'PASS' };
  },
};

export async function runRule(
  rule: QaRule,
  ctx: CheckContext,
): Promise<CheckRecord> {
  const checker = RULE_REGISTRY[rule.name];
  if (!checker) {
    return {
      kind: 'rule',
      line: rule.line,
      sourceText: rule.name,
      status: 'UNVERIFIED',
      reason: `no deterministic check registered for rule "${rule.name}"`,
    };
  }
  const outcome = await checker(rule, ctx);
  return {
    kind: 'rule',
    line: rule.line,
    sourceText: rule.name,
    status: outcome.status,
    ...(outcome.status === 'FAIL'
      ? { expected: outcome.expected, actual: outcome.actual }
      : {}),
    ...(outcome.status === 'UNVERIFIED' ? { reason: outcome.reason } : {}),
  };
}
