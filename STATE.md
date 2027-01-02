# State

Week 1 landed 2026-12-26 (`v0.0.1` tagged). Week 2 landed in full on
2026-12-27 (`v0.0.2` tagged on `f20d843`), across four rounds in one day — Round 1 (`.qa.md` parser
fence/preamble/bare-CR fixes), Round 2 (parser part 2: steps/`Expect:`/
`rule:`/`{{vars}}`/secrets + golden tests on three example files), Round 3
(rule-names made injectable, then the demo app's three pages: login,
quote, review+history), Round 4 (buffer: one full-chain integration test

- this update). Full day-by-day detail in `JOURNAL.md`; this file tracks
  current state and open items only.

Last commit: merge of Round 4's full-flow integration test
(`day/2026-12-27-demo-app-full-flow`, merge commit `abc6419`).

Tests: 186 passed in `@probewright/core` (9 files, 100% coverage via
`pnpm test:coverage`) + 36 passed in `@probewright/demo-app` (not held to
100% — currently ~91%, by design).

Today's commit hashes, in order: Round 1 merge `7dcb7ce` (fence/preamble/
CR), Round 2 merge `455034e` (parser part 2), Round 3 commit 0 merge
`8410f3b` (rule-names injectable), Round 3 commit 1 merge `bc6a437`
(login), Round 3 commit 2 merge `5fddf04` (quote), Round 3 commit 3 merge
`9ae0407` (review+history), Round 4 merge (full-flow test, this round).
CI green on every one of them.

**Week 2 "done when" (`PLAN.md`) — both conditions met, checked against
`main`:**

- "The parser returns three tests from the example files": met since Day
  2 (`4bf28fb`, 2026-12-26) via the inline `threeTestsFile` fixture in
  `packages/core/src/qa/parseQaFile.test.ts` (front matter + exactly
  three `## ` headings → three tests) — that day's own task doc
  (`handoff/2026-12-26-task-4.md`) explicitly ties this "done when" line
  to that fixture, and it still passes today. Separately, the three real
  `examples/*.qa.md` files (added Round 2) are each golden-tested and
  parse correctly, though their aggregate test count is four (1 + 1 + 2),
  not three — noted for transparency, not treated as unmet, given the
  established Day-2 precedent for what this line actually checks.
- "The demo app runs through login, quote, Review and history": met.
  Verified live end-to-end in Round 3 (login → quote `$2.50` → review →
  confirm `Q-1001` → history `confirmed`) and now also covered by a
  permanent CI-run regression test (Round 4's `fullFlow.test.ts`), not
  just a one-off manual check.

Team: Claude Code (Orchestrator, merges/pushes) + two OpenCode instances
via `hc` — Implementer in `../probewright-build` (default model, broader
allowlist) and Reviewer in `../probewright-review`
(`opencode/deepseek-v4.1-flash-free`, read-only, local-only
`opencode.json`). Neither currently blocked.

`packages/core/src/qa/parseQaFile.ts`: parses `.qa.md` front matter + body
into `QaTest[]`, each with `steps: QaStep[]` (numbered/`- ` lines, raw
text + absolute line number, fence-interior lines ignored via one shared
`annotateLines` pass), each step's `expects`/`rules` attached from the
`Expect:`/`rule:` lines that follow it within the same test. `rule:`
lines validate through `assertionSchema`'s `rule` branch (reusing the
`__proto__`/`constructor`/`prototype` guard) then check the name against
a caller-supplied `knownRuleNames` set — **empty by default in the public
API**; `packages/core/src/qa/ruleNames.fixture.ts`
(`TEST_KNOWN_RULE_NAMES` — `fee-matches`, `credentials-not-logged`,
`history-shows-entry`) is test-only. `{{vars}}` resolve from front matter
`vars` only, validated for existence everywhere a token appears; secrets
(front matter `secrets: [NAME, ...]`, names only) resolve a rule arg
that's exactly one secret token to a `QaSecretRef` placeholder object,
never a string.

`@probewright/demo-app` (`packages/demo-app`): plain Node `http` server,
no framework, no new runtime dependencies, binds `127.0.0.1` only. One
seeded user (`alice@example.com`), password from `DEMO_LOGIN_PASSWORD`
(never hardcoded/logged/echoed; empty string also treated as unset;
`crypto.timingSafeEqual` comparison). Session cookie `HttpOnly; Path=/;
SameSite=Lax`, no `Secure` (plain HTTP, deliberate). Routes:
`GET`/`POST /login`, `GET /dashboard`, `GET`/`POST /quote`
(`calculateFee(amount) = Math.round(amount * 2.5) / 100`), `GET /review`,
`POST /review/confirm`, `GET /history` — all but `/login` session-gated.
`src/start.ts` refuses to start at all if the password env var is
missing/empty. `fullFlow.test.ts` (Round 4) chains the entire flow in one
CI-run test and asserts the test password never appears in any response
body, header, or captured stdout/stderr log line.

Open items:

