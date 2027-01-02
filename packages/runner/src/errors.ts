export class OffScopeRequestError extends Error {
  constructor(
    public readonly url: string,
    message: string,
  ) {
    super(message);
    this.name = 'OffScopeRequestError';
  }
}

// Thrown instead of a plain Error when a {{NAME}} secret placeholder has
// no value in process.env — a missing fixture/credential, not a policy
// violation or a model mistake. Callers (run.ts) use secretName to report
// this distinctly as UNVERIFIED rather than FAIL.
export class MissingSecretError extends Error {
  constructor(public readonly secretName: string) {
    super(`secret env var not set: ${secretName}`);
    this.name = 'MissingSecretError';
  }
}
