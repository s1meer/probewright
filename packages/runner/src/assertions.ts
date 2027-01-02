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
//   is no "the model judged this visible" path. Negation/hedged
//   phrasing ("is not visible", "no longer shows", "should not
//   contain", "hidden", "absent") maps to text-hidden (the negated
//   check) when there's a quoted literal to anchor it, and otherwise
//   stays UNVERIFIED — never to the positive text-visible check.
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

const TEXT_VISIBLE_VERB_PATTERN =
  /\b(shows?|displays?|contains?|says?|is visible|are visible)\b/i;

// Negation/hedged phrasing (Week 5 Round 5a follow-up) — checked before
// the positive text-visible fallback below, and always returns (a
// negated check, or undefined) rather than falling through, so none of
// this can ever land on the positive check instead: "no longer shows"
// contains "shows", and would otherwise match TEXT_VISIBLE_VERB_PATTERN
// with the opposite of the intended meaning.
const NEGATION_CUE_PATTERN =
  /\b(?:is not|isn't|are not|aren't|no longer (?:shows?|displays?|contains?)|should(?:n't| not) contain|does(?:n't| not) contain|hidden|absent)\b/i;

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

  const equalsMatch = /^(.+?) equals "([^"]+)"$/i.exec(trimmed);
  if (equalsMatch) {
    return {
      kind: 'value-equals',
      variable: equalsMatch[1]!.trim(),
      expected: equalsMatch[2]!,
    };
  }

  const quoted = /"([^"]+)"/.exec(trimmed);

  if (NEGATION_CUE_PATTERN.test(trimmed)) {
    // A negation cue with no quoted literal to anchor it ("the error
    // banner is hidden") can't be checked deterministically — what's
    // "the error banner" in DOM terms? — so it stays UNVERIFIED rather
    // than guessing. It never falls through to the code below, which
    // is what would otherwise risk the positive check.
    return quoted ? { kind: 'text-hidden', text: quoted[1]! } : undefined;
  }

  if (quoted && TEXT_VISIBLE_VERB_PATTERN.test(trimmed)) {
    return { kind: 'text-visible', text: quoted[1]! };
  }

  return undefined;
}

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
      const visible = await ctx.page
        .getByText(check.text, { exact: false })
        .first()
        .isVisible()
        .catch(() => false);
      if (visible) return { status: 'PASS' };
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
      const visible = await ctx.page
        .getByText(check.text, { exact: false })
        .first()
        .isVisible()
        .catch(() => false);
      if (!visible) return { status: 'PASS' };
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

// A snapshot of the production rule names, taken once at module load —
// callers (e.g. the CLI) that need to validate a .qa.md file's `rule:`
// lines via parseQaFile's `knownRuleNames` option should use this
// rather than hardcoding a list that drifts from RULE_REGISTRY. Tests
// that temporarily add/delete their own entries on RULE_REGISTRY do so
// after this line runs, so they never leak into this set.
export const KNOWN_RULE_NAMES: ReadonlySet<string> = new Set(
  Object.keys(RULE_REGISTRY),
);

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
