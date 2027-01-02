import type { Page } from 'playwright';
import type { QaExpect, QaRule } from '@probewright/core';
import { redactKnownSecrets } from './textHelpers.js';

// Week 5 Round 5a: a real assertion engine for Expect:/rule: lines.
//
// Hard limits, by design:
// - rule: lines run deterministic code only — RULE_REGISTRY below, no
//   model anywhere in the pass/fail path.
// - Expect: lines map to one of a small set of deterministic checks
//   (title-equals, text-visible, url-matches, value-equals,
//   element-count) via plain pattern matching on the line's own text —
//   no model call to do the mapping either, in this round. The check
//   itself always runs in code against the DOM; there is no "the model
//   judged this visible" path.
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
  | { kind: 'url-matches'; pattern: string }
  | { kind: 'value-equals'; variable: string; expected: string }
  | { kind: 'element-count'; text: string; count: number };

export type DeterministicOutcome =
  | { status: 'PASS' }
  | { status: 'FAIL'; expected: string; actual: string }
  | { status: 'UNVERIFIED'; reason: string };

const TEXT_VISIBLE_VERB_PATTERN =
  /\b(shows?|displays?|contains?|says?|is visible|are visible)\b/i;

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

// Empty on purpose this round — the fee-matches rule lands in Round 5b.
// A rule with no registered checker stays UNVERIFIED with a clear
// reason, exactly like an unmappable Expect: line, rather than being
// silently skipped or guessed.
export const RULE_REGISTRY: Record<string, RuleChecker> = {};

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
