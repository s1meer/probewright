export function calculateFee(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw new Error('amount must be a finite number');
  }
  if (amount < 0) {
    throw new Error('amount must not be negative');
  }
  return Math.round(amount * 2.5) / 100;
}
