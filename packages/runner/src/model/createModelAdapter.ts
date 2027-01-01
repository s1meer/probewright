import { createAnthropicAdapter } from './anthropicAdapter.js';
import { createFakeAdapter } from './fakeAdapter.js';
import { createOllamaAdapter } from './ollamaAdapter.js';
import {
  createGeminiAdapter,
  createOpenAiCompatibleAdapter,
} from './openAiCompatibleAdapter.js';
import type { ModelAdapter, ModelSettings } from './types.js';

export function createModelAdapter(settings: ModelSettings): ModelAdapter {
  switch (settings.provider) {
    case 'fake':
      return createFakeAdapter();
    case 'anthropic':
      return createAnthropicAdapter(settings);
    case 'ollama':
      return createOllamaAdapter(settings);
    case 'openai-compatible':
      return createOpenAiCompatibleAdapter(settings);
    case 'gemini':
      return createGeminiAdapter(settings);
    default:
      throw new Error(`unknown model provider: ${settings.provider}`);
  }
}
