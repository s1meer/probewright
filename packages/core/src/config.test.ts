import { describe, it, expect } from 'vitest';
import { parseQaConfig, type QaConfig } from './config.js';

const base: QaConfig = {
  baseUrl: 'https://app.example.com',
  scope: {
    allowedHosts: ['example.com', 'api.example.com'],
    authorizedBy: 'Sameer Ray owns these hosts and authorizes testing',
    subresourceHosts: [],
  },
  scan: { mode: 'off' },
  budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
  models: {
    planner: { provider: 'acme', model: 'planner-1' },
    writer: { provider: 'acme', model: 'writer-1' },
    judge: { provider: 'acme', model: 'judge-1' },
  },
};

describe('parseQaConfig defaults', () => {
  it('applies defaults when scan and budgets are omitted', () => {
    const config = parseQaConfig({
      ...base,
      scan: undefined,
      budgets: undefined,
    } as unknown);
    expect(config.scan.mode).toBe('off');
    expect(config.budgets.maxStepsPerRun).toBe(40);
    expect(config.budgets.maxActionsPerBatch).toBe(8);
  });

  it('parses a full config without defaults', () => {
    const config = parseQaConfig({
      ...base,
      scan: { mode: 'active' },
      budgets: { maxStepsPerRun: 10, maxActionsPerBatch: 5 },
    });
    expect(config.scan.mode).toBe('active');
    expect(config.budgets.maxStepsPerRun).toBe(10);
    expect(config.budgets.maxActionsPerBatch).toBe(5);
    expect(config.baseUrl).toBe('https://app.example.com');
  });

  it('parses budgets with the optional maxTokensPerRun and maxCostUsd fields', () => {
    const config = parseQaConfig({
      ...base,
      budgets: {
        maxStepsPerRun: 10,
        maxActionsPerBatch: 5,
        maxTokensPerRun: 50000,
        maxCostUsd: 2.5,
      },
    });
    expect(config.budgets.maxTokensPerRun).toBe(50000);
    expect(config.budgets.maxCostUsd).toBe(2.5);
  });

  it('defaults budgets when the key is omitted entirely', () => {
    const { budgets: _budgets, ...withoutBudgets } = base;
    void _budgets;
    const config = parseQaConfig(withoutBudgets);
    expect(config.budgets.maxStepsPerRun).toBe(40);
    expect(config.budgets.maxActionsPerBatch).toBe(8);
    expect(config.budgets.maxTokensPerRun).toBeUndefined();
    expect(config.budgets.maxCostUsd).toBeUndefined();
  });

  it('parses budgets without the optional maxTokensPerRun and maxCostUsd fields', () => {
    const config = parseQaConfig({
      ...base,
      budgets: { maxStepsPerRun: 10, maxActionsPerBatch: 5 },
    });
    expect(config.budgets.maxTokensPerRun).toBeUndefined();
    expect(config.budgets.maxCostUsd).toBeUndefined();
  });

  it('accepts invalid values for the new optional budget fields only when present', () => {
    expect(() =>
      parseQaConfig({
        ...base,
        budgets: { maxTokensPerRun: 0 } as unknown,
      }),
    ).toThrow();
    expect(() =>
      parseQaConfig({
        ...base,
        budgets: { maxCostUsd: 0 } as unknown,
      }),
    ).toThrow();
    expect(() =>
      parseQaConfig({
        ...base,
        budgets: { maxModelCallsPerRun: 0 } as unknown,
      }),
    ).toThrow();
  });

  it('parses budgets with the optional maxModelCallsPerRun field, and omits it when absent', () => {
    const withCap = parseQaConfig({
      ...base,
      budgets: {
        maxStepsPerRun: 15,
        maxActionsPerBatch: 5,
        maxModelCallsPerRun: 20,
      },
    });
    expect(withCap.budgets.maxModelCallsPerRun).toBe(20);

    const withoutCap = parseQaConfig({
      ...base,
      budgets: { maxStepsPerRun: 10, maxActionsPerBatch: 5 },
    });
    expect(withoutCap.budgets.maxModelCallsPerRun).toBeUndefined();
  });

  it('parses model price fields when present, and omits them when absent', () => {
    const withPrices = parseQaConfig({
      ...base,
      models: {
        ...base.models,
        planner: {
          ...base.models.planner,
          costPerInputTokenUsd: 0.000003,
          costPerOutputTokenUsd: 0.000015,
        },
      },
    });
    expect(withPrices.models.planner.costPerInputTokenUsd).toBe(0.000003);
    expect(withPrices.models.planner.costPerOutputTokenUsd).toBe(0.000015);

    const withoutPrices = parseQaConfig(base);
    expect(withoutPrices.models.planner.costPerInputTokenUsd).toBeUndefined();
    expect(withoutPrices.models.planner.costPerOutputTokenUsd).toBeUndefined();
  });

  it('rejects a negative model price field', () => {
    expect(() =>
      parseQaConfig({
        ...base,
        models: {
          ...base.models,
          planner: { ...base.models.planner, costPerInputTokenUsd: -1 },
        },
      }),
    ).toThrow();
  });

  it('defaults subresourceHosts to an empty array when omitted', () => {
    const { subresourceHosts: _subresourceHosts, ...scopeWithoutIt } =
      base.scope;
    void _subresourceHosts;
    const config = parseQaConfig({ ...base, scope: scopeWithoutIt });
    expect(config.scope.subresourceHosts).toEqual([]);
  });

  it('accepts exact subresource hostnames, including a specific subdomain of a shared-hosting root', () => {
    const config = parseQaConfig({
      ...base,
      scope: {
        ...base.scope,
        subresourceHosts: [
          'cdn.tailwindcss.com',
          'd8j0ntlcm91z4.cloudfront.net',
        ],
      },
    });
    expect(config.scope.subresourceHosts).toEqual([
      'cdn.tailwindcss.com',
      'd8j0ntlcm91z4.cloudfront.net',
    ]);
  });

  it('rejects a wildcard subresourceHosts entry', () => {
    expect(() =>
      parseQaConfig({
        ...base,
        scope: { ...base.scope, subresourceHosts: ['*.cloudfront.net'] },
      }),
    ).toThrow();
  });

  it('rejects a bare shared-hosting root as a subresourceHosts entry', () => {
    expect(() =>
      parseQaConfig({
        ...base,
        scope: { ...base.scope, subresourceHosts: ['cloudfront.net'] },
      }),
    ).toThrow();
    expect(() =>
      parseQaConfig({
        ...base,
        scope: { ...base.scope, subresourceHosts: ['vercel.app'] },
      }),
    ).toThrow();
  });
});

