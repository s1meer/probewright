import * as process from 'node:process';
import type {
  ModelAdapter,
  ModelReply,
  ModelRequest,
  ModelSettings,
} from './types.js';
import { buildSystemPrompt, buildUserPrompt } from './promptSchema.js';

// A generic adapter for any OpenAI-compatible chat/completions endpoint —
// no SDK, just fetch against {baseUrl}/chat/completions. Presets below
// (e.g. Gemini) configure their own API-key env var name and default
// base URL and otherwise share this exact request/response handling.

interface OpenAiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function buildMessages(request: ModelRequest): OpenAiChatMessage[] {
  const system = buildSystemPrompt(request.secretNames);
  const userPrompt = buildUserPrompt(request);
  return [
    { role: 'system', content: system },
    ...(request.retry
      ? [
          { role: 'user' as const, content: userPrompt },
          { role: 'assistant' as const, content: request.retry.previousReply },
          {
            role: 'user' as const,
            content:
              'Your previous reply did not parse: ' +
              request.retry.parseError +
              '. Reply with corrected JSON only, no other text.',
          },
        ]
      : [{ role: 'user' as const, content: userPrompt }]),
  ];
}

function parseOpenAiResponse(body: unknown): ModelReply {
  if (!isRecord(body)) {
    throw new Error('model request failed (invalid response body)');
  }
  const choices = body.choices;
  const first = Array.isArray(choices) ? choices[0] : undefined;
  const message = isRecord(first) ? first.message : undefined;
  const content = isRecord(message) ? message.content : undefined;
  const text = typeof content === 'string' ? content : '';

  const usage = isRecord(body.usage) ? body.usage : undefined;
  const inputTokens =
    usage && typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : 0;
  const outputTokens =
    usage && typeof usage.completion_tokens === 'number'
      ? usage.completion_tokens
      : 0;

  return { text, usage: { inputTokens, outputTokens } };
}

export interface OpenAiCompatiblePresetOptions {
  /** Name of the env var this preset (or the generic provider) reads its key from. */
  apiKeyEnvVar: string;
  /** Used when settings.baseUrl is unset. Omit to require settings.baseUrl. */
  defaultBaseUrl?: string;
  /** Error message when no base URL is available (neither settings.baseUrl nor defaultBaseUrl). */
  missingBaseUrlMessage?: string;
}

export function createOpenAiCompatibleAdapterFromEnv(
  settings: ModelSettings,
  options: OpenAiCompatiblePresetOptions,
): ModelAdapter {
  const apiKey = process.env[options.apiKeyEnvVar];
  if (!apiKey) {
    throw new Error(`missing ${options.apiKeyEnvVar} environment variable`);
  }
  const baseUrl = settings.baseUrl ?? options.defaultBaseUrl;
  if (!baseUrl) {
    throw new Error(
      options.missingBaseUrlMessage ??
        'openai-compatible provider requires settings.baseUrl',
    );
  }

  return {
    async generate(request: ModelRequest): Promise<ModelReply> {
      const messages = buildMessages(request);

      let response: Response;
      try {
        response = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ model: settings.model, messages }),
        });
      } catch {
        throw new Error('model request failed (could not reach server)');
      }

      if (!response.ok) {
        throw new Error(`model request failed (status ${response.status})`);
      }

      let body: unknown;
      try {
        body = await response.json();
      } catch {
        throw new Error('model request failed (invalid response body)');
      }

      return parseOpenAiResponse(body);
    },
  };
}

// Generic provider: the user supplies their own OpenAI-compatible baseUrl
// and a key in PROBEWRIGHT_MODEL_API_KEY (same convention as the
// anthropic adapter).
export function createOpenAiCompatibleAdapter(
  settings: ModelSettings,
): ModelAdapter {
  return createOpenAiCompatibleAdapterFromEnv(settings, {
    apiKeyEnvVar: 'PROBEWRIGHT_MODEL_API_KEY',
    missingBaseUrlMessage:
      'openai-compatible provider requires settings.baseUrl',
  });
}

// Gemini preset: defaults to Google's OpenAI-compatible endpoint and
// reads its key from its own env var, never the generic one, so a
// Gemini key can never be picked up for an unrelated provider by accident.
const GEMINI_DEFAULT_BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta/openai';

export function createGeminiAdapter(settings: ModelSettings): ModelAdapter {
  return createOpenAiCompatibleAdapterFromEnv(settings, {
    apiKeyEnvVar: 'PROBEWRIGHT_GEMINI_KEY',
    defaultBaseUrl: GEMINI_DEFAULT_BASE_URL,
  });
}
