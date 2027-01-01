import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as process from 'node:process';
import {
  createGeminiAdapter,
  createOpenAiCompatibleAdapter,
  createOpenAiCompatibleAdapterFromEnv,
} from './openAiCompatibleAdapter.js';
import type { ModelRequest, ModelSettings } from './types.js';

const baseRequest: ModelRequest = {
  instruction: 'Click the login button',
  pageBaseUrl: 'https://app.example.test',
  pageUrl: 'https://app.example.test/login',
  pageTitle: 'Login',
  elements: [
    { ref: '#email', tag: 'input', type: 'email', text: 'Email' },
    { ref: '#login', tag: 'button', type: 'submit', text: 'Log in' },
  ],
  secretNames: ['LOGIN_PASSWORD'],
};

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

const originalFetch = globalThis.fetch;
const originalModelKey = process.env.PROBEWRIGHT_MODEL_API_KEY;
const originalGeminiKey = process.env.PROBEWRIGHT_GEMINI_KEY;

beforeEach(() => {
  globalThis.fetch = vi.fn() as unknown as typeof fetch;
  delete process.env.PROBEWRIGHT_MODEL_API_KEY;
  delete process.env.PROBEWRIGHT_GEMINI_KEY;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalModelKey === undefined) {
    delete process.env.PROBEWRIGHT_MODEL_API_KEY;
  } else {
    process.env.PROBEWRIGHT_MODEL_API_KEY = originalModelKey;
  }
  if (originalGeminiKey === undefined) {
    delete process.env.PROBEWRIGHT_GEMINI_KEY;
  } else {
    process.env.PROBEWRIGHT_GEMINI_KEY = originalGeminiKey;
  }
});

describe('createOpenAiCompatibleAdapter (generic)', () => {
  const settings: ModelSettings = {
    provider: 'openai-compatible',
    model: 'some-model',
    baseUrl: 'https://api.example.test/v1',
  };

  it('throws when PROBEWRIGHT_MODEL_API_KEY is missing, before any fetch', async () => {
    expect(() => createOpenAiCompatibleAdapter(settings)).toThrow(
      /PROBEWRIGHT_MODEL_API_KEY/,
    );
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('throws a clear error when settings.baseUrl is missing', () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-key';
    expect(() =>
      createOpenAiCompatibleAdapter({
        provider: 'openai-compatible',
        model: 'x',
      }),
    ).toThrow(/baseUrl/);
  });

  it('createOpenAiCompatibleAdapterFromEnv falls back to a generic message when no missingBaseUrlMessage or defaultBaseUrl is given', () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-key';
    expect(() =>
      createOpenAiCompatibleAdapterFromEnv(
        { provider: 'openai-compatible', model: 'x' },
        { apiKeyEnvVar: 'PROBEWRIGHT_MODEL_API_KEY' },
      ),
    ).toThrow('openai-compatible provider requires settings.baseUrl');
  });

  it('posts to {baseUrl}/chat/completions with a bearer token and the expected message shape', async () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-key';
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({
        choices: [{ message: { content: '{"kind":"done"}' } }],
        usage: { prompt_tokens: 111, completion_tokens: 22 },
      }),
    );
    const adapter = createOpenAiCompatibleAdapter(settings);
    const reply = await adapter.generate(baseRequest);

    expect(reply).toEqual({
      text: '{"kind":"done"}',
      usage: { inputTokens: 111, outputTokens: 22 },
    });
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]!;
    expect(url).toBe('https://api.example.test/v1/chat/completions');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>).authorization).toBe(
      'Bearer test-key',
    );
    const body = JSON.parse(init?.body as string);
    expect(body.model).toBe('some-model');
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[1].role).toBe('user');
  });

  it('never puts the key anywhere but the Authorization header', async () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'super-secret-key-value';
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: '{}' } }] }),
    );
    const adapter = createOpenAiCompatibleAdapter(settings);
    await adapter.generate(baseRequest);
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]!;
    expect(url).not.toContain('super-secret-key-value');
    expect(init?.body as string).not.toContain('super-secret-key-value');
  });

  it('throws a clear error without leaking details when the server cannot be reached', async () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-key';
    vi.mocked(globalThis.fetch).mockRejectedValue(
      new Error('connect ECONNREFUSED'),
    );
    const adapter = createOpenAiCompatibleAdapter(settings);
    await expect(adapter.generate(baseRequest)).rejects.toThrow(
      'model request failed (could not reach server)',
    );
  });

  it('throws a clear error naming the HTTP status on a non-ok response', async () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-key';
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ error: 'unauthorized' }, false, 401),
    );
    const adapter = createOpenAiCompatibleAdapter(settings);
    await expect(adapter.generate(baseRequest)).rejects.toThrow(
      'model request failed (status 401)',
    );
  });

  it('throws a clear error when the response body is not valid JSON', async () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-key';
    vi.mocked(globalThis.fetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.reject(new Error('bad json')),
    } as Response);
    const adapter = createOpenAiCompatibleAdapter(settings);
    await expect(adapter.generate(baseRequest)).rejects.toThrow(
      'model request failed (invalid response body)',
    );
  });

  it.each([
    ['null body', null],
    ['a string body', 'nope'],
  ])('throws a clear error on %s', async (_label, body) => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-key';
    vi.mocked(globalThis.fetch).mockResolvedValue(jsonResponse(body));
    const adapter = createOpenAiCompatibleAdapter(settings);
    await expect(adapter.generate(baseRequest)).rejects.toThrow(
      'model request failed (invalid response body)',
    );
  });

  it('defaults missing usage/content fields', async () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-key';
    vi.mocked(globalThis.fetch).mockResolvedValue(jsonResponse({}));
    const adapter = createOpenAiCompatibleAdapter(settings);
    const reply = await adapter.generate(baseRequest);
    expect(reply).toEqual({
      text: '',
      usage: { inputTokens: 0, outputTokens: 0 },
    });
  });

  it('appends the previous reply and parse error as a three-message retry sequence after the system message', async () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-key';
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: '{}' } }] }),
    );
    const adapter = createOpenAiCompatibleAdapter(settings);
    await adapter.generate(baseRequest);
    const firstCall = vi.mocked(globalThis.fetch).mock.calls[0]!;
    const firstUserPrompt = JSON.parse(firstCall[1]?.body as string).messages[1]
      .content;
    vi.mocked(globalThis.fetch).mockClear();

    await adapter.generate({
      ...baseRequest,
      retry: {
        previousReply: 'not json at all',
        parseError: 'Unexpected token n',
      },
    });

    const secondCall = vi.mocked(globalThis.fetch).mock.calls[0]!;
    const messages = JSON.parse(secondCall[1]?.body as string).messages;
    expect(messages.slice(1)).toEqual([
      { role: 'user', content: firstUserPrompt },
      { role: 'assistant', content: 'not json at all' },
      {
        role: 'user',
        content:
          'Your previous reply did not parse: Unexpected token n. Reply with corrected JSON only, no other text.',
      },
    ]);
  });
});

