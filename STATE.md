# State

Week 1 landed early on 2026-12-26; Week 2 Days 1–2 (action parser, then the
`.qa.md` parser part 1) both ran the same day too, plus two same-day
follow-up fixes to the action parser (`rule.args` dangerous keys; top-level
reserved-key test coverage). `v0.0.1` tagged for Week 1.

Today (2026-12-27): the Week 2 Day 3 prerequisite (`parseQaFile` fence,
preamble, and bare-CR fixes), then Day 3 proper (steps, `Expect:`, `rule:`,
`{{vars}}`, secrets, and golden tests on three example files) — both with
the Reviewer on throughout, the second as an explicit risky day.

OpenCode's account-wide free-usage cap, which had blocked both helpers
partway through Day 2, had reset by today — confirmed with a trivial probe
prompt to the Reviewer model before starting. No model switch was needed.

Also today: Round 3 (Week 2, Days 4–6 — the local demo app). Commit 0:
`KNOWN_RULE_NAMES` made injectable via `parseQaFile`'s new
`knownRuleNames` option, public default now empty (resolves the
editorial-call open item from Day 3 proper). Commit 1 (Day 4): the demo
app's login page + session, Reviewer on (explicit — the auth commit),
research before build and a post-build review, `Verdict: merge`.

Last commit: merge of Round 3 commit 1 — demo app login/session
(`day/2026-12-27-demo-app-login`, merge commit `bc6a437`).

Tests: 186 passed in `@probewright/core` (9 files, 100% coverage via
`pnpm test:coverage`, unaffected by the new package) + 19 passed in the
new `@probewright/demo-app` (not held to 100% — currently ~89%, by
design).

Team: Claude Code (Orchestrator, merges/pushes) + two OpenCode instances via
`hc` — Implementer in `../probewright-build` (default model, broader
allowlist) and Reviewer in `../probewright-review`
(`opencode/deepseek-v4.1-flash-free`, read-only, local-only `opencode.json`).
Neither currently blocked.

Built today, Day 3 proper: five features added to
`packages/core/src/qa/parseQaFile.ts`, plus three example files and golden
tests — see `JOURNAL.md` for full detail, including the one real bug
caught before merge (a front-matter YAML value could leak fence state into
the body, suppressing all heading/step detection; fixed by scoping fence
annotation to the body only). Summary:

- Steps (`QaStep { text, line, expects, rules }`) from numbered or `- `
  lines, raw text and absolute line numbers preserved.
- `Expect:` and `rule:` lines both attach to the preceding step within the
  current test; either with no preceding step is a parse error.
- `rule:` lines validate through the existing `assertionSchema`'s `rule`
  branch (so the `__proto__`/`constructor`/`prototype` guard applies), then
  check name against a caller-supplied `knownRuleNames` set (see Round 3
  commit 0 below — the production default is now empty).
- `{{vars}}` resolve from front matter `vars` only; every token's
  _existence_ is validated everywhere it appears (including step/`Expect:`
  text, which is never rewritten) — undefined names fail by name and line.
- Secrets (`secrets: [NAME, ...]` in front matter, names only) resolve a
  rule arg that's exactly one secret token to a `QaSecretRef` placeholder
  object, never a string; combined with any other text or token, it's a
  parse error.
- `examples/login.qa.md`, `examples/quote.qa.md`,
  `examples/review-and-history.qa.md` (repo root, one per upcoming
  demo-app flow) with golden tests asserting their exact parsed structure
  by hand.

New package `@probewright/demo-app` (`packages/demo-app`): plain Node
`http` server, no framework, no new runtime dependencies. Binds
`127.0.0.1` only. One seeded user (`alice@example.com`), password from
`DEMO_LOGIN_PASSWORD` (never hardcoded/logged/echoed; empty-string also
treated as unset). `checkCredentials` uses `crypto.timingSafeEqual`;
session cookie is `HttpOnly; Path=/; SameSite=Lax`, no `Secure` (plain
HTTP, deliberate). `GET/POST /login`, `GET /dashboard` (session-gated,
redirects to `/login` otherwise). POST bodies capped at 64 KiB → `413`.
`src/start.ts` is the real run entry point and refuses to start at all if
the password env var is missing — `node:` built-ins are imported as
namespaces (`import * as process from 'node:process'`, etc.), not default
imports, because `tsconfig.base.json` has `esModuleInterop: false`.

