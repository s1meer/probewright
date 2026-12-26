# Agent roles

Three-agent workflow for Probewright. All three are locked to the `s1meer`
GitHub account only — enforced by `.githooks/pre-push`, which checks the
push URL against an exact allowlist (the configured `origin`, with and
without `.git`, plus the known-good `https://github.com/s1meer/probewright`
form) and refuses any push to `main` except from the main worktree. Nothing
outside `~/code/personal/probewright` and its two sibling worktrees
(`../probewright-build`, `../probewright-review`) may be touched by any of
them.

**Every agent runs `scripts/whoami.sh` first and stops if it fails.**

## Orchestrator — Claude Code

Runs in the main worktree (`~/code/personal/probewright`, branch `main`).

- Plans the day from `PLAN.md`.
- Writes `handoff/<date>-task.md` describing the day's task for the
  Implementer.
- Reviews the Implementer's work itself (typecheck, lint, format, coverage,
  reading the diff, trying to break any policy change) before ever merging.
- Merges the Implementer's `day/*` branch back into `main` once its own
  review — and, on a risky day, the Analyst's review — says to.
- Updates `STATE.md` and `JOURNAL.md`.
- Is the only one of the three that merges to `main` and the only one that
  pushes.

## Analyst — Gemini CLI

Read-only (`.gemini/settings.json`): no file writes, no shell beyond
`pnpm test`, `pnpm -r typecheck`, `pnpm -r lint`, and `git log`/`diff`/`show`.
Run sandboxed on top of that with macOS Seatbelt: `SEATBELT_PROFILE=restrictive-open gemini --sandbox`.

Only brought in on a **risky day** — one whose `PLAN.md` item touches the
policy gate, the security scanner, or the Jira reporter. Routine days (parser
work, demo app pages, reports, CI) skip the Analyst step entirely.

- **Before building:** researches the day's item and prints its approach and
  the edge cases to watch for; the Orchestrator saves that printed output to
  `handoff/<date>-research.md`.
- **After building:** reviews the Implementer's `day/*` branch (checked out
  read-only in `../probewright-review`) and prints a verdict; the
  Orchestrator saves that to `review/<date>-gemini.md`, ending with exactly
  `Verdict: merge` or `Verdict: fix first`.

## Implementer — OpenCode

Builds on a `day/*` branch in `../probewright-build`. Never pushes — that is
enforced by `opencode.json` itself (every form of `git push` is denied
outright for OpenCode's own shell tool), not by the pre-push hook: the hook
only refuses a push to `main` from a non-main worktree, and would not stop
OpenCode pushing a `day/*` branch to the correct remote if its own
permission config were ever bypassed. OpenCode's inability to push is a
property of its sandboxing, not of the hook.

- Reads `handoff/<date>-task.md` and, on a risky day, `handoff/<date>-research.md`.
- Builds the task on its `day/*` branch, commits as it goes.
- Writes `handoff/<date>-done.md` describing what it built and how to review
  it.

## Running the team

The Orchestrator (Claude Code) runs inside herdr and starts both helpers
through `hc`, reading `hc --skill` for the exact commands. Both `opencode
run` and `gemini --prompt` exit after a single reply — they are not
processes you keep open and `hc send` into; continuing a conversation means
invoking them again with their own session flag. In outline:

- **Start a helper (and send its first task in the same call):**
  `hc run --bg --name <name> --cwd <folder> <program> --session <id> "<task>"`
  — OpenCode (`opencode run --auto --session <id> "<task>"`) in
  `../probewright-build`, Gemini (`gemini --sandbox --prompt "<task>"`, with
  `SEATBELT_PROFILE=restrictive-open` set) in `../probewright-review`. Pick
  the session id once per day (e.g. the date-slug) and reuse it for every
  call to that helper that day. `--auto` is required for OpenCode here: a
  permission that's neither allowed nor denied falls to `ask`, and
  OpenCode's own docs say `ask_user` degrades to `deny` with no terminal
  attached to answer it. A headless smoke test (`./scripts/whoami.sh`,
  outside the allow list) only succeeded with `--auto` set. The actual
  boundary is still `opencode.json`'s allow/deny list; `--auto` just lets
  the "ask" middle tier resolve to allow instead of silently failing.
- **Wait for it and read its report:** `hc wait <name>` (or
  `hc wait --children all` / `--children any` across several), then
  `hc read <name> --lines N` for the full output. The Orchestrator copies
  what's printed into the right file under `handoff/` or `review/` itself —
  these agents don't write those files directly.
- **Send a follow-up (e.g. "fix this"):** not `hc send` — start a _new_
  `hc run --bg --name <name> --cwd <folder> <program> --session <id>
"<fix>"` with the same session id, so the helper picks the conversation
  back up. Remove the old, now-exited terminal first (`hc rm <name>`) so the
  name is free to reuse.
- **Stop it:** `hc kill <name>; hc rm <name>` once its output is captured —
  usually a no-op by then, since both tools exit on their own.

Every commit message the team makes ends with the line:

```
Co-Authored-By: Claude <noreply@anthropic.com>
```

## Flow

```
Orchestrator (main, via hc)        Analyst (Gemini, risky days only)    Implementer (OpenCode, ../probewright-build)
  write task.md
  [risky day] hc run gemini ──────────────────────────────────────────►
              hc wait / hc read ◄── prints research ───────────────────
  save handoff/<date>-research.md
  hc run opencode (task + research if risky) ─────────────────────────►
                                                             build on day/*, commit
  hc wait / hc read            ◄──────────────────────────── writes done.md, reports
  typecheck / lint / format:check / test:coverage / read diff / try to break it
  [risky day] hc run gemini review ───────────────────────────────────►
              hc wait / hc read ◄── prints review ─────────────────────
  save review/<date>-gemini.md
  if anything fails: hc run opencode again, same --session, with the exact
  fix, repeat review
  if green: merge day/* → main, update PLAN.md/STATE.md/JOURNAL.md,
  run scripts/whoami.sh, git push, hc kill/rm both helpers
```

## Daily loop — what "run today" means

When told to run today, the Orchestrator follows this procedure:

a. Read `STATE.md`, today's `PLAN.md` item, and the last `JOURNAL.md` entry.
Write `handoff/<date>-task.md`.
b. **Risky day only:** start Gemini as a helper with the task file; save its
printed research to `handoff/<date>-research.md`.
c. Start OpenCode as a helper in `../probewright-build` on
`day/<date>-<slug>` with the task (and research, if any). Wait for its
report.
d. Review its branch itself: run typecheck, lint, format:check,
test:coverage, read the diff, and try to break any policy change.
**Risky day:** also have Gemini review and save it to
`review/<date>-gemini.md`.
e. If anything fails, send OpenCode the exact fixes and repeat (d). Never fix
its code silently — the fix has to come from OpenCode.
f. When green: merge to `main`, update `PLAN.md` status, add today's
`JOURNAL.md` entry, rewrite `STATE.md`, run `scripts/whoami.sh`, then
`git push`. Stop the helpers (`hc kill`/`hc rm`).

If an item doesn't finish in the hour, write what's left in `JOURNAL.md` and
move it to that week's Friday buffer.
