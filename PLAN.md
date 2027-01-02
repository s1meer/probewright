# Probewright build plan

11 weeks, 1 hour a day, Sat Dec 26, 2026 → Fri Mar 12, 2027. Weeks run
Saturday → Friday. Every hour ends in a commit; an item that runs over moves
to that week's Friday buffer; if two buffers in a row run out, cut from the
later list (Firefox, WebKit, CDP attach, Nuclei, extra reporters) — never
from the policy gate or its tests.

Was a 10-week plan through Mar 5 — Week 6 (Jan 30 – Feb 5) was originally
"reports." The autonomous agent subsystem (`packages/runner/src/agent/`)
displaced it: real, unplanned work landed there first (R1, 2027-01-02),
so it keeps the Week 6 slot and reports moves to Week 7, pushing every
week after it back by one and the launch date from Mar 5 to Mar 12.

## Week 1, Dec 26 – Jan 1: foundations and the policy gate

**Done when:** `pnpm test` is green and a test proves an off-scope navigate
is refused.

| Day | Date       | Item                                                                                                                                                                    | Commit                                                                      | Status |
| --- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | ------ |
| Sat | 2026-12-26 | Scaffold the pnpm + Turborepo monorepo, tsconfig base, ESLint, Prettier                                                                                                 | `83575c1`                                                                   | done   |
| Sun | 2026-12-27 | Add `packages/core` with Vitest                                                                                                                                         | `3021440`                                                                   | done   |
| Mon | 2026-12-28 | `types.ts`: Action, Assertion, Effect, EFFECTS                                                                                                                          | `683c832`                                                                   | done   |
| Tue | 2026-12-29 | `config.ts` zod schema                                                                                                                                                  | `3221405`                                                                   | done   |
| Wed | 2026-12-30 | `hostAllowed` (exact host, wildcard, look-alike)                                                                                                                        | `6201a67`                                                                   | done   |
| Thu | 2026-12-31 | `checkBatch` and `checkScan` (off-scope navigate, active-scan gate)                                                                                                     | `9f9e8ea`                                                                   | done   |
| Fri | 2027-01-01 | Buffer — review-driven hardening: limits renamed, navigate never throws, checkScan fails closed, targets validated, every click a submit, `--i-am-authorized`, prettier | `734c350`, `ce552e5`, `7b04d4d`, `d8bf737`, `8ecfc1d`, `9759e7a`, `35ea9ee` | done   |

All of Week 1 — including its Friday buffer — landed on 2026-12-26, a week
ahead of schedule.

## Week 2, Jan 2 – Jan 8: parsers and the demo app

**Done when:** the parser returns three tests from the example files and the
demo app runs through login, quote, Review and history.

| Day | Date       | Item                                                                                                          | Commit    | Status |
| --- | ---------- | ------------------------------------------------------------------------------------------------------------- | --------- | ------ |
| Sat | 2027-01-02 | Action JSON parser: zod discriminated union on `kind`, strict per-branch, reject unknown kinds and extra keys | `e5e6e75` | done   |
| Sun | 2027-01-03 | `.qa.md` parser part 1: YAML front matter + one test per `##` heading                                         | `4bf28fb` | done   |
| Mon | 2027-01-04 | `.qa.md` parser part 2: steps, `Expect:`, `rule:`, `{{vars}}`, secrets; golden tests on 3 example files       | `455034e` | done   |
| Tue | 2027-01-05 | Demo app: login page + session (`@probewright/demo-app`, Reviewer on — the auth commit)                       | `bc6a437` | done   |
| Wed | 2027-01-06 | Demo app: quote page, deterministic fee math (`calculateFee`, amount × 2.5%), unit tests                      | `5fddf04` | done   |
| Thu | 2027-01-07 | Demo app: review + history pages, sequential `Q-1001`-style confirmed-quote ids                               | `9ae0407` | done   |
| Fri | 2027-01-08 | Buffer — unused, week finished clean                                                                          |           | done   |

All of Week 2 landed on 2026-12-27, also ahead of schedule (plus a small
same-day prerequisite commit, `8410f3b`, making `parseQaFile`'s rule-name
allowlist injectable rather than hardcoded — not its own plan item).
`pnpm test` is green and the demo app's live end-to-end run (login →
quote → review → confirm → history) matches the three golden `.qa.md`
fixtures exactly.

## Week 3, Jan 9 – Jan 15: the browser adapter

**Done when:** a scripted action list logs in to the demo app, and an
off-scope navigate shows as refused in `trace.json`.

