import { describe, it, expect } from 'vitest';
import { confirmQuote, listHistory } from './history.js';

describe('history', () => {
  it('assigns sequential Q-1001-style ids and records entries in order', () => {
    expect(listHistory()).toEqual([]);

    const first = confirmQuote(100, 2.5);
    expect(first).toEqual({
      id: 'Q-1001',
      amount: 100,
      fee: 2.5,
      status: 'confirmed',
    });

    const second = confirmQuote(200, 5);
    expect(second).toEqual({
      id: 'Q-1002',
      amount: 200,
      fee: 5,
      status: 'confirmed',
    });

    expect(listHistory()).toEqual([first, second]);
  });
});