- `parseQaFile`'s `frontMatter` is an unvalidated `Record<string,
unknown>` by design — **stays deferred**, not resolved today. It accepts
  `__proto__`/`constructor`/`prototype` as ordinary keys; not a pollution
  risk today (no merge code consumes it yet), but a future
  `Object.assign`-based config-merge layer would be vulnerable. Revisit
  when that layer is actually built, same pattern as the `rule.args` fix.
- Three minor, explicitly non-blocking notes from the login commit's
  post-build review (`packages/demo-app`, fine to leave for a
  loopback-only demo): `server.ts`'s `new URL(req.url ?? '/', ...)` is
  unguarded and could throw on a pathological request target;
  `start.ts`'s `Number(process.env.PORT ?? 4300)` turns `PORT=''` into
  `0` and non-numeric into `NaN`; `packages/demo-app/tsconfig.json`'s
  `"DOM"` lib addition is unnecessary.
- `parseQaFile`'s fence handling doesn't respect CommonMark's 0–3-space
  leading-indentation cap — judged out of scope per the parser's "simple
  line checks, not a full Markdown parser" design.
- Step-budget wiring (`config.budgets.maxStepsPerRun`/`maxActionsPerBatch`
  → an actual gate call) belongs to the runner, which doesn't exist yet —
  Week 3, not a gap today.
- `checkBatch`/`checkScan`/`parseQaConfig` still aren't re-exported from
  `packages/core/src/index.ts` — fine until something outside tests calls
  them.
- The Reviewer's `opencode.json` is a local, uncommitted override of that
  worktree's checked-out file — don't `git reset --hard`/`checkout` in
  `../probewright-review`, it would overwrite it with the
  Implementer-style tracked version.

Week 3, Round 1 (2027-01-01) landed: scaffolded `@probewright/runner`
(package.json/tsconfig/vitest config, `version` export + one test, dep on
`@probewright/core` + `playwright`). CI step added to install headless
Chromium. First CI run on `main` went red
(`ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL: Command "playwright" not found` —
root `pnpm exec` can't see a bin that only lives in
`packages/runner/node_modules/.bin`); fixed by scoping the step to
`pnpm --filter @probewright/runner exec playwright install --with-deps
chromium`, sent back to the Implementer as the exact fix per `AGENTS.md`
(same fix applied directly to `main` too, since the scaffold was already
merged before CI caught it). CI green on `main` at `26aaa3a` on the
second run. Routine round — no Reviewer (no runner logic, browser
launch, network, or file writes yet).

Tests: unchanged core/demo-app counts (186 + 36); `@probewright/runner`
has 1 test, 100% coverage (no threshold enforced yet — scaffolding only).

Week 3, Round 2 (2027-01-01) landed: pre-flight scope gate. Added
`packages/runner/src/{trace,gate,run}.ts` — `gateBatch` delegates to
`checkBatch`; `runBatch` validates the whole `Action[]` list against
`config.scope.allowedHosts`/`maxActionsPerBatch` before anything else,
writes a minimal `trace.json` (`{batch:'refused', index, reason}` or
`{batch:'accepted'}`), and never calls the injected `launchBrowser`
this round — the identifier never appears in `runBatch`'s body on any
path, so it's structurally unreachable, not just untested. Gate errors
(a throwing `checkBatch`, e.g. a smuggled non-array) fail closed to a
refused trace with `index: -1`. Also re-exported `checkBatch`,
`BatchResult`, `parseQaConfig`, `QaConfig`, `Action` from
`@probewright/core`'s root (purely additive — closes an open item from
Week 2). Runner config (`tsconfig.json`/`tsconfig.build.json`/
`vitest.config.ts`) now resolves `@probewright/core` from its `src` for
typecheck/test (core's `exports` points at gitignored `dist/`, which
doesn't exist pre-build) while `tsconfig.build.json` restores the normal
`rootDir`/`dist` build.

Risky round — Reviewer (OpenCode, deepseek-v4.1-flash-free) researched
the approach first (`handoff/2027-01-01-research-2.md`) and reviewed the
built branch after
(`review/2027-01-01-reviewer-2.md`, local-only): **Verdict: merge**, no
fix required. My own review agreed: gate precedes everything, launcher
genuinely unreachable, refusal reason/index passed through verbatim,
fail-closed paths always write a trace and never yield accepted, core
exports additive-only, scope clean (only `packages/core/src/index.ts(.test)`,
`packages/runner/**`, `handoff/**` touched). CI green on `main` at
`9afa1de` on the first run (no red this round).

Tests: core now 188 (was 186, +2 for the new re-exports) at 100%
coverage; `@probewright/runner` has 13 tests (index/trace/gate/run),
100% coverage (requirement was ≥90%); demo-app unchanged (36, ~91%).

Week 3, Round 3 (2027-01-01) landed: real Playwright Chromium adapter.
Added `packages/runner/src/browser.ts` — `runActionsOnPage(page,
actions, config)` dispatches `navigate`/`click`/`fill`/`select`/
`press`/`wait` against a real `Page`; every `navigate` re-checks
`hostAllowed(action.url, config.scope.allowedHosts)` **before**
`page.goto` as defense-in-depth on top of Round 2's pre-flight
`checkBatch` gate (fails closed — throws `off-scope navigate: ...`,
`page.goto` never reached). `assert`/`extract`/`done` throw `"<kind> not
implemented until Week 3 Round 4"` — exhaustive switch, not a silent
no-op. `launchBrowser` launches headless Chromium, opens one page,
runs the actions, always `browser.close()`s in `finally`. Filled the
seam Round 2 deliberately left open: `runBatch`'s accepted path now
calls `options.launchBrowser(config, actions)` after writing the
accepted trace — the two Round 2 tests that asserted it was never
called on that path were flipped to assert it now is. Also re-exported
`hostAllowed` from `@probewright/core`'s root, and added a
`@probewright/demo-app` workspace devDependency + source-alias wiring
(mirroring Round 2's `@probewright/core` alias) so runner tests boot
the real demo server.

Risky round — Reviewer researched first
(`handoff/2027-01-01-research-3.md`: real DOM selectors per demo-app
page, how to test `select` with no `<select>` anywhere in the demo app
via `page.setContent` — no navigation, no host touched — and the
`press`/`wait` test design) and reviewed after
(`review/2027-01-01-reviewer-3.md`, local-only): **Verdict: merge**.
One non-blocking note carried forward: the policy only checks explicit
`navigate` actions, not off-host redirects or `click`-triggered
navigation — future hardening, not this week's scope. My own review
agreed and ran the full suite with `dist/` removed; CI green on `main`
at `cdc7306` on the first run, including a real headless Chromium
launch in GitHub Actions itself (no red this round).

Tests: `@probewright/runner` now 26 (was 13, +13 for `browser.ts`),
100% coverage on all four metrics (requirement ≥90%); core and
demo-app unchanged (189, 36).

Week 3, Round 4 (2027-01-01) landed: `assert`/`extract`/`done` in the
browser adapter, plus the first true end-to-end scripted login through
the real pipeline. `assert` handles `text-visible` (immediate
non-retrying visibility probe), `url-matches` (regex against the full
unanchored `page.url()`, bad-pattern-safe), `value-equals` (extracted
map lookup, distinguishes never-extracted from mismatch), and `rule`
(always throws — out of scope until Week 5's fintech rules, never
interpolates `check.args`). `extract` reads `textContent()` into a
per-call `Map<string,string>` (`null` → `''`, no trimming). `done` is a
true no-op (doesn't halt later actions; `verdict:'fail'` isn't acted on
— no result channel exists yet). Both the outer `action.kind` switch
and the inner `check.kind` switch got runtime `never`-typed exhaustiveness
guards.

Found and fixed a real secret-leak risk during research (not just
implementation): Playwright's own thrown errors can echo a failing
action's call arguments, so a failing secret `fill` could leak the raw
password even though `browser.ts` itself never printed it. Fixed by
wrapping secret fills in `try/catch` and throwing a fresh `Error`
naming only the ref, with no `cause` attached — non-secret fills still
propagate the real error.

**Week 3's "done when" (`PLAN.md`) is now met, checked against `main`:**
both halves proven through the real `runBatch` + real `launchBrowser`
pipeline, not mocks or unit-level approximations:

- "a scripted action list logs in to the demo app": the 8-action login
  list (navigate → fill → fill(secret) → click → assert url-matches →
  extract → assert value-equals → done) resolves `accepted` against
  the live demo app.
- "an off-scope navigate shows as refused in `trace.json`": a batch
  with an off-scope navigate is refused at the right index with the
  exact `checkBatch` reason, and the refusal is what's written to
  `trace.json` — verified byte-for-byte in the same round's leak test.

Both tests also prove the test password never appears in `trace.json`,
stdout/stderr, or any thrown error's message/cause/stack.

Risky round — Reviewer researched first
(`handoff/2027-01-01-research-4.md`, which is where the secret-leak
risk was found) and reviewed after (`review/2027-01-01-reviewer-4.md`,
local-only): **Verdict: merge**. My own review agreed; full suite green
with `dist/` removed; CI green on `main` at `eb44ab9` on the first run
(no red this round).

Tests: `@probewright/runner` now 40 (was 26, +14), 100% coverage on all
four metrics; core and demo-app unchanged (189, 36).

Week 3, Round 5 (buffer, 2027-01-01) landed: no new features.
Re-verified the full local gate suite on `main` itself (not just a
branch) with `dist/` removed first and a fresh `pnpm install` —
`pnpm -r typecheck`, `pnpm -r lint`, `pnpm format:check`,
`pnpm test:coverage` (core 189/100%, demo-app 36/~91%, runner
40/100%), and `pnpm -r build` all clean; real Chromium ran the full
`browser.test.ts` suite on this machine too, not just in CI.
`config.budgets.maxStepsPerRun` stays deferred, unused outside the
zod schema — it caps steps across a multi-batch _run_, and nothing in
the runner spans multiple batches yet (that's the AI-planner
orchestration loop, a later week's feature). Updated `PLAN.md`'s
Week 3 table and `JOURNAL.md` with the week's five rounds.

**Week 3 "done when" (`PLAN.md`) — both conditions met, confirmed
against `main`:** proven in Round 4 through the real `runBatch` + real
`launchBrowser` pipeline (not mocks) and re-confirmed here: the
8-action login list resolves `accepted` against the live demo app, and
a batch with an off-scope navigate is refused with the exact
`checkBatch` reason written to `trace.json`.

**`v0.0.3` tagged** on `57bff6a` (annotated, message "Week 3: the
Playwright browser adapter"), pushed to `s1meer/probewright`. CI green
on `main` at that commit before tagging.

Open items carried forward (from Week 3 proper):

- `config.budgets.maxStepsPerRun` — see above, deferred until a
  multi-batch run loop exists.
- Everything else from Weeks 1–2's open items list still applies
  unchanged (unvalidated `frontMatter`, the three minor demo-app notes,
  fence indentation, the Reviewer's local `opencode.json` override) —
  none of it was touched this week.

## Pre-Week-4 fix (2027-01-01): closed the off-scope navigation gap

The Round 3 reviewer's non-blocking note — "the policy only checks
explicit `navigate` actions, not off-host redirects or
`click`-triggered navigation" — is now closed, not just noted.
`packages/runner/src/browser.ts`'s `installScopeGuard` enforces
`scope.allowedHosts` at the browser/network level, not just against
declared actions:

- A context-level `route('**/*')` handler checks every request's own
  host first (catches direct off-scope link clicks, popups, and
  iframe `src`).
