import { hostAllowed, type Action } from '@probewright/core';
import { openScopedSession } from '../browser.js';
import type { CheckRecord } from '../assertions.js';
import type { DriveTestStatus } from '../driveTest.js';
import {
  assertWithinStepBudget,
  assertWriteAllowed,
  type WorkerBoardContext,
} from './types.js';

const NOT_FROM_A_SCRIPT = 0;
const SOURCE_TEXT = 'authz: cross-user GET replay (IDOR)';

// Validates every navigate action's host up front, atomically — nothing
// runs at all if any one of them is off-scope. Deliberately not
// checkBatch (and its maxActionsPerBatch cap): that cap bounds how many
// actions an untrusted single model call may propose at once, which has
// nothing to do with how many already-reviewed, worker-authored steps a
// deterministic setup/replay script may contain (assertWithinStepBudget
// below covers that instead, against maxStepsPerRun).
function assertActionsInScope(actions: Action[], allowedHosts: string[]): void {
  for (const action of actions) {
    if (action.kind === 'navigate' && !hostAllowed(action.url, allowedHosts)) {
      throw new Error(`off-scope navigate in worker script: ${action.url}`);
    }
  }
}

// The URL a replay script's last navigate targets — used as the
// positive-control check: if user B's session doesn't actually end up
// there (e.g. a bad password bounced B back to /login), the marker's
// absence from the page means nothing and must not be read as PASS.
function lastNavigateUrl(actions: Action[]): string | undefined {
  for (let i = actions.length - 1; i >= 0; i--) {
    const action = actions[i]!;
    if (action.kind === 'navigate') return action.url;
  }
  return undefined;
}

export interface AuthzWorkerOptions {
  // Deterministic, worker-authored steps — never model-proposed — run
  // as user A to create one private resource (e.g. log in, submit and
  // confirm a quote) and land on a page that shows a marker unique to
  // it.
  createResourceActions: Action[];
  /** CSS selector, on the page createResourceActions ends on, whose
   * text content names the resource createResourceActions just made. */
  markerSelector: string;
  /** Narrows that raw text down to the exact identifier to search for
   * in user B's replay (e.g. pulling "Q-1001" out of "Quote confirmed
   * (Q-1001)." — the fuller sentence would never appear verbatim on a
   * shared listing page that only ever renders the bare id). Returns
   * undefined if the text wasn't in the expected shape. */
  extractMarker: (rawText: string) => string | undefined;
  // Deterministic steps run as user B — a second, independently and
  // legitimately authenticated session, never user A's cookie reused
  // or forged — replaying the in-scope GET captured as user A (e.g.
  // log in as B, then navigate to the same listing URL A's own flow
  // used) under B's own context. MUST end with an explicit navigate to
  // the URL being checked for the leak, even if logging in would
  // already redirect there on its own: the last navigate's url is
  // also this worker's own positive-control check — if B's session
  // doesn't actually end up there (wrong password, a redirect back to
  // /login), that's reported as UNVERIFIED, never as a silent PASS.
  replayActions: Action[];
}

export interface AuthzWorkerResult {
  status: DriveTestStatus;
  marker?: string;
}

// Own-app only: two legitimately-authenticated sessions against the
// same target, never a stolen/forged cookie and never a cross-origin
// request. User A creates a resource; user B — using nothing but B's
// own valid session — requests the same in-scope URL A's own flow
// used, and this checks whether A's marker leaked into B's response.
// No fuzzing (the URL isn't guessed or varied, it's the exact one
// captured from A's own flow) and no exploitation (nothing is written
// on B's behalf; a leak is only ever read and reported).
function unverified(
  reason: string,
  ctx: WorkerBoardContext,
): AuthzWorkerResult {
  const check: CheckRecord = {
    kind: 'rule',
    line: NOT_FROM_A_SCRIPT,
    sourceText: SOURCE_TEXT,
    status: 'UNVERIFIED',
    reason,
  };
  ctx.board.recordCheck(check);
  return { status: 'UNVERIFIED' };
}

