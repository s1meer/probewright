import Anthropic from '@anthropic-ai/sdk';
import * as process from 'node:process';
import type {
  ModelAdapter,
  ModelReply,
  ModelRequest,
  ModelSettings,
} from './types.js';
import { buildSystemPrompt, buildUserPrompt } from './promptSchema.js';

function errorStatus(error: unknown): string | number | undefined {
  if (typeof error !== 'object' || error === null || !('status' in error)) {
    return undefined;
  }
  const status = (error as { status?: unknown }).status;
  if (typeof status === 'number' || typeof status === 'string') {
    return status;
  }
  return undefined;
}

export function createAnthropicAdapter(settings: ModelSettings): ModelAdapter {
  const apiKey = process.env.PROBEWRIGHT_MODEL_API_KEY;
  if (!apiKey) {
    throw new Error('missing PROBEWRIGHT_MODEL_API_KEY environment variable');
  }

  // Explicit apiKey prevents the SDK from picking up an ambient ANTHROPIC_API_KEY.
  // When settings.baseUrl is omitted the SDK default endpoint is used; an ambient
  // ANTHROPIC_BASE_URL could still override that default (known minor risk).
  const client = new Anthropic({
    apiKey,
    ...(settings.baseUrl ? { baseURL: settings.baseUrl } : {}),
  });

  return {
    async generate(request: ModelRequest): Promise<ModelReply> {
      const system = buildSystemPrompt(request.secretNames);
      const userPrompt = buildUserPrompt(request);
      const messages = request.retry
        ? [
            { role: 'user' as const, content: userPrompt },
            {
              role: 'assistant' as const,
              content: request.retry.previousReply,
            },
            {
              role: 'user' as const,
              content:
                'Your previous reply did not parse: ' +
                request.retry.parseError +
                '. Reply with corrected JSON only, no other text.',
            },
          ]
        : [{ role: 'user' as const, content: userPrompt }];

      let response;
      try {
        response = await client.messages.create({
          model: settings.model,
          max_tokens: 1024,
          system,
          messages,
        });
      } catch (error) {
        const status = errorStatus(error);
        const message =
          status === undefined
            ? 'model request failed'
            : `model request failed (status ${status})`;
        throw new Error(message);
      }

      const text = response.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('');

      return {
        text,
        usage: {
          inputTokens: response.usage.input_tokens,
          outputTokens: response.usage.output_tokens,
        },
      };
    },
  };
}
