<p align="center">
  <img src="assets/brand/hero.svg" alt="Probewright — AI QA tester for web apps" width="100%" />
</p>

<p align="center">
  <img src="assets/brand/stats.svg" alt="Probewright stats: tests passing, coverage, model providers" width="100%" />
</p>

<p align="center"><em>Tests written like a ticket. Run by any model. Fenced in by a scope guard.</em></p>

<p align="center">
  <a href="https://github.com/s1meer/probewright/actions/workflows/ci.yml"><img src="https://github.com/s1meer/probewright/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue.svg" alt="Apache-2.0 license" /></a>
  <img src="https://img.shields.io/badge/node-22-339933?logo=node.js&logoColor=white" alt="Node 22" />
  <img src="https://img.shields.io/badge/status-pre--release-orange.svg" alt="Pre-release" />
</p>

<p align="center">
  <a href="#status">Status</a> ·
  <a href="#what-it-does-today">What it does today</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#example">Example</a> ·
  <a href="#docs">Docs</a> ·
  <a href="#roadmap">Roadmap</a> ·
  <a href="#stack">Stack</a> ·
  <a href="#scripts">Scripts</a> ·
  <a href="#license">License</a>
</p>

## Status

Pre-release, `v0.0.4`. Not published to npm — there is no CLI yet, only a
programmatic runner and a demo app, run from a local clone.

## What it does today

Only what's built and has a test behind it:

- **`.qa.md` tests** — plain-English QA scripts (front matter + numbered
  steps + `Expect:`/`rule:` lines), parsed into a strict `QaTest[]`.
- **Deterministic `Expect:` checks** — a text check needs one quoted string
  in a recognised sentence, such as `the banner shows "Saved"`,
  `the "Skills" section is visible` or `"Error" is hidden`. Other wording is
  reported as `UNVERIFIED`, never guessed.
- **Playwright runner** — drives a real Chromium session one step at a
  time, model-directed, through `driveQaTest`.
- **Scope guard** — every navigation, request, redirect, popup and iframe
  is checked against an explicit host allowlist before it's allowed to
  happen.
- **Redirect handling** — every redirect hop is peeked and verified before
  the browser is allowed to follow it, including malformed or self-looping
  ones.
- **Model adapters** — Gemini, Anthropic, Ollama, and any OpenAI-compatible
  endpoint; swap providers through config, not code.
- **Secret redaction** — declared secrets never reach the model as real
  values and never appear in errors, traces, or logs.
- **Budgets** — steps, model calls, tokens, and cost per run are capped and
  enforced before the spend happens, not just after.

> **Only test sites you own or have written permission to test.** Active
> scans need `--i-am-authorized`.

## Quick start

No published package yet — run from source:

```sh
git clone https://github.com/s1meer/probewright.git
cd probewright
pnpm install
pnpm build
pnpm test
```

Try the demo app locally (see `packages/demo-app/.env.example`):

```sh
export DEMO_LOGIN_PASSWORD=changeme
pnpm --filter @probewright/demo-app start
```

Driving it with a real model (optional; needs a provider API key — see
`examples/login.qa.md` for the test this runs):

```sh
PROBEWRIGHT_PROVIDER=gemini node --env-file=.env.local \
  packages/runner/dist/scripts/demoAi.js
```

## Example

`examples/login.qa.md`:

<!-- prettier-ignore -->
```text
---
baseUrl: https://app.example.com
authorizedBy: s1meer
vars:
  username: alice@example.com
secrets: [LOGIN_PASSWORD]
---
## Login works

1. Navigate to /login
2. Fill the email field with {{username}}
3. Fill the password field with the login password
4. Click the login button
Expect: the dashboard page loads
Expect: the welcome banner shows the signed-in email

rule: credentials-not-logged {"password": "{{LOGIN_PASSWORD}}"}
```

## Docs

| Doc                        | What's in it                              |
| -------------------------- | ----------------------------------------- |
| [`PLAN.md`](PLAN.md)       | The 10-week build plan, week by week      |
| [`STATE.md`](STATE.md)     | Current state: what's landed, what's open |
| [`AGENTS.md`](AGENTS.md)   | How the multi-agent build team is set up  |
| [`JOURNAL.md`](JOURNAL.md) | Day-by-day build log                      |

## Roadmap

From [`PLAN.md`](PLAN.md), nearest first:

- **Reports** — JUnit XML and an HTML report with steps, screenshots, and
  video for a failed run.
- **Live demo app** — host the demo app publicly as a real target for the
  scope guard and the security scan below.
- **Security scan (ZAP)** — passive findings for the demo app, none for
  any other host.
- **Jira** — a failing run files one issue with video attached; a rerun
  comments on it instead of filing a duplicate.
- **`v0.1.0`** — npm publish and the rest of the launch checklist, once
  Week 10 lands (the repo itself is already public).

## Stack

- pnpm workspaces + Turborepo
- Node 22
- TypeScript (strict, ESM only)
- Playwright
- Vitest, ESLint (flat config), Prettier
- zod

## Scripts

- `pnpm build` — build all packages
- `pnpm test` — run all tests
- `pnpm test:coverage` — run all tests with coverage
- `pnpm lint` — lint all packages
- `pnpm typecheck` — typecheck all packages
- `pnpm format:check` — check formatting
- `node scripts/gen-stats.mjs` — regenerate `assets/brand/stats.svg` from
  the repo's own test count, coverage, and provider list

## License

[Apache-2.0](LICENSE)