Open items:

- Three minor, explicitly non-blocking notes from the login commit's
  post-build review (all in `packages/demo-app`, all fine to leave as-is
  for a loopback-only demo): `server.ts`'s `new URL(req.url ?? '/', ...)`
  is unguarded and could throw on a pathological request target (cheap
  `try/catch` → `400` if ever hardened); `start.ts`'s
  `Number(process.env.PORT ?? 4300)` turns `PORT=''` into `0` (random
  port) and a non-numeric value into `NaN`; `packages/demo-app/tsconfig.json`
  adds `"DOM"` to `lib` unnecessarily (nothing in the package uses DOM
  symbols, only `node:url`'s own types).
- Step-budget wiring (`config.budgets.maxStepsPerRun`/`maxActionsPerBatch` →
  an actual gate call) belongs to the runner, which doesn't exist yet —
  Week 3, not a gap today.
- `checkBatch`/`checkScan`/`parseQaConfig` still aren't re-exported from
  `packages/core/src/index.ts` — fine until something outside tests calls
  them.
- The Reviewer's `opencode.json` is a local, uncommitted override of that
  worktree's checked-out file — don't `git reset --hard`/`checkout` in
  `../probewright-review`, it would overwrite it with the Implementer-style
  tracked version.
- `parseQaFile`'s `frontMatter` is an unvalidated `Record<string, unknown>`
  by design. It does accept `__proto__`/`constructor`/`prototype` as
  ordinary keys — not a pollution risk today (no merge code consumes it
  yet), but a future layer that does `Object.assign(target, frontMatter)`
  rather than a spread would let such a key make `target` inherit
  attacker-controlled properties via the prototype setter. Revisit when
  that config-merge layer is actually built, same pattern as the
  `rule.args` fix.
- `parseQaFile`'s fence handling doesn't respect CommonMark's 0–3-space
  leading-indentation cap on fence lines — it treats a fence marker as
  open/close regardless of leading whitespace. This now also shapes
  step/`Expect:`/`rule:` detection (they share the same fence pass), not
  just headings. Still judged out of scope per the parser's explicit
  "simple line checks, not a full Markdown parser" design — revisit if
  real `.qa.md` content ever hits this.

Resolved today (no longer open items):

- `assertNoPreamble`'s heading scan is now genuinely fence-aware (shares
  one `annotateLines` pass with everything else) rather than
  "coincidentally safe by construction" — the item logged after this
  morning's Day 3 prerequisite round is closed.
- The `KNOWN_RULE_NAMES` editorial-call item is closed by Round 3 commit
  0: `parseQaFile(input, options)` now takes
  `options.knownRuleNames?: ReadonlySet<string>`, defaulting to an empty
  set in the public API — no more divergence from the Reviewer's original
  research recommendation. The three names
  (`fee-matches`/`credentials-not-logged`/`history-shows-entry`) now live
  only in `packages/core/src/qa/ruleNames.fixture.ts`
  (`TEST_KNOWN_RULE_NAMES`), a test-only fixture excluded from coverage
  thresholds, used by `parseQaFile.test.ts`/`parseQaFile.golden.test.ts`.
  Week 5 ("CLI and fintech rules") builds the real registry and passes its
  own set via this option — nothing to migrate away from.

Next: Week 2, Day 5 — the demo app's quote page, deterministic fee math
(amount × 2.5%, matching `examples/quote.qa.md`'s `amount: "100"` →
`expectedFee: "2.50"`), unit tests for the fee calculation. Routine, no
Reviewer. Then Day 6: review + history page.

See `PLAN.md` for the full 10-week schedule, `AGENTS.md` for the team setup,
and `JOURNAL.md` for the day's detail.
