import * as http from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer } from '@probewright/demo-app';
import {
  errorMessage,
  liveRunRefusalReason,
  runCommand,
  type RunIO,
} from './run.js';

const TIMEOUT_MS = 30_000;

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

function collectingIO(): RunIO & { lines: string[]; errLines: string[] } {
  const lines: string[] = [];
  const errLines: string[] = [];
  return {
    lines,
    errLines,
    stdout: (line) => lines.push(line),
    stderr: (line) => errLines.push(line),
  };
}

function writeConfig(dir: string, baseUrl: string): void {
  writeFileSync(
    join(dir, 'probewright.config'),
    [
      `baseUrl: ${baseUrl}`,
      'scope:',
      '  allowedHosts: ["127.0.0.1"]',
      '  authorizedBy: tester',
      'budgets:',
      '  maxStepsPerRun: 40',
      '  maxActionsPerBatch: 8',
      '  maxCostUsd: 10',
      'models:',
      '  planner:',
      '    provider: fake',
      '    model: fake',
      '    costPerInputTokenUsd: 0.000001',
      '    costPerOutputTokenUsd: 0.000002',
      '  writer:',
      '    provider: fake',
      '    model: fake',
      '  judge:',
      '    provider: fake',
      '    model: fake',
      '',
    ].join('\n'),
  );
}

describe('errorMessage', () => {
  it("returns an Error's own message", () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
  });

  it('stringifies a thrown non-Error value', () => {
    expect(errorMessage('just a string')).toBe('just a string');
    expect(errorMessage(42)).toBe('42');
  });
});

describe('liveRunRefusalReason', () => {
  it('allows localhost, 127.0.0.1, and ::1 with a real model and no --live', () => {
    expect(
      liveRunRefusalReason('http://localhost:3000', 'gemini', false),
    ).toBeUndefined();
    expect(
      liveRunRefusalReason('http://127.0.0.1:3000', 'gemini', false),
    ).toBeUndefined();
    expect(
      liveRunRefusalReason('http://[::1]:3000', 'gemini', false),
    ).toBeUndefined();
  });

  it('allows the fake model against a non-local host even without --live', () => {
    expect(
      liveRunRefusalReason('https://example.com', 'fake', false),
    ).toBeUndefined();
  });

  it('refuses a real model against a non-local host without --live, naming the host and telling the caller to re-run with --live', () => {
    const reason = liveRunRefusalReason('https://example.com', 'gemini', false);
    expect(reason).toBeDefined();
    expect(reason).toContain('example.com');
    expect(reason).toContain('--live');
  });

  it('allows a real model against a non-local host once --live is true', () => {
    expect(
      liveRunRefusalReason('https://example.com', 'gemini', true),
    ).toBeUndefined();
  });
});

