---
baseUrl: https://app.example.com
authorizedBy: s1meer
vars:
  username: alice@example.com
  amount: "100"
  expectedFee: "2.50"
secrets: [LOGIN_PASSWORD]
---
## Quote shows the correct Review fee

1. Navigate to /login
2. Fill the email field with {{username}}
3. Fill the password field with the login password
4. Click the login button
5. Navigate to /quote
6. Fill the amount field with {{amount}}
7. Click the calculate button
8. Navigate to /review

rule: fee-matches {"expected": "{{expectedFee}}"}
