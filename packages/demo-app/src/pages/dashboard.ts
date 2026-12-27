import type { Session } from '../session.js';

export function renderDashboardPage(session: Session): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Dashboard</title>
</head>
<body>
  <main>
    <h1>Dashboard</h1>
    <p id="welcome-banner">Welcome, ${session.email}</p>
    <a href="/quote" id="quote-link">Get a quote</a>
    <a href="/history" id="history-link">View history</a>
  </main>
</body>
</html>
`;
}