describe('runCommand', () => {
  let server: http.Server;
  let port: number;
  let dir: string;

  beforeEach(async () => {
    server = createServer();
    port = await listen(server);
    dir = mkdtempSync(join(tmpdir(), 'probewright-run-'));
  }, TIMEOUT_MS);

  afterEach(async () => {
    await close(server);
    rmSync(dir, { recursive: true, force: true });
  }, TIMEOUT_MS);

  it(
    'prints PASS and exits 0 for a test whose Expect holds',
    async () => {
      writeConfig(dir, `http://127.0.0.1:${port}`);
      writeFileSync(
        join(dir, 'nav.qa.md'),
        [
          '---',
          'baseUrl: https://app.example.com',
          'authorizedBy: s1meer',
          '---',
          '## Nav anchors page loads',
          '',
          '1. Navigate to /nav-anchors',
          'Expect: the page title is "Nav anchors"',
          '',
        ].join('\n'),
      );

      const io = collectingIO();
      const code = await runCommand(dir, {}, io);

      expect(code).toBe(0);
      expect(io.lines.join('')).toContain('PASS');
      expect(io.lines.join('')).toContain('Total cost: $');
    },
    TIMEOUT_MS,
  );

  it(
    'prints FAIL and exits 1 for a test whose Expect does not hold',
    async () => {
      writeConfig(dir, `http://127.0.0.1:${port}`);
      writeFileSync(
        join(dir, 'nav.qa.md'),
        [
          '---',
          'baseUrl: https://app.example.com',
          'authorizedBy: s1meer',
          '---',
          '## Wrong title expectation',
          '',
          '1. Navigate to /nav-anchors',
          'Expect: the page title is "Wrong Title"',
          '',
        ].join('\n'),
      );

      const io = collectingIO();
      const code = await runCommand(dir, {}, io);

      expect(code).toBe(1);
      expect(io.lines.join('')).toContain('FAIL');
    },
    TIMEOUT_MS,
  );

  it(
    'reports nonzero cost for a run that throws — getPartialUsage recovers the model call(s) that happened before the violation, never printing $0 (item 2)',
    async () => {
      writeConfig(dir, `http://127.0.0.1:${port}`);
      writeFileSync(
        join(dir, 'violation.qa.md'),
        [
          '---',
          'baseUrl: https://app.example.com',
          'authorizedBy: s1meer',
          '---',
          '## Off-scope redirect is refused',
          '',
          '1. Navigate to /redirect-off-scope',
          '',
        ].join('\n'),
      );

      const io = collectingIO();
      const code = await runCommand(dir, {}, io);

      expect(code).toBe(1);
      const output = io.lines.join('');
      expect(output).toContain('FAIL (violation:');
      const costMatch = /cost \$(\d+\.\d+)\)/.exec(output);
      expect(costMatch).not.toBeNull();
      expect(Number(costMatch![1])).toBeGreaterThan(0);
    },
    TIMEOUT_MS,
  );

  it(
    'reports UNVERIFIED with a fix-it message for a missing secret, not FAIL — and does not fail the exit code for it (item 6)',
    async () => {
      delete process.env.LOGIN_PASSWORD;
      writeConfig(dir, `http://127.0.0.1:${port}`);
      writeFileSync(
        join(dir, 'missing-secret.qa.md'),
        [
          '---',
          'baseUrl: https://app.example.com',
          'authorizedBy: s1meer',
          'secrets: [LOGIN_PASSWORD]',
          '---',
          '## Login with a secret that was never set',
          '',
          '1. Navigate to /login',
          '2. Fill the password field with the login password',
          '',
        ].join('\n'),
      );

      const io = collectingIO();
      const code = await runCommand(dir, {}, io);

      expect(code).toBe(0);
      const output = io.lines.join('');
      expect(output).toContain('UNVERIFIED (set LOGIN_PASSWORD to run this)');
      expect(output).not.toContain('FAIL');
    },
    TIMEOUT_MS,
  );

  it('fails clearly when probewright.config is missing', async () => {
    const io = collectingIO();
    const code = await runCommand(dir, {}, io);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('probewright.config');
  });

  it('fails clearly when probewright.config is not valid YAML', async () => {
    writeFileSync(join(dir, 'probewright.config'), 'not: [valid, for: yaml');
    const io = collectingIO();
    const code = await runCommand(dir, {}, io);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('Cannot read');
  });

  it('fails clearly when probewright.config is valid YAML but fails schema validation', async () => {
    writeFileSync(join(dir, 'probewright.config'), 'baseUrl: not-a-url\n');
    const io = collectingIO();
    const code = await runCommand(dir, {}, io);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('Invalid');
  });

  it('fails clearly when no *.qa.md files exist in the directory', async () => {
    writeConfig(dir, `http://127.0.0.1:${port}`);
    const io = collectingIO();
    const code = await runCommand(dir, {}, io);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('No *.qa.md files found');
  });

  it('rejects a malformed --model value', async () => {
    writeConfig(dir, `http://127.0.0.1:${port}`);
    writeFileSync(
      join(dir, 'nav.qa.md'),
      [
        '---',
        'baseUrl: https://app.example.com',
        'authorizedBy: s1meer',
        '---',
        '## t',
        '',
        '1. Navigate to /nav-anchors',
        '',
      ].join('\n'),
    );
    const io = collectingIO();
    const code = await runCommand(
      dir,
      { model: 'not-a-provider-slash-model' },
      io,
    );
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('--model must be "provider/model"');
  });

  it(
    'writes results.json to --out when given',
    async () => {
      writeConfig(dir, `http://127.0.0.1:${port}`);
      writeFileSync(
        join(dir, 'nav.qa.md'),
        [
          '---',
          'baseUrl: https://app.example.com',
          'authorizedBy: s1meer',
          '---',
          '## Nav anchors page loads',
          '',
          '1. Navigate to /nav-anchors',
          'Expect: the page title is "Nav anchors"',
          '',
        ].join('\n'),
      );
      const outDir = mkdtempSync(join(tmpdir(), 'probewright-out-'));
      try {
        const io = collectingIO();
        await runCommand(dir, { out: outDir }, io);
        const written = JSON.parse(
          readFileSync(join(outDir, 'results.json'), 'utf8'),
        );
        expect(written.summaries).toHaveLength(1);
        expect(written.summaries[0].status).toBe('PASS');
      } finally {
        rmSync(outDir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );

  it('surfaces a parse error for an invalid .qa.md file without aborting the whole run', async () => {
    writeConfig(dir, `http://127.0.0.1:${port}`);
    writeFileSync(
      join(dir, 'broken.qa.md'),
      [
        '---',
        'baseUrl: https://app.example.com',
        '---',
        '',
        'No heading here.',
        '',
      ].join('\n'),
    );
    writeFileSync(
      join(dir, 'ok.qa.md'),
      [
        '---',
        'baseUrl: https://app.example.com',
        'authorizedBy: s1meer',
        '---',
        '## Nav anchors page loads',
        '',
        '1. Navigate to /nav-anchors',
        'Expect: the page title is "Nav anchors"',
        '',
      ].join('\n'),
    );

    const io = collectingIO();
    const code = await runCommand(dir, {}, io);

    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('broken.qa.md');
    expect(io.lines.join('')).toContain('PASS');
  });

  it('fails clearly when the directory itself does not exist', async () => {
    const io = collectingIO();
    const code = await runCommand(join(dir, 'does-not-exist'), {}, io);
    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('probewright.config');
  });

  it('applies a valid --model override to all three roles', async () => {
    writeConfig(dir, `http://127.0.0.1:${port}`);
    writeFileSync(
      join(dir, 'nav.qa.md'),
      [
        '---',
        'baseUrl: https://app.example.com',
        'authorizedBy: s1meer',
        '---',
        '## Nav anchors page loads',
        '',
        '1. Navigate to /nav-anchors',
        'Expect: the page title is "Nav anchors"',
        '',
      ].join('\n'),
    );

    const io = collectingIO();
    const code = await runCommand(dir, { model: 'fake/other-fake-model' }, io);

    expect(code).toBe(0);
    expect(io.lines.join('')).toContain('Using model: fake/other-fake-model');
  });

  it('fails clearly when --model names an unknown provider', async () => {
    writeConfig(dir, `http://127.0.0.1:${port}`);
    writeFileSync(
      join(dir, 'nav.qa.md'),
      [
        '---',
        'baseUrl: https://app.example.com',
        'authorizedBy: s1meer',
        '---',
        '## t',
        '',
        '1. Navigate to /nav-anchors',
        '',
      ].join('\n'),
    );

    const io = collectingIO();
    const code = await runCommand(
      dir,
      { model: 'not-a-real-provider/some-model' },
      io,
    );

    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('unknown model provider');
  });

  it(
    'prints a scope-guard warning (a same-URL redirect, neutralized rather than followed forever)',
    async () => {
      const redirectServer = http.createServer((_req, res) => {
        res.writeHead(307, { Location: '/self-redirect' });
        res.end();
      });
      const redirectPort = await listen(redirectServer);
      try {
        writeConfig(dir, `http://127.0.0.1:${redirectPort}`);
        writeFileSync(
          join(dir, 'redirect.qa.md'),
          [
            '---',
            'baseUrl: https://app.example.com',
            'authorizedBy: s1meer',
            '---',
            '## Same-URL redirect is neutralized, not followed forever',
            '',
            '1. Navigate to /self-redirect',
            '',
          ].join('\n'),
        );

        const io = collectingIO();
        const code = await runCommand(dir, {}, io);

        expect(code).toBe(0);
        expect(io.lines.join('')).toContain('warning:');
      } finally {
        await close(redirectServer);
      }
    },
    TIMEOUT_MS,
  );

  it('refuses at the runCommand level for a non-local host with a real model and no --live, before touching the model at all', async () => {
    writeFileSync(
      join(dir, 'probewright.config'),
      [
        'baseUrl: https://example.com',
        'scope:',
        '  allowedHosts: ["example.com"]',
        '  authorizedBy: tester',
        'models:',
        '  planner:',
        '    provider: gemini',
        '    model: gemini-3.5-flash-lite',
        '  writer:',
        '    provider: gemini',
        '    model: gemini-3.5-flash-lite',
        '  judge:',
        '    provider: gemini',
        '    model: gemini-3.5-flash-lite',
        '',
      ].join('\n'),
    );
    writeFileSync(
      join(dir, 'nav.qa.md'),
      [
        '---',
        'baseUrl: https://example.com',
        'authorizedBy: s1meer',
        '---',
        '## t',
        '',
        '1. Navigate to /',
        '',
      ].join('\n'),
    );

    const io = collectingIO();
    const code = await runCommand(dir, {}, io);

    expect(code).toBe(1);
    expect(io.errLines.join('')).toContain('example.com');
    expect(io.errLines.join('')).toContain('--live');
    // Never got as far as constructing the model or driving a step —
    // no "Using model:" line, no PASS/FAIL line, nothing.
    expect(io.lines.join('')).toBe('');
  });

  it('a present, key-shaped env var does not by itself authorize a live run — still refused without --live', async () => {
    process.env.PROBEWRIGHT_TEST_FAKE_LIVE_KEY = 'looks-like-a-real-key';
    try {
      writeFileSync(
        join(dir, 'probewright.config'),
        [
          'baseUrl: https://example.com',
          'scope:',
          '  allowedHosts: ["example.com"]',
          '  authorizedBy: tester',
          'models:',
          '  planner:',
          '    provider: gemini',
          '    model: gemini-3.5-flash-lite',
          '  writer:',
          '    provider: gemini',
          '    model: gemini-3.5-flash-lite',
          '  judge:',
          '    provider: gemini',
          '    model: gemini-3.5-flash-lite',
          '',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'nav.qa.md'),
        [
          '---',
          'baseUrl: https://example.com',
          'authorizedBy: s1meer',
          '---',
          '## t',
          '',
          '1. Navigate to /',
          '',
        ].join('\n'),
      );

      const io = collectingIO();
      const code = await runCommand(dir, {}, io);

      expect(code).toBe(1);
      expect(io.errLines.join('')).toContain('--live');
    } finally {
      delete process.env.PROBEWRIGHT_TEST_FAKE_LIVE_KEY;
    }
  });

  it(
    'with --live passed and the fake model, the run still proceeds normally (the flag never breaks the safe path)',
    async () => {
      writeConfig(dir, `http://127.0.0.1:${port}`);
      writeFileSync(
        join(dir, 'nav.qa.md'),
        [
          '---',
          'baseUrl: https://app.example.com',
          'authorizedBy: s1meer',
          '---',
          '## Nav anchors page loads',
          '',
          '1. Navigate to /nav-anchors',
          'Expect: the page title is "Nav anchors"',
          '',
        ].join('\n'),
      );

      const io = collectingIO();
      const code = await runCommand(dir, { live: true }, io);

      expect(code).toBe(0);
      expect(io.lines.join('')).toContain('PASS');
    },
    TIMEOUT_MS,
  );

  it(
    'drives every *.qa.md file in the directory, in sorted order, and exits non-zero if any one of them FAILs',
    async () => {
      writeConfig(dir, `http://127.0.0.1:${port}`);
      writeFileSync(
        join(dir, 'b-fail.qa.md'),
        [
          '---',
          'baseUrl: https://app.example.com',
          'authorizedBy: s1meer',
          '---',
          '## Wrong title expectation',
          '',
          '1. Navigate to /nav-anchors',
          'Expect: the page title is "Wrong Title"',
          '',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'a-pass.qa.md'),
        [
          '---',
          'baseUrl: https://app.example.com',
          'authorizedBy: s1meer',
          '---',
          '## Nav anchors page loads',
          '',
          '1. Navigate to /nav-anchors',
          'Expect: the page title is "Nav anchors"',
          '',
        ].join('\n'),
      );

      const io = collectingIO();
      const code = await runCommand(dir, {}, io);

      expect(code).toBe(1);
      const output = io.lines.join('');
      expect(output).toContain('a-pass.qa.md');
      expect(output).toContain('b-fail.qa.md');
      // Sorted order: a-pass.qa.md's own PASS line appears before
      // b-fail.qa.md's FAIL line, even though b-fail.qa.md was written
      // to disk first.
      expect(output.indexOf('a-pass.qa.md')).toBeLessThan(
        output.indexOf('b-fail.qa.md'),
      );
      expect(output).toContain('PASS');
      expect(output).toContain('FAIL');
    },
    TIMEOUT_MS,
  );

  it(
    'writes every driven test into results.json, not just the last one',
    async () => {
      writeConfig(dir, `http://127.0.0.1:${port}`);
      writeFileSync(
        join(dir, 'one.qa.md'),
        [
          '---',
          'baseUrl: https://app.example.com',
          'authorizedBy: s1meer',
          '---',
          '## First',
          '',
          '1. Navigate to /nav-anchors',
          'Expect: the page title is "Nav anchors"',
          '',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'two.qa.md'),
        [
          '---',
          'baseUrl: https://app.example.com',
          'authorizedBy: s1meer',
          '---',
          '## Second',
          '',
          '1. Navigate to /nav-anchors',
          'Expect: the page title is "Nav anchors"',
          '',
        ].join('\n'),
      );

      const outDir = mkdtempSync(join(tmpdir(), 'probewright-out-multi-'));
      try {
        const io = collectingIO();
        await runCommand(dir, { out: outDir }, io);
        const written = JSON.parse(
          readFileSync(join(outDir, 'results.json'), 'utf8'),
        );
        expect(written.summaries).toHaveLength(2);
        expect(
          written.summaries.map((s: { title: string }) => s.title),
        ).toEqual(['First', 'Second']);
        expect(
          written.summaries.every(
            (s: { status: string }) => s.status === 'PASS',
          ),
        ).toBe(true);
      } finally {
        rmSync(outDir, { recursive: true, force: true });
      }
    },
    TIMEOUT_MS,
  );
});
