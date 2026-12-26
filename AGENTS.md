# Agent roles

Three-role workflow for Probewright: an Orchestrator and two OpenCode
instances with different configs and models (an Implementer that can write
and commit, a Reviewer that can't). All of it is locked to the `s1meer`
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
  review — and, on a risky day, the Reviewer's review — says to.
- Updates `STATE.md` and `JOURNAL.md`.
- Is the only one of the three that merges to `main` and the only one that
  pushes.

## Reviewer — OpenCode (read-only, `../probewright-review`)

A second, separately-configured OpenCode instance, started with a different
model than the Implementer (`--model opencode/deepseek-v4.1-flash-free`, vs. the
Implementer's default) so a second, independent model looks at the work. Its
`opencode.json` lives only in `../probewright-review` — a local override of
the worktree's checked-out copy, never committed — and is read-only: every
edit is denied, `git push`/`commit`/`checkout` and `gh` are denied, and the
only allowed shell commands are `pnpm test`, `pnpm -r typecheck`,
`pnpm -r lint`, `pnpm test:coverage`, `git log`/`diff`/`show`, and
`./scripts/whoami.sh`.

Only brought in on a **risky day** — one whose `PLAN.md` item touches the
policy gate, the security scanner, or the Jira reporter. Routine days (parser
work, demo app pages, reports, CI) skip the Reviewer step entirely.

- **Before building:** researches the day's item and prints its approach and
  the edge cases to watch for; the Orchestrator saves that printed output to
  `handoff/<date>-research.md`.
- **After building:** reviews the Implementer's `day/*` branch — by reading
  its diff with `git log`/`diff`/`show` against the Implementer's remote,
  not by checking out the branch in its own worktree (`git checkout` is
  denied there) — and prints a verdict; the Orchestrator saves that to
  `review/<date>-reviewer.md`, ending with exactly `Verdict: merge` or
  `Verdict: fix first`.

## Implementer — OpenCode (`../probewright-build`)

Builds on a `day/*` branch in `../probewright-build`, using its own
`opencode.json` (edits allowed, broader shell allowlist) — a different,
separate config from the Reviewer's. Never pushes — that is enforced by
`opencode.json` itself (every form of `git push` is denied outright for
OpenCode's own shell tool), not by the pre-push hook: the hook only refuses
a push to `main` from a non-main worktree, and would not stop OpenCode
pushing a `day/*` branch to the correct remote if its own permission config
were ever bypassed. OpenCode's inability to push is a property of its
sandboxing, not of the hook.

- Reads `handoff/<date>-task.md` and, on a risky day, `handoff/<date>-research.md`.
- Builds the task on its `day/*` branch, commits as it goes.
- Writes `handoff/<date>-done.md` describing what it built and how to review
  it.

## Running the team

The Orchestrator (Claude Code) runs inside herdr and starts both OpenCode
instances through `hc`, reading `hc --skill` for the exact commands.
`opencode run` exits after a single reply — it is not a process you keep
open and `hc send` into; continuing a conversation means invoking it again
with its own session flag. In outline:

- **Start a helper (and send its first task in the same call):**
  `hc run --bg --name <name> --cwd <folder> opencode run --auto "<task>"`
  — the Implementer in `../probewright-build` (no `--model`, its default),
  the Reviewer in `../probewright-review` with
  `--model opencode/deepseek-v4.1-flash-free`. Omit `--session` on this
  first call: the installed `opencode` rejects an arbitrary id (it must
  start with `ses_`), so there is no date-slug to pick in advance — it
  mints one and prints it in the run's own output.
  `--auto` is required: a permission that's neither allowed nor denied falls
  to `ask`, and OpenCode's own docs say `ask_user` degrades to `deny` with
  no terminal attached to answer it. A headless smoke test
  (`./scripts/whoami.sh`, outside the Implementer's shell allow list) only
  succeeded with `--auto` set. The actual boundary is still each
  `opencode.json`'s allow/deny list; `--auto` just lets the "ask" middle
  tier resolve to allow instead of silently failing — and the Reviewer's
  config has no middle tier to resolve: its catch-all is `deny`, not `ask`,
  so `--auto` can't widen what it's allowed to do.
- **Wait for it and read its report:** `hc wait <name>` (or
  `hc wait --children all` / `--children any` across several), then
  `hc read <name> --lines N` for the full output. The Orchestrator copies
  what's printed into the right file under `handoff/` or `review/` itself —
  these agents don't write those files directly.
- **Send a follow-up (e.g. "fix this"):** not `hc send` — start a _new_
  `hc run --bg --name <name> --cwd <folder> opencode run --auto --session
<ses_id> "<fix>"`, using the `ses_...` id minted by that helper's first
  run this day (read it back from that run's output, e.g. `hc read <name>`
  before it's removed), so the helper picks the conversation back up.
  Remove the old, now-exited terminal first (`hc rm <name>`) so the name is
  free to reuse.
- **Stop it:** `hc kill <name>; hc rm <name>` once its output is captured —
  usually a no-op by then, since `opencode run` exits on its own.

Every commit message the team makes ends with the line:

```
Co-Authored-By: Claude <noreply@anthropic.com>
```

## Flow

```
Orchestrator (main, via hc)        Reviewer (OpenCode, read-only, ../probewright-review)    Implementer (OpenCode, ../probewright-build)
  write task.md
  [risky day] hc run opencode (reviewer model) ───────────────────────►
              hc wait / hc read ◄── prints research ───────────────────
  save handoff/<date>-research.md
  hc run opencode (task + research if risky) ─────────────────────────►
                                                             build on day/*, commit
  hc wait / hc read            ◄──────────────────────────── writes done.md, reports
  typecheck / lint / format:check / test:coverage / read diff / try to break it
  [risky day] hc run opencode (reviewer model, review) ────────────────►
              hc wait / hc read ◄── prints review ─────────────────────
  save review/<date>-reviewer.md
  if anything fails: hc run opencode again, same --session, with the exact
  fix, repeat review
  if green: merge day/* → main, update PLAN.md/STATE.md/JOURNAL.md,
  run scripts/whoami.sh, git push, hc kill/rm both helpers
```

## Daily loop — what "run today" means

When told to run today, the Orchestrator follows this procedure:

a. Read `STATE.md`, today's `PLAN.md` item, and the last `JOURNAL.md` entry.
Write `handoff/<date>-task.md`.
b. **Risky day only:** start the Reviewer as a helper with the task; save
its printed research to `handoff/<date>-research.md`.
c. Start the Implementer as a helper in `../probewright-build` on
`day/<date>-<slug>` with the task (and research, if any). Wait for its
report.
d. Review its branch itself: run typecheck, lint, format:check,
test:coverage, read the diff, and try to break any policy change.
**Risky day:** also have the Reviewer review and save it to
`review/<date>-reviewer.md`.
e. If anything fails, send the Implementer the exact fixes and repeat (d).
Never fix its code silently — the fix has to come from the Implementer.
f. When green: merge to `main`, update `PLAN.md` status, add today's
`JOURNAL.md` entry, rewrite `STATE.md`, run `scripts/whoami.sh`, then
`git push`. Stop the helpers (`hc kill`/`hc rm`).
g. **Last build day of the week (Friday) only:** once that week's
`PLAN.md` "Done when" condition is met and CI is green on `main` at the
merge commit from (f), cut an annotated tag — `v0.0.1` Week 1, `v0.0.2`
Week 2, … `v0.0.9` Week 9, `v0.1.0` Week 10 — with message
`Week N: <what's done>` summarizing the week in a few words. Push it with
`git push --tags`, then log the tag and commit it points to in
`JOURNAL.md`. Never tag a week with red CI — if the week's buffer ran out
and the done condition slipped, skip the tag and carry it to the next
week's entry instead of tagging something broken.

If an item doesn't finish in the hour, write what's left in `JOURNAL.md` and
move it to that week's Friday buffer.
