import * as crypto from 'node:crypto';
import * as http from 'node:http';
import type { Response } from 'playwright';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseQaConfig, type QaConfig } from '@probewright/core';
import { createServer } from '@probewright/demo-app';
import { openScopedSession } from '../browser.js';
import { createRunBoard } from './board.js';
import {
  checkCookieAttributes,
  checkSecretReflection,
  checkSecurityHeaders,
  runPassiveSecurityWorker,
} from './passiveSecurity.js';

const TIMEOUT_MS = 30_000;
const testPassword = crypto.randomUUID();
const userEmail = 'alice@example.com';

describe('checkSecurityHeaders', () => {
  it('FAILs on a missing Content-Security-Policy header, regardless of scheme', () => {
    const [csp] = checkSecurityHeaders({}, false);
    expect(csp).toMatchObject({ status: 'FAIL', actual: 'missing' });
  });

  it('PASSes when Content-Security-Policy is present', () => {
    const [csp] = checkSecurityHeaders(
      { 'content-security-policy': "default-src 'self'" },
      false,
    );
    expect(csp).toMatchObject({ status: 'PASS' });
  });

  it('skips the HSTS check entirely over http — not a FAIL, not reported at all', () => {
    const checks = checkSecurityHeaders(
      { 'content-security-policy': "default-src 'self'" },
      false,
    );
    expect(checks).toHaveLength(1);
  });

  it('FAILs on a missing Strict-Transport-Security header over https', () => {
    const checks = checkSecurityHeaders(
      { 'content-security-policy': "default-src 'self'" },
      true,
    );
    const hsts = checks.find((c) => c.sourceText.includes('Strict-Transport'));
    expect(hsts).toMatchObject({ status: 'FAIL', actual: 'missing' });
  });

  it('PASSes Strict-Transport-Security when present over https', () => {
    const checks = checkSecurityHeaders(
      {
        'content-security-policy': "default-src 'self'",
        'strict-transport-security': 'max-age=63072000',
      },
      true,
    );
    const hsts = checks.find((c) => c.sourceText.includes('Strict-Transport'));
    expect(hsts).toMatchObject({ status: 'PASS' });
  });
});

describe('checkCookieAttributes', () => {
  it('PASSes a cookie with HttpOnly, Secure, and SameSite=Lax', () => {
    const check = checkCookieAttributes({
      name: 'session',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    });
    expect(check).toMatchObject({ status: 'PASS' });
  });

  it('FAILs a cookie missing Secure, naming exactly that problem', () => {
    const check = checkCookieAttributes({
      name: 'session',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    });
    expect(check).toMatchObject({ status: 'FAIL', actual: 'missing Secure' });
  });

  it('FAILs a cookie missing HttpOnly and Secure both, naming both problems', () => {
    const check = checkCookieAttributes({
      name: 'session',
      httpOnly: false,
      secure: false,
      sameSite: 'Strict',
    });
    expect(check.status).toBe('FAIL');
    expect(check.actual).toContain('missing HttpOnly');
    expect(check.actual).toContain('missing Secure');
  });

  it('FAILs SameSite=None and an unset SameSite alike', () => {
    const none = checkCookieAttributes({
      name: 'a',
      httpOnly: true,
      secure: true,
      sameSite: 'None',
    });
    expect(none.status).toBe('FAIL');
    const unset = checkCookieAttributes({
      name: 'b',
      httpOnly: true,
      secure: true,
    });
    expect(unset.status).toBe('FAIL');
  });
});

describe('checkSecretReflection', () => {
  it('returns undefined when no secrets were given at all — nothing to check', () => {
    expect(checkSecretReflection('hello world', [])).toBeUndefined();
  });

  it('PASSes when none of the given secret values appear in the page', () => {
    const check = checkSecretReflection('hello world', [
      { name: 'LOGIN_PASSWORD', value: 'hunter2' },
    ]);
    expect(check).toMatchObject({ status: 'PASS' });
  });

  it('FAILs, naming the leaked secret by name only, never its value', () => {
    const check = checkSecretReflection('your password is hunter2, welcome', [
      { name: 'LOGIN_PASSWORD', value: 'hunter2' },
    ]);
    expect(check?.status).toBe('FAIL');
    expect(check?.actual).toContain('LOGIN_PASSWORD');
    expect(check?.actual).not.toContain('hunter2');
  });

  it('ignores an empty secret value rather than matching every page trivially', () => {
    const check = checkSecretReflection('hello world', [
      { name: 'UNSET_SECRET', value: '' },
    ]);
    expect(check).toMatchObject({ status: 'PASS' });
  });
});

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('unexpected server address'));
        return;
      }
      resolve(address.port);
    });
  });
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

