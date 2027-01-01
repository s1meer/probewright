import Anthropic from '@anthropic-ai/sdk';
import * as process from 'node:process';
import type {
  ModelAdapter,
  ModelReply,
  ModelRequest,
  ModelSettings,
} from './types.js';

const SYSTEM_PROMPT_BASE = [
  'You are a QA planner for Probewright. Reply with ONLY raw JSON — no markdown fences, no prose.',
  'Reply with exactly one JSON Action object matching the documented schema.',
  'The nine Action kinds are:',
  '- {"kind":"navigate","url":string}',
  '- {"kind":"click","ref":string,"why":string}',
  '- {"kind":"fill","ref":string,"value":string,"secret"?:boolean}',
  '- {"kind":"select","ref":string,"option":string}',
  '- {"kind":"press","key":"Enter"|"Tab"|"Escape"|"ArrowDown"|"ArrowUp"}',
  '- {"kind":"wait","for":"network-idle"|"text", "text"?:string,"timeoutMs"?:number}',
  '- {"kind":"assert","check":Assertion}',
  '- {"kind":"extract","ref":string,"as":string}',
  '- {"kind":"done","verdict":"pass"|"fail","reason":string}',
  'Assertion is one of: {"kind":"text-visible","text":string}, {"kind":"url-matches","pattern":string}, {"kind":"value-equals","variable":string,"expected":string}, {"kind":"rule","rule":string,"args":Record<string,string>}.',
  'Use only element refs from the supplied elements list.',
].join('\n');

function buildSystemPrompt(secretNames: string[]): string {
  const secrets =
    secretNames.length > 0 ? secretNames.join(', ') : '(none available)';
  return [
    SYSTEM_PROMPT_BASE,
    `Available secretNames: ${secrets}.`,
    'Any secret-requiring fill must use the literal placeholder string {{NAME}} as the value with "secret": true, where NAME is one of the available secretNames. Never ask for or guess a real secret value.',
  ].join('\n');
}

function buildUserPrompt(request: ModelRequest): string {
  return JSON.stringify({
    instruction: request.instruction,
    pageBaseUrl: request.pageBaseUrl,
    pageUrl: request.pageUrl,
    pageTitle: request.pageTitle,
    elements: request.elements,
  });
}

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
