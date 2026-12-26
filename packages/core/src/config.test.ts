import { describe, it, expect } from 'vitest';
import { parseQaConfig, type QaConfig } from './config.js';

const base: QaConfig = {
  baseUrl: 'https://app.example.com',
  scope: {
    allowedHosts: ['example.com', 'api.example.com'],
    authorizedBy: 'Sameer Ray owns these hosts and authorizes testing',
  },
  scan: { mode: 'off', allowActive: false },
  budgets: { maxSteps: 40 },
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
    expect(config.scan.allowActive).toBe(false);
    expect(config.budgets.maxSteps).toBe(40);
  });

  it('parses a full config without defaults', () => {
    const config = parseQaConfig({
      ...base,
      scan: { mode: 'active', allowActive: true },
      budgets: { maxSteps: 10 },
    });
    expect(config.scan.mode).toBe('active');
    expect(config.scan.allowActive).toBe(true);
    expect(config.budgets.maxSteps).toBe(10);
    expect(config.baseUrl).toBe('https://app.example.com');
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
    const badScan = { mode: 'fast', allowActive: false };
    expect(() =>
      parseQaConfig({ ...base, scan: badScan } as unknown),
    ).toThrow();
  });
});
