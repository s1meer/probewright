---
baseUrl: https://app.example.com
authorizedBy: s1meer
vars:
  quoteId: Q-1001
---
## Review page shows the confirmed quote

1. Navigate to /review
2. Click confirm
Expect: a confirmation message appears

## History lists the confirmed quote

- Navigate to /history
- Find the row for {{quoteId}}
Expect: the row shows a confirmed status

rule: history-shows-entry {"quoteId": "{{quoteId}}"}
