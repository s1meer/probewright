// Test-only: simulates a one-dollar regression in the fee calculation
// itself, for driving the PLAN.md Week 5 done-when test against a real
// bug in calculateFee rather than a different input amount. Starts
// false and is never toggled by any request path — production
// behavior is unaffected unless a test explicitly calls the setter.
let testOnlyFeeBugEnabled = false;

export function setTestOnlyFeeBug(enabled: boolean): void {
  testOnlyFeeBugEnabled = enabled;
}

export function calculateFee(amount: number): number {
  if (!Number.isFinite(amount)) {
    throw new Error('amount must be a finite number');
  }
  if (amount < 0) {
    throw new Error('amount must not be negative');
  }
  const fee = Math.round(amount * 2.5) / 100;
  return testOnlyFeeBugEnabled ? fee + 1 : fee;
}
