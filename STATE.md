# State

Week 1 landed 2026-12-26. Week 2: Days 1–2 (action parser, `.qa.md` parser
part 1) same day as Week 1; Day 3 prerequisite + proper (fence/preamble/CR
fixes, then steps/`Expect:`/`rule:`/`{{vars}}`/secrets + golden tests) and
Round 3 commits 0–3 (rule-names injectable, demo app login, quote, and
review+history) all landed today, 2026-12-27 — **today's full plan is
done.** `v0.0.1` tagged for Week 1. Full day-by-day detail in
`JOURNAL.md`; this file tracks current state and open items only.

Last commit: merge of Round 3 commit 3 — demo app review + history pages
(`day/2026-12-27-demo-app-review-history`, merge commit `9ae0407`).

Tests: 186 passed in `@probewright/core` (9 files, 100% coverage via
`pnpm test:coverage`) + 35 passed in `@probewright/demo-app` (not held to
100% — currently ~91%, by design).

Team: Claude Code (Orchestrator, merges/pushes) + two OpenCode instances
via `hc` — Implementer in `../probewright-build` (default model, broader
allowlist) and Reviewer in `../probewright-review`
(`opencode/deepseek-v4.1-flash-free`, read-only, local-only
`opencode.json`). Neither currently blocked; OpenCode's free-usage cap
(which blocked both yesterday-equivalent, i.e. Day 2) had reset before
today's work started.

`packages/core/src/qa/parseQaFile.ts` (current shape, Day 3 + Round 3
commit 0 combined): parses `.qa.md` front matter + body into
`QaTest[]`, each with `steps: QaStep[]` (numbered/`- ` lines, raw text +
absolute line number, fence-interior lines ignored via one shared
`annotateLines` pass), each step's `expects`/`rules` attached from the
`Expect:`/`rule:` lines that follow it within the same test. `rule:` lines
validate through `assertionSchema`'s `rule` branch (reusing the
`__proto__`/`constructor`/`prototype` guard) then check the name against a
caller-supplied `knownRuleNames` set — **empty by default in the public
API**; `packages/core/src/qa/ruleNames.fixture.ts` (`TEST_KNOWN_RULE_NAMES`
— `fee-matches`, `credentials-not-logged`, `history-shows-entry`) is
test-only, used by the parser's own test suite, excluded from coverage.
`{{vars}}` resolve from front matter `vars` only, validated for existence
everywhere a token appears (including step/`Expect:` text, which is never
rewritten); secrets (front matter `secrets: [NAME, ...]`, names only)
resolve a rule arg that's exactly one secret token to a `QaSecretRef`
placeholder object, never a string. `examples/{login,quote,review-and-
history}.qa.md` are the three golden fixture files (repo root), one per
demo-app flow, each with an exact-structure golden test.

`@probewright/demo-app` (`packages/demo-app`, new today): plain Node
`http` server, no framework, no new runtime dependencies, binds
`127.0.0.1` only. One seeded user (`alice@example.com`), password from
`DEMO_LOGIN_PASSWORD` (never hardcoded/logged/echoed; empty string also
treated as unset). `checkCredentials` uses `crypto.timingSafeEqual`;
session cookie is `HttpOnly; Path=/; SameSite=Lax`, no `Secure` (plain
HTTP, deliberate). POST bodies capped at 64 KiB → `413`. `src/start.ts` is
the real run entry point and refuses to start at all if the password env
var is missing/empty — `node:` built-ins are imported as namespaces
(`import * as process from 'node:process'`, etc.), not default imports,
because `tsconfig.base.json` has `esModuleInterop: false`. Routes so far:
`GET`/`POST /login`, `GET /dashboard` (session-gated), `GET`/`POST /quote`
(session-gated; `calculateFee(amount) = Math.round(amount * 2.5) / 100`,
exactly `2.50` for `amount: 100` per the golden fixture; invalid amounts
re-render with a validation error, never reach `calculateFee`). `GET
/review` (session-gated; shows the pending quote and a confirm button, or
"Nothing to review yet." if there isn't one), `POST /review/confirm`
(records the pending quote via `history.ts`'s `confirmQuote` — sequential
`Q-1001`-style ids from an in-memory counter starting at 1001, global not
per-session — then clears the session's pending quote and shows a
confirmation message with the real id), `GET /history` (session-gated;
lists every confirmed quote, `<tr data-quote-id="...">` per row, empty
table if nothing confirmed yet). Verified live end-to-end (not just via
tests), full chain: login → quote (amount 100) → review → confirm →
history — produced exactly `Fee: $2.50` and `Q-1001`, matching
`examples/quote.qa.md` and `examples/review-and-history.qa.md`'s golden
fixtures.

Open items:

- Three minor, explicitly non-blocking notes from the login commit's
  post-build review (`packages/demo-app`, fine to leave for a
  loopback-only demo): `server.ts`'s `new URL(req.url ?? '/', ...)` is
  unguarded and could throw on a pathological request target;
  `start.ts`'s `Number(process.env.PORT ?? 4300)` turns `PORT=''` into
  `0` and non-numeric into `NaN`; `packages/demo-app/tsconfig.json`'s
  `"DOM"` lib addition is unnecessary.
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
- `parseQaFile`'s `frontMatter` is an unvalidated `Record<string,
unknown>` by design. It accepts `__proto__`/`constructor`/`prototype` as
  ordinary keys — not a pollution risk today (no merge code consumes it
  yet), but a future `Object.assign`-based config-merge layer would be
  vulnerable. Revisit when that layer is built, same pattern as the
  `rule.args` fix.
- `parseQaFile`'s fence handling doesn't respect CommonMark's 0–3-space
  leading-indentation cap — judged out of scope per the parser's "simple
  line checks, not a full Markdown parser" design.

Next: nothing queued — today's plan (Round 1 parser fixes, Round 2 parser
part 2, Round 3 rule-names/login/quote/review+history) is fully done,
merged, and pushed with CI green on every commit. Week 2's remaining
calendar days (Jan 6–8 per `PLAN.md`, landed early same-day like every
other day this project has run) have no item chosen yet; next session
picks up wherever the user directs. `PLAN.md`'s Week 2 "done when" is now
fully satisfied: the parser returns tests from the example files (Day 2 +
Day 3 golden tests) and the demo app runs through login, quote, Review,
and history (today's Round 3).

See `PLAN.md` for the full 10-week schedule, `AGENTS.md` for the team
setup, and `JOURNAL.md` for day-by-day detail.
