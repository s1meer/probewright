import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as process from 'node:process';
import { createAnthropicAdapter } from './anthropicAdapter.js';
import type { ModelRequest, ModelSettings } from './types.js';

const mocks = vi.hoisted(() => {
  const create = vi.fn();
  const ctor = vi.fn();
  class AnthropicMock {
    messages = { create };
    constructor(options: unknown) {
      ctor(options);
    }
  }
  return { create, ctor, AnthropicMock };
});

vi.mock('@anthropic-ai/sdk', () => ({
  default: mocks.AnthropicMock,
}));

const settings: ModelSettings = {
  provider: 'anthropic',
  model: 'claude-test',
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

const originalApiKey = process.env.PROBEWRIGHT_MODEL_API_KEY;

beforeEach(() => {
  mocks.create.mockReset();
  mocks.ctor.mockReset();
  delete process.env.PROBEWRIGHT_MODEL_API_KEY;
});

afterEach(() => {
  if (originalApiKey === undefined) {
    delete process.env.PROBEWRIGHT_MODEL_API_KEY;
  } else {
    process.env.PROBEWRIGHT_MODEL_API_KEY = originalApiKey;
  }
});

describe('createAnthropicAdapter credentials', () => {
  it('throws when PROBEWRIGHT_MODEL_API_KEY is missing before constructing a client', () => {
    expect(() => createAnthropicAdapter(settings)).toThrow(
      /PROBEWRIGHT_MODEL_API_KEY/,
    );
    expect(mocks.ctor).not.toHaveBeenCalled();
  });

  it('throws when PROBEWRIGHT_MODEL_API_KEY is empty before constructing a client', () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = '';
    expect(() => createAnthropicAdapter(settings)).toThrow(
      /PROBEWRIGHT_MODEL_API_KEY/,
    );
    expect(mocks.ctor).not.toHaveBeenCalled();
  });

  it('throws when only ANTHROPIC_API_KEY is set — never falls back to it', () => {
    const originalAnthropicKey = process.env.ANTHROPIC_API_KEY;
    delete process.env.PROBEWRIGHT_MODEL_API_KEY;
    process.env.ANTHROPIC_API_KEY = 'sk-ant-should-never-be-used';
    try {
      expect(() => createAnthropicAdapter(settings)).toThrow(
        /PROBEWRIGHT_MODEL_API_KEY/,
      );
      expect(mocks.ctor).not.toHaveBeenCalled();
    } finally {
      if (originalAnthropicKey === undefined) {
        delete process.env.ANTHROPIC_API_KEY;
      } else {
        process.env.ANTHROPIC_API_KEY = originalAnthropicKey;
      }
    }
  });

  it('constructs the client with the exact apiKey and no baseURL when settings.baseUrl is unset', () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-api-key';
    createAnthropicAdapter(settings);
    expect(mocks.ctor).toHaveBeenCalledTimes(1);
    expect(mocks.ctor).toHaveBeenCalledWith({ apiKey: 'test-api-key' });
  });

  it('passes settings.baseUrl as baseURL when set', () => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-api-key';
    createAnthropicAdapter({
      ...settings,
      baseUrl: 'https://api.example.test',
    });
    expect(mocks.ctor).toHaveBeenCalledWith({
      apiKey: 'test-api-key',
      baseURL: 'https://api.example.test',
    });
  });
});