| Day | Date       | Item                                                                                                         | Commit                      | Status |
| --- | ---------- | ------------------------------------------------------------------------------------------------------------ | --------------------------- | ------ |
| Sat | 2027-01-09 | Scaffold `@probewright/runner` (Playwright dep, CI Chromium install)                                         | `4019aac`                   | done   |
| Sun | 2027-01-10 | Pre-flight scope gate: `checkBatch` against the whole batch before any browser launches, `trace.json` writer | `9afa1de`                   | done   |
| Mon | 2027-01-11 | Real Playwright Chromium adapter: navigate/click/fill/select/press/wait, defense-in-depth host check         | `cdc7306`                   | done   |
| Tue | 2027-01-12 | `assert`/`extract`/`done`, secret-fill redaction, first real end-to-end login through the real pipeline      | `eb44ab9`                   | done   |
| Wed | 2027-01-13 | Folded into Round 5 — week's "done when" met a day early                                                     |                             | done   |
| Thu | 2027-01-14 | Folded into Round 5 — week's "done when" met a day early                                                     |                             | done   |
| Fri | 2027-01-15 | Buffer — final verification, `v0.0.3` gate                                                                   | see `STATE.md`/`JOURNAL.md` | done   |

All of Week 3 landed on 2027-01-01, across five rounds in one day —
Round 1 (runner scaffold), Round 2 (pre-flight scope gate), Round 3
(real Chromium adapter), Round 4 (`assert`/`extract`/`done` plus the
first real end-to-end login — this is where the week's "done when" was
actually met), Round 5 (buffer: final verification and the tag). Both
"done when" halves verified against `main` through the real
`runBatch` + real `launchBrowser` pipeline: the 8-action login list
resolves `accepted` against the live demo app, and a batch with an
off-scope navigate is refused with that exact reason written to
`trace.json`. See `STATE.md`/`JOURNAL.md` for full detail.

## Week 4, Jan 16 – Jan 22: models

**Done when:** `login.qa.md` passes against the demo app with one cloud model
and with one Ollama model.

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-01-16 |      |        |        |
| Sun | 2027-01-17 |      |        |        |
| Mon | 2027-01-18 |      |        |        |
| Tue | 2027-01-19 |      |        |        |
| Wed | 2027-01-20 |      |        |        |
| Thu | 2027-01-21 |      |        |        |
| Fri | 2027-01-22 |      |        |        |

## Week 5, Jan 23 – Jan 29: CLI and fintech rules

**Done when:** the fee test fails after you change the demo app's Review fee
by 1, and passes when you change it back.

Buffer, carried over from the Week 4 independent review
(`review/2027-01-01-week4-review.md`) — explicitly deferred rather than
fixed in that round, lowest priority of the findings there:

- **L1 — malformed `Location` hang** (`packages/runner/src/browser.ts`):
  a redirect response with a malformed `Location` header throws inside
  the route handler's try block, is swallowed by the outer catch, and
  the request is never fulfilled/aborted — it hangs until Playwright's
  own timeout instead of failing clearly. Fail-safe (nothing off-scope
  happens) but a real availability bug against a legitimate server.
- **L3 — iframe `framenavigated` reporting gap** (same file):
  `watchPage`'s listener returns early for any non-main frame, so an
  off-scope iframe load isn't reported through the `violation` promise
  — it's still blocked at the network layer (`context.route` applies to
  every frame), so this is a defense-in-depth reporting gap, not a
  bypass.
- **L4 — `maxCostUsd` validated only after the first paid call**
  (`packages/runner/src/driveTest.ts`): if `maxCostUsd` is set without
  `costPerInputTokenUsd`/`costPerOutputTokenUsd` on the planner model,
  the first real model call still happens before that misconfiguration
  is caught. Could be validated once up front in `driveQaTest` instead.

| Day | Date       | Item                                                                                                              | Commit    | Status |
| --- | ---------- | ----------------------------------------------------------------------------------------------------------------- | --------- | ------ |
| Sat | 2027-01-23 | Round 1: L1 malformed `Location` hang, L3 iframe off-scope reporting gap, L4 pre-call `maxCostUsd` validation     | `b10a58e` | done   |
| Sun | 2027-01-24 | Round 2: first live config against sameerray.com.np — discovery, `allowedHosts`, first `.qa.md` test files        | `0ffdf15` | done   |
| Mon | 2027-01-25 | Round 3a: `subresourceHosts` — exact-hostname, GET-only, static-asset-only allowlist for CDN/font/video hosts     | `6ff505b` | done   |
| Tue | 2027-01-26 | Round 3c: role-based element collection, post-click anchor hash-check, honest UNVERIFIED-until-`Expect` status    | `33eda99` | done   |
| Wed | 2027-01-27 | Round 3d: partial token/cost usage on failure (`getPartialUsage`), `target=_blank` new-tab detection              | `f4d108a` | done   |
| Thu | 2027-01-28 | Round 4 + 5a: restored the post-call `maxCostUsd`/`maxTokensPerRun` check; deterministic `Expect:`/`rule:` engine | `f433870` | done   |
| Fri | 2027-01-29 | Round 5a follow-up + 5b: negation/hedged phrasing; `fee-matches` rule, exact-decimal parser, done-when test       | `7c119d6` | done   |

