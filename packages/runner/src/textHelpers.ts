// Small text helpers shared by driveTest.ts and assertions.ts — kept in
// their own module (rather than one importing from the other) so
// neither needs a circular import on the other.

// Scrubs every declared secret's current value out of a string
// (review/2027-01-01-week4-review.md, finding M3) — used on collected
// element text, and on a check's expected/actual values before they're
// recorded anywhere.
export function redactKnownSecrets(
  text: string,
  secretNames: string[],
): string {
  let redacted = text;
  for (const name of secretNames) {
    const value = process.env[name];
    if (value) {
      redacted = redacted.split(value).join('<redacted>');
    }
  }
  return redacted;
}

const VAR_TOKEN_PATTERN = /\{\{([A-Za-z_][A-Za-z0-9_-]*)\}\}/g;

// Resolves {{name}} tokens against declared (non-secret) vars only — a
// token that isn't a declared var is left as the literal {{NAME}}
// string (it must be a declared secret instead; the parser already
// validated that at parse time).
export function resolveVars(
  text: string,
  vars: Record<string, string>,
): string {
  return text.replace(VAR_TOKEN_PATTERN, (match, name: string) => {
    const value = vars[name];
    return value !== undefined ? value : match;
  });
}
