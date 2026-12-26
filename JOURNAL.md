# Journal

Newest first.

## 2026-12-26

All of Week 1 landed today — a week ahead of the Fri Jan 1 target — plus the
agent-roles/guardrails setup for Weeks 2+.

**Commits (oldest → newest):**

- `83575c1` chore: scaffold monorepo
- `3021440` chore: add core package
- `683c832` feat(core): action and effect types
- `3221405` feat(core): config schema
- `6201a67` feat(policy): host allowlist
- `9f9e8ea` feat(policy): batch and scan gate
- `734c350` refactor(core): name run and batch limits clearly
- `ce552e5` fix(core): reject malformed navigate URLs instead of throwing
- `7b04d4d` fix(policy): fail closed on scan requests
- `d8bf737` fix(policy): validate scan targets
- `980c91c` chore: ignore local review notes
- `0c28127` chore: agent roles and s1meer-only guardrails
- `8ecfc1d` fix(core): treat every click as a submit
- `9759e7a` fix(policy): require a per-run CLI flag for active scans
- `35ea9ee` style: add prettier config and format

**Fixes that came out of review** (independent passes from Claude Code and
OpenCode, `review/claude-code.md` and `review/opencode.md`, both local-only):

- Run/batch limits renamed and separated: `maxStepsPerRun` vs
  `maxActionsPerBatch` (was one conflated `maxSteps` next to a hardcoded
  `MAX_BATCH = 8` — `734c350`).
- `navigate` never throws on a malformed URL — rejects the batch with its
  index instead (`ce552e5`).
- `checkScan` fails closed: missing request, missing/invalid `mode`, and
  missing `targets` are all explicit refusals, not silent passes or throws
  (`7b04d4d`).
- Scan `targets` validated as a non-empty list of strings before use
  (`d8bf737`).
- Every `click` action is now treated as a `submit` effect — the old
  keyword-matching heuristic on the model's free-text `why` field (checking
  for "submit"/"pay"/"send"/"confirm") was easy to evade either direction, so
  it's gone (`8ecfc1d`).
- Active scans require the per-run CLI flag `--i-am-authorized`, not a
  config field — `allowActive` is gone from `ScanRequest`/config entirely, so
  a committed config can no longer quietly authorize active scanning
  (`9759e7a`).
- Prettier added and the codebase formatted (`35ea9ee`).

**Tests:** 83 passed, 6 files (`pnpm test`).

**Reviews run:** two independent Week 1 reviews, Claude Code and OpenCode
(`review/claude-code.md`, `review/opencode.md` — gitignored, local only).

**Next:** Week 2, Day 1 — action JSON parser with a zod discriminated union;
reject unknown kinds and extra keys.
