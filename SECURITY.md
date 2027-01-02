# Security Policy

## Reporting a vulnerability

Please report security vulnerabilities privately, by email, to
**sameer.ray.work.official@gmail.com** — not as a public GitHub issue or
discussion. Include:

- A description of the vulnerability and its potential impact
- Steps to reproduce it (a minimal `.qa.md` test or config, if relevant)
- The version or commit you tested against

You should get an acknowledgment within a few days. Please give time to
investigate and fix an issue before any public disclosure.

## Scope

Probewright is pre-release (`v0.0.x`), not published to npm, and has no
hosted service — reports about this repository's own code are in scope
(the scope guard, redirect handling, secret redaction, budgets, and the
model adapters). Reports about a target site you point Probewright at are
out of scope for this project; that's between you and that site's owner.

## Supported versions

Pre-release: only the latest commit on `main` is supported. There are no
maintained older versions yet.
