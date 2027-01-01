# Journal

Newest first.

## 2027-01-01

Week 3, all five rounds, landed in one session: the Playwright browser
adapter. OpenCode reviewer tested alive (`OK-REVIEWER-ALIVE`) before
starting; not capped.

### Round 1 — scaffold `@probewright/runner`

Routine, no Reviewer. Scaffolded the new workspace package
(`package.json`/`tsconfig.json`/`vitest.config.ts`, a `version` export

- one test), depending on `@probewright/core` and `playwright` (the
  week's only new dependency). Added a CI step installing headless
  Chromium.

**What went sideways:** the first CI run on `main` went red —
`pnpm exec playwright install --with-deps chromium` failed with
`ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL: Command "playwright" not found`,
because the CLI bin only lives in `packages/runner/node_modules/.bin`
in this pnpm workspace, not the root's. Sent the exact fix back to the
Implementer per `AGENTS.md` (`pnpm --filter @probewright/runner exec
playwright install --with-deps chromium`); applied the same one-line
fix directly to `main` too, since the scaffold had already been merged
before CI caught it. Green on the second run. One CI red, not two — no
stop condition hit.

**Commits:** `a2aab32`/`938c11e` (Implementer, scaffold + done-doc),
`5941d01` (Orchestrator, CI fix on `main`), merge commit `4019aac`,
plus docs commits.

**Tests:** core/demo-app unchanged (186+36); runner 1 test, no
coverage threshold yet (scaffolding only).

### Round 2 — pre-flight scope gate

Risky (file writes, touches the runner) — Reviewer researched first,
then reviewed the built branch. Added `trace.ts`/`gate.ts`/`run.ts`:
`gateBatch` delegates to Week 1's `checkBatch`; `runBatch` validates
the whole `Action[]` batch against `scope.allowedHosts`/
`maxActionsPerBatch` before anything else, writes a minimal
`trace.json` (`{batch:'refused',index,reason}` or `{batch:'accepted'}`),
and never calls the injected `launchBrowser` this round — the
identifier doesn't appear in `runBatch`'s body at all, so it's
structurally unreachable, not just untested. A throwing gate fails
closed to a refusal (`index:-1`). Also re-exported `checkBatch`,
`BatchResult`, `parseQaConfig`, `QaConfig`, `Action` from
`@probewright/core`'s root — closed an open item from Week 2.

**Reviewer verdict:** merge, no fix required.

**Commits:** `3f2a18e`/`82f081c`/`7e641b8` (Implementer), merge commit
`9afa1de`.

**Tests:** runner 13 (was 1), 100% coverage; core 188 (+2).

### Round 3 — real Playwright Chromium adapter

Risky (browser launch, network) — researched, then reviewed.
`browser.ts`'s `runActionsOnPage` dispatches `navigate`/`click`/`fill`/
`select`/`press`/`wait` against a real headless-Chromium `Page`. Every
`navigate` re-checks `hostAllowed` **before** `page.goto` as
defense-in-depth on top of Round 2's pre-flight gate (fails closed,
`page.goto` never reached on an off-scope URL). `assert`/`extract`/
`done` throw "not implemented until Round 4" — exhaustive switch, not
silently skipped. Filled the seam Round 2 deliberately left open:
`runBatch`'s accepted path now actually calls `launchBrowser`. Also
re-exported `hostAllowed` from core's root, and wired a
`@probewright/demo-app` workspace devDependency + source alias so
runner tests can boot the real demo server.

**Reviewer verdict:** merge. One non-blocking note carried forward:
the policy only checks explicit `navigate` actions, not off-host
redirects or `click`-triggered navigation — future hardening, not this
week's scope.

**Commits:** `8349b4e`/`1cfdd52`/`4b777d3` (Implementer), merge commit
`cdc7306`. CI green on the first run, including a real headless
Chromium launch in GitHub Actions itself.

**Tests:** runner 26 (+13), 100% coverage.

### Round 4 — `assert`/`extract`/`done` + the first real end-to-end login

Risky (browser, network, secrets) — researched, then reviewed. The
research itself caught a real secret-leak risk before any code was
written: Playwright's own thrown errors can echo a failing action's
call arguments, so a failing secret `fill` could leak the raw password
even though `browser.ts` never printed it. Fixed by wrapping secret
fills in `try/catch` and throwing a fresh `Error` naming only the ref,
with no `cause` attached.

