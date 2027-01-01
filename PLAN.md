# Probewright build plan

10 weeks, 1 hour a day, Sat Dec 26, 2026 → Fri Mar 5, 2027. Weeks run
Saturday → Friday. Every hour ends in a commit; an item that runs over moves
to that week's Friday buffer; if two buffers in a row run out, cut from the
later list (Firefox, WebKit, CDP attach, Nuclei, extra reporters) — never
from the policy gate or its tests.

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

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-01-23 |      |        |        |
| Sun | 2027-01-24 |      |        |        |
| Mon | 2027-01-25 |      |        |        |
| Tue | 2027-01-26 |      |        |        |
| Wed | 2027-01-27 |      |        |        |
| Thu | 2027-01-28 |      |        |        |
| Fri | 2027-01-29 |      |        |        |

## Week 6, Jan 30 – Feb 5: reports

**Done when:** a failed run writes `junit.xml` and an HTML report with steps,
screenshots and video.

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-01-30 |      |        |        |
| Sun | 2027-01-31 |      |        |        |
| Mon | 2027-02-01 |      |        |        |
| Tue | 2027-02-02 |      |        |        |
| Wed | 2027-02-03 |      |        |        |
| Thu | 2027-02-04 |      |        |        |
| Fri | 2027-02-05 |      |        |        |

## Week 7, Feb 6 – Feb 12: the security scan

**Done when:** one run shows ZAP passive findings for the demo app and none
for any other host.

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-02-06 |      |        |        |
| Sun | 2027-02-07 |      |        |        |
| Mon | 2027-02-08 |      |        |        |
| Tue | 2027-02-09 |      |        |        |
| Wed | 2027-02-10 |      |        |        |
| Thu | 2027-02-11 |      |        |        |
| Fri | 2027-02-12 |      |        |        |

## Week 8, Feb 13 – Feb 19: Jira

**Done when:** a failing run files exactly one Jira issue with the video
attached, and a second run adds a comment, not a new issue.

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-02-13 |      |        |        |
| Sun | 2027-02-14 |      |        |        |
| Mon | 2027-02-15 |      |        |        |
| Tue | 2027-02-16 |      |        |        |
| Wed | 2027-02-17 |      |        |        |
| Thu | 2027-02-18 |      |        |        |
| Fri | 2027-02-19 |      |        |        |

## Week 9, Feb 20 – Feb 26: trust tools and CI

**Done when:** CI is green and the bench table shows results from models you
actually ran.

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-02-20 |      |        |        |
| Sun | 2027-02-21 |      |        |        |
| Mon | 2027-02-22 |      |        |        |
| Tue | 2027-02-23 |      |        |        |
| Wed | 2027-02-24 |      |        |        |
| Thu | 2027-02-25 |      |        |        |
| Fri | 2027-02-26 |      |        |        |

## Week 10, Feb 27 – Mar 5: launch prep

**Done when:** you get from `npx probewright init` to a passing demo test
using only the README.

| Day | Date       | Item | Commit | Status |
| --- | ---------- | ---- | ------ | ------ |
| Sat | 2027-02-27 |      |        |        |
| Sun | 2027-02-28 |      |        |        |
| Mon | 2027-03-01 |      |        |        |
| Tue | 2027-03-02 |      |        |        |
| Wed | 2027-03-03 |      |        |        |
| Thu | 2027-03-04 |      |        |        |
| Fri | 2027-03-05 |      |        |        |

Publishing to npm, making the repo public, and posting about it are separate
decisions after Week 10, once the launch checklist is done.

## Future ideas (not scheduled)

- **Bug-bounty repro mode (v2):** once a human has found a bug by hand,
  Probewright writes a clean, plain-English `.qa.md` reproduction of it with
  video attached. Runs only against hosts a program's written scope and
  automation rules already allow — the same `scope.allowedHosts` /
  `authorizedBy` gate as every other run, not a separate carve-out. Not
  scheduled into any week yet; revisit once the core loop (parser, browser
  adapter, reports) is done.
