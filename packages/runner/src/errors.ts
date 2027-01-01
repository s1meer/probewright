export class OffScopeRequestError extends Error {
  constructor(
    public readonly url: string,
    message: string,
  ) {
    super(message);
    this.name = 'OffScopeRequestError';
  }
}
