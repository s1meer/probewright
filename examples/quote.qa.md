---
baseUrl: https://app.example.com
authorizedBy: s1meer
vars:
  amount: "100"
  expectedFee: "2.50"
---
## Quote shows fee

1. Navigate to /quote
2. Fill the amount field with {{amount}}
3. Click calculate
Expect: the fee line shows the computed amount

rule: fee-matches {"expected": "{{expectedFee}}"}