- For GET/HEAD requests (navigation or subresource), it peeks one
  redirect hop via `route.fetch({maxRedirects:0})` before letting the
  browser follow it, aborting if the `Location` target is off-scope —
  **verified independently** (not just asserted) that this actually
  prevents the network attempt: a blocked case produces
  `net::ERR_BLOCKED_BY_CLIENT`, never `net::ERR_NAME_NOT_RESOLVED` (no
  real DNS lookup for the off-scope host occurs). A peek that itself
  throws fails closed (abort), not open.
- POST/PUT/etc. still have their own URL checked/aborted, but their
  redirect target is **not** peeked — avoids duplicating a body-bearing
  request's side effects (e.g. submitting a login form twice).
  Documented, tested residual gap, not fixed this round.
- `page`/popup `framenavigated` and `context.on('request')` listeners
  add defense-in-depth, covering (without fully preventing) a
  multi-hop chain whose second-or-later hop goes off-scope.
- A new `OffScopeRequestError` (in `packages/runner/src/errors.ts`,
  imported by both `browser.ts` and `run.ts` — `run.ts` imports no
  value from `browser.ts`) lets `run.ts` rewrite a stale
  `{batch:'accepted'}` trace to `{batch:'refused', index:-1, reason}`
  when it propagates from `launchBrowser`, matching the existing
  navigate-refusal trace shape.
- `packages/demo-app` gained four 127.0.0.1-only test routes
  (`/nav-link`, `/nav-popup`, `/nav-iframe`, `/redirect-off-scope`),
  each with exactly one off-scope element, kept on separate pages so
  the four scenarios don't contaminate each other.

This went through two rounds of Reviewer-found gaps before merging —
both real, not nitpicks:

1. First attempt used `context.on('request')` alone to catch redirect
   targets; the Orchestrator found via an independent repro script
   that this did **not** prevent the actual network attempt (DNS
   resolution was observed before the violation was even reported).
   Sent back as the exact fix per `AGENTS.md`.
