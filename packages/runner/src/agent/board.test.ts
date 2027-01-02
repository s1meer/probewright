import { describe, expect, it } from 'vitest';
import type { CheckRecord } from '../assertions.js';
import { createRunBoard, exchangeDedupeKey } from './board.js';
import type { ObservedExchange } from './types.js';

function exchange(overrides: Partial<ObservedExchange> = {}): ObservedExchange {
  return {
    role: 'explorer',
    kind: 'link',
    method: 'GET',
    url: 'http://127.0.0.1/about',
    detail: 'About',
    observedAt: 0,
    ...overrides,
  };
}

describe('exchangeDedupeKey', () => {
  it('is identical for two exchanges that differ only in observedAt', () => {
    const a = exchange({ observedAt: 1 });
    const b = exchange({ observedAt: 2 });
    expect(exchangeDedupeKey(a)).toBe(exchangeDedupeKey(b));
  });

  it('differs when role differs', () => {
    expect(exchangeDedupeKey(exchange({ role: 'explorer' }))).not.toBe(
      exchangeDedupeKey({ ...exchange(), role: 'other-role' as never }),
    );
  });

  it('differs when kind differs', () => {
    expect(exchangeDedupeKey(exchange({ kind: 'link' }))).not.toBe(
      exchangeDedupeKey(exchange({ kind: 'endpoint' })),
    );
  });

  it('differs when url differs', () => {
    expect(exchangeDedupeKey(exchange({ url: 'http://127.0.0.1/a' }))).not.toBe(
      exchangeDedupeKey(exchange({ url: 'http://127.0.0.1/b' })),
    );
  });

  it('differs when detail differs, including present vs. absent', () => {
    expect(exchangeDedupeKey(exchange({ detail: 'A' }))).not.toBe(
      exchangeDedupeKey(exchange({ detail: 'B' })),
    );
    expect(exchangeDedupeKey(exchange({ detail: undefined }))).not.toBe(
      exchangeDedupeKey(exchange({ detail: 'A' })),
    );
  });

  it('normalizes method case, so GET and get collapse to the same key', () => {
    expect(exchangeDedupeKey(exchange({ method: 'GET' }))).toBe(
      exchangeDedupeKey(exchange({ method: 'get' })),
    );
  });
});

describe('createRunBoard', () => {
  it('tryVisit returns true exactly once per URL', () => {
    const board = createRunBoard();
    expect(board.tryVisit('http://127.0.0.1/a')).toBe(true);
    expect(board.tryVisit('http://127.0.0.1/a')).toBe(false);
    expect(board.tryVisit('http://127.0.0.1/a')).toBe(false);
    expect(board.tryVisit('http://127.0.0.1/b')).toBe(true);
    expect([...board.visitedUrls].sort()).toEqual([
      'http://127.0.0.1/a',
      'http://127.0.0.1/b',
    ]);
  });

  it('recordExchange dedupes an exact repeat and keeps the first', () => {
    const board = createRunBoard();
    const first = exchange({ observedAt: 1 });
    const repeat = exchange({ observedAt: 2 });

    expect(board.recordExchange(first)).toBe(true);
    expect(board.recordExchange(repeat)).toBe(false);
    expect(board.exchanges).toEqual([first]);
  });

  it('recordExchange keeps two exchanges that differ in any field', () => {
    const board = createRunBoard();
    board.recordExchange(exchange({ url: 'http://127.0.0.1/a' }));
    board.recordExchange(exchange({ url: 'http://127.0.0.1/b' }));
    expect(board.exchanges).toHaveLength(2);
  });

  it('recordCheck always appends, with no dedupe', () => {
    const board = createRunBoard();
    const check: CheckRecord = {
      kind: 'expect',
      line: 1,
      sourceText: 'Expect: the page title is "X"',
      status: 'PASS',
    };
    board.recordCheck(check);
    board.recordCheck(check);
    expect(board.checks).toEqual([check, check]);
  });

  it('exposes independent, cumulative views across visitedUrls/exchanges/checks', () => {
    const board = createRunBoard();
    board.tryVisit('http://127.0.0.1/a');
    board.recordExchange(exchange());
    board.recordCheck({
      kind: 'rule',
      line: 1,
      sourceText: 'rule: fee-matches {}',
      status: 'UNVERIFIED',
      reason: 'no matching rule',
    });

    expect(board.visitedUrls.size).toBe(1);
    expect(board.exchanges).toHaveLength(1);
    expect(board.checks).toHaveLength(1);
  });
});
