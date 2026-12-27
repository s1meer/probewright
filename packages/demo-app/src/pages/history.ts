import { listHistory } from '../history.js';

export function renderHistoryPage(): string {
  const rows = listHistory()
    .map(
      (quote) =>
        `      <tr data-quote-id="${quote.id}"><td>${quote.id}</td><td>${quote.status}</td></tr>\n`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>History</title>
</head>
<body>
  <main>
    <h1>History</h1>
    <table>
    <tbody>
${rows}    </tbody>
    </table>
  </main>
</body>
</html>
`;
}