function configFor(port: number): QaConfig {
  return parseQaConfig({
    baseUrl: `http://127.0.0.1:${port}/login`,
    scope: { allowedHosts: ['127.0.0.1'], authorizedBy: 'tester' },
    budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
    models: {
      planner: { provider: 'fake', model: 'fake' },
      writer: { provider: 'fake', model: 'fake' },
      judge: { provider: 'fake', model: 'fake' },
    },
  });
}

describe('runPassiveSecurityWorker (against @probewright/demo-app)', () => {
  let server: http.Server;
  let port: number;

  beforeEach(async () => {
    server = createServer();
    port = await listen(server);
    vi.stubEnv('DEMO_LOGIN_PASSWORD', testPassword);
  }, TIMEOUT_MS);

  afterEach(async () => {
    await close(server);
    vi.unstubAllEnvs();
  }, TIMEOUT_MS);

  it(
    'seeded failing case: the real demo-app has neither a CSP header nor a Secure session cookie — FAIL on both, read-only',
    async () => {
      const config = configFor(port);
      const board = createRunBoard();
      const session = await openScopedSession(config);

      try {
        const loginUrl = `http://127.0.0.1:${port}/login`;
        let loginResponse: Response | undefined;
        const onResponse = (candidate: Response): void => {
          if (loginResponse === undefined && candidate.url() === loginUrl) {
            loginResponse = candidate;
          }
        };
        session.page.on('response', onResponse);
        await session.runAction({ kind: 'navigate', url: loginUrl });
        session.page.off('response', onResponse);

        await session.runAction({
          kind: 'fill',
          ref: '#email',
          value: userEmail,
        });
        await session.runAction({
          kind: 'fill',
          ref: '#password',
          value: testPassword,
        });
        await session.runAction({
          kind: 'click',
          ref: '#login-button',
          why: 'Log in',
        });

        const result = await runPassiveSecurityWorker(session, loginResponse, {
          qaConfig: config,
          board,
          readOnly: true,
        });

        expect(result.status).toBe('FAIL');
        expect(result.checksRun).toBe(2);
        expect(board.checks).toHaveLength(2);
        expect(
          board.checks.some(
            (c) =>
              c.sourceText.includes('Content-Security-Policy') &&
              c.status === 'FAIL',
          ),
        ).toBe(true);
        expect(
          board.checks.some(
            (c) =>
              c.sourceText.includes('cookie "session"') && c.status === 'FAIL',
          ),
        ).toBe(true);
      } finally {
        await session.close();
      }
    },
    TIMEOUT_MS,
  );

  it(
    'runs the secret-reflection check too when secrets are passed in',
    async () => {
      const config = configFor(port);
      const board = createRunBoard();
      const session = await openScopedSession(config);

      try {
        await session.runAction({
          kind: 'navigate',
          url: `http://127.0.0.1:${port}/login`,
        });

        const result = await runPassiveSecurityWorker(
          session,
          undefined,
          { qaConfig: config, board, readOnly: true },
          [{ name: 'LOGIN_BUTTON_TEXT', value: 'Log in' }],
        );

        expect(result.checksRun).toBe(1); // no cookies set yet; just the reflection check
        expect(
          board.checks.some((c) =>
            c.sourceText.includes('secret/PII reflection'),
          ),
        ).toBe(true);
      } finally {
        await session.close();
      }
    },
    TIMEOUT_MS,
  );

  it(
    'makes no request of its own — session.endpoints is unchanged by calling it',
    async () => {
      const config = configFor(port);
      const board = createRunBoard();
      const session = await openScopedSession(config);

      try {
        await session.runAction({
          kind: 'navigate',
          url: `http://127.0.0.1:${port}/login`,
        });
        const endpointsBefore = session.endpoints.length;

        await runPassiveSecurityWorker(session, undefined, {
          qaConfig: config,
          board,
          readOnly: true,
        });

        expect(session.endpoints.length).toBe(endpointsBefore);
      } finally {
        await session.close();
      }
    },
    TIMEOUT_MS,
  );
});