describe('createGeminiAdapter (preset)', () => {
  const settings: ModelSettings = {
    provider: 'gemini',
    model: 'gemini-2.5-flash',
  };

  it('throws when PROBEWRIGHT_GEMINI_KEY is missing, and does not fall back to PROBEWRIGHT_MODEL_API_KEY', () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'unrelated-key';
    expect(() => createGeminiAdapter(settings)).toThrow(
      /PROBEWRIGHT_GEMINI_KEY/,
    );
  });

  it('defaults to the Gemini OpenAI-compatible base URL when settings.baseUrl is unset', async () => {
    process.env.PROBEWRIGHT_GEMINI_KEY = 'gemini-test-key';
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: '{}' } }] }),
    );
    const adapter = createGeminiAdapter(settings);
    await adapter.generate(baseRequest);
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]!;
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    );
    expect((init?.headers as Record<string, string>).authorization).toBe(
      'Bearer gemini-test-key',
    );
  });

  it('honors settings.baseUrl when set, overriding the default', async () => {
    process.env.PROBEWRIGHT_GEMINI_KEY = 'gemini-test-key';
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: '{}' } }] }),
    );
    const adapter = createGeminiAdapter({
      ...settings,
      baseUrl: 'https://gemini.internal.test',
    });
    await adapter.generate(baseRequest);
    const [url] = vi.mocked(globalThis.fetch).mock.calls[0]!;
    expect(url).toBe('https://gemini.internal.test/chat/completions');
  });

  it('never puts the Gemini key anywhere but the Authorization header', async () => {
    process.env.PROBEWRIGHT_GEMINI_KEY = 'super-secret-gemini-key';
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: '{}' } }] }),
    );
    const adapter = createGeminiAdapter(settings);
    await adapter.generate(baseRequest);
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]!;
    expect(url).not.toContain('super-secret-gemini-key');
    expect(init?.body as string).not.toContain('super-secret-gemini-key');
  });
});
