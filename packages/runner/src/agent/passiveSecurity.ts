import type { Response } from 'playwright';
import type { ScopedSession } from '../browser.js';
import { redactKnownSecrets } from '../textHelpers.js';
import type { CheckRecord } from '../assertions.js';
import { computeStatus, type DriveTestStatus } from '../driveTest.js';
import type { WorkerBoardContext } from './types.js';

// line: 0 on every CheckRecord below — these findings aren't anchored to
// a .qa.md line the way an Expect:/rule: check is; 0 is a plain sentinel
// for "not from a script", consistent across every check this worker
// produces.
const NOT_FROM_A_SCRIPT = 0;

export interface SecretValue {
  name: string;
  value: string;
}

export interface CookieAttributes {
  name: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite?: string;
}

// Exported for its own direct unit test — an http:// target (every CI
// run against @probewright/demo-app) can never meaningfully set HSTS,
// so that half of this function is otherwise only reachable with a real
// https response.
export function checkSecurityHeaders(
  headers: Record<string, string>,
  isHttps: boolean,
): CheckRecord[] {
  const checks: CheckRecord[] = [];
  const hasCsp = 'content-security-policy' in headers;
  checks.push({
    kind: 'rule',
    line: NOT_FROM_A_SCRIPT,
    sourceText: 'passive-security: Content-Security-Policy header',
    status: hasCsp ? 'PASS' : 'FAIL',
    ...(hasCsp
      ? {}
      : {
          expected: 'Content-Security-Policy header present',
          actual: 'missing',
        }),
  });

  // HSTS only ever means anything over https — an http response missing
  // it isn't a finding, it's the only option, so this check is skipped
  // entirely rather than reported as a guaranteed FAIL or a meaningless
  // PASS on a plain http target.
  if (isHttps) {
    const hasHsts = 'strict-transport-security' in headers;
    checks.push({
      kind: 'rule',
      line: NOT_FROM_A_SCRIPT,
      sourceText: 'passive-security: Strict-Transport-Security header',
      status: hasHsts ? 'PASS' : 'FAIL',
      ...(hasHsts
        ? {}
        : {
            expected: 'Strict-Transport-Security header present',
            actual: 'missing',
          }),
    });
  }

  return checks;
}

// Exported for its own direct unit test, same reasoning as
// checkSecurityHeaders above.
export function checkCookieAttributes(cookie: CookieAttributes): CheckRecord {
  const problems: string[] = [];
  if (!cookie.httpOnly) problems.push('missing HttpOnly');
  if (!cookie.secure) problems.push('missing Secure');
  if (cookie.sameSite !== 'Lax' && cookie.sameSite !== 'Strict') {
    problems.push(`SameSite=${cookie.sameSite ?? 'unset'} (want Lax/Strict)`);
  }

  const sourceText = `passive-security: cookie "${cookie.name}" attributes`;
  if (problems.length === 0) {
    return {
      kind: 'rule',
      line: NOT_FROM_A_SCRIPT,
      sourceText,
      status: 'PASS',
    };
  }
  return {
    kind: 'rule',
    line: NOT_FROM_A_SCRIPT,
    sourceText,
    status: 'FAIL',
    expected: 'HttpOnly, Secure, SameSite=Lax or Strict',
    actual: problems.join(', '),
  };
}

// Exported for its own direct unit test, same reasoning as the two
// above. Reports which secret NAMES were found, never the values
// themselves (redactKnownSecrets — same convention assertions.ts uses
// for every other check that might otherwise echo a secret back into a
// report).
export function checkSecretReflection(
  pageText: string,
  secrets: SecretValue[],
): CheckRecord | undefined {
  if (secrets.length === 0) return undefined;
  const leaked = secrets.filter(
    (s) => s.value !== '' && pageText.includes(s.value),
  );
  const sourceText = 'passive-security: secret/PII reflection';
  if (leaked.length === 0) {
    return {
      kind: 'rule',
      line: NOT_FROM_A_SCRIPT,
      sourceText,
      status: 'PASS',
    };
  }
  const secretNames = secrets.map((s) => s.name);
  return {
    kind: 'rule',
    line: NOT_FROM_A_SCRIPT,
    sourceText,
    status: 'FAIL',
    expected: 'no secret value reflected in the page',
    actual: redactKnownSecrets(
      `reflected: ${leaked.map((s) => s.name).join(', ')}`,
      secretNames,
    ),
  };
}

export interface PassiveSecurityWorkerResult {
  status: DriveTestStatus;
  checksRun: number;
}

// Purely passive: makes no request and drives no navigation of its own
// at all — it only inspects a session another worker/caller already
// drove somewhere (its current cookies and rendered text) and, if one
// was captured along the way, that navigation's own Response (headers).
// response is optional: a caller that only wants the cookie/reflection
// checks (or never captured one) can omit it — the header check is
// simply skipped rather than guessed at.
export async function runPassiveSecurityWorker(
  session: ScopedSession,
  response: Response | undefined,
  ctx: WorkerBoardContext,
  secrets: SecretValue[] = [],
): Promise<PassiveSecurityWorkerResult> {
  const checks: CheckRecord[] = [];
  if (response !== undefined) {
    checks.push(
      ...checkSecurityHeaders(
        response.headers(),
        new URL(response.url()).protocol === 'https:',
      ),
    );
  }

  const cookies = await session.page.context().cookies();
  for (const cookie of cookies) {
    checks.push(checkCookieAttributes(cookie));
  }

  // Checked against both the raw HTML and the rendered visible text: a
  // secret placed in an attribute value only ever appears in the
  // former, while one placed in ordinary text is HTML-escaped there
  // (a value containing &, <, >, etc. would never match against
  // page.content() alone) and only appears verbatim in the latter.
  const pageHtml = await session.page.content();
  const visibleText = await session.page
    .evaluate(() => document.body.innerText)
    .catch(() => '');
  const reflectionCheck = checkSecretReflection(
    `${pageHtml}\n${visibleText}`,
    secrets,
  );
  if (reflectionCheck !== undefined) checks.push(reflectionCheck);

  for (const check of checks) ctx.board.recordCheck(check);
  return { status: computeStatus(checks), checksRun: checks.length };
}
