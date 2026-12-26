# Agent roles

Three-agent workflow for Probewright. All three are locked to the `s1meer`
GitHub account only (remote `s1meer/probewright`) — enforced by
`.githooks/pre-push` (see `.githooks/pre-push` and `git config core.hooksPath`
in this repo). Nothing outside `~/code/personal/probewright` and its two
sibling worktrees (`../probewright-build`, `../probewright-review`) may be
touched by any of them.

**Every agent runs `scripts/whoami.sh` first and stops if it fails.**

## Orchestrator — Claude Code

Runs in the main worktree (`~/code/personal/probewright`, branch `main`).

- Plans the day from `PLAN.md`.
- Writes `handoff/<date>-task.md` describing the day's task for the
  Implementer.
- Merges the Implementer's `day/*` branch back into `main` once the Analyst's
  review says `Verdict: merge`.
- Updates `STATE.md` and `JOURNAL.md`.
- Is the only one of the three that merges to `main` and the only one that
  pushes `main` (enforced by the pre-push hook: pushes to `main` are refused
  from anywhere but the main worktree).

## Analyst — Gemini CLI

Read-only (`.gemini/settings.json`): no file writes, no shell beyond
`pnpm test`, `pnpm -r typecheck`, `pnpm -r lint`, and `git log`/`diff`/`show`.

- **Before building:** researches the day's item and writes
  `handoff/<date>-research.md` — the approach and the edge cases to watch for.
- **After building:** reviews the Implementer's `day/*` branch (in
  `../probewright-review`, kept on `main` and used to check out the branch
  read-only) and writes `review/<date>-gemini.md`, ending with exactly
  `Verdict: merge` or `Verdict: fix first`.

## Implementer — OpenCode

Builds on a `day/*` branch in `../probewright-build`. Never pushes — enforced
by `opencode.json` (`git push` is denied outright) and would be refused at the
remote anyway by the pre-push hook if it ever tried from a non-main worktree.

- Reads `handoff/<date>-task.md` and `handoff/<date>-research.md`.
- Builds the task on its `day/*` branch, commits as it goes.
- Writes `handoff/<date>-done.md` describing what it built and how to review
  it.

## Flow

```
Orchestrator (main)              Analyst (Gemini, read-only)        Implementer (OpenCode, ../probewright-build)
  write task.md         ───────────────────────────────────────────►
                        ◄────────── write research.md ───────────────
                                                             read task.md + research.md
                                                             build on day/*, commit
                                                             write done.md
                        ◄──────────────────────────────────────────── (done.md ready)
                        write review on day/* branch ──────────────►
                        write review/<date>-gemini.md
  read review, if "merge":
  merge day/* into main, push (main worktree only)
  update STATE.md, JOURNAL.md
```
