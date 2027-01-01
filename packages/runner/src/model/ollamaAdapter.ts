import type {
  ModelAdapter,
  ModelReply,
  ModelRequest,
  ModelSettings,
} from './types.js';
import { buildSystemPrompt, buildUserPrompt } from './promptSchema.js';

const DEFAULT_BASE_URL = 'http://127.0.0.1:11434';

interface OllamaChatResponse {
  message?: { content?: unknown };
  prompt_eval_count?: unknown;
  eval_count?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseOllamaResponse(body: unknown): ModelReply {
  if (!isRecord(body)) {
    throw new Error('model request failed (invalid response body)');
  }
  const response = body as OllamaChatResponse;
  const content = isRecord(response.message)
    ? response.message.content
    : undefined;
  const text = typeof content === 'string' ? content : '';
  const inputTokens =
    typeof response.prompt_eval_count === 'number'
      ? response.prompt_eval_count
      : 0;
  const outputTokens =
    typeof response.eval_count === 'number' ? response.eval_count : 0;
  return { text, usage: { inputTokens, outputTokens } };
}

export function createOllamaAdapter(settings: ModelSettings): ModelAdapter {
  const baseUrl = settings.baseUrl ?? DEFAULT_BASE_URL;

  return {
    async generate(request: ModelRequest): Promise<ModelReply> {
      const system = buildSystemPrompt(request.secretNames);
      const userPrompt = buildUserPrompt(request);
      const messages = [
        { role: 'system' as const, content: system },
        ...(request.retry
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
          : [{ role: 'user' as const, content: userPrompt }]),
      ];

      let response: Response;
      try {
        response = await fetch(`${baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            model: settings.model,
            messages,
            stream: false,
          }),
        });
      } catch {
        throw new Error('model request failed (could not reach Ollama server)');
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

      return parseOllamaResponse(body);
    },
  };
}
