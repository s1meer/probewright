import type { Session } from '../session.js';
import { clearPendingQuote } from '../session.js';
import { confirmQuote } from '../history.js';

function nothingToReviewHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Review</title>
</head>
<body>
  <main>
    <h1>Review</h1>
    <p id="nothing-to-review">Nothing to review yet.</p>
    <a href="/quote" id="quote-link">Get a quote</a>
  </main>
</body>
</html>
`;
}

export function renderReviewPage(session: Session): string {
  const pending = session.pendingQuote;
  if (pending === undefined) return nothingToReviewHtml();

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Review</title>
</head>
<body>
  <main>
    <h1>Review</h1>
    <p id="quote-summary">Amount: $${pending.amount.toFixed(2)} — Fee: $${pending.fee.toFixed(2)}</p>
    <form method="post" action="/review/confirm"><button type="submit" id="confirm-button">Confirm</button></form>
  </main>
</body>
</html>
`;
}

export function handleReviewConfirm(
  sessionId: string,
  session: Session,
): string {
  const pending = session.pendingQuote;
  if (pending === undefined) return nothingToReviewHtml();

  const confirmed = confirmQuote(pending.amount, pending.fee);
  clearPendingQuote(sessionId);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Review</title>
</head>
<body>
  <main>
    <h1>Review</h1>
    <p id="confirmation-message">Quote confirmed (${confirmed.id}).</p>
  </main>
</body>
</html>
`;
}