export async function runAuthzWorker(
  options: AuthzWorkerOptions,
  ctx: WorkerBoardContext,
): Promise<AuthzWorkerResult> {
  assertWriteAllowed(ctx, 'authz');
  assertWithinStepBudget(
    options.createResourceActions.length,
    ctx.qaConfig,
    "authz worker's createResourceActions",
  );
  assertWithinStepBudget(
    options.replayActions.length,
    ctx.qaConfig,
    "authz worker's replayActions",
  );
  assertActionsInScope(
    options.createResourceActions,
    ctx.qaConfig.scope.allowedHosts,
  );
  assertActionsInScope(options.replayActions, ctx.qaConfig.scope.allowedHosts);
  // The positive-control check below needs a concrete URL to hold B's
  // session to — without one there's nothing to verify the replay
  // against, and silently skipping straight to a content-only PASS/FAIL
  // would reopen exactly the fail-open gap this check exists to close.
  const expectedUrl = lastNavigateUrl(options.replayActions);
  if (expectedUrl === undefined) {
    throw new Error(
      'replayActions must contain at least one navigate action — the URL it replays is also the positive-control check',
    );
  }

  const sessionA = await openScopedSession(ctx.qaConfig);
  let marker: string | undefined;
  try {
    for (const action of options.createResourceActions) {
      await sessionA.runAction(action);
    }
    // A short, explicit timeout and a catch: markerSelector genuinely
    // never appearing (createResourceActions didn't reach the expected
    // page) is itself the UNVERIFIED case this guards, not a bug to
    // propagate — Playwright's own default 30s actionability wait would
    // otherwise hang this call that long before resolving it the same
    // way.
    const rawText = await sessionA.page
      .locator(options.markerSelector)
      .first()
      .textContent({ timeout: 2000 })
      .catch(() => null);
    // A blank or whitespace-only marker ('', '  ' — e.g. extractMarker
    // matched but captured nothing meaningful) is just as uncaptured as
    // no marker at all: '' is a substring of every string, and a bare
    // run of whitespace is one of nearly every real page too — either
    // would make the leak check below a guaranteed, meaningless result.
    const extracted = rawText
      ? options.extractMarker(rawText)?.trim()
      : undefined;
    marker = extracted ? extracted : undefined;
  } finally {
    await sessionA.close();
  }

  if (marker === undefined) {
    return unverified("could not capture a marker from user A's resource", ctx);
  }

  const sessionB = await openScopedSession(ctx.qaConfig);
  let replayedBody: string;
  let replayedUrl: string;
  try {
    for (const action of options.replayActions) {
      await sessionB.runAction(action);
    }
    replayedBody = await sessionB.page.content();
    replayedUrl = sessionB.page.url();
  } finally {
    await sessionB.close();
  }

  // Positive control: if B's own replay never actually reached the
  // captured URL (a bad/missing password bounced B to /login, a
  // redirect landed somewhere else), the marker's absence proves
  // nothing — B never got far enough to leak or not leak it. Reporting
  // PASS here would silently claim "no IDOR" for a replay that never
  // ran at all.
  if (replayedUrl !== expectedUrl) {
    return unverified(
      `user B's replay never reached ${expectedUrl} (ended at ${replayedUrl}) — cannot conclude anything about a leak`,
      ctx,
    );
  }

  const leaked = replayedBody.includes(marker);
  const check: CheckRecord = {
    kind: 'rule',
    line: NOT_FROM_A_SCRIPT,
    sourceText: SOURCE_TEXT,
    status: leaked ? 'FAIL' : 'PASS',
    ...(leaked
      ? {
          expected: "user B's replay must not contain user A's marker",
          actual: `found: ${marker}`,
        }
      : {}),
  };
  ctx.board.recordCheck(check);
  return { status: check.status, marker };
}