All of Week 5 actually landed on 2027-01-02, ahead of schedule — each
row above is one day's worth of plan scope, not one calendar day.
Two same-day commits aren't their own row, same as Week 2's
`8410f3b`: `c38fb0b` (Round 4, merged before Round 5a the same Thursday)
and `72e842d` (the Round 5a negation/hedged-phrasing follow-up, merged
before Round 5b the same Friday). Also not plan items, so not rows:
a read-only secrets scan (gitleaks/history grep, clean — no commit),
an unrelated README/brand-assets tangent (`5744bfe`), and Round 3b's
first live model run against sameerray.com.np (surfaced the id-only
element-collection false positive that Round 3c then fixed — no code
change of its own). A follow-up round, 5c (docs + a test-only fee-bug
flag on `calculateFee` proving `fee-matches` catches a regression in
the fee calculation itself, not just a different input amount), isn't
its own row either — it's this backfill plus test coverage, not new
plan scope.

`pnpm -r test:coverage` is green and Week 5's "done when" is met: see
`STATE.md`'s Week 5 section for the full round-by-round detail.

## Week 6, Jan 30 – Feb 5: the autonomous agent

**Done when:** `probewright scan <dir>` runs a bounded pool of the
deterministic explorer plus at least one model-driven worker role
against a real target — refusing a non-localhost one without both
`--live` and `--i-am-authorized` — and emits a `.qa.md` draft from
what it found.

| Day | Date       | Item                                                                                                                                                                                                                                                                                                           | Commit    | Status |
| --- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------ |
| Sat | 2027-01-30 | R1: `packages/runner/src/agent/` — `AgentRole`/`RunBoard`/`AutonomousConfig` types, a shared board with a deterministic dedupe key, a bounded worker pool sharing one token/cost budget with immediate abort, a zero-LLM explorer (surface map: links/forms/endpoints), the `--live`/`--i-am-authorized` guard | `6a709f1` | done   |
| Sun | 2027-01-31 | R2: worker roles — at least one model-driven role through the same bounded pool, not just the deterministic explorer                                                                                                                                                                                           |           |        |
| Mon | 2027-02-01 | R2, continued                                                                                                                                                                                                                                                                                                  |           |        |
| Tue | 2027-02-02 | R3: emit — draft `.qa.md` test files from a `RunBoard`'s discovered surface (links/forms)                                                                                                                                                                                                                      |           |        |
| Wed | 2027-02-03 | R3: `probewright scan <dir>` CLI — wires the guard, coordinator, and worker roles together                                                                                                                                                                                                                     |           |        |
| Thu | 2027-02-04 | R3, continued                                                                                                                                                                                                                                                                                                  |           |        |
| Fri | 2027-02-05 | Buffer                                                                                                                                                                                                                                                                                                         |           |        |

R1 landed 2027-01-02 (`day/2027-01-02-agent-r1`, 7 commits, merged
`--no-ff` at `6a709f1`, CI green on every commit and the merge). The
OpenCode Reviewer's first pass found one real, blocking issue — a
literal NUL byte in `board.ts`'s dedupe-key separator, which made the
file binary to git — fixed and re-reviewed; **Verdict: merge**. R2/R3
not started; see `STATE.md`/`JOURNAL.md` once they land.

## Week 7, Feb 6 – Feb 12: reports

**Done when:** a failed run writes `junit.xml` and an HTML report with steps,
screenshots and video.

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-02-06 |      |        |        |
| Sun | 2027-02-07 |      |        |        |
| Mon | 2027-02-08 |      |        |        |
| Tue | 2027-02-09 |      |        |        |
| Wed | 2027-02-10 |      |        |        |
| Thu | 2027-02-11 |      |        |        |
| Fri | 2027-02-12 |      |        |        |

## Week 8, Feb 13 – Feb 19: the security scan

**Done when:** one run shows ZAP passive findings for the demo app and none
for any other host.

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-02-13 |      |        |        |
| Sun | 2027-02-14 |      |        |        |
| Mon | 2027-02-15 |      |        |        |
| Tue | 2027-02-16 |      |        |        |
| Wed | 2027-02-17 |      |        |        |
| Thu | 2027-02-18 |      |        |        |
| Fri | 2027-02-19 |      |        |        |

