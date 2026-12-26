# handoff/

Committed (unlike `review/`, which is gitignored and stays local). Four files
per day, named `<date>-<kind>.md` with `<date>` as `YYYY-MM-DD`:

| File                 | Written by                     | When            | Contents                                                                     |
| -------------------- | ------------------------------ | --------------- | ---------------------------------------------------------------------------- |
| `<date>-task.md`     | Orchestrator (Claude Code)     | start of day    | The day's task, pulled from `PLAN.md`: what to build, scope, done condition. |
| `<date>-research.md` | Reviewer (OpenCode, read-only) | before building | The approach to take and the edge cases to watch for.                        |
| `<date>-done.md`     | Implementer (OpenCode)         | after building  | What was built, on which `day/*` branch, how to review it.                   |
| `<date>-review.md`   | —                              | —               | Not here — see `review/<date>-reviewer.md` instead (gitignored, local-only). |

See `AGENTS.md` for the full role descriptions and the daily flow.