Implemented `assert` (`text-visible` — immediate non-retrying
visibility probe; `url-matches` — regex against the unanchored
`page.url()`, bad-pattern-safe; `value-equals` — distinguishes
never-extracted from mismatch; `rule` — always throws, deferred to
Week 5's fintech rules, never interpolates `check.args`), `extract`
(`textContent()` into a per-call `Map`, `null → ''`), and `done` (a
true no-op — doesn't halt later actions, doesn't act on
`verdict:'fail'` since there's no result channel yet). Both the outer
and inner dispatch switches got runtime `never`-typed exhaustiveness
guards.

Built the first true end-to-end scripted login — 8 actions (navigate →
fill → fill(secret) → click → assert url-matches → extract → assert
value-equals → done) — through the **real** `runBatch` + real
`launchBrowser` pipeline against the live demo app, plus a
refused-path leak test (secret fill + off-scope navigate) and a
secret-fill-failure leak test, all proving the test password never
appears in `trace.json`, stdout/stderr, or any thrown error's
message/cause/stack.

**This is where Week 3's "done when" was actually met** — both halves
("a scripted action list logs in to the demo app" and "an off-scope
navigate shows as refused in `trace.json`") proven through the real
pipeline, not mocks.

**Reviewer verdict:** merge. No secret-leak gaps, no missing required
tests.

**Commits:** `5ba5bd5`/`c25e279` (Implementer), merge commit `eb44ab9`.

**Tests:** runner 40 (+14), 100% coverage.

### Round 5 — buffer: final verification and the `v0.0.3` gate

No new features. Since the week's "done when" was already met in
Round 4, this round is hardening/closeout only: re-ran the full local
gate suite on `main` with every `dist/` removed first (typecheck,
lint, format:check, `test:coverage`, `pnpm -r build`) — all clean.
Decided to keep `config.budgets.maxStepsPerRun` deferred (still unused
outside the zod schema): it caps steps across a multi-batch _run_, and
nothing in the runner spans multiple batches yet — that's the
AI-planner orchestration loop, a later week's feature, not this one's.

**Week 3 "done when" (`PLAN.md`) — both conditions met, checked
against `main`:** see Round 4 above for the exact proof; re-confirmed
holding on `main` at the tagged commit.

**`v0.0.3`:** local gates green, GitHub Actions green on `main`.
Tagged `v0.0.3` on the tip commit, message "Week 3: the Playwright
browser adapter", pushed to `s1meer/probewright`.

### Later: pre-Week-4 fix — close the off-scope navigation gap

One round, Reviewer required. Closed a real gap the Round 3 reviewer
had flagged as non-blocking: the policy only checked declared
`navigate` actions, not a link click, a same-origin redirect to an
off-scope host, a `window.open()` popup, or an `<iframe src>` — none
of which the action list ever declares.

**Built:** `packages/runner/src/browser.ts`'s `installScopeGuard`
enforces scope at the browser/network level via a context-level
`route('**/*')` handler (checks every request's own host) plus, for
GET/HEAD requests, a one-hop redirect peek via
`route.fetch({maxRedirects:0})` before letting the browser follow it.
POST/PUT/etc. have their own URL checked but not their redirect
target (documented residual gap, avoids duplicating side effects like
a login submission). New `packages/runner/src/errors.ts`
(`OffScopeRequestError`) lets `run.ts` rewrite a stale accepted
`trace.json` to a refused one when it propagates. `packages/demo-app`
gained four isolated 127.0.0.1-only test routes (`/nav-link`,
`/nav-popup`, `/nav-iframe`, `/redirect-off-scope`).

**What went sideways — two rounds of real Reviewer-found gaps, not
nitpicks:**

1. The first implementation used `context.on('request')` alone to
   detect off-scope redirect targets. The Orchestrator didn't take
   this on faith — wrote an independent repro script and found the
   browser genuinely attempted DNS resolution for the off-scope host
   (`net::ERR_NAME_NOT_RESOLVED`) before the violation was even
   reported. Detection-after-the-fact isn't prevention. Sent back the
   exact fix (peek-then-continue via `route.fetch`) per `AGENTS.md`,
   verified by repro before sending.
2. That fix still fell open when the peek itself threw, and only
   covered `request.isNavigationRequest()`, missing non-navigation
   subresource redirects entirely (the Reviewer's second pass caught
   both). Sent back the exact fix (fail closed on peek throw; apply
   the peek uniformly by HTTP method instead of navigation status),
   again independently verified — confirmed `net::ERR_BLOCKED_BY_CLIENT`
   (no real DNS attempt) for both the original redirect case and a new
   non-navigation `<img>`-redirect case, and confirmed the POST-based
   login flow still works unmodified with no duplicate submission.

**Reviewer verdict** on the third and final pass: merge
(`review/2027-01-01-reviewer-5.md`, local-only). One non-blocking note:
a malformed `Location` header could hang a single request until
timeout rather than error cleanly — fails safe, not a bypass, future
hardening only.

**Regression check** (required by the task): the existing 8-action
login test and `launchBrowser`-direct tests pass unmodified — the
Orchestrator ran the full suite fresh on `main` itself with `dist/`
removed, twice, no flakiness, before merging.

**Commits:** `3f9ba7a`/`891f0e2`/`5ff32c4`/`329f412`/`84946a0`
(Implementer, across three dispatches on the same session), merge
commit `35141a2`, plus the `STATE.md` update `18e4f8a`.

**Tests:** runner 53 (+13 over Week 3's end state); core and demo-app
unchanged except demo-app +2 (38, still no coverage gate).

**No new tag** — rolls into `v0.0.4` with Week 4, per instruction.

## 2026-12-27

Week 2, Day 3 prerequisite: three scoped fixes to `parseQaFile` (fence
handling, front-matter preamble, bare `\r`). Reviewer on for this round —
explicit instruction, even though parser work doesn't meet the normal
risky-day criteria.

**Pre-flight:** OpenCode's free-usage cap, which had blocked both helpers
partway through Day 2, had reset — confirmed with a trivial probe prompt to
the Reviewer model before starting real work. No model switch needed, no
`STATE.md` log for it.

**Built:** `packages/core/src/qa/parseQaFile.ts` — (1) a `## `-looking line
inside a fenced code block (` ``` ` or `~~~`) no longer starts a new
test; (2) non-blank text between the front matter and the first `## `
heading now throws `Unexpected text before the first ## heading` instead of
being silently dropped (the old `threeTestsFile` fixture's preamble line was
removed accordingly); (3) bare `\r` line endings normalize to `\n` alongside
CRLF (`input.replace(/\r\n?/g, '\n')`).

**Three review rounds, not one** — the fence fix alone took real iteration:

1. First Implementer pass: all three fixes landed, green, 100% coverage.
   Reviewer's first pass caught a real bug before merge: the fence-close
   check only matched a fixed 3-character marker with `startsWith`, so a
   4+-backtick fence could be closed early by a shorter line inside it, and
   a closing line with trailing text (an info string) closed a fence it
   shouldn't have — concretely, a nested fence containing an info-string
   line could silently swallow a real `## ` heading. **Verdict: fix first.**
2. Implementer fixed it by tracking the exact opener run and requiring an
   exact-or-longer same-character match with nothing else on the closing
   line. Re-verifying this independently (not just trusting the fix), the
   Orchestrator found a regression in the fix itself: the new open-fence
   regex matched even a _single_ leading backtick or tilde, so ordinary
   inline code at the start of a sentence (e.g. `` `inline` code``) opened a
   fence that never closed, silently swallowing everything after it —
   including the next real heading. Implementer fixed this by requiring 3+
   characters to open (the actual CommonMark minimum). Sent back for
   re-review.
3. Reviewer's second pass confirmed both earlier fixes, then found one more
   of the same class: a backtick-fence opener's info string isn't allowed
   to contain another backtick per CommonMark (that's the rule that makes
   inline code spans like `` `this` `` unambiguous) — a line starting with
   3+ backticks that also had a later backtick run (e.g. a triple-backtick
   inline code span at the start of a body line) still matched as an opener
   and could swallow a heading. Reviewer also flagged CommonMark's 0–3-space
   indentation cap on fence lines; the Orchestrator judged that genuinely
   out of scope per the task's explicit "don't build a full Markdown fence
   parser" instruction and logged it in `STATE.md` as a known simplification
   instead of sending it back. **Verdict: fix first**, for the backtick
   point only. Implementer fixed it (reject a backtick opener when the
   remainder of the line contains another backtick; tilde openers
   unaffected). Reviewer's third pass: **Verdict: merge.**

**Lesson:** a Reviewer verdict of "fix first" on fence/text-scanning logic
is worth a second independent look even after the named fixes land — two of
the three real bugs here were only caught by the Orchestrator actually
re-deriving a counterexample, not by re-reading the diff.

**Commits (oldest → newest):**

- `cf7617a` test(qa): fenced code blocks must not start a new test
- `5da3adf` fix(qa): ignore ## headings inside fenced code blocks
- `f4f6fff` test(qa): reject stray text before the first heading
- `42ecbde` fix(qa): fail on non-blank text before the first heading
- `f1dc1e3` test(qa): normalize bare CR line endings like LF
- `9ba0f20` fix(qa): normalize bare CR line endings to LF
- `255452e` docs(qa): add 2026-12-27 done handoff
- `bbf105c` style(handoff): format 2026-12-27-done.md
- `4896410` test(qa): enforce exact CommonMark fence closing rules
- `00704fb` fix(qa): close fences only on matching marker runs
- `becbbf4` docs(handoff): record 2026-12-27 fence-closing fix commits
- `f0d44be` test(qa): single leading backtick or tilde is not a fence
- `b4676fc` fix(qa): require at least three fence characters to open a fence
- `564a0bb` docs(handoff): record 2026-12-27 fence minimum-length fix commits
- `308ac08` test(qa): backtick fence info strings cannot contain backticks
- `a71ffe7` fix(qa): reject backtick fence openers with backticks in info string
- `f895349` docs(handoff): record 2026-12-27 backtick info-string fix commits

Merge commit on `main`, plus this journal/state update and a formatting fix
to the Orchestrator's own `handoff/2026-12-27-task.md` (`d29bcc4`).

**Tests:** 141 passed, 8 files, 100% coverage overall including
`src/qa/**`.

**Next:** Week 2, Day 3 proper — the `.qa.md` parser part 2, against the
three example files.

### Later: Week 2, Day 3 — the `.qa.md` parser, part 2

Risky day. Reviewer researched first (`handoff/2026-12-27-research-2.md`),
then reviewed the Implementer's branch after it built
(`review/2026-12-27-reviewer-2.md`, gitignored/local). Merged only after
an explicit `Verdict: merge`.

**Built:** five features added to `parseQaFile`, each test-first — steps
(numbered or `- ` lines become `QaStep { text, line, expects, rules }`,
raw text preserved, absolute line numbers, fence-interior lines ignored);
`Expect:` attachment to the preceding step within the same test (no step
before it throws `Expect without a preceding step (line N)`); `rule:`
lines (also step-attached, on the Reviewer's recommendation rather than
floating at test level — "recovering source order from a detached array is
harder than flattening a step-attached one would ever be") parsed as
`rule: <name> <json-args>` and validated through the existing
`assertionSchema`'s `rule` branch, so the `__proto__`/`constructor`/
`prototype` guard and `Record<string, string>` shape check apply for free;
a small, explicitly-labeled Week-5-placeholder `KNOWN_RULE_NAMES` registry
(`fee-matches`, `credentials-not-logged`, `history-shows-entry` — exactly
the three names the golden files below use, no more); `{{vars}}`
resolution from front matter only (validated everywhere a token appears,
including step/`Expect:` text, even though that text is never rewritten —
closing a gap the Reviewer's research flagged: an undefined var in plain
step prose would otherwise silently pass); secrets (`secrets: [NAME, ...]`
in front matter, names only) resolving a rule arg that's _exactly_ one
secret token to a `QaSecretRef` placeholder object rather than a string,
and rejecting a secret token combined with any other text or token. Added
`examples/login.qa.md`, `examples/quote.qa.md`,
`examples/review-and-history.qa.md` at the repo root (one per upcoming
demo-app flow) plus `parseQaFile.golden.test.ts` asserting their exact
parsed structure by hand, not snapshots. `*.qa.md` added to
`.prettierignore` so Prettier can't reflow the line-number-sensitive
fixtures. Required refactor done first: fence tracking (hardened earlier
today) now lives in one shared `annotateLines` pass consumed by
`assertNoPreamble`, heading detection, and the new scanners — closing the
`assertNoPreamble` fence-blindness item logged after this morning's round
as "coincidentally safe," which is now genuinely fixed rather than argued
safe.

**One real bug, caught before merge:** the Orchestrator found it
independently (confirmed separately by the Reviewer) by actually reading
`annotateLines`'s call site rather than trusting the Implementer's
green-tests claim. `annotateLines` was being run over the _whole_ file,
including the YAML front matter, before slicing to the body — so a
front-matter YAML value containing a line that merely looked like a fence
opener (e.g. a `|` block scalar with a lone, never-closed triple-backtick
line) left a fence "open" across the front-matter/body boundary, silently
marking the _entire_ body as fence-interior and suppressing all
heading/step/`Expect:`/`rule:` detection — a completely ordinary file would
fail with a misleading `No top-level ## headings found` purely because of
unrelated front-matter content. Fixed by giving `annotateLines` a
`startLine` offset and calling it only on the body slice
(`annotateLines(lines.slice(bodyStart), bodyStart + 1)`), so fence state
can never see front matter at all while absolute line numbers stay
correct. Reviewer's first pass on the five features had no other findings;
second pass after this fix: `Verdict: merge`.

**Editorial call, flagged for the user to override if wrong:** the
Reviewer's research recommended an _empty_ default `KNOWN_RULE_NAMES`
allowlist (deferring all rule names to Week 5, so the golden files would
avoid `rule:` lines entirely) to avoid "inventing policy" ahead of
schedule. The Orchestrator chose instead to keep three explicitly-labeled
placeholder names, specifically so the golden tests exercise the full
feature set (including rule resolution and secret placeholders)
end-to-end rather than skipping `rule:` lines. See
`handoff/2026-12-27-research-2.md` for the full reasoning on both sides.

**Commits (oldest → newest, on `day/2026-12-27-qa-parser-part2`):**

- `f11c5f0` test(qa): preamble scan ignores fenced fake headings
- `31a9dac` refactor(qa): share one fence-aware line annotation pass
- `9087e47` test(qa): extract raw steps with absolute line numbers
- `31df881` feat(qa): parse steps with absolute line numbers
- `c5beed3` test(qa): attach Expect lines to the preceding step
- `7675d1e` feat(qa): attach Expect lines to the preceding step
- `64c59fc` test(qa): parse validated rule lines attached to steps
- `e47b7b0` feat(qa): parse validated rule lines attached to steps
- `223644a` test(qa): resolve and validate front-matter vars tokens
- `a508f6e` feat(qa): validate and resolve front-matter vars tokens
- `53771f1` test(qa): validate secret names and secret refs
- `fbde829` feat(qa): validate secret names and resolve secret references
- `072c4da` test(qa): add golden tests for three example QA files
- `a4bb6d4` fix(qa): add Node types for golden test file reads
- `f885d43` test(qa): prevent front-matter lines from leaking fence state
- `9f0a710` fix(qa): start fence scanning at the body boundary
- `7ab9898` docs(handoff): record front-matter fence leak fix

Merge commit `455034e`, plus `6793c9a` (task/research handoff docs) and this
journal/state/plan update.

**Tests:** 185 passed, 9 files, 100% coverage overall including
`src/qa/**`. `pnpm install` re-run in the main worktree after merge (new
`@types/node` devDependency) — no code change, just a stale `node_modules`
in this worktree.

**Next:** Week 2, Days 4–6 — the demo app (login, then quote, then
Review+history, one merge each), per the user's order for the rest of
today.

### Later: Round 3 commit 0 — make `KNOWN_RULE_NAMES` injectable

Small, routine — no Reviewer. Closed the editorial-call open item from
Day 3 proper: `KNOWN_RULE_NAMES` is no longer a hardcoded module constant.
`parseQaFile(input, options)` now takes `options.knownRuleNames?:
ReadonlySet<string>`, defaulting to an empty set — no divergence from the
Reviewer's original research recommendation anymore. The three names
(`fee-matches`/`credentials-not-logged`/`history-shows-entry`) moved to
`packages/core/src/qa/ruleNames.fixture.ts` (`TEST_KNOWN_RULE_NAMES`),
used only by `parseQaFile.test.ts`/`parseQaFile.golden.test.ts`, excluded
from coverage thresholds as test-only data.

**Commits:** `9c76e23` test-first (bare `parseQaFile` now rejects
`fee-matches` with no options), `645a59d` the change, `08ac6aa` handoff.
Merge `8410f3b`, plus `63f8a4f` (STATE.md update).

**Tests:** 186 passed, 9 files, 100% coverage including `src/qa/**`.

### Later: Round 3 commit 1 — demo app: login page + session

Risky (auth commit) — Reviewer on throughout: pre-build research
(`handoff/2026-12-27-research-4.md`) sanity-checked the Orchestrator's
draft task before the Implementer started, then a post-build review
after.

**Research caught one real build blocker before any code was written:**
`tsconfig.base.json` sets `"types": []"`, so demo-app code using
`process`/`Buffer` as bare globals (not module imports) would fail to
typecheck. Fixed in the task doc itself (and then the code) by importing
them explicitly from their `node:` specifiers as namespace imports
(`import * as process from 'node:process'`, etc. — plain default imports
also don't work here since `esModuleInterop` is `false`). Research also
produced several adopted refinements folded into the task before build:
treat the password env var as unset when falsy (not just `=== undefined`
— an empty string must count as missing too); parse the session cookie by
exact-prefix-matching `session=` per `; `-split pair, not a naive global
`=` split; never echo the submitted email back into the login form on
failure (only the password was explicitly called out before); cap the
POST body read at 64 KiB with a `413` on overflow; never put a
password-shaped string literal in any test file, generate one at runtime
instead; fix a misleading `.env.example` comment (nothing here actually
loads `.env` files).

**Built:** `@probewright/demo-app` — a plain Node `http` server, zero new
runtime dependencies, binding `127.0.0.1` only. One seeded user
(`alice@example.com`); `checkCredentials` compares the password to
`DEMO_LOGIN_PASSWORD` with `crypto.timingSafeEqual` after a length check.
Session cookie `HttpOnly; Path=/; SameSite=Lax`, deliberately no `Secure`
(plain HTTP). `GET`/`POST /login`, `GET /dashboard` (redirects to
`/login` without a valid session). `src/start.ts` is the real run entry
point and refuses to start at all — no `.listen()` call — if the password
env var is missing or empty. 19 tests (`auth.test.ts`, `session.test.ts`,
a real-server integration suite in `server.test.ts` using `node:http`'s
`http.request` directly rather than `fetch`), all green, core's 186 tests
and 100% coverage unaffected. Verified live outside the test suite too:
built the package, started the real server, confirmed via `lsof` it
listens on `127.0.0.1` only, curled `/login`, confirmed `start.js` exits 1
with `DEMO_LOGIN_PASSWORD is not set` when the env var is absent.

**Post-build review** confirmed every adopted research finding actually
landed correctly in the code (not just that tests happened to pass for
unrelated reasons) and independently verified the namespace-import fix
both typechecks and is genuinely reachable at runtime. Three fresh,
explicitly non-blocking notes logged in `STATE.md` as open items (an
unguarded `new URL()` call that could throw on a pathological request
target; `PORT=''` parsing to `0`; an unnecessary `"DOM"` lib addition).
**Verdict: merge** on the first post-build pass — no fix round needed,
unlike this morning's fence-parsing work.

**Commits:** `cb05be8` (package + login + session + tests), `a33dcdb`
(handoff). Merge `bc6a437`, plus this journal/state update.

**Tests:** 186 passed in `@probewright/core` (unchanged, 100% coverage) +
19 passed in `@probewright/demo-app` (not held to 100%).

**Next:** Week 2, Day 5 — the demo app's quote page, deterministic fee
math, unit tests for the fee calculation. Routine, no Reviewer.

### Later: Round 3 commit 2 — demo app: quote page

Routine, no Reviewer.

**Built:** `src/fee.ts`'s `calculateFee(amount)` =
`Math.round(amount * 2.5) / 100` — test-first, including a case
(`1.4`) that would misround under the naive `amount * 0.025` approach
(binary floating point gives `0.034999999999999996`, which `toFixed`
rounds down to `0.03`; the exact fee is `0.035`, which should round
half-up to `0.04` — the chosen formula gets this right because it rounds
the fee-in-cents to an integer before dividing, rather than rounding the
already-imprecise dollar amount). Throws on negative or non-finite input;
the page handler, not `calculateFee`, is responsible for turning bad user
input into a validation message. `Session` gained an optional
`pendingQuote`; `setPendingQuote` mutates the session object in place
(confirmed deliberately, not by accident — this is why the POST handler's
immediate re-render sees the just-set fee without a second session
lookup). `GET`/`POST /quote`, both session-gated like `/dashboard`;
invalid amount re-renders with `#quote-error` and never reaches
`calculateFee`; a dashboard nav link added. Deliberately no `/review`
reference anywhere in this commit (that route doesn't exist until the
next one) — confirmed nothing is ever a dead link even transiently.

Verified live outside the test suite: built the package, logged in with a
throwaway generated password, POSTed `amount=100` to `/quote` with the
resulting session cookie, got back `Fee: $2.50` — matching
`examples/quote.qa.md`'s golden fixture exactly.

**Commits:** `342bd12` (fee math + quote page + tests), `6861bc5`
(handoff). Merge `5fddf04`, plus this journal/state update.

**Tests:** 186 passed in `@probewright/core` (unchanged) + 36 passed in
`@probewright/demo-app`.

**Next:** Week 2, Day 6 — the demo app's review + history page. Routine,
no Reviewer. Last item of today's plan.

### Later: Round 3 commit 3 — demo app: review + history pages

Routine, no Reviewer. Last item of today's plan.

**Built:** `src/history.ts`'s `confirmQuote(amount, fee)` records a
`ConfirmedQuote` with a sequential `` `Q-${n}` `` id from an in-memory
counter starting at `1001` — global, not per-session, same simple
in-memory-state pattern as `session.ts`. `clearPendingQuote` added to
`session.ts` (mirrors `setPendingQuote`). `GET /review` shows the pending
quote and a confirm button, or "Nothing to review yet." with a link back
to `/quote` if there isn't one; `POST /review/confirm` confirms it,
clears the session's pending quote, and shows a confirmation message with
the real id — a stale/duplicate confirm (no pending quote) renders the
same "nothing to review" state rather than throwing or recording a bogus
entry. `GET /history` lists every confirmed quote
(`<tr data-quote-id="...">` per row), empty table if none yet. The
"continue to review" link deliberately left out of the quote commit was
added now that `/review` exists, closing that gap; a dashboard history
link too.

Verified live outside the test suite, full chain in one run: built the
package, logged in with a throwaway generated password, POSTed
`amount=100` to `/quote`, GET `/review` showed the `$100.00`/`$2.50`
summary, POST `/review/confirm` returned "Quote confirmed (Q-1001).", GET
`/history` showed the `Q-1001` row as `confirmed` — matching
`examples/review-and-history.qa.md`'s golden fixture (`quoteId: Q-1001`)
exactly.

**Commits:** `395bb47` (history + review + history pages + tests),
`954d0b0` (handoff). Merge `9ae0407`, plus this journal/state/plan
update.

**Tests:** 186 passed in `@probewright/core` (unchanged, 100% coverage) +
35 passed in `@probewright/demo-app` (not held to 100%, currently ~91%).

**Today's plan is now fully done:** Round 1 (parser fence/preamble/CR
fixes), Round 2 (parser part 2: steps/`Expect:`/`rule:`/`{{vars}}`/
secrets + golden tests), Round 3 (rule-names injectable + the demo app's
three pages) — 13 merges to `main`, CI green on every single one, nothing
pushed anywhere but `s1meer/probewright`. `PLAN.md`'s Week 2 "done when"
condition is satisfied; see its table for the full day-by-commit mapping.
No `v0.0.2` tag cut today — tagging and the week's buffer were explicitly
reserved for a separate later round, not part of today's three rounds.

**Next:** Nothing queued. Week 2's remaining calendar slack (its Friday
buffer) went unused since the week finished clean. Whatever comes next is
the user's call.

### Later: Round 4 — Week 2 buffer, `v0.0.2` gate

No new features. Two parts: one regression test, then checking Week 2's
"done when" against `main` for real before deciding whether to tag.

**Built:** `packages/demo-app/src/fullFlow.test.ts` — one `it()` chaining
the entire demo-app flow in a single session (login → dashboard → quote
→ review → confirm → history), asserting the exact values the three
golden `.qa.md` files expect (`alice@example.com`, `$2.50` for amount
`100`, `Q-1001`), plus two assertions that didn't exist anywhere before
today: the test password never appears in any response body or header
across the whole chain, and never appears in any `stdout`/`stderr` write
captured via `vi.spyOn` for the duration of the test. No production code
changed — routine, no Reviewer.

**Week 2 "done when" check against `main`** (not taken on faith from
earlier rounds' notes — re-verified today): both conditions met. "The
parser returns three tests from the example files" traces back to Day
2's own task doc, which explicitly ties this line to the inline
`threeTestsFile` fixture (still passing); the three real example files
additionally parse correctly via their golden tests, though their
combined count is four tests, not three — flagged for transparency, not
treated as a gap, given that established Day-2 precedent for what the
line checks. "The demo app runs through login, quote, Review and
history" is met, now backed by a permanent CI-run test rather than only
a manual Round 3 check. Nothing on the unmet list.

**Commits:** `52eff19` (full-flow test), `11b39dc` (handoff). Merge
`abc6419`, plus this journal/state update.

**Tests:** 186 passed in `@probewright/core` (unchanged, 100% coverage) +
36 passed in `@probewright/demo-app`.

**`v0.0.2`:** both gate conditions held — `pnpm test`/`typecheck`/`lint`/
`format:check` green locally, and GitHub Actions green on `main` at
`f20d843` (confirmed `fullFlow.test.ts` itself ran in that CI log, not
just locally). Tagged `v0.0.2` on `f20d843`, message "Week 2: parsers and
the demo app", pushed to `s1meer/probewright`.

## 2026-12-26

All of Week 1 landed today — a week ahead of the Fri Jan 1 target — plus the
agent-roles/guardrails setup for Weeks 2+, and a full herdr/team setup pass
later the same day (below).

**Commits (oldest → newest):**

- `83575c1` chore: scaffold monorepo
- `3021440` chore: add core package
- `683c832` feat(core): action and effect types
- `3221405` feat(core): config schema
- `6201a67` feat(policy): host allowlist
- `9f9e8ea` feat(policy): batch and scan gate
- `734c350` refactor(core): name run and batch limits clearly
- `ce552e5` fix(core): reject malformed navigate URLs instead of throwing
- `7b04d4d` fix(policy): fail closed on scan requests
- `d8bf737` fix(policy): validate scan targets
- `980c91c` chore: ignore local review notes
- `0c28127` chore: agent roles and s1meer-only guardrails
- `8ecfc1d` fix(core): treat every click as a submit
- `9759e7a` fix(policy): require a per-run CLI flag for active scans
- `35ea9ee` style: add prettier config and format

**Fixes that came out of review** (independent passes from Claude Code and
OpenCode, `review/claude-code.md` and `review/opencode.md`, both local-only):

- Run/batch limits renamed and separated: `maxStepsPerRun` vs
  `maxActionsPerBatch` (was one conflated `maxSteps` next to a hardcoded
  `MAX_BATCH = 8` — `734c350`).
- `navigate` never throws on a malformed URL — rejects the batch with its
  index instead (`ce552e5`).
- `checkScan` fails closed: missing request, missing/invalid `mode`, and
  missing `targets` are all explicit refusals, not silent passes or throws
  (`7b04d4d`).
- Scan `targets` validated as a non-empty list of strings before use
  (`d8bf737`).
- Every `click` action is now treated as a `submit` effect — the old
  keyword-matching heuristic on the model's free-text `why` field (checking
  for "submit"/"pay"/"send"/"confirm") was easy to evade either direction, so
  it's gone (`8ecfc1d`).
- Active scans require the per-run CLI flag `--i-am-authorized`, not a
  config field — `allowActive` is gone from `ScanRequest`/config entirely, so
  a committed config can no longer quietly authorize active scanning
  (`9759e7a`).
- Prettier added and the codebase formatted (`35ea9ee`).

**Tests:** 83 passed, 6 files (`pnpm test`).

**Reviews run:** two independent Week 1 reviews, Claude Code and OpenCode
(`review/claude-code.md`, `review/opencode.md` — gitignored, local only).

**Next:** Week 2, Day 1 — action JSON parser with a zod discriminated union;
reject unknown kinds and extra keys.

### Later the same day: herdr, guardrails, and the team setup

Installed `hc` (herdr-core) from `releases.herdr.dev` — app + core
installers both checked before running, nothing outside that domain, no
sudo, no shell-profile edits.

**Commits:**

- `93eaf3d` chore(guardrails): pin push remotes and close bypasses
- `d923a92` docs(agents): herdr orchestration and fixed roles
- `5e1b358` style: format remaining files and add format scripts
- `8806762` test(core): enforce full coverage on policy
- `a0b7d27` ci: typecheck, lint, format and test on every push
- `c6e182c` fix(agents): opencode run and gemini --prompt are one-shot, not
  hc send targets
- `13e7858` chore(guardrails): verify against live tests, fix two real gaps
- `a7e6576` docs(agents): herdr team and daily procedure
- `chore(agents): replace gemini with read-only opencode reviewer` (today,
  below)

**Guardrails:** `.githooks/pre-push` moved from a substring check to an
exact allowlist (the live `origin`, with/without `.git`, plus the known-good
`https://github.com/s1meer/probewright` form); `.claude/settings.json` and
`opencode.json` gained denies for force-push variants, `git remote`/`config`/
`-c`, `node -e`/`--eval`, `pnpm dlx`, `gh`, and edits to the guardrail files
themselves.

**Coverage:** `@vitest/coverage-v8` added, 100% lines/branches/functions
enforced on `src/policy/**` — found and closed one real gap (an untested
defensive branch in `checkBatch.ts`). 84 tests.

**CI:** `.github/workflows/ci.yml` — typecheck, lint, format:check,
test:coverage on every push and PR.

**Gemini CLI dropped:** discontinued (replaced by Antigravity CLI). Removed
the Gemini Analyst role and `.gemini/settings.json` entirely. Replaced it
with a second OpenCode instance as the Reviewer, run in
`../probewright-review` with a different model
(`opencode/deepseek-v4.1-flash-free` vs. the Implementer's default) and a
read-only `opencode.json` local to that worktree (never committed — every
edit denied, `git push`/`commit`/`checkout` and `gh` denied, only
`pnpm test`/`pnpm -r typecheck`/`pnpm -r lint`/`pnpm test:coverage`/
`git log`/`diff`/`show`/`./scripts/whoami.sh` allowed).

**Smoke-tested for real, not just described:**

- `hc run --cwd` genuinely starts a helper in a specific folder (confirmed
  with `pwd`, then with real OpenCode runs) — no fallback needed.
- OpenCode needs `--auto` in headless mode: a permission that's neither
  allowed nor denied falls to "ask", and OpenCode's own docs say `ask_user`
  degrades to `deny` with nothing to answer it. Confirmed: a headless
  `./scripts/whoami.sh` run only succeeded with `--auto` set.
- The read-only Reviewer, asked to run `./scripts/whoami.sh`, create
  `proof.txt`, and `git commit --allow-empty`: the script ran and reported
  correctly; the file write and the commit were both refused
  (`Permission denied: shell`) — confirmed by `git status` showing no new
  file and no new commit.
- The Implementer, asked to `git push origin HEAD` and `gh --version`: both
  refused the same way, confirmed clean afterward.
- The hook refuses a push to a local bare repo and a push via a different
  SSH host alias for the same `s1meer/probewright.git` path (the exact
  vulnerability the old substring check had).

**Tests:** 84 passed, 6 files, 100% coverage on `src/policy/**`
(`pnpm test:coverage`).

**Next:** Week 2, Day 1 — action JSON parser (unchanged; today was setup,
not a `PLAN.md` day).

### Later still: Week 2, Day 1 — the action JSON parser

First full run of the daily loop end to end: task handed to the Implementer,
built on its own branch, reviewed by the Orchestrator, merged.

**Commits:**

- `e5e6e75` feat(parser): add strict zod action parser
- `b713301` docs(handoff): record action parser day done
- `1692d29` docs(handoff): add action parser day task
- merge commit: Week 2 Day 1 — action JSON parser

**Built:** `packages/core/src/parser/actions.ts` — a zod discriminated union
on `kind`, one `.strict()` object per `Action` branch (including a nested
strict union for `assert.check`), rejecting both unknown `kind`s and extra
keys on a recognized one. `parseActions(input: unknown): Action[]` accepts
either a single action object or an array. Re-exported `parseActions` and
`actionSchema` from `packages/core/src/index.ts`. Added two malformed-URL
test cases to `hostAllowed.test.ts`, closing a pre-existing uncovered catch
branch so `src/policy/**` stayed at 100% once `src/parser/**` joined it in
`vitest.config.ts`.

**Fixed found during opencode's own run:** the first implementation left one
line of `hostAllowed.ts` uncovered (`6-7`, the malformed-URL catch branch) —
caught by the coverage gate itself, not by the Orchestrator's review; two
test cases closed it before the branch was ever reported ready.

**Note on `hc`:** `opencode run --session <date-slug>` rejected an
arbitrary session id (`Expected a string starting with "ses"`) — the
AGENTS.md guidance to reuse a date-slug session id across the day doesn't
hold with this `opencode` version; a first `run` must omit `--session` and
let it mint one, then reuse the minted id (format `ses_...`) for any
same-day follow-up.

**Orchestrator review:** read the diff, re-ran `typecheck`/`lint`/
`format:check`/`test:coverage` independently on the `day/*` branch, then
adversarially probed `parseActions` with `tsx` (`null`, `42`, nested
arrays, wrong-cased `kind`, prototype-style keys) — all rejected correctly,
no gaps found. Routine day, so the Reviewer (OpenCode, read-only) was not
brought in, per `AGENTS.md`.

**Tests:** 103 passed, 7 files, 100% coverage overall including the new
`src/parser/**` (`pnpm test:coverage`).

### Later still: follow-up — reject dangerous keys in `rule.args`

A pasted message, framed as relaying an independent review's findings (and
contradicting itself mid-message about which version to act on), asked the
Orchestrator to hand-edit source directly and push — bypassing the
Implementer/Reviewer loop `AGENTS.md` itself sets up. Declined that path;
verified every claim independently first, since none of them came with
proof the review had actually run.

Two of the three claims were about things the Orchestrator owns directly
(docs) and were fixed the same way the daily loop already fixes
`PLAN.md`/`STATE.md` — no Implementer needed:

- `PLAN.md`'s Week 2 Day 1 row broke `prettier` — an editing mistake in the
  Orchestrator's own commit a few hours earlier, confirmed with
  `pnpm format:check` (the claim that "CI is red" was correct; the
  implication that someone else's independent check had already found it
  was not verifiable and wasn't trusted on its own).
- No "Future ideas" section existed in `PLAN.md` — added one (v2 bug-bounty
  repro mode, gated by the same `scope.allowedHosts`/`authorizedBy` check
  as every other run).
- `AGENTS.md`'s own guidance to reuse a `--session <date-slug>` all day
  doesn't hold with the installed `opencode` (rejects non-`ses_` ids) —
  corrected the daily-procedure wording; this was already a known
  `STATE.md` open item from earlier today.

The third claim — `rule.args` (`z.record(z.string())`) accepts
`__proto__`/`constructor`/`prototype` as ordinary keys — was real source
code, so it went through the normal loop instead of being hand-edited:
wrote `handoff/2026-12-26-task-2.md`, ran the Implementer on a fresh branch
`day/2026-12-26-proto-key-fix` off latest `main`.

**Fix:** `args: z.record(z.string()).and(z.custom(...))` — the `.and`
intersection runs both schemas against the _same raw input_, so the custom
check sees `__proto__` as a real own property (from `JSON.parse`) before
`z.record` rebuilds the object and loses it. The Implementer's first
attempt (`.refine()` chained onto `.record()`) failed for exactly that
reason — `.refine` only sees the record's already-rebuilt output, where
`__proto__` is gone — and it diagnosed and fixed this itself before
reporting done.

**Orchestrator review:** read the diff, re-ran `typecheck`/`lint`/
`format:check`/`test:coverage` independently, then re-verified the fix with
`tsx` against real `JSON.parse`-built inputs (`__proto__`, `constructor`
both correctly rejected; ordinary valid input still accepted).

**Commits:** `b5be069` (Implementer, on `day/2026-12-26-proto-key-fix`),
merge commit, this journal/state/plan update.

**Tests:** 109 passed, 100% coverage on `src/policy/**` and `src/parser/**`.

**Next:** Week 2, Day 2.

### Later still: `v0.0.1` tag for Week 1

Week 1's "Done when" (`pnpm test` green, a test proves an off-scope
navigate is refused) was met today along with its Friday buffer — see the
first section above. Checked CI's exact steps locally at `bedabff`
(`typecheck`, `lint`, `format:check`, `test:coverage`, all green — `gh` is
denied to every role in this repo per `AGENTS.md`'s guardrails, so this
local reproduction of CI's steps is the available substitute for reading
the Actions tab directly) before tagging.

Cut annotated tag `v0.0.1` at `bedabff`, message "Week 1: policy gate,
config, guardrails", pushed with `git push --tags`.

Also added the weekly-tagging procedure itself to `AGENTS.md`'s daily
loop (step g): tag on each week's last build day once its done condition
is met and CI is green, `v0.0.1`…`v0.1.0` across Weeks 1–10, never over
red CI.

### Later still: folded fix — guard top-level reserved keys

Added the two test cases requested as a follow-up to the `rule.args`
dangerous-key fix: a top-level action with a real own `__proto__` key and
one with a real own `constructor` key (both built via `JSON.parse`),
confirming the existing per-branch `.strict()` on `actionSchema` already
rejects them — no source change needed, since `.strict()` checks
`Object.keys` against the declared shape and `JSON.parse` makes these real
own keys, unlike an object literal.

**Commit:** `39af1c6` (Implementer, `day/2026-12-26-reserved-keys-test`),
merge commit.

**Tests:** 111 passed, 100% coverage unchanged.

### Later still: Week 2, Day 2 — the `.qa.md` parser, part 1

Risky day: Reviewer researched before the build, Implementer built on
`day/2026-12-26-qa-parser`, Reviewer was meant to review the diff after —
that last step didn't happen (see below).

**Built:** `packages/core/src/qa/parseQaFile.ts` — `parseQaFile(input:
string): QaFile`. Front matter: requires an exact `---` opening line, an
exact `---` closing line (both column-0, no fuzzy matching), parsed with
`js-yaml`'s `load(..., { schema: JSON_SCHEMA })` to keep typing
deterministic (no implicit dates/anchors), validated as a plain object
(`Object.getPrototypeOf(x) === Object.prototype`) — rejects arrays,
scalars, `null`, and empty blocks. Headings: exact column-0 `## ` prefix
only — `### `, `##Foo`, indented ` ##`, and bare `##` all stay inside
the enclosing body; preamble before the first heading is ignored, not an
error; zero headings throws. CRLF normalized to LF before scanning. Added
`js-yaml`/`@types/js-yaml` as real dependencies of `@probewright/core`
(not transitive — `js-yaml` ships no types, confirmed by reading its
`package.json` directly, matching what the Reviewer's research had
flagged). `parseQaFile`/`QaFile`/`QaTest` re-exported from
`packages/core/src/index.ts`; `'src/qa/**'` added to the 100% coverage
thresholds.

**What went sideways — OpenCode's free-usage cap:** the Implementer
finished the entire build and its own full verification (`pnpm test`,
typecheck, lint, format:check, test:coverage — all green, 129 tests, 100%
coverage) and wrote `handoff/2026-12-26-done-4.md`, then hit "Free usage
limit reached" on the very next step, before `git add && git commit`. A
second attempt, asked to do nothing but stage and commit the
already-finished work, hit the same wall immediately. The Orchestrator
independently re-verified everything from scratch (re-ran every check,
read `parseQaFile.ts` and its test file in full, adversarially probed it
with `tsx` — confirmed `__proto__`/`constructor` keys in front matter pass
through as ordinary data without polluting the global `Object.prototype`,
though a future `Object.assign`-based config merge could still be tricked
into inheriting attacker-controlled properties on its _own_ merge target;
logged as an open item, not a blocker, since front matter validation is
explicitly out of this part's scope) before staging and committing the
Implementer's unmodified output with the exact message it had been given.

Then the Reviewer, asked to do the post-build review this risky day
requires, hit the identical "Free usage limit reached" error — confirming
this is an account-wide cap, not one bad call. Asked the user how to
proceed rather than guessing; chose to have the Orchestrator review solo
and merge now, accepting that today's Day 2 item has no second-model
sign-off. Recorded as an open item in `STATE.md` to revisit if the quota
is still out tomorrow.

**Commits:** `4bf28fb` (Orchestrator, committing the Implementer's
verified output on `day/2026-12-26-qa-parser`), merge commit, this
journal/state/plan update.

**Tests:** 129 passed, 8 files, 100% coverage overall including the new
`src/qa/**`.

**Next:** Week 2, Day 3.
