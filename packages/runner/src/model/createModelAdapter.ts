import { createAnthropicAdapter } from './anthropicAdapter.js';
import { createFakeAdapter } from './fakeAdapter.js';
import type { ModelAdapter, ModelSettings } from './types.js';

export function createModelAdapter(settings: ModelSettings): ModelAdapter {
  switch (settings.provider) {
    case 'fake':
      return createFakeAdapter();
    case 'anthropic':
      return createAnthropicAdapter(settings);
    default:
      throw new Error(`unknown model provider: ${settings.provider}`);
  }
}
