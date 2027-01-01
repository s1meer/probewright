// Manual script (pnpm run demo:ai) — runs a REAL model against
// @probewright/demo-app on 127.0.0.1. Not part of the automated test
// suite (excluded from coverage in vitest.config.ts) and never run in CI
// — CI uses the fake provider only. Requires PROBEWRIGHT_MODEL_API_KEY in
// the environment (never falls back to ANTHROPIC_API_KEY or any other
// name — see anthropicAdapter.ts); the script exits with a clear error
// if it's unset rather than letting the SDK throw. Defaults to a Haiku
// model (cheap, fast — this is a smoke-test run, not a capability
// benchmark); override with PROBEWRIGHT_MODEL. Hard-capped at
// maxStepsPerRun 15 and maxModelCallsPerRun 20 so a confused model can't
// run up an unbounded bill — driveQaTest stops with a clear error the
// instant either cap is hit. The demo password is generated fresh for
// this one run and only ever kept in this process's env — it is never
// printed, and driveQaTest never sends it to the model.
import * as process from 'node:process';
import * as crypto from 'node:crypto';
import { createServer } from '@probewright/demo-app';
import { parseQaConfig, parseQaFile } from '@probewright/core';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openScopedSession } from '../browser.js';
import { driveQaTest } from '../driveTest.js';
import { createModelAdapter } from '../model/createModelAdapter.js';

const DEFAULT_MODEL_ID = 'claude-haiku-4-5-20251001';
const MODEL_ID = process.env.PROBEWRIGHT_MODEL ?? DEFAULT_MODEL_ID;

function listen(server: import('node:http').Server): Promise<number> {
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

function close(server: import('node:http').Server): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    server.close((err) => (err ? reject(err) : resolvePromise()));
  });
}

async function main(): Promise<void> {
  const apiKey = process.env.PROBEWRIGHT_MODEL_API_KEY;
  if (!apiKey) {
    process.stderr.write(
      'PROBEWRIGHT_MODEL_API_KEY is not set. Export it and re-run:\n' +
        '  export PROBEWRIGHT_MODEL_API_KEY=sk-ant-...\n' +
        '  pnpm run demo:ai\n',
    );
    process.exit(1);
  }

  const demoPassword = crypto.randomUUID();
  process.env.DEMO_LOGIN_PASSWORD = demoPassword;
  process.env.LOGIN_PASSWORD = demoPassword;

  const server = createServer();
  const port = await listen(server);

  const examplesDir = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../examples',
  );
  const qaFile = parseQaFile(
    readFileSync(resolve(examplesDir, 'login.qa.md'), 'utf8'),
    { knownRuleNames: new Set(['credentials-not-logged']) },
  );
  const test = qaFile.tests[0];
  if (!test) {
    throw new Error('examples/login.qa.md has no tests');
  }

  const config = parseQaConfig({
    baseUrl: `http://127.0.0.1:${port}`,
    scope: { allowedHosts: ['127.0.0.1'], authorizedBy: 's1meer' },
    budgets: {
      maxStepsPerRun: 15,
      maxActionsPerBatch: 8,
      maxModelCallsPerRun: 20,
    },
    models: {
      planner: { provider: 'anthropic', model: MODEL_ID },
      writer: { provider: 'anthropic', model: MODEL_ID },
      judge: { provider: 'anthropic', model: MODEL_ID },
    },
  });

  const model = createModelAdapter(config.models.planner);
  const session = await openScopedSession(config);

  process.stdout.write(
    `Driving "${test.title}" (${test.steps.length} steps) against http://127.0.0.1:${port} with ${MODEL_ID}...\n`,
  );

  try {
    const result = await driveQaTest({
      test,
      frontMatter: qaFile.frontMatter,
      config,
      session,
      model,
    });

    const finalUrl = session.page.url();
    const banner = await session.page
      .locator('#welcome-banner')
      .textContent()
      .catch(() => null);

    process.stdout.write('\n--- demo:ai trace summary ---\n');
    process.stdout.write(`model:         ${MODEL_ID}\n`);
    process.stdout.write(`steps run:     ${result.stepsRun}\n`);
    process.stdout.write(`model calls:   ${result.modelCalls}\n`);
    process.stdout.write(`input tokens:  ${result.inputTokens}\n`);
    process.stdout.write(`output tokens: ${result.outputTokens}\n`);
    process.stdout.write(`final URL:     ${finalUrl}\n`);
    process.stdout.write(`banner:        ${banner ?? '(none)'}\n`);
    process.stdout.write(
      `result:        ${finalUrl.includes('/dashboard') ? 'PASS' : 'FAIL (did not reach /dashboard)'}\n`,
    );
    process.stdout.write('-----------------------------\n');
  } finally {
    await session.close();
    await close(server);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`demo:ai failed: ${message}\n`);
  process.exit(1);
});
