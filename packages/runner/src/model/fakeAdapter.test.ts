import { describe, expect, it } from 'vitest';
import { createFakeAdapter } from './fakeAdapter.js';
import type { ModelElement, ModelRequest } from './types.js';

const elements: ModelElement[] = [
  { ref: '#contact-email', tag: 'input', type: 'email', text: 'Email address' },
  { ref: '#pw', tag: 'input', type: 'password', text: 'Password' },
  { ref: '#login-btn', tag: 'button', type: 'submit', text: 'Log in' },
];

function request(overrides: Partial<ModelRequest>): ModelRequest {
  return {
    instruction: 'Navigate to /login',
    pageBaseUrl: 'https://qa.example.test/app',
    pageUrl: 'https://qa.example.test/app/start',
    pageTitle: 'Start',
    elements,
    secretNames: ['DEMO_PIN'],
    ...overrides,
  };
}

describe('createFakeAdapter', () => {
  it('turns a navigate instruction into an absolute URL derived from pageBaseUrl', async () => {
    const adapter = createFakeAdapter();
    const reply = await adapter.generate(
      request({
        instruction: 'Navigate to /signup',
        pageBaseUrl: 'https://shop.example.test/base/',
      }),
    );
    expect(JSON.parse(reply.text)).toEqual({
      kind: 'navigate',
      url: 'https://shop.example.test/signup',
    });
  });

  it('fills the matching element with the email extracted from the instruction', async () => {
    const adapter = createFakeAdapter();
    const reply = await adapter.generate(
      request({
        instruction: 'Fill the email field with bob@other.test',
      }),
    );
    expect(JSON.parse(reply.text)).toEqual({
      kind: 'fill',
      ref: '#contact-email',
      value: 'bob@other.test',
    });
  });

  it('finds an element by its accessible text when it has no matching type', async () => {
    const adapter = createFakeAdapter();
    const reply = await adapter.generate(
      request({
        instruction: 'Fill the username field with carol',
        elements: [
          { ref: '#user', tag: 'input', type: 'text', text: 'Username' },
        ],
      }),
    );
    expect(JSON.parse(reply.text)).toEqual({
      kind: 'fill',
      ref: '#user',
      value: 'carol',
    });
  });

  it('fills a secret field using the secret name from the request', async () => {
    const adapter = createFakeAdapter();
    const reply = await adapter.generate(
      request({
        instruction: 'Fill the password field with the login password',
        secretNames: ['CUSTOM_SECRET_NAME'],
      }),
    );
    expect(JSON.parse(reply.text)).toEqual({
      kind: 'fill',
      ref: '#pw',
      value: '{{CUSTOM_SECRET_NAME}}',
      secret: true,
    });
  });

  it('clicks the matching button and derives why from the instruction', async () => {
    const adapter = createFakeAdapter();
    const reply = await adapter.generate(
      request({ instruction: 'Click the login button' }),
    );
    const action = JSON.parse(reply.text);
    expect(action).toEqual({
      kind: 'click',
      ref: '#login-btn',
      why: expect.stringContaining('login'),
    });
  });

  it('falls back to a non-button element whose text matches', async () => {
    const adapter = createFakeAdapter();
    const reply = await adapter.generate(
      request({
        instruction: 'Click the continue button',
        elements: [{ ref: '#next', tag: 'a', text: 'Continue' }],
      }),
    );
    expect(JSON.parse(reply.text)).toEqual({
      kind: 'click',
      ref: '#next',
      why: expect.stringContaining('continue'),
    });
  });

  it('throws a clear error naming an unrecognized instruction', async () => {
    const adapter = createFakeAdapter();
    const instruction = 'Do something mysterious';
    await expect(adapter.generate(request({ instruction }))).rejects.toThrow(
      instruction,
    );
  });

  it('throws naming the instruction when no element matches a fill', async () => {
    const adapter = createFakeAdapter();
    const instruction = 'Fill the phone field with 555-0100';
    await expect(adapter.generate(request({ instruction }))).rejects.toThrow(
      instruction,
    );
  });

  it('throws naming the instruction when no secret name is available', async () => {
    const adapter = createFakeAdapter();
    const instruction = 'Fill the password field with the login password';
    await expect(
      adapter.generate(request({ instruction, secretNames: [] })),
    ).rejects.toThrow(instruction);
  });

  it('throws naming the instruction when no button matches a click', async () => {
    const adapter = createFakeAdapter();
    const instruction = 'Click the cancel button';
    await expect(adapter.generate(request({ instruction }))).rejects.toThrow(
      instruction,
    );
  });

  it('returns deterministic fake usage', async () => {
    const adapter = createFakeAdapter();
    const first = await adapter.generate(request({}));
    const second = await adapter.generate(
      request({ instruction: 'Navigate to /somewhere-else' }),
    );
    expect(first.usage).toEqual({ inputTokens: 10, outputTokens: 5 });
    expect(second.usage).toEqual(first.usage);
  });
});