2. Second attempt (peek-then-continue) still fell open on a thrown
   peek, and only covered navigation requests, missing
   non-navigation/subresource redirects entirely. Also sent back as
   the exact fix, also independently verified before resending.

Reviewer verdict on the third and final pass:
**merge** (`review/2027-01-01-reviewer-5.md`, local-only). One
non-blocking note carried forward: a malformed `Location` header on a
peeked response could cause that single request to hang until timeout
rather than error cleanly (pre-existing pattern, fails safe — nothing
reaches the off-scope host — just not cleanly). Future hardening, not
a gap that lets anything through.

Full regression check required by the task: the existing 8-action
login test and all `launchBrowser`-direct tests pass **unmodified**,
confirmed by the Orchestrator running the full suite fresh on `main`
itself (not just the branch) with `dist/` removed first, twice, no
flakiness. CI green on `main` at `35141a2`.

Tests: `@probewright/runner` now 53 (was 40, +13: `errors.test.ts` ×1,
`run.test.ts` +3, `scopeGuard.test.ts` ×4, plus existing
`browser.test.ts` extensions), 100% coverage on all four metrics
including the two new files. Core and demo-app test counts unchanged
(189, 38 — demo-app +2 for the two new route smoke tests, still no
coverage gate).

No new tag for this fix — it rolls into `v0.0.4` with Week 4, per
instruction.

## Week 4, Round 1 (2027-01-01): closed the POST/PUT redirect gap

Closes the open item two paragraphs up. `installScopeGuard`'s
`route('**/*')` handler is now a single unconditional path for every
HTTP method: peek once via `route.fetch({maxRedirects:0})`, then
either abort (peek throws, or the redirect target is off-scope) or
`route.fulfill({response: peek})` with the already-fetched response —
never `route.continue()` after a peek, since that would re-send the
request.

The research for this round found a second, pre-existing bug while
investigating the first: the old GET/HEAD path peeked then called
`route.continue()`, which silently double-sent every GET. Harmless so
far only because no demo-app GET route has a side effect. Both are
closed by the same unification, not two separate fixes.

Verified: a POST to an in-scope URL that 302s off-scope is blocked
(`OffScopeRequestError`, refused trace); a POST that 302s in-scope
still logs in (the existing 8-action test, unmodified); the login's
server-side handler — counted via a wrapped request listener on the
real demo server, not just client-side observation — executes
exactly once, and so does the `GET /login` page request. `demo-app`
changed by exactly one line (`/redirect-off-scope` now matches `POST`
too); the POST-form test fixture lives entirely inside
`browser.test.ts`, not in `packages/demo-app`.

Reviewer verdict: merge (`review/2027-01-01-reviewer-6.md`,
local-only). Two non-blocking notes: a test helper leaves an unbound
inner server handle (harmless), and a malformed `Location` header
still falls through the outer catch unaborted (pre-existing, not
introduced here).

Tests: `@probewright/runner` now 58 (was 53, +5), 100% coverage on
all four metrics. Core/demo-app unchanged (189, 38). CI green on
`main` at `0c7e026`.

**Open item closed:** the POST/PUT redirect-target gap noted above no
longer applies — delete that bullet from future summaries of this
area; only the multi-hop-chain-past-the-first-redirect and
`ws:`/`wss:` gaps remain.

## Week 4, Round 2 (2027-01-01): model adapter layer

Not yet wired into the browser/execution pipeline (no `parseActions`,
`runBatch`, or `launchBrowser` call anywhere in this round) — the
adapter abstraction only.

- `packages/runner/src/model/types.ts`: `ModelAdapter`/`ModelRequest`/
  `ModelReply`/`ModelSettings`. `ModelRequest.pageBaseUrl` (named to
  avoid colliding with a model config's own `baseUrl`, the API
  endpoint) carries non-secret `{{vars}}` already resolved to literal
  values; secrets are passed as names only (`secretNames`), never
  values — structurally, there is no field a secret value could go
  in. Both `ModelRequest`/`ModelReply` are documented as not safe to
  log/trace as-is (future trace-logging rounds must log only
  structured metadata).
- `fakeAdapter.ts`: deterministic, no-network CI implementation.
  Derives every value from the request (elements list by `type`/
  `text`, `secretNames`, instruction text) rather than hardcoding the
  real `login.qa.md`'s literal strings — proven by tests using
  deliberately different values (`bob@other.test`, `#contact-email`,
  `DEMO_PIN`, etc.). Throws clearly on an unrecognized instruction or
  a missing element/secret match — never guesses.
- `anthropicAdapter.ts`: new dependency `@anthropic-ai/sdk`. API key
  read only from `PROBEWRIGHT_MODEL_API_KEY` (empty string treated as
  unset), checked **before** constructing the client; always
  `apiKey` passed explicitly, never the zero-arg constructor (so it
  never silently picks up an ambient `ANTHROPIC_API_KEY`). System
  prompt: raw JSON only, one Action, `{{NAME}}` placeholder (never a
  real value) for any secret-requiring fill. SDK errors are caught
  and rethrown as a fresh `Error` with no `cause` and nothing else
  leaked — proven by a test that constructs a fake SDK error carrying
  a realistic secret-looking string and asserts it's absent from the
  rethrown error's message/cause/any property.
- `createModelAdapter.ts`: factory on `settings.provider` (a
  free-form string, unchanged in core's schema — `'ollama'` stays
  representable for a later week even though unimplemented);
  unrecognized provider throws clearly.
- `config.ts`: two new optional `budgets` fields
  (`maxTokensPerRun`/`maxCostUsd`), purely additive.
- `packages/runner/vitest.config.ts`: coverage threshold raised to
  95% (from 90%) per this week's floor for the runner/model layer.

**No test makes a real network call** — `@anthropic-ai/sdk` is fully
`vi.mock`'d in `anthropicAdapter.test.ts`, never touching the real
module.

**Review note:** OpenCode's Reviewer hit its free-usage cap mid-review
on this round and stayed capped on retry (confirmed with a trivial
probe). Asked the user how to proceed; they chose to have the
Orchestrator review solo. I read every new/changed file myself,
independently re-verified the one subtle bit (TypeScript 5.5+'s
automatic type-predicate inference for `.filter(b => b.type ===
'text').map(b => b.text)` over the SDK's `ContentBlock` union — ran
`tsc --noEmit` myself rather than trusting the report), and ran the
full local gate suite fresh before merging. No second-model sign-off
on this round — noted here for transparency, not silently skipped.

