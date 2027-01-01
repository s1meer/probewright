// A consolidated, defense-in-depth sweep: run both the scripted pipeline
// (runBatch + launchBrowser) and the model-driven pipeline (driveQaTest +
// the fake adapter) with a unique, freshly-generated secret, then grep
// every artifact either path can produce — raw trace.json text, captured
// stdout/stderr, and every request sent to a spy-wrapped model — for that
// exact value. This is deliberately a raw text search across whole files/
// strings, not a structural equality check: the many other tests in this
// package assert specific shapes match; this one exists to catch a leak
// that a shape-specific assertion might miss because nobody thought to
// check that particular field.
import * as crypto from 'node:crypto';
import * as http from 'node:http';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as process from 'node:process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseQaConfig,
  parseQaFile,
  type Action,
  type QaConfig,
} from '@probewright/core';
import { createServer } from '@probewright/demo-app';
import { launchBrowser, openScopedSession } from './browser.js';
import { driveQaTest } from './driveTest.js';
import { createModelAdapter } from './model/createModelAdapter.js';
import type { ModelAdapter, ModelRequest } from './model/types.js';
import { runBatch } from './run.js';

const TIMEOUT_MS = 30_000;
const testPassword = crypto.randomUUID();
const userEmail = 'alice@example.com';

const examplesDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../examples',
);

function readLoginQaFile(): string {
  return readFileSync(resolve(examplesDir, 'login.qa.md'), 'utf8');
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolvePort, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('unexpected server address'));
        return;
      }
      resolvePort(address.port);
    });
  });
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    server.close((err) => (err ? reject(err) : resolvePromise()));
  });
}

