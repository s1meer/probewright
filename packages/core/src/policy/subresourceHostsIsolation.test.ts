import { describe, it, expect } from 'vitest';
import { parseQaConfig } from '../config.js';
import { checkBatch } from './checkBatch.js';
import { checkScan } from './checkScan.js';
import { type Action } from '../types.js';

// Week 5 Round 3a, item 2: subresourceHosts must never reach the
// planner's navigate gate or the scan gate — both only ever see
// config.scope.allowedHosts, the same call convention as before
// subresourceHosts existed. Proven here against a realistic QaConfig
// with both lists set and deliberately non-overlapping, not just a
// bare allowedHosts array.
const config = parseQaConfig({
  baseUrl: 'https://sameerray.com.np',
  scope: {
    allowedHosts: ['sameerray.com.np'],
    authorizedBy: 's1meer',
    subresourceHosts: ['cdn.tailwindcss.com', 'db.onlinewebfonts.com'],
  },
  models: {
    planner: { provider: 'p', model: 'm' },
    writer: { provider: 'p', model: 'm' },
    judge: { provider: 'p', model: 'm' },
  },
});

describe('subresourceHosts never reaches the planner gate or the scan gate', () => {
  it('checkBatch rejects a navigate to a subresourceHosts-only host using config.scope.allowedHosts', () => {
    const navigateToCdn: Action = {
      kind: 'navigate',
      url: 'https://cdn.tailwindcss.com/',
    };

    const result = checkBatch(
      [navigateToCdn],
      config.scope.allowedHosts,
      config.budgets.maxActionsPerBatch,
    );

    expect(result).toEqual({
      ok: false,
      index: 0,
      reason: 'off-scope navigate: https://cdn.tailwindcss.com/',
    });
  });

  it('checkBatch still accepts a navigate to an allowedHosts host', () => {
    const navigateToSite: Action = {
      kind: 'navigate',
      url: 'https://sameerray.com.np/',
    };

    expect(
      checkBatch(
        [navigateToSite],
        config.scope.allowedHosts,
        config.budgets.maxActionsPerBatch,
      ),
    ).toEqual({ ok: true });
  });

  it('checkScan refuses a subresourceHosts-only scan target using config.scope.allowedHosts', () => {
    const result = checkScan(
      { mode: 'passive', targets: ['https://db.onlinewebfonts.com/'] },
      config.scope.allowedHosts,
    );

    expect(result).toEqual({
      ok: false,
      reason:
        'target host outside allowed scope: https://db.onlinewebfonts.com/',
    });
  });

  it('checkScan still accepts an allowedHosts scan target', () => {
    const result = checkScan(
      { mode: 'passive', targets: ['https://sameerray.com.np/'] },
      config.scope.allowedHosts,
    );

    expect(result).toEqual({ ok: true });
  });
});