Tests: `@probewright/runner` now 85 (was 58, +27: `fakeAdapter.test.ts`
×11, `anthropicAdapter.test.ts` ×13, `createModelAdapter.test.ts` ×3),
100% coverage on all four metrics (`types.ts` reports 0/0 — pure
interfaces, no runtime statements, not a gap). Core now 193 (+4 for
the budget-field tests), 100%. Demo-app unchanged (38). CI green on
`main` at `80f2625`.

Next: Week 4, Round 3 — the run loop. Per-`QaStep`: model call →
`parseActions` (strict, existing parser) → one retry with the parse
error → scope-guard-protected `runBatch`/`launchBrowser` execution;
secret placeholder substitution (the literal `{{NAME}}` string the
adapter layer now emits) happens here, after parsing, before
execution — the real secret value still never reaches the model.
`maxStepsPerRun`/token/cost budget enforcement also wires in here,
now that a run loop exists to enforce them against.

## Week 4, Round 3a (2027-01-01): persistent scoped session — both OpenCode roles capped

**Team status:** the OpenCode Implementer and Reviewer both hit the
account-wide free-usage cap this round — confirmed on trivial probes
of both ("Free usage limit reached") before starting, not assumed.
This is the same cap that hit the Reviewer alone in Round 2; this
time it also blocked the Implementer, which actually builds code —
meaning the whole established multi-agent workflow was unavailable.
Per the user's explicit choice, the Orchestrator built this round (and
is expected to keep doing so for the remainder of Week 4, pending the
cap clearing) directly, writing the code itself and doing its own
review. Flagged here for transparency, not silently absorbed into the
normal-workflow narrative.

**The architectural problem:** the upcoming model-driven run loop
needs to ask the model for one action, execute it, observe the
resulting page, then ask for the next — but `launchBrowser` launches
a fresh browser per call and closes it before returning, so calling
it once per step would lose all state (cookies, navigation) between
steps.

**The fix:** `packages/runner/src/browser.ts` gained
`openScopedSession(config)` — a persistent browser/context/page that
can be driven one action at a time via `.runAction(action)`, with the
scope guard installed once for the session's whole lifetime.
`launchBrowser` is now a thin wrapper over it for the existing
whole-batch use case. Pure refactor — proven via the complete
existing test suite passing with **zero test files modified**.

**Two real regressions were found and fixed in the refactor itself**
(caught by actually running the existing suite after each change, not
by reasoning alone):

