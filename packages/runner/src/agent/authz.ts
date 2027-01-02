import { hostAllowed, type Action } from '@probewright/core';
import { openScopedSession } from '../browser.js';
import type { CheckRecord } from '../assertions.js';
import type { DriveTestStatus } from '../driveTest.js';
import type { WorkerBoardContext } from './types.js';

const NOT_FROM_A_SCRIPT = 0;
const SOURCE_TEXT = 'authz: cross-user GET replay (IDOR)';

// Validates every navigate action's host up front, atomically — nothing
// runs at all if any one of them is off-scope. Deliberately not
// checkBatch (and its maxActionsPerBatch cap): that cap bounds how many
// actions an untrusted single model call may propose at once, which has
// nothing to do with how many already-reviewed, worker-authored steps a
// deterministic setup/replay script may contain.
function assertActionsInScope(actions: Action[], allowedHosts: string[]): void {
  for (const action of actions) {
    if (action.kind === 'navigate' && !hostAllowed(action.url, allowedHosts)) {
      throw new Error(`off-scope navigate in worker script: ${action.url}`);
    }
  }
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
  // used) under B's own context.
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
export async function runAuthzWorker(
  options: AuthzWorkerOptions,
  ctx: WorkerBoardContext,
): Promise<AuthzWorkerResult> {
  assertActionsInScope(
    options.createResourceActions,
    ctx.qaConfig.scope.allowedHosts,
  );
  assertActionsInScope(options.replayActions, ctx.qaConfig.scope.allowedHosts);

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
    marker = rawText ? options.extractMarker(rawText) : undefined;
  } finally {
    await sessionA.close();
  }

  if (marker === undefined) {
    const check: CheckRecord = {
      kind: 'rule',
      line: NOT_FROM_A_SCRIPT,
      sourceText: SOURCE_TEXT,
      status: 'UNVERIFIED',
      reason: "could not capture a marker from user A's resource",
    };
    ctx.board.recordCheck(check);
    return { status: 'UNVERIFIED' };
  }

  const sessionB = await openScopedSession(ctx.qaConfig);
  let replayedBody: string;
  try {
    for (const action of options.replayActions) {
      await sessionB.runAction(action);
    }
    replayedBody = await sessionB.page.content();
  } finally {
    await sessionB.close();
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
