# State

Week 1 (foundations + policy gate) landed a week early on 2026-12-26, same
day herdr was installed and the team re-architected (OpenCode Reviewer
replacing the discontinued Gemini CLI). Week 2, Day 1 (action JSON parser)
ran the same day too, end to end through the full daily loop for the first
time: Implementer built it on `day/2026-12-26-action-parser` in
`../probewright-build`, Orchestrator reviewed and merged to `main`.

Last commit: merge of Week 2 Day 1 — action JSON parser (`feat(parser): add
strict zod action parser`, `e5e6e75`).

Tests: 103 passed, 7 files, 100% coverage overall
(`pnpm test:coverage`), including the new `src/parser/**`.

Team: Claude Code (Orchestrator, merges/pushes) + two OpenCode instances via
`hc` — Implementer in `../probewright-build` (default model, broader
allowlist) and Reviewer in `../probewright-review`
(`opencode/deepseek-v4.1-flash-free`, read-only, local-only `opencode.json`).

Built today: `packages/core/src/parser/actions.ts` — zod discriminated
union on `Action.kind`, strict per-branch (including a nested strict union
for `assert.check`), rejects unknown kinds and extra keys. `parseActions`
and `actionSchema` re-exported from `packages/core/src/index.ts`.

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
- `src/parser/actions.ts`'s `rule.check.args` is `z.record(z.string())`,
  which accepts any key name including `__proto__`/`constructor`/
  `prototype`. Zod's own output construction happens to neutralize
  `__proto__` as live prototype pollution, but the schema doesn't reject
  the key — sloppy for a policy gate. Follow-up task queued for the
  Implementer, not yet fixed.

Next: Week 2, Day 2 — see `PLAN.md` for the item once chosen.

See `PLAN.md` for the full 10-week schedule, `AGENTS.md` for the team setup,
and `JOURNAL.md` for the day's detail.
