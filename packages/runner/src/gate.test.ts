import { describe, it, expect } from 'vitest';
import {
  checkBatch,
  parseQaConfig,
  type Action,
  type QaConfig,
} from '@probewright/core';
import { gateBatch } from './gate.js';

function makeConfig(maxActionsPerBatch = 8): QaConfig {
  return parseQaConfig({
    baseUrl: 'https://app.example.com',
    scope: {
      allowedHosts: ['app.example.com', 'api.example.com'],
      authorizedBy: 'tester',
    },
    budgets: { maxStepsPerRun: 40, maxActionsPerBatch },
    models: {
      planner: { provider: 'p', model: 'm' },
      writer: { provider: 'p', model: 'm' },
      judge: { provider: 'p', model: 'm' },
    },
  });
}

describe('gateBatch', () => {
  it('returns exactly checkBatch for the same inputs', () => {
    const config = makeConfig();
    const batches: Action[][] = [
      [{ kind: 'navigate', url: 'https://app.example.com/login' }],
      [{ kind: 'navigate', url: 'https://evil.example' }],
      [],
    ];

    for (const actions of batches) {
      expect(gateBatch(actions, config)).toEqual(
        checkBatch(
          actions,
          config.scope.allowedHosts,
          config.budgets.maxActionsPerBatch,
        ),
      );
    }
  });

  it('uses the batch budget from config', () => {
    const config = makeConfig(1);
    const actions: Action[] = [
      { kind: 'click', ref: 'b1', why: 'one' },
      { kind: 'click', ref: 'b2', why: 'two' },
    ];

    expect(gateBatch(actions, config)).toEqual({
      ok: false,
      index: 2,
      reason: 'batch exceeds 1 actions',
    });
  });
});
