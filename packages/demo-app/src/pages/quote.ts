import type { IncomingMessage, ServerResponse } from 'node:http';
import { Buffer } from 'node:buffer';
import { URLSearchParams } from 'node:url';
import { calculateFee } from '../fee.js';
import { setPendingQuote, type Session } from '../session.js';

const MAX_BODY_BYTES = 64 * 1024;

function quotePageHtml(session: Session, showError: boolean): string {
  const fee = session.pendingQuote;
  const resultLine =
    fee === undefined
      ? ''
      : `    <p id="fee-line">Fee: $${fee.fee.toFixed(2)}</p>\n    <a href="/review" id="review-link">Continue to review</a>\n`;
  const error = showError
    ? '    <p id="quote-error">Enter a valid amount.</p>\n'
    : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Quote</title>
</head>
<body>
  <main>
    <h1>Get a quote</h1>
${resultLine}${error}    <form method="post" action="/quote">
      <label for="amount">Amount</label>
      <input type="text" name="amount" id="amount" />
      <button type="submit" id="calculate-button">Calculate</button>
    </form>
  </main>
</body>
</html>
`;
}

export function renderQuotePage(session: Session, showError = false): string {
  return quotePageHtml(session, showError);
}

function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;

    req.on('data', (chunk: Buffer) => {
      if (tooLarge) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        resolve(undefined);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!tooLarge) resolve(Buffer.concat(chunks));
    });
    req.on('error', (err) => {
      if (!tooLarge) reject(err);
    });
  });
}

export async function handleQuoteSubmit(
  req: IncomingMessage,
  res: ServerResponse,
  sessionId: string,
  session: Session,
): Promise<void> {
  const body = await readBody(req);
  if (body === undefined) {
    res.writeHead(413, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Payload Too Large');
    return;
  }

  const params = new URLSearchParams(body.toString('utf8'));
  const amount = Number(params.get('amount'));

  if (!Number.isFinite(amount) || amount < 0) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderQuotePage(session, true));
    return;
  }

  const fee = calculateFee(amount);
  setPendingQuote(sessionId, { amount, fee });
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(renderQuotePage(session));
}
