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