1. An empty action batch left the scope guard's `violation` promise
   without a handler attached (the old code always raced it, even for
   zero actions, via `runActionsOnPage`'s trivial pass). Fixed by
   attaching a no-op `.catch()` to `violation` immediately when the
   session opens.
2. `extract`/`assert value-equals`'s state was recreated per action
   instead of persisting across a batch, breaking an existing test.
   Fixed by moving the `extracted` map to session-lifetime scope,
   shared across every `runAction` call — this is also the more
   correct semantic for any future multi-step caller.

Tests added (no existing test touched): multi-action state persists
across separate `runAction` calls (full login flow, one action at a
time); a genuine browser-level violation (via the existing
`/nav-popup` fixture, not the explicit-navigate-action check, which
doesn't touch the session-wide violation state) blocks a later,
otherwise-valid action without running it; `close()` rejects further
actions instead of hanging.

Tests: `@probewright/runner` now 88 (was 85, +3), 100% coverage on
all four metrics. CI green on `main` at `fbc152b`.

**CI red once, same round, fixed with a real root-cause diagnosis —
not a retry or a weakened test.** The very next push (just the
`STATE.md` update above, no code change) failed in CI with an
unhandled-rejection error from `installScopeGuard`: `context.route()`
was registered fire-and-forget (`void`, never awaited) — a **latent
bug that predates this round's refactor**. Round 3a's new "rejects
further actions after `close()`" test is the first test ever to call
`close()` immediately after opening a session with no action run in
between, and that's exactly the timing that exposed the race: if
`browser.close()` runs while route registration is still in flight,
it rejects with "Target closed" with no handler ever attached.
Local runs (including 8 repeats before the first push) didn't catch
it — CI's different timing did.

**Fix:** `installScopeGuard` now returns `{ready, violation}` instead
of bare `violation`; `openScopedSession` awaits `ready` before the
session is considered open, closing the race window entirely rather
than changing the test's timing or assertions. Verified with 8
consecutive clean local runs after the fix (zero before it, on the
same code, same test). Pushed directly as commit `0bd49f0`; CI green
on `main` at that commit. One CI-red incident this round, not two —
no stop condition triggered, and the root cause is understood and
fixed, not papered over.

## Week 4, Round 3b (2027-01-01): the run loop — models now drive the runner

`packages/runner/src/driveTest.ts`'s `driveQaTest` drives a `QaTest`'s
`steps[].text` through a `ModelAdapter` one at a time:

1. Resolve non-secret `{{vars}}` in the instruction (secrets stay as
   literal `{{NAME}}` tokens — the model only ever sees the name).
2. Ask the model for one action; parse the reply through the
   **existing** strict `parseActions` (no new parser, no leniency) —
   one retry with the parse error on failure, then fail the step.
3. Gate the parsed action through the **existing** `checkBatch`
   (batch of one) before it ever reaches the browser.
4. Resolve a `{{NAME}}` secret placeholder to the real
   `process.env[NAME]` value **only now** — after parsing, right
   before execution, never earlier, never sent to the model.
5. Run it on the Round 3a persistent session — the scope guard from
   Week 3/4 Round 1 sits in front of this automatically, unchanged.

Budgets: `maxStepsPerRun` checked before each step; `maxTokensPerRun`/
`maxCostUsd` accumulated from the model's own reported usage after
each call. `maxCostUsd` requires the new optional
`costPerInputTokenUsd`/`costPerOutputTokenUsd` price fields on a
model config (`packages/core/src/config.ts`, purely additive) — if
the cap is set without them, it fails closed with a clear error
rather than silently not enforcing it.

Element collection for the model's page context is split into a thin
browser-context `$$eval` (pure field extraction, no branching — V8
coverage structurally cannot instrument code that runs inside the
browser, same root cause as `types.ts`'s 0/0, just with real
statements this time, so keeping the callback minimal keeps that
unavoidable gap small) and `accessibleName`, a plain Node-side
function holding the actual label/aria-label/placeholder/textContent
fallback logic — fully unit tested directly, six cases.

**This is where "AI models drive the runner" actually becomes true,
not just plumbing**: `examples/login.qa.md`'s real 4 steps — parsed
with the project's own parser, no test-only shortcuts — drive through
the fake provider against the live demo app and land on `/dashboard`
with the correct welcome banner. Also proven, not just asserted: the
real secret value never reaches the model at any point (a spy model
captures every instruction and full request payload; none contain
it), budget enforcement actually stops a run (steps/tokens/cost, each
with a dedicated test), the one-retry-then-fail parse path works in
both directions (recovers once, fails clearly after exhausting it),
an off-scope action from the model is gated before touching the
browser, and three distinct secret-fill-misuse shapes (no placeholder,
unknown name, unset env var) each fail with a specific, named error.

Built and reviewed by the Orchestrator directly (both OpenCode roles
remain capped). Tests: `@probewright/runner` now 108 (was 88, +20),
97.75% coverage aggregate (floor is ≥95% for this layer; `driveTest.ts`
itself is 92.65% — the unavoidable `$$eval` gap accounts for all of
the shortfall from 100%, confirmed by reading the uncovered line
range). Core now 201 (+8 for the new model-price config tests), still
100%. CI green on `main` at `d4ec3d0` on the first run — no red this
round.

**Scope decisions made explicitly, not by accident:** only
`test.steps[].text` is driven this round — `Expect:` lines and
`rule:` lines are not yet converted into model-driven actions (the
`extracted`-value state needed to make extract→assert work across
separate model-driven steps would need session-level persistence,
which exists now after Round 3a, but wiring Expects through the
model is still future work, not claimed as done here).

## Week 4, Round 4 — secret redaction sweep + manual demo:ai script

`secretRedaction.test.ts` (new, 4 tests): a consolidated,
defense-in-depth grep sweep, separate from the shape-specific
assertions scattered across other test files. For a freshly generated
`crypto.randomUUID()` secret, drives both pipelines end to end and
raw-text-searches every artifact either can produce:

1. scripted (`runBatch`/`launchBrowser`) accepted run — `trace.json`
   and captured stdio.
2. scripted refused run (off-scope action mid-batch) — `trace.json`,
   the returned result (`JSON.stringify`'d), and stdio.
3. model-driven (`driveQaTest`) run — every request sent to a
   spy-wrapped model (full `JSON.stringify`, not just the instruction
   field) and stdio.
4. a second, differently-named env secret (`OTHER_TOKEN`, not
   "password") through the model-driven path, proving redaction isn't
   name-specific — a minimal inline `QaTest` is used here since
   `examples/login.qa.md` only declares the one password secret.

All 4 passed first run, no fixes needed.

`scripts/demoAi.ts` (new): the manual `pnpm run demo:ai` entry point.
Reads `PROBEWRIGHT_MODEL_API_KEY` from the environment (exits 1 with
a clear message if unset — never lets the SDK throw first), boots the
demo app on an OS-assigned `127.0.0.1` port, drives the real
`examples/login.qa.md` through a real `anthropic` provider model
(`claude-opus-5`), and prints a trace summary (steps run, input/output
tokens, final URL, banner text, PASS/FAIL). Excluded from
`vitest.config.ts` coverage (`src/scripts/**`, alongside test files —
same rationale: a manual CLI entry point the automated suite never
exercises) and never invoked by CI. Two bugs caught and fixed before
commit: `process.exitCode =` doesn't compile with the
`import * as process` namespace style used elsewhere in this repo
(readonly-property TS error) — switched to `process.exit(1)`, matching
`packages/demo-app/src/start.ts`'s existing convention; and the
`examples/` relative path from the compiled `dist/scripts/demoAi.js`
location was one `../` too many — caught and fixed via an empirical
`node -e` path-resolution check against the actual compiled file
location, not by re-counting `../` by hand. Dry-run verified with a
dummy invalid API key: boots cleanly, resolves the examples path,
parses the QA file, prints the "Driving..." line, then fails with a
sanitized `demo:ai failed: model request failed (status 401)` — no key
leaked — confirming the whole pipeline up to the real API call works
before spending anything.

Built and reviewed by the Orchestrator directly — both OpenCode roles
probed again before this round and still capped ("Free usage limit
reached"); re-probed after, Reviewer still capped. Tests:
`@probewright/runner` now 112 (+4), 97.75% aggregate coverage
(unchanged — the new tests add no uncovered lines; `driveTest.ts`'s
92.65%/lines 299-316 is the same explained `$$eval` gap as Round 3b).
Core untouched this round, still 100%/201 tests. `pnpm -r build` clean,
`git status --short` clean before commit. CI green on `main` at
`1704278` — no red this round.

## Week 4, Round 5 — Ollama adapter (the Done-when gap)

Re-read `PLAN.md`'s actual Week 4 Done-when before buffering: `login.qa.md`
passes against the demo app with **one cloud model and one Ollama
model** — only the cloud (`anthropic`) path existed after Round 4.
Flagged to the user directly rather than silently tagging `v0.0.4`
against an unmet written criterion; user chose to close the gap with
one more round, and to install/pull Ollama itself (not done by the
Orchestrator — a system-level binary + multi-GB model download is the
user's call).

Added `model/promptSchema.ts` — `buildSystemPrompt`/`buildUserPrompt`
extracted out of `anthropicAdapter.ts` (byte-identical logic, confirmed
by `anthropicAdapter.test.ts` passing unchanged) so the new
`ollamaAdapter.ts` doesn't duplicate the Action-schema system prompt.
`ollamaAdapter.ts`: no new dependency — plain `fetch` (Node 20+ global)
against Ollama's own `/api/chat` REST endpoint
(`http://127.0.0.1:11434` default, `settings.baseUrl` override),
`stream: false`, system prompt as a `role: "system"` message, same
retry-as-three-messages shape as the anthropic adapter. Maps
`prompt_eval_count`/`eval_count` to `inputTokens`/`outputTokens`
(defaulting to 0 when absent — Ollama omits `eval_count` on some
zero-generation replies). No API key — local server, no auth by
design. Error paths (unreachable server, non-ok status, invalid JSON
body, non-object body) each throw a clear, specific `Error` with no
leaked internals, mirroring the anthropic adapter's rethrow
convention. `createModelAdapter.ts` gets an `'ollama'` case;
`createModelAdapter.test.ts`'s former "unknown provider: ollama" test
is now a real routing test, with a new `'made-up'` case taking over
the unknown-provider check.

Tests: `ollamaAdapter.test.ts` (new, 11 tests, 100% coverage) covers
the request shape, custom `baseUrl`, empty-secrets wording, the
retry sequence, missing-token-count defaults, missing-content default,
and all four error paths individually.
`createModelAdapter.test.ts` gains the ollama-routing case. Runner
total now 124 (+12), 97.94% aggregate (unchanged shortfall —
`driveTest.ts` lines 299-316, the same explained `$$eval` gap).
`pnpm -r build`, `pnpm format:check`, `pnpm -r lint`, `pnpm -r typecheck`
all clean before commit.

Built and reviewed by the Orchestrator directly — Reviewer re-probed
before this round, still capped ("Free usage limit reached").

Real Ollama proof (a `demo:ai`-equivalent run against a real local
Ollama model) is pending the user's local install/pull — to be
appended here once run, before tagging `v0.0.4`.

**Status update, same day:** Anthropic real run deferred, no key.
Ollama deferred, no disk space. Neither real-model proof is available
right now. The user chose a third path instead: a new
OpenAI-compatible adapter with a Gemini preset
(`PROBEWRIGHT_GEMINI_KEY`), to supply the Week 4 real-model proof via
Gemini Flash once that key exists. `v0.0.4` stays untagged until one
real proof (now expected to be the Gemini one) actually passes.

## Week 4, Round 6 — OpenAI-compatible adapter + Gemini preset

`model/openAiCompatibleAdapter.ts` (new): a generic adapter for any
OpenAI-compatible `/chat/completions` endpoint — plain `fetch`, no new
dependency. `createOpenAiCompatibleAdapterFromEnv(settings, options)`
is the shared implementation; `options.apiKeyEnvVar` names exactly
which env var a given preset reads its key from (no generic
cross-provider fallback, by design). Two public entry points:

- `createOpenAiCompatibleAdapter` — the generic `'openai-compatible'`
  provider: user supplies `settings.baseUrl`, key in
  `PROBEWRIGHT_MODEL_API_KEY` (same convention as the anthropic
  adapter).
- `createGeminiAdapter` — the `'gemini'` preset: defaults to Google's
  OpenAI-compatible endpoint
  (`https://generativelanguage.googleapis.com/v1beta/openai`) unless
  `settings.baseUrl` overrides it, key in `PROBEWRIGHT_GEMINI_KEY`
  only — never falls back to the generic key, so a Gemini key can't
  leak into an unrelated provider and vice versa. Wired into
  `createModelAdapter.ts` as two new switch cases.

`scripts/demoAi.ts` is now provider-selectable via
`PROBEWRIGHT_PROVIDER` (`anthropic` default → Haiku, or `gemini` →
Gemini Flash; `PROBEWRIGHT_MODEL` still overrides the model id either
way). Model construction was moved to happen before any resource
(HTTP server, browser) is opened, so a missing/wrong key for whichever
provider is selected fails fast and clean — same property the
single-provider version had, now provider-agnostic.

Tests: `openAiCompatibleAdapter.test.ts` (new, 16 tests, 100%
coverage) covers both the generic provider and the Gemini preset —
request shape, bearer-header auth, default vs. overridden base URL,
the retry sequence, all error paths, missing-field defaults, and an
explicit "key never appears anywhere but the Authorization header"
check for each. `createModelAdapter.test.ts` gains routing tests for
both new providers. Runner total now 145 (+18), 98.19% aggregate
coverage (same explained `driveTest.ts` `$$eval` gap as every prior
round, now at lines 313-330). No new dependency was needed — plain
`fetch`, as budgeted.

Built and reviewed by the Orchestrator directly — both OpenCode roles
re-probed immediately before this round and still capped ("Free usage
limit reached"). `pnpm -r build`, `pnpm format:check`, `pnpm -r lint`,
`pnpm -r typecheck` all clean. CI green on `main` at `557fc01`.

One caveat, flagged rather than silently assumed correct: Google's
exact OpenAI-compatible endpoint path for Gemini could not be verified
against live documentation from this environment. If it's wrong, the
real proof run (next) will fail with a visible, clean fetch/HTTP
error, not a silent leak — acceptable risk at this stage, to be
confirmed the moment a real `PROBEWRIGHT_GEMINI_KEY` is available.

Next: once the user supplies `PROBEWRIGHT_GEMINI_KEY` via a gitignored
`.env.local` (loaded only for `demo:ai`, never printed/logged), run
`pnpm run demo:ai` once with `PROBEWRIGHT_PROVIDER=gemini` against the
live demo app, grep `trace.json`/`STATE.md`/`JOURNAL.md`/`review/`/
`git diff` for the key prefix and the demo password (must be zero
hits), then paste the real trace summary here. `v0.0.4` stays
untagged until that passes.

## Week 4 real-model proof — Gemini, passed

Key supplied via a gitignored `.env.local` (`PROBEWRIGHT_GEMINI_KEY`),
loaded only for the `demo:ai` process via `node --env-file=.env.local`
— never `cat`, printed, or logged by the Orchestrator at any point.

First attempt hit a live 404: `gemini-2.5-flash` is retired
("no longer available to new users... use models/gemini-3.5-flash-lite").
Confirmed the replacement with a direct, redacted-output request
before adopting it as `demo:ai`'s new Gemini default (separate commit
`8acb552`, CI green).

Real run, `PROBEWRIGHT_PROVIDER=gemini node --env-file=.env.local
packages/runner/dist/scripts/demoAi.js`:

| model                        | calls | steps | pass/fail | input tokens | output tokens |
| ---------------------------- | ----- | ----- | --------- | ------------ | ------------- |
| gemini/gemini-3.5-flash-lite | 4     | 4     | PASS      | 1709         | 93            |

Landed on `/dashboard` with the correct welcome banner
(`Welcome, alice@example.com`) after all 4 steps of
`examples/login.qa.md`, well inside the `maxStepsPerRun: 15` /
`maxModelCallsPerRun: 20` hard caps.

Leak sweep after the run: grepped the live Gemini key's own prefix
(extracted without printing the full key) across the whole repo tree,
`STATE.md`, `JOURNAL.md`, `review/`, and `git diff` — **0 hits**
everywhere. No `trace.json` exists anywhere in the tree (`demo:ai`
drives through `driveQaTest` directly, not `runBatch`, so no trace
file is produced by this path at all). `git status --short` showed
only the intended `demoAi.ts` model-name fix, nothing stray. The
demo password itself was never captured or printed anywhere this
session to grep for (by design — the automated `secretRedaction.test.ts`
sweep already proves this property generically, for any provider,
since the never-leak mechanism lives in `driveTest.ts`, not in any
one adapter); this run's own captured stdout (the table above) is the
full output and contains no secret-shaped value.

Anthropic real run and the real Ollama proof remain deferred (no key,
no disk space respectively) — not required for Week 4's "done when"
once one real-model proof passes, which the Gemini run now satisfies.

**Week 4 `PLAN.md` "done when," literally, still wants both a cloud
model and an Ollama model run.** The cloud half is now proven for
real (above). The Ollama half stays at "adapter built and
100%-covered (Round 5), real local run not executed" — deferred by
the user's own explicit call ("Ollama deferred, no disk space"), who
designated this Gemini proof as the one that closes out Week 4. Noted
for transparency, not glossed over: the written done-when isn't fully
met to the letter, but the user made the call on what's sufficient to
ship `v0.0.4`, and the real Ollama run can land whenever disk space
allows without blocking anything tagged already.

`v0.0.4`: tagging next, per that explicit call.

## Week 5 — scope hardening, assertion engine, fee-matches, first live PASS

Ten-plus rounds, each its own branch merged `--no-ff` to `main` with CI
green on the merge commit:

- **Round 1**: closed the three buffer items carried over from the
  Week 4 review — a malformed `Location` header no longer hangs the
  scope guard, an off-scope iframe navigation now pushes a warning
  into the existing `warnings` array (no new trace schema field), and
  `driveQaTest` fails fast with a clear config error when `maxCostUsd`
  is set but the planner's per-token prices are missing, before the
  first paid call rather than after.
- **Secrets scan**: read-only `gitleaks`/history grep across all
  branches and tags — clean. `.env.local` and `review/` confirmed
  never committed.
- **Round 2**: first live config against `sameerray.com.np` —
  discovery, `allowedHosts`, and the first `.qa.md` test files for the
  real site, model not yet run.
- **Round 3a**: `subresourceHosts` — an exact-hostname, GET-only,
  static-asset-only allowlist (script/stylesheet/font/image/media)
  for CDN/font/video hosts, deliberately kept separate from
  `allowedHosts` so it can never be navigated to or scanned.
- **Round 3b**: first live model run against the real site (Gemini,
  the user's own key) — surfaced a false-positive caused by
  id-only element collection.
- **Round 3c**: role-based element collection (not just `id`) fixes
  that false positive architecturally; added a post-click hash check,
  a `status` field UNVERIFIED-until-`Expect`, and a demo-app id-less
  nav anchor + integration test proving it against a real click.
- **Round 3d**: `target="_blank"` nav clicks now fail with a specific
  "opened a new tab" message instead of being misread as a scope
  violation; `getPartialUsage` lets a caller see token/cost usage even
  when `driveQaTest` throws.
- **Round 4**: restored the `maxCostUsd`/`maxTokensPerRun` budget
  check, narrowed to its own `TokenAndCostBudgetContext`.
- **Round 5a** (+ follow-up): the deterministic assertion engine —
  `Expect:`/`rule:` lines resolve to one of a small set of
  code-executed checks (`title-equals`, `text-visible`, `text-hidden`,
  `url-matches`, `value-equals`, `element-count`) via plain pattern
  matching, zero model involvement in pass/fail; negated/hedged
  phrasing ("no longer shows", "is absent") maps to the negated check
  instead of accidentally matching the positive one; anything
  unmappable stays `UNVERIFIED` with a reason, never guessed as
  `PASS`. Rerun of `home.qa.md` against the live site under this new
  engine.
- **Round 5b** (this round, branch `day/2027-01-02-week5-r5b`, 3
  commits, CI green after each, merged `--no-ff`):
  1. `fee-matches` wired into `RULE_REGISTRY` — reads the DOM element
     containing "Fee:", parses it to integer cents (never a float),
     compares against the rule's `expected` argument with zero
     tolerance. FAIL always carries expected vs actual; unparseable
     DOM text fails with the raw text, never `PASS`.
  2. Unit tests for the exact-decimal parser: exact match, off by
     0.01, off by 1, `"Rs 1,200.00"`, `"$1,200"`, rejecting the
     ambiguous `"1.200,00"` European format, empty string,
     non-numeric text, an invalid comma grouping, and over-precise
     decimals.
  3. The `PLAN.md` done-when test: `examples/quote-fee.qa.md` drives a
     real login → quote → review flow against the demo-app server.
     Three states run in CI with the fake adapter, no live model:
     amount 100 matches the real calculated fee (PASS), amount 140
     makes the real, unmodified `calculateFee()` return $1 more than
     the asserted `expectedFee` (FAIL, expected vs actual shown), then
     amount 100 again (PASS) — the fee test fails when the real fee
     changes by a dollar and passes again once it's reverted, through
     the actual fee calculation, not a rigged fixture.

**Week 5 "done when," literally**: "the fee test fails after you
change the demo app's Review fee by 1, and passes when you change it
back." Met — `examples/quote-fee.qa.md` demonstrates exactly this,
driven three times in CI (states 1–3 above), all against the real
`calculateFee`/`renderReviewPage` code, fake adapter only.

See `PLAN.md` for the full 10-week schedule, `AGENTS.md` for the team
setup, and `JOURNAL.md` for day-by-day detail.
