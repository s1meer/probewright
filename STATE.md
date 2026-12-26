# State

Week 1 landed early on 2026-12-26; Week 2 Days 1–2 (action parser, then the
`.qa.md` parser part 1) both ran the same day too, plus two same-day
follow-up fixes to the action parser (`rule.args` dangerous keys; top-level
reserved-key test coverage). `v0.0.1` tagged for Week 1.

Both OpenCode helpers (Implementer and Reviewer) hit OpenCode's account-wide
free-usage cap partway through Day 2 — the Implementer after finishing and
verifying its build but before its own `git commit` (Orchestrator staged
and committed the already-complete, independently-re-verified work on its
behalf, exact message it had been given); the Reviewer before it could
produce a post-build review at all. Per the user's explicit choice, Day 2
merged on the Orchestrator's solo review alone — no second-model sign-off
was obtained for this one risky-day item. Flag this if the free quota is
still exhausted tomorrow.

Last commit: merge of Week 2 Day 2 — `.qa.md` parser, part 1
(`day/2026-12-26-qa-parser`, commit `4bf28fb`).

Tests: 129 passed, 8 files, 100% coverage overall (`pnpm test:coverage`),
including the new `src/qa/**`.

Team: Claude Code (Orchestrator, merges/pushes) + two OpenCode instances via
`hc` — Implementer in `../probewright-build` (default model, broader
allowlist) and Reviewer in `../probewright-review`
(`opencode/deepseek-v4.1-flash-free`, read-only, local-only `opencode.json`).
Both currently blocked by OpenCode's free-usage cap (see above).

Built today: `packages/core/src/parser/actions.ts` (zod discriminated
union, rejects unknown kinds/extra keys/`__proto__`-family `rule.args`
keys) and `packages/core/src/qa/parseQaFile.ts` — YAML front matter (via
`js-yaml`, `JSON_SCHEMA`, plain-object check) plus heading-split tests
(exact column-0 `## ` prefix, `###`+ stays in body, CRLF-normalized).
`parseQaFile`/`QaFile`/`QaTest` re-exported from
`packages/core/src/index.ts`. `js-yaml`/`@types/js-yaml` added as real
dependencies of `@probewright/core`.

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
  by design (part 1's explicit scope defers validation to a future config
  layer). It does accept `__proto__`/`constructor`/`prototype` as ordinary
  keys — not a pollution risk today (no merge code consumes it yet), but a
  future layer that does `Object.assign(target, frontMatter)` rather than a
  spread would let such a key make `target` inherit attacker-controlled
  properties via the prototype setter. Revisit when that config-merge layer
  is actually built, same pattern as the `rule.args` fix.
- Today's Day 2 merged without the Reviewer's independent review — see the
  quota note above.

Next: Week 2, Day 3 — see `PLAN.md` for the item once chosen.

See `PLAN.md` for the full 10-week schedule, `AGENTS.md` for the team setup,
and `JOURNAL.md` for the day's detail.