describe('createAnthropicAdapter generate', () => {
  beforeEach(() => {
    process.env.PROBEWRIGHT_MODEL_API_KEY = 'test-api-key';
  });

  it('calls messages.create with the expected request and maps multiple text blocks and usage', async () => {
    mocks.create.mockResolvedValue({
      content: [
        { type: 'text', text: '{"kind":' },
        { type: 'tool_use', id: 'tool-1', name: 'ignored', input: {} },
        { type: 'text', text: '"done"}' },
      ],
      usage: { input_tokens: 123, output_tokens: 45 },
    });
    const adapter = createAnthropicAdapter(settings);
    const reply = await adapter.generate(baseRequest);

    expect(reply).toEqual({
      text: '{"kind":"done"}',
      usage: { inputTokens: 123, outputTokens: 45 },
    });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const args = mocks.create.mock.calls[0]?.[0];
    expect(args.model).toBe('claude-test');
    expect(args.max_tokens).toBe(1024);
    expect(typeof args.system).toBe('string');
    for (const needle of [
      'ONLY raw JSON',
      '{{NAME}}',
      'LOGIN_PASSWORD',
      '"kind":"navigate"',
      '"kind":"click"',
      '"kind":"fill"',
      '"kind":"select"',
      '"kind":"press"',
      '"kind":"wait"',
      '"kind":"assert"',
      '"kind":"extract"',
      '"kind":"done"',
    ]) {
      expect(args.system).toContain(needle);
    }
    expect(args.messages).toHaveLength(1);
    expect(args.messages[0].role).toBe('user');
    expect(JSON.parse(args.messages[0].content)).toEqual({
      instruction: baseRequest.instruction,
      pageBaseUrl: baseRequest.pageBaseUrl,
      pageUrl: baseRequest.pageUrl,
      pageTitle: baseRequest.pageTitle,
      elements: baseRequest.elements,
    });
  });

  it('says no secrets are available when secretNames is empty', async () => {
    mocks.create.mockResolvedValue({
      content: [{ type: 'text', text: '{}' }],
      usage: { input_tokens: 1, output_tokens: 2 },
    });
    const adapter = createAnthropicAdapter(settings);
    await adapter.generate({ ...baseRequest, secretNames: [] });
    const args = mocks.create.mock.calls[0]?.[0];
    expect(args.system).toContain('(none available)');
  });

  it('appends the previous reply and parse error as a three-message retry sequence', async () => {
    mocks.create.mockResolvedValue({
      content: [{ type: 'text', text: '{}' }],
      usage: { input_tokens: 1, output_tokens: 2 },
    });
    const adapter = createAnthropicAdapter(settings);
    await adapter.generate(baseRequest);
    const firstUserPrompt = mocks.create.mock.calls[0]?.[0].messages[0].content;
    mocks.create.mockClear();

    await adapter.generate({
      ...baseRequest,
      retry: {
        previousReply: 'not json at all',
        parseError: 'Unexpected token n',
      },
    });

    const messages = mocks.create.mock.calls[0]?.[0].messages;
    expect(messages).toEqual([
      { role: 'user', content: firstUserPrompt },
      { role: 'assistant', content: 'not json at all' },
      {
        role: 'user',
        content:
          'Your previous reply did not parse: Unexpected token n. Reply with corrected JSON only, no other text.',
      },
    ]);
  });

  it('rethrows SDK failures as a fresh generic Error with status and no leaked internals', async () => {
    const sdkError = Object.assign(new Error('leaked sk-ant-secret-key'), {
      status: 429,
      apiKey: 'sk-ant-secret-key',
      request: { headers: { authorization: 'Bearer sk-ant-secret-key' } },
    });
    mocks.create.mockRejectedValue(sdkError);
    const adapter = createAnthropicAdapter(settings);

    let caught: unknown;
    try {
      await adapter.generate(baseRequest);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    const err = caught as Error;
    expect(err.message).toBe('model request failed (status 429)');
    expect(err.message).not.toContain('sk-ant-secret-key');
    expect(err.message).not.toContain('leaked');
    expect(err).not.toBe(sdkError);
    expect('cause' in err).toBe(false);
    expect(err.cause).toBeUndefined();
    expect((err as unknown as Record<string, unknown>).status).toBeUndefined();
    expect((err as unknown as Record<string, unknown>).apiKey).toBeUndefined();
  });

  it.each([
    ['an error without status', { message: 'boom' }, 'model request failed'],
    [
      'an error with string status',
      { status: 'overloaded' },
      'model request failed (status overloaded)',
    ],
    [
      'an error with non-string status',
      { status: null },
      'model request failed',
    ],
    ['a non-object rejection', 'plain failure', 'model request failed'],
    ['a null rejection', null, 'model request failed'],
  ])(
    'formats %s without leaking it',
    async (_label, rejection, expectedMessage) => {
      mocks.create.mockRejectedValue(rejection);
      const adapter = createAnthropicAdapter(settings);
      await expect(adapter.generate(baseRequest)).rejects.toThrow(
        new RegExp(`^${expectedMessage.replace(/[()]/g, '\\$&')}$`),
      );
    },
  );
});
