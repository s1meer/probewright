# State

Week 1 (foundations + policy gate) done a week early — all 7 days' worth of
work landed on 2026-12-26. Same day: herdr installed, guardrails hardened
and live-tested, CI added, full coverage enforced on `src/policy/**`, and
the team re-architected — Gemini CLI is discontinued, so the Analyst role is
now a second, read-only OpenCode instance in `../probewright-review`
instead.

Last commit: `chore(agents): replace gemini with read-only opencode
reviewer`.

Tests: 84 passed, 6 files, 100% coverage on `src/policy/**`
(`pnpm test:coverage`).

Team: Claude Code (Orchestrator, merges/pushes) + two OpenCode instances via
`hc` — Implementer in `../probewright-build` (default model, broader
allowlist) and Reviewer in `../probewright-review` (`opencode/deepseek-v4.1-
flash-free`, read-only, local-only `opencode.json`). Both live-smoke-tested:
the Implementer refuses `git push`/`gh`; the Reviewer refuses any edit and
any commit, runs `./scripts/whoami.sh` fine.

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

Next: Week 2, Day 1 — action JSON parser (zod discriminated union; reject
unknown kinds and extra keys).

See `PLAN.md` for the full 10-week schedule, `AGENTS.md` for the team setup,
and `JOURNAL.md` for the day's detail.
