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

Last commit: merge of Week 2 Day 3 — the `.qa.md` parser part 2
(`day/2026-12-27-qa-parser-part2`, merge commit `455034e`), plus the
task/research handoff docs (`6793c9a`).

Tests: 185 passed, 9 files, 100% coverage overall (`pnpm test:coverage`),
including `src/qa/**`.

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
  check name against `KNOWN_RULE_NAMES` — an explicitly-labeled Week-5
  placeholder registry, currently just `fee-matches`,
  `credentials-not-logged`, `history-shows-entry` (exactly what the golden
  files below use).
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

Open items:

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
- `KNOWN_RULE_NAMES` (`fee-matches`, `credentials-not-logged`,
  `history-shows-entry`) is an Orchestrator editorial call, diverging from
  the Reviewer's research recommendation of an empty default allowlist (to
  avoid "inventing policy" ahead of Week 5's real rule registry). Chosen
  instead so the golden files exercise rule resolution and secret
  placeholders end-to-end. Flagged for the user to override; see
  `handoff/2026-12-27-research-2.md` for both sides. Week 5 ("CLI and
  fintech rules") should treat this as a placeholder to replace, not a
  starting point to extend.

Resolved today (no longer open items): `assertNoPreamble`'s heading scan is
now genuinely fence-aware (shares one `annotateLines` pass with everything
else) rather than "coincidentally safe by construction" — the item logged
after this morning's round is closed.

Next: Week 2, Days 4–6 — the demo app (login, then quote, then
Review+history, one merge each).

See `PLAN.md` for the full 10-week schedule, `AGENTS.md` for the team setup,
and `JOURNAL.md` for the day's detail.
