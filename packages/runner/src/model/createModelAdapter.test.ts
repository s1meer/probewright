import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelAdapter } from './types.js';

const mocks = vi.hoisted(() => ({
  createFakeAdapter: vi.fn(),
  createAnthropicAdapter: vi.fn(),
}));

vi.mock('./fakeAdapter.js', () => ({
  createFakeAdapter: mocks.createFakeAdapter,
}));

vi.mock('./anthropicAdapter.js', () => ({
  createAnthropicAdapter: mocks.createAnthropicAdapter,
}));

import { createModelAdapter } from './createModelAdapter.js';

const fakeAdapter: ModelAdapter = { generate: vi.fn() };
const anthropicAdapter: ModelAdapter = { generate: vi.fn() };

beforeEach(() => {
  mocks.createFakeAdapter.mockReset().mockReturnValue(fakeAdapter);
  mocks.createAnthropicAdapter.mockReset().mockReturnValue(anthropicAdapter);
});

describe('createModelAdapter', () => {
  it('routes fake to createFakeAdapter', () => {
    const settings = { provider: 'fake', model: 'fake-model' };
    const adapter = createModelAdapter(settings);
    expect(adapter).toBe(fakeAdapter);
    expect(mocks.createFakeAdapter).toHaveBeenCalledTimes(1);
    expect(mocks.createAnthropicAdapter).not.toHaveBeenCalled();
  });

  it('routes anthropic to createAnthropicAdapter with the full settings', () => {
    const settings = {
      provider: 'anthropic',
      model: 'claude-test',
      baseUrl: 'https://api.example.test',
    };
    const adapter = createModelAdapter(settings);
    expect(adapter).toBe(anthropicAdapter);
    expect(mocks.createFakeAdapter).not.toHaveBeenCalled();
    expect(mocks.createAnthropicAdapter).toHaveBeenCalledWith(settings);
  });

  it('throws a clear error naming an unknown provider such as ollama', () => {
    expect(() =>
      createModelAdapter({ provider: 'ollama', model: 'llama3' }),
    ).toThrow('unknown model provider: ollama');
    expect(mocks.createFakeAdapter).not.toHaveBeenCalled();
    expect(mocks.createAnthropicAdapter).not.toHaveBeenCalled();
  });
});
