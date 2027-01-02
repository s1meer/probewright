import { afterEach, describe, it, expect } from 'vitest';
import { calculateFee, setTestOnlyFeeBug } from './fee.js';

describe('calculateFee', () => {
  afterEach(() => {
    setTestOnlyFeeBug(false);
  });

  it('computes 2.5% of 100 as exactly 2.5', () => {
    expect(calculateFee(100)).toBe(2.5);
  });

  it('returns 0 for an amount of 0', () => {
    expect(calculateFee(0)).toBe(0);
  });

  it('rounds 33.33 to two decimal places', () => {
    expect(calculateFee(33.33)).toBe(0.83);
  });

  it('rounds half-cent boundaries up despite binary floating-point', () => {
    // 1.4 * 0.025 is 0.034999999999999996 in binary floating point, so a
    // naive multiply-by-0.025-then-toFixed rounds down to 0.03. The exact
    // fee is 0.035, which rounds half-up to 0.04.
    expect(1.4 * 0.025).toBeLessThan(0.035);
    expect(calculateFee(1.4)).toBe(0.04);
  });

  it('rejects negative amounts', () => {
    expect(() => calculateFee(-1)).toThrow();
    expect(() => calculateFee(-0.01)).toThrow();
  });

  it('rejects non-finite amounts', () => {
    expect(() => calculateFee(Number.NaN)).toThrow();
    expect(() => calculateFee(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => calculateFee(Number.NEGATIVE_INFINITY)).toThrow();
  });

  it('setTestOnlyFeeBug(true) adds exactly one dollar to the real fee', () => {
    expect(calculateFee(100)).toBe(2.5);
    setTestOnlyFeeBug(true);
    expect(calculateFee(100)).toBe(3.5);
  });

  it('setTestOnlyFeeBug(false) restores the real fee', () => {
    setTestOnlyFeeBug(true);
    expect(calculateFee(100)).toBe(3.5);
    setTestOnlyFeeBug(false);
    expect(calculateFee(100)).toBe(2.5);
  });
});
