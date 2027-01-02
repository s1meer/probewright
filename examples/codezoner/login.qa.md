---
baseUrl: https://codezoner.in
authorizedBy: Sameer Ray, built it, access confirmed 2027-01-02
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