// Wraps the demo server with one extra route that echoes a value back as
// visible page text — simulating a page that (accidentally or otherwise)
// displays a secret, to exercise the value-equals-mismatch leak path
// (Week 4 review finding H1) and the element-text-collection leak path
// (finding M3) rather than just the fill/placeholder path the other tests
// in this file already cover. The <p> is for extract (no tag restriction);
// the <button> is for driveQaTest's own element collection, which only
// looks at input/button/a/select/textarea elements with an id.
function createEchoServer(echoValue: string): http.Server {
  const demoServer = createServer();
  const demoHandler = demoServer.listeners(
    'request',
  )[0] as http.RequestListener;
  return http.createServer((req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (pathname === '/echo') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>Echo</title></head><body><p id="echo">${echoValue}</p><button id="echo-button">${echoValue}</button></body></html>`,
      );
      return;
    }
    demoHandler(req, res);
  });
}

function spyStdio(): {
  captured: string[];
  restore: () => void;
} {
  const captured: string[] = [];
  const capture = ((chunk: string | Uint8Array): boolean => {
    captured.push(
      typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'),
    );
    return true;
  }) as typeof process.stdout.write;
  const stdoutSpy = vi
    .spyOn(process.stdout, 'write')
    .mockImplementation(capture);
  const stderrSpy = vi
    .spyOn(process.stderr, 'write')
    .mockImplementation(capture);
  return {
    captured,
    restore: () => {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
    },
  };
}

describe('secret redaction sweep', () => {
  let server: http.Server;
  let port: number;
  let config: QaConfig;

  beforeEach(async () => {
    vi.stubEnv('DEMO_LOGIN_PASSWORD', testPassword);
    vi.stubEnv('LOGIN_PASSWORD', testPassword);
    server = createServer();
    port = await listen(server);
    config = parseQaConfig({
      baseUrl: `http://127.0.0.1:${port}`,
      scope: { allowedHosts: ['127.0.0.1'], authorizedBy: 'tester' },
      budgets: { maxStepsPerRun: 40, maxActionsPerBatch: 8 },
      models: {
        planner: { provider: 'fake', model: 'fake' },
        writer: { provider: 'fake', model: 'fake' },
        judge: { provider: 'fake', model: 'fake' },
      },
    });
  }, TIMEOUT_MS);

  afterEach(async () => {
    await close(server);
    vi.unstubAllEnvs();
  }, TIMEOUT_MS);

  it(
    'never leaks the secret through the scripted (runBatch) pipeline: trace.json or stdio',
    async () => {
      const traceDir = await mkdtemp(join(tmpdir(), 'probewright-redact-'));
      const stdio = spyStdio();
      try {
        const result = await runBatch({
          actions: [
            { kind: 'navigate', url: `http://127.0.0.1:${port}/login` },
            { kind: 'fill', ref: '#email', value: userEmail },
            {
              kind: 'fill',
              ref: '#password',
              value: testPassword,
              secret: true,
            },
            { kind: 'click', ref: '#login-button', why: 'Log in' },
          ],
          config,
          traceDir,
          launchBrowser,
        });
        expect(result.status).toBe('accepted');

        const traceText = await readFile(result.tracePath, 'utf8');
        expect(traceText).not.toContain(testPassword);
        expect(stdio.captured.join('')).not.toContain(testPassword);
      } finally {
        stdio.restore();
        await rm(traceDir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it(
    'never leaks the secret through a refused scripted batch: trace.json, the result, or stdio',
    async () => {
      const traceDir = await mkdtemp(
        join(tmpdir(), 'probewright-redact-refused-'),
      );
      const stdio = spyStdio();
      try {
        const result = await runBatch({
          actions: [
            {
              kind: 'fill',
              ref: '#password',
              value: testPassword,
              secret: true,
            },
            { kind: 'navigate', url: 'https://evil.example/' },
          ],
          config,
          traceDir,
          launchBrowser,
        });
        expect(result.status).toBe('refused');
        expect(JSON.stringify(result)).not.toContain(testPassword);

        const traceText = await readFile(result.tracePath, 'utf8');
        expect(traceText).not.toContain(testPassword);
        expect(stdio.captured.join('')).not.toContain(testPassword);
      } finally {
        stdio.restore();
        await rm(traceDir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it(
    'never leaks the secret through the model-driven (driveQaTest) pipeline: any model request or stdio',
    async () => {
      const seenRequests: string[] = [];
      const fakeModel = createModelAdapter({ provider: 'fake', model: 'fake' });
      const spyModel: ModelAdapter = {
        async generate(request: ModelRequest) {
          seenRequests.push(JSON.stringify(request));
          return fakeModel.generate(request);
        },
      };

      const qaFile = parseQaFile(readLoginQaFile(), {
        knownRuleNames: new Set(['credentials-not-logged']),
      });
      const test = qaFile.tests[0]!;

      const stdio = spyStdio();
      const session = await openScopedSession(config);
      try {
        const result = await driveQaTest({
          test,
          frontMatter: qaFile.frontMatter,
          config,
          session,
          model: spyModel,
        });
        expect(result.stepsRun).toBe(4);
      } finally {
        await session.close();
        stdio.restore();
      }

      for (const seen of seenRequests) {
        expect(seen).not.toContain(testPassword);
      }
      expect(stdio.captured.join('')).not.toContain(testPassword);
    },
    TIMEOUT_MS,
  );

  it(
    'never leaks a second, differently-named env secret either',
    async () => {
      // Proves the redaction isn't special-cased to "the password" by
      // name — any declared secret, regardless of what it's called,
      // must never reach the model or any trace/stdio output.
      const otherSecret = crypto.randomUUID();
      vi.stubEnv('OTHER_TOKEN', otherSecret);

      const seenRequests: string[] = [];
      const fakeModel = createModelAdapter({ provider: 'fake', model: 'fake' });
      const spyModel: ModelAdapter = {
        async generate(request: ModelRequest) {
          seenRequests.push(JSON.stringify(request));
          return fakeModel.generate(request);
        },
      };

      const test = {
        title: 'Other secret',
        body: '',
        steps: [
          {
            text: '1. Fill the password field with the login password',
            line: 1,
            expects: [],
            rules: [],
          },
        ],
      };

      const stdio = spyStdio();
      const session = await openScopedSession(config);
      try {
        await session.runAction({
          kind: 'navigate',
          url: `http://127.0.0.1:${port}/login`,
        });
        await driveQaTest({
          test,
          frontMatter: { secrets: ['OTHER_TOKEN'] },
          config,
          session,
          model: spyModel,
        });
      } finally {
        await session.close();
        stdio.restore();
      }

      for (const seen of seenRequests) {
        expect(seen).not.toContain(otherSecret);
      }
      expect(stdio.captured.join('')).not.toContain(otherSecret);
    },
    TIMEOUT_MS,
  );

  it(
    'never leaks a secret through a failed value-equals assert on extracted page text: the thrown error, trace.json, or stdio',
    async () => {
      const echoServer = createEchoServer(testPassword);
      const echoPort = await listen(echoServer);
      const echoConfig = parseQaConfig({
        ...config,
        baseUrl: `http://127.0.0.1:${echoPort}`,
      });
      const traceDir = await mkdtemp(
        join(tmpdir(), 'probewright-redact-assert-'),
      );
      const stdio = spyStdio();
      try {
        const actions: Action[] = [
          { kind: 'navigate', url: `http://127.0.0.1:${echoPort}/echo` },
          { kind: 'extract', ref: '#echo', as: 'leaked' },
          {
            kind: 'assert',
            check: {
              kind: 'value-equals',
              variable: 'leaked',
              expected: 'something-else',
            },
          },
        ];

        let caught: unknown;
        try {
          await runBatch({
            actions,
            config: echoConfig,
            traceDir,
            launchBrowser,
          });
        } catch (error) {
          caught = error;
        }

        expect(caught).toBeInstanceOf(Error);
        const message = (caught as Error).message;
        expect(message).toContain('<redacted>');
        expect(message).not.toContain(testPassword);

        const traceText = await readFile(join(traceDir, 'trace.json'), 'utf8');
        expect(traceText).not.toContain(testPassword);
        expect(stdio.captured.join('')).not.toContain(testPassword);
      } finally {
        stdio.restore();
        await rm(traceDir, { recursive: true, force: true });
        await close(echoServer);
      }
    },
    TIMEOUT_MS,
  );

  it(
    'never leaks a secret displayed as the text of an element: redacted in every model request',
    async () => {
      const echoServer = createEchoServer(testPassword);
      const echoPort = await listen(echoServer);
      const echoConfig = parseQaConfig({
        ...config,
        baseUrl: `http://127.0.0.1:${echoPort}`,
      });

      const seenRequests: string[] = [];
      const spyModel: ModelAdapter = {
        async generate(request: ModelRequest) {
          seenRequests.push(JSON.stringify(request));
          return {
            text: JSON.stringify({
              kind: 'done',
              verdict: 'pass',
              reason: 'looked at the page',
            }),
            usage: { inputTokens: 1, outputTokens: 1 },
          };
        },
      };

      const test = {
        title: 'Echo page',
        body: '',
        steps: [
          { text: '1. Look at the page', line: 1, expects: [], rules: [] },
        ],
      };

      const session = await openScopedSession(echoConfig);
      try {
        await session.runAction({
          kind: 'navigate',
          url: `http://127.0.0.1:${echoPort}/echo`,
        });
        await driveQaTest({
          test,
          frontMatter: { secrets: ['LOGIN_PASSWORD'] },
          config: echoConfig,
          session,
          model: spyModel,
        });
      } finally {
        await session.close();
        await close(echoServer);
      }

      expect(seenRequests.length).toBeGreaterThan(0);
      for (const seen of seenRequests) {
        expect(seen).not.toContain(testPassword);
        expect(seen).toContain('<redacted>');
      }
    },
    TIMEOUT_MS,
  );
});
