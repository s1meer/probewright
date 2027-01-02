// Templates for "probewright init" — kept as plain string constants
// (not files read off disk) so the published package needs no extra
// "files" entry and the templates ship inside dist/ like any other
// compiled module.

export const CONFIG_TEMPLATE = `# Probewright test config — fill in the placeholders, then run:
#   probewright run <this-directory>
#
# This scaffold defaults to localhost with the "fake" (no-network, no
# API key) model, so it runs safely as-is. Swap in your real target
# and a real model when you're ready.

baseUrl: http://localhost:3000

scope:
  # Hosts the planner may navigate to, and what a future scan targets.
  # Add every host your app itself serves pages from.
  allowedHosts:
    - localhost

  # Who authorized this run against this target — for the audit trail.
  authorizedBy: CHANGE_ME

  # Exact hostnames (no wildcards, no bare shared-hosting roots like
  # cloudfront.net — a specific subdomain under one is fine) for
  # third-party static assets your pages load: CDN scripts, webfonts,
  # video. Fetched GET-only as script/stylesheet/font/image/media,
  # never navigated to or scanned. Uncomment and fill in as needed:
  # subresourceHosts:
  #   - cdn.example.com
  #   - fonts.example.com

scan:
  # off | passive | active — leave "off" until you're ready to scan.
  mode: off

budgets:
  # Hard caps enforced before a run can exceed them.
  maxStepsPerRun: 40
  maxActionsPerBatch: 8
  # Optional spend caps — need costPerInputTokenUsd/costPerOutputTokenUsd
  # set on whichever model below to be enforceable; uncomment once set.
  # maxTokensPerRun: 20000
  # maxCostUsd: 0.50

models:
  # "fake" is a deterministic, no-network adapter — the safe default
  # for this scaffold. Swap provider/model for a real one
  # (anthropic | gemini | ollama | openai-compatible) when ready.
  planner:
    provider: fake
    model: fake
    # Real provider example (the planner drives every step, usually
    # worth paying for a better model here than writer/judge):
    # provider: anthropic
    # model: claude-sonnet-5
    # USD price per token — only needed to enforce budgets.maxCostUsd:
    # costPerInputTokenUsd: 0.000003
    # costPerOutputTokenUsd: 0.000015
  writer:
    provider: fake
    model: fake
  judge:
    provider: fake
    model: fake
`;

export const HOME_QA_TEMPLATE = `---
baseUrl: http://localhost:3000
authorizedBy: CHANGE_ME
---
## Home page loads

1. Navigate to /
Expect: the page title is "Change Me To Your Real Title"

<!-- Expect: lines map to a small set of deterministic checks (no model involved in pass/fail). A few more shapes — uncomment and adapt one: -->
<!-- Expect: the url matches "/dashboard$" -->
<!-- Expect: the welcome banner shows "Signed in" -->
<!-- Expect: the error banner is hidden -->
<!-- Expect: there are 3 items in the list -->
`;

export const LOGIN_QA_TEMPLATE = `---
baseUrl: http://localhost:3000
authorizedBy: CHANGE_ME
vars:
  username: user@example.com
secrets: [LOGIN_PASSWORD]
---
## Login works

1. Navigate to /login
2. Fill the email field with {{username}}
3. Fill the password field with the login password
4. Click the login button
Expect: the dashboard page loads
Expect: the welcome banner shows the signed-in email

<!-- LOGIN_PASSWORD above is read from a real env var at run time — -->
<!-- set it in a gitignored .env.local next to this file, never here. -->

<!-- rule: lines run deterministic, code-only checks too (no model in -->
<!-- the pass/fail path) — see RULE_REGISTRY in packages/runner/src -->
<!-- for the full list. Example, once your app has a matching rule: -->
<!-- rule: fee-matches {"expected": "2.50"} -->
`;

export const SCAFFOLD_FILES: ReadonlyArray<readonly [string, string]> = [
  ['probewright.config', CONFIG_TEMPLATE],
  ['home.qa.md', HOME_QA_TEMPLATE],
  ['login.qa.md', LOGIN_QA_TEMPLATE],
];
