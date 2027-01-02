# Contributing

## Branches

Name branches `day/YYYY-MM-DD-slug` (e.g. `day/2027-01-02-week5-r1`), one
branch per unit of work. Merge into `main` with `--no-ff` once CI is green;
don't fast-forward.

## Commits

One commit per item of work, not one commit for the whole branch. Each
commit should leave the tree in a state where `pnpm build`, `pnpm lint`,
`pnpm typecheck`, `pnpm format:check`, and `pnpm test:coverage` all still
pass — CI runs all of these on every push, and every commit on a branch
should be green before the next one lands, not just the last one.

Write commit messages around the _why_, not a restatement of the diff. Tie
a fix to the finding or issue it closes when there is one.

## Tests

New behavior needs a test. A bug fix needs a test that fails before the fix
and passes after it. Coverage thresholds are enforced per package in each
`vitest.config.ts` — don't lower a threshold to make a gap go away; either
cover it or leave a short comment explaining why it's an accepted, untested
branch (see `packages/runner/src/browser.ts` for examples of both).

## Secrets

Never commit a real credential, API key, or password — not even a test
fixture that happens to look like one; use an obviously-fake value instead
(see `packages/runner/src/model/anthropicAdapter.test.ts` for the pattern).
`.env.local` and `review/` are gitignored on purpose; don't force-add them.
If you think something real slipped into history, say so immediately rather
than trying to scrub it with a force-push — rotate the credential first.

## Scope and authorization

Probewright drives a real browser against real hosts. Only point it at
sites you own or have explicit written permission to test — `authorizedBy`
in a test's config and `--i-am-authorized` on the CLI exist to make that an
explicit, on-the-record choice, not a default. Don't submit examples,
fixtures, or docs that point at a third party's live site.

## Before opening a PR

- `pnpm install && pnpm build && pnpm test:coverage && pnpm lint && pnpm typecheck && pnpm format:check`
  all pass locally.
- The branch is named `day/YYYY-MM-DD-slug`.
- No real secrets anywhere in the diff or the commit history you're adding.