describe('parseQaConfig failures', () => {
  it('fails without authorizedBy', () => {
    expect(() =>
      parseQaConfig({
        ...base,
        scope: { ...base.scope, authorizedBy: '' },
      }),
    ).toThrow();
  });

  it('fails when authorizedBy is missing entirely', () => {
    expect(() =>
      parseQaConfig({
        baseUrl: 'https://app.example.com',
        scope: { allowedHosts: ['example.com'] },
        models: base.models,
      }),
    ).toThrow();
  });

  it('fails when allowedHosts is empty', () => {
    expect(() =>
      parseQaConfig({
        ...base,
        scope: { ...base.scope, allowedHosts: [] },
      }),
    ).toThrow();
  });

  it('fails when baseUrl is not a valid URL', () => {
    expect(() =>
      parseQaConfig({
        ...base,
        baseUrl: 'not-a-url',
      }),
    ).toThrow();
  });

  it('fails when a model is missing provider', () => {
    const badModels = { planner: { model: 'x' } };
    expect(() =>
      parseQaConfig({ ...base, models: badModels } as unknown),
    ).toThrow();
  });

  it('fails when scan mode is invalid', () => {
    const badScan = { mode: 'fast' };
    expect(() =>
      parseQaConfig({ ...base, scan: badScan } as unknown),
    ).toThrow();
  });

  it('fails when scan contains the removed allowActive key', () => {
    expect(() =>
      parseQaConfig({ ...base, scan: { mode: 'off', allowActive: true } }),
    ).toThrow();
  });

  it('fails when maxActionsPerBatch exceeds 8', () => {
    expect(() =>
      parseQaConfig({ ...base, budgets: { maxActionsPerBatch: 9 } as unknown }),
    ).toThrow();
  });

  it('fails when maxActionsPerBatch is below 1', () => {
    expect(() =>
      parseQaConfig({ ...base, budgets: { maxActionsPerBatch: 0 } as unknown }),
    ).toThrow();
  });

  it('fails when maxStepsPerRun is below 1', () => {
    expect(() =>
      parseQaConfig({ ...base, budgets: { maxStepsPerRun: 0 } as unknown }),
    ).toThrow();
  });
});
