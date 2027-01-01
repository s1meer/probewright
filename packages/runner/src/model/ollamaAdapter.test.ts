import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOllamaAdapter } from './ollamaAdapter.js';
import type { ModelRequest, ModelSettings } from './types.js';

const settings: ModelSettings = {
  provider: 'ollama',
  model: 'llama3.2:1b',
};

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

beforeEach(() => {
  globalThis.fetch = vi.fn() as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('createOllamaAdapter generate', () => {
  it('posts to /api/chat on the default base URL with the expected request shape', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({
        message: { content: '{"kind":"done"}' },
        prompt_eval_count: 123,
        eval_count: 45,
      }),
    );
    const adapter = createOllamaAdapter(settings);
    const reply = await adapter.generate(baseRequest);

    expect(reply).toEqual({
      text: '{"kind":"done"}',
      usage: { inputTokens: 123, outputTokens: 45 },
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(globalThis.fetch).mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:11434/api/chat');
    expect(init?.method).toBe('POST');
    const body = JSON.parse(init?.body as string);
    expect(body.model).toBe('llama3.2:1b');
    expect(body.stream).toBe(false);
    expect(body.messages).toHaveLength(2);
    expect(body.messages[0].role).toBe('system');
    for (const needle of [
      'ONLY raw JSON',
      '{{NAME}}',
      'LOGIN_PASSWORD',
      '"kind":"navigate"',
      '"kind":"done"',
    ]) {
      expect(body.messages[0].content).toContain(needle);
    }
    expect(body.messages[1].role).toBe('user');
    expect(JSON.parse(body.messages[1].content)).toEqual({
      instruction: baseRequest.instruction,
      pageBaseUrl: baseRequest.pageBaseUrl,
      pageUrl: baseRequest.pageUrl,
      pageTitle: baseRequest.pageTitle,
      elements: baseRequest.elements,
    });
  });

  it('posts to a custom baseUrl when settings.baseUrl is set', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ message: { content: '{}' } }),
    );
    const adapter = createOllamaAdapter({
      ...settings,
      baseUrl: 'http://ollama.internal:11434',
    });
    await adapter.generate(baseRequest);
    const [url] = vi.mocked(globalThis.fetch).mock.calls[0]!;
    expect(url).toBe('http://ollama.internal:11434/api/chat');
  });

  it('says no secrets are available when secretNames is empty', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ message: { content: '{}' } }),
    );
    const adapter = createOllamaAdapter(settings);
    await adapter.generate({ ...baseRequest, secretNames: [] });
    const [, init] = vi.mocked(globalThis.fetch).mock.calls[0]!;
    const body = JSON.parse(init?.body as string);
    expect(body.messages[0].content).toContain('(none available)');
  });

  it('appends the previous reply and parse error as a three-message retry sequence after the system message', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ message: { content: '{}' } }),
    );
    const adapter = createOllamaAdapter(settings);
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

  it('defaults missing token counts to 0', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ message: { content: 'ok' } }),
    );
    const adapter = createOllamaAdapter(settings);
    const reply = await adapter.generate(baseRequest);
    expect(reply.usage).toEqual({ inputTokens: 0, outputTokens: 0 });
  });

  it('defaults to empty text when message content is missing', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(jsonResponse({}));
    const adapter = createOllamaAdapter(settings);
    const reply = await adapter.generate(baseRequest);
    expect(reply.text).toBe('');
  });

  it('throws a clear error without leaking details when the server cannot be reached', async () => {
    vi.mocked(globalThis.fetch).mockRejectedValue(
      Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:11434'), {
        cause: 'secret-looking-detail',
      }),
    );
    const adapter = createOllamaAdapter(settings);
    await expect(adapter.generate(baseRequest)).rejects.toThrow(
      'model request failed (could not reach Ollama server)',
    );
  });

  it('throws a clear error naming the HTTP status on a non-ok response', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      jsonResponse({ error: 'model not found' }, false, 404),
    );
    const adapter = createOllamaAdapter(settings);
    await expect(adapter.generate(baseRequest)).rejects.toThrow(
      'model request failed (status 404)',
    );
  });

  it('throws a clear error when the response body is not valid JSON', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.reject(new Error('Unexpected token')),
    } as Response);
    const adapter = createOllamaAdapter(settings);
    await expect(adapter.generate(baseRequest)).rejects.toThrow(
      'model request failed (invalid response body)',
    );
  });

  it.each([
    ['null body', null],
    ['a string body', 'not an object'],
  ])('throws a clear error on %s', async (_label, body) => {
    vi.mocked(globalThis.fetch).mockResolvedValue(jsonResponse(body));
    const adapter = createOllamaAdapter(settings);
    await expect(adapter.generate(baseRequest)).rejects.toThrow(
      'model request failed (invalid response body)',
    );
  });
});
