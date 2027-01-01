import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelAdapter } from './types.js';

const mocks = vi.hoisted(() => ({
  createFakeAdapter: vi.fn(),
  createAnthropicAdapter: vi.fn(),
  createOllamaAdapter: vi.fn(),
  createOpenAiCompatibleAdapter: vi.fn(),
  createGeminiAdapter: vi.fn(),
}));

vi.mock('./fakeAdapter.js', () => ({
  createFakeAdapter: mocks.createFakeAdapter,
}));

vi.mock('./anthropicAdapter.js', () => ({
  createAnthropicAdapter: mocks.createAnthropicAdapter,
}));

vi.mock('./ollamaAdapter.js', () => ({
  createOllamaAdapter: mocks.createOllamaAdapter,
}));

vi.mock('./openAiCompatibleAdapter.js', () => ({
  createOpenAiCompatibleAdapter: mocks.createOpenAiCompatibleAdapter,
  createGeminiAdapter: mocks.createGeminiAdapter,
}));

import { createModelAdapter } from './createModelAdapter.js';

const fakeAdapter: ModelAdapter = { generate: vi.fn() };
const anthropicAdapter: ModelAdapter = { generate: vi.fn() };
const ollamaAdapter: ModelAdapter = { generate: vi.fn() };
const openAiCompatibleAdapter: ModelAdapter = { generate: vi.fn() };
const geminiAdapter: ModelAdapter = { generate: vi.fn() };

beforeEach(() => {
  mocks.createFakeAdapter.mockReset().mockReturnValue(fakeAdapter);
  mocks.createAnthropicAdapter.mockReset().mockReturnValue(anthropicAdapter);
  mocks.createOllamaAdapter.mockReset().mockReturnValue(ollamaAdapter);
  mocks.createOpenAiCompatibleAdapter
    .mockReset()
    .mockReturnValue(openAiCompatibleAdapter);
  mocks.createGeminiAdapter.mockReset().mockReturnValue(geminiAdapter);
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

  it('routes ollama to createOllamaAdapter with the full settings', () => {
    const settings = {
      provider: 'ollama',
      model: 'llama3.2:1b',
      baseUrl: 'http://127.0.0.1:11434',
    };
    const adapter = createModelAdapter(settings);
    expect(adapter).toBe(ollamaAdapter);
    expect(mocks.createFakeAdapter).not.toHaveBeenCalled();
    expect(mocks.createAnthropicAdapter).not.toHaveBeenCalled();
    expect(mocks.createOllamaAdapter).toHaveBeenCalledWith(settings);
  });

  it('routes openai-compatible to createOpenAiCompatibleAdapter with the full settings', () => {
    const settings = {
      provider: 'openai-compatible',
      model: 'some-model',
      baseUrl: 'https://api.example.test/v1',
    };
    const adapter = createModelAdapter(settings);
    expect(adapter).toBe(openAiCompatibleAdapter);
    expect(mocks.createOpenAiCompatibleAdapter).toHaveBeenCalledWith(settings);
    expect(mocks.createGeminiAdapter).not.toHaveBeenCalled();
  });

  it('routes gemini to createGeminiAdapter with the full settings', () => {
    const settings = { provider: 'gemini', model: 'gemini-2.5-flash' };
    const adapter = createModelAdapter(settings);
    expect(adapter).toBe(geminiAdapter);
    expect(mocks.createGeminiAdapter).toHaveBeenCalledWith(settings);
    expect(mocks.createOpenAiCompatibleAdapter).not.toHaveBeenCalled();
  });

  it('throws a clear error naming an unknown provider', () => {
    expect(() =>
      createModelAdapter({ provider: 'made-up', model: 'x' }),
    ).toThrow('unknown model provider: made-up');
    expect(mocks.createFakeAdapter).not.toHaveBeenCalled();
    expect(mocks.createAnthropicAdapter).not.toHaveBeenCalled();
    expect(mocks.createOllamaAdapter).not.toHaveBeenCalled();
    expect(mocks.createOpenAiCompatibleAdapter).not.toHaveBeenCalled();
    expect(mocks.createGeminiAdapter).not.toHaveBeenCalled();
  });
});