## Week 9, Feb 20 – Feb 26: Jira

**Done when:** a failing run files exactly one Jira issue with the video
attached, and a second run adds a comment, not a new issue.

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-02-20 |      |        |        |
| Sun | 2027-02-21 |      |        |        |
| Mon | 2027-02-22 |      |        |        |
| Tue | 2027-02-23 |      |        |        |
| Wed | 2027-02-24 |      |        |        |
| Thu | 2027-02-25 |      |        |        |
| Fri | 2027-02-26 |      |        |        |

## Week 10, Feb 27 – Mar 5: trust tools and CI

**Done when:** CI is green and the bench table shows results from models you
actually ran.

Also in scope for this week: the interactive keyboard provider/model
picker (TUI) on top of the CLI-only `probewright models`/`probewright
auth` commands built earlier (queued below) — deliberately deferred
here, not built alongside the CLI commands, per explicit user pushback
("it's polish, and you're in Week 4").

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-02-27 |      |        |        |
| Sun | 2027-02-28 |      |        |        |
| Mon | 2027-03-01 |      |        |        |
| Tue | 2027-03-02 |      |        |        |
| Wed | 2027-03-03 |      |        |        |
| Thu | 2027-03-04 |      |        |        |
| Fri | 2027-03-05 |      |        |        |

## Week 11, Mar 6 – Mar 12: launch prep

**Done when:** you get from `npx probewright init` to a passing demo test
using only the README.

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-03-06 |      |        |        |
| Sun | 2027-03-07 |      |        |        |
| Mon | 2027-03-08 |      |        |        |
| Tue | 2027-03-09 |      |        |        |
| Wed | 2027-03-10 |      |        |        |
| Thu | 2027-03-11 |      |        |        |
| Fri | 2027-03-12 |      |        |        |

Publishing to npm, making the repo public, and posting about it are separate
decisions after Week 11, once the launch checklist is done.

## Queued: provider/model selection (CLI only, no TUI)

Run this as its own gated round, reviewer required, immediately after
the OpenAI-compatible adapter round lands (not yet started as of Week
4 Round 5 — current adapters are `fake`/`anthropic`/`ollama` only).
Rationale for "probewright", never "OpenCode", as the free-tier story:
OpenCode's "Free" models are free to the end user because OpenCode
runs and pays for its own hosted gateway. Probewright has no server,
so "free" here only ever means a provider's own free tier (user's own
key) or a model running on the user's own machine (Ollama/local
OpenAI-compatible `baseUrl`) — never a model Probewright itself hosts
for others.

Scope for that round, verbatim from the spec handed down:

1. `packages/core/src/models/catalog.ts`: fetch
   `https://models.dev/api.json` at most once a day, cache to
   `~/.config/probewright/models.json`, work offline from the cache.
   Zod-validate; drop entries that fail validation rather than
   throwing.
2. `probewright models [--free] [--provider x]`: table of
   `provider | model | free? | key set?`. "free" = catalog cost 0,
   OpenRouter `:free`, or the ollama/local provider.
3. `probewright auth login <provider>`: hidden prompt for the key,
   stored in the macOS Keychain via the `security` CLI, falling back
   to `~/.config/probewright/auth.json` (chmod 600). `auth list`
   shows providers only, never keys. `auth logout <provider>`.
4. Key lookup order: env var, then keychain/auth file. Never print a
   key or write one to `trace.json`.
5. `--model provider/model` flag plus `model:` in the config file.
   Remember the last 5 in `~/.config/probewright/recent.json`. A
   `.qa.md` file can never set provider, model, or baseUrl — config
   only.
6. Tests with a fake catalog and a fake keychain; no real network or
   real Keychain calls in CI. Coverage floor: 95%+.

Explicit stop condition for that round: stop and report if it needs a
dependency beyond zod and what's already installed.

The interactive keyboard picker (arrow-key provider/model selection)
is explicitly **not** part of this round — it's Week 10 polish, laid
out above under that week's entry.

## Future ideas (not scheduled)

- **Bug-bounty repro mode (v2):** once a human has found a bug by hand,
  Probewright writes a clean, plain-English `.qa.md` reproduction of it with
  video attached. Runs only against hosts a program's written scope and
  automation rules already allow — the same `scope.allowedHosts` /
  `authorizedBy` gate as every other run, not a separate carve-out. Not
  scheduled into any week yet; revisit once the core loop (parser, browser
  adapter, reports) is done.
