# State

Week 1 (foundations + policy gate) done a week early — all 7 days' worth of
work, including the Fri Jan 1 buffer, landed in one day, 2026-12-26.

Last commit: `35ea9ee` style: add prettier config and format.

Tests: 83 passed, 6 files (`pnpm test`).

Open items:

- Step-budget wiring (`config.budgets.maxStepsPerRun`/`maxActionsPerBatch` →
  an actual gate call) belongs to the runner, which doesn't exist yet —
  that's Week 3 (`feat(runner): scripted runs`), not a Week 1 gap.
- `checkBatch`/`checkScan`/`parseQaConfig` aren't re-exported from
  `packages/core/src/index.ts` yet — fine until something outside tests
  needs to call them.

Next: Week 2, Day 1 — action JSON parser (zod discriminated union; reject
unknown kinds and extra keys).

See `PLAN.md` for the full 10-week schedule and `JOURNAL.md` for the day's
detail.
