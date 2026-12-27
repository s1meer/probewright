# State

Week 1 landed early on 2026-12-26; Week 2 Days 1–2 (action parser, then the
`.qa.md` parser part 1) both ran the same day too, plus two same-day
follow-up fixes to the action parser (`rule.args` dangerous keys; top-level
reserved-key test coverage). `v0.0.1` tagged for Week 1.

Today (2026-12-27), the Week 2 Day 3 prerequisite (`parseQaFile` fence,
preamble, and bare-CR fixes) landed with the Reviewer on throughout — see
below.

OpenCode's account-wide free-usage cap, which had blocked both helpers
partway through Day 2, had reset by today — confirmed with a trivial probe
prompt to the Reviewer model before starting. No model switch was needed.

Last commit: merge of the Week 2 Day 3 prerequisite — `parseQaFile` fixes
(`day/2026-12-27-qa-parser-fixes`), plus a formatting fix to the
Orchestrator's own task handoff (`d29bcc4`).

Tests: 141 passed, 8 files, 100% coverage overall (`pnpm test:coverage`),
including `src/qa/**`.

Team: Claude Code (Orchestrator, merges/pushes) + two OpenCode instances via
`hc` — Implementer in `../probewright-build` (default model, broader
allowlist) and Reviewer in `../probewright-review`
(`opencode/deepseek-v4.1-flash-free`, read-only, local-only `opencode.json`).
Neither currently blocked.

Built today: three scoped fixes to
`packages/core/src/qa/parseQaFile.ts`:

- A `## `-looking line inside a fenced code block (` ``` ` or `~~~`,
  3+ characters to open, matching CommonMark's minimum) no longer starts a
  new test. Took three review rounds to get right — see `JOURNAL.md` for
  the two intermediate bugs (loose fence-close matching; a single leading
  backtick/tilde wrongly opening a fence) and the final one (a backtick
  fence's info string can't contain another backtick, per CommonMark,
  else a code-span-like line at the start of a body falsely opens a fence).
- Non-blank text between the front matter and the first `## ` heading now
  throws `Unexpected text before the first ## heading` instead of being
  silently dropped. The old `threeTestsFile` fixture's preamble line was
  removed; the "ignored" behavior it used to assert is gone by design.
- Bare `\r` line endings normalize to `\n` alongside CRLF.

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
- `parseQaFile`'s fence handling (new today) doesn't respect CommonMark's
  0–3-space leading-indentation cap on fence lines — it treats a fence
  marker as open/close regardless of leading whitespace, so a 4+-space
  indented line that should be plain indented-code-block content (not a
  fence) is still read as one, and vice versa. Flagged by the Reviewer;
  judged out of scope today per the task's explicit "don't build a full
  Markdown fence parser" instruction — simple line checks only. Revisit if
  real `.qa.md` content ever hits this (unlikely for this project's
  fintech/security QA scripts, which aren't deeply-indented markdown).
- `assertNoPreamble`'s own first-heading scan isn't fence-aware (unlike
  `parseTests`'s), but this is confirmed non-blocking by construction: any
  earlier fence-interior fake heading is always preceded by a fence-open
  marker line, which is itself non-blank and so already triggers the
  preamble error correctly. Noted in case future changes to fence/heading
  scanning invalidate this reasoning.

Next: Week 2, Day 3 proper — the `.qa.md` parser part 2, against the three
example files.

See `PLAN.md` for the full 10-week schedule, `AGENTS.md` for the team setup,
and `JOURNAL.md` for the day's detail.
