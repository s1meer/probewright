import { describe, it, expect } from 'vitest';
import {
  version,
  parseActions,
  actionSchema,
  parseQaFile,
  checkBatch,
  hostAllowed,
  parseQaConfig,
} from './index.js';

describe('version', () => {
  it('is a non-empty string', () => {
    expect(typeof version).toBe('string');
    expect(version.length).toBeGreaterThan(0);
  });
});

describe('parser re-exports', () => {
  it('exposes parseActions and actionSchema', () => {
    expect(
      parseActions({ kind: 'done', verdict: 'pass', reason: 'ok' }),
    ).toEqual([{ kind: 'done', verdict: 'pass', reason: 'ok' }]);
    expect(actionSchema.safeParse({ kind: 'nope' }).success).toBe(false);
  });
});

describe('qa re-exports', () => {
  it('exposes parseQaFile', () => {
    expect(
      parseQaFile('---\nbaseUrl: https://app.example.com\n---\n## T\n\nB\n'),
    ).toEqual({
      frontMatter: { baseUrl: 'https://app.example.com' },
      tests: [{ title: 'T', body: 'B', steps: [] }],
    });
  });
});

describe('policy and config re-exports', () => {
  it('exposes checkBatch', () => {
    expect(checkBatch([], ['example.com'], 8)).toEqual({ ok: true });
    expect(
      checkBatch(
        [{ kind: 'navigate', url: 'https://evil.example' }],
        ['example.com'],
        8,
      ),
    ).toEqual({
      ok: false,
      index: 0,
      reason: 'off-scope navigate: https://evil.example',
    });
  });

  it('exposes hostAllowed', () => {
    expect(
      hostAllowed('https://app.example.com/login', ['app.example.com']),
    ).toBe(true);
    expect(hostAllowed('https://evil.example/login', ['app.example.com'])).toBe(
      false,
    );
  });

  it('exposes parseQaConfig', () => {
    const config = parseQaConfig({
      baseUrl: 'https://app.example.com',
      scope: { allowedHosts: ['app.example.com'], authorizedBy: 'tester' },
      models: {
        planner: { provider: 'p', model: 'm' },
        writer: { provider: 'p', model: 'm' },
        judge: { provider: 'p', model: 'm' },
      },
    });
    expect(config.scope.allowedHosts).toEqual(['app.example.com']);
    expect(config.budgets.maxActionsPerBatch).toBe(8);
  });
});
