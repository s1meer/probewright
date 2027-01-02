import { readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { parseQaConfig, parseQaFile, type QaConfig } from '@probewright/core';
import {
  createModelAdapter,
  driveQaTest,
  getPartialUsage,
  openScopedSession,
  KNOWN_RULE_NAMES,
  MissingSecretError,
  type DriveTestStatus,
} from '@probewright/runner';

export interface RunOptions {
  model?: string;
  out?: string;
  live?: boolean;
}

export interface RunIO {
  stdout: (line: string) => void;
  stderr: (line: string) => void;
}

export interface RunTestSummary {
  file: string;
  title: string;
  status: DriveTestStatus;
  costUsd: number;
  warnings: string[];
  error?: string;
}

// Exported for its own direct unit test, rather than repeating this
// ternary five times below and relying on five different integration
// scenarios to cover the non-Error branch once each.
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Exported for reuse by interactive.ts's own live-run confirmation
// gate, which decides whether to ask at all before this module's own
// liveRunRefusalReason ever runs — not a second, separately-maintained
// notion of "local".
export function isLocalHost(hostname: string): boolean {
  // URL#hostname renders a literal IPv6 address with its brackets kept
  // (e.g. "[::1]"), unlike the bare form most people type.
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    hostname === '[::1]'
  );
}

// A run against a real host with a real model spends real money and
// touches a real site — refused by default. Only the target host and
// the model provider decide this; a present .env.local or any other
// env var never does (nothing here reads process.env at all). --live
// is the one and only override, and it's an explicit, on-the-record
// choice the same way --i-am-authorized is for active scans.
export function liveRunRefusalReason(
  baseUrl: string,
  plannerProvider: string,
  live: boolean,
): string | undefined {
  if (live || plannerProvider === 'fake') return undefined;
  // config.baseUrl is already schema-validated as a URL by the time this
  // runs (parseQaConfig above) — never invalid here.
  const hostname = new URL(baseUrl).hostname;
  if (isLocalHost(hostname)) return undefined;
  return `Refusing a live run: "${hostname}" is not localhost and the model ("${plannerProvider}") is not "fake". Re-run with --live if this is an authorized live run.`;
}

// Exported for reuse by the REPL's /model command (repl.ts), which
// applies the exact same provider/model override merge as --model
// here, just kept for the rest of the session instead of one run.
export function splitModelOverride(
  modelArg: string,
): { provider: string; model: string } | undefined {
  const slash = modelArg.indexOf('/');
  if (slash <= 0 || slash === modelArg.length - 1) return undefined;
  return {
    provider: modelArg.slice(0, slash),
    model: modelArg.slice(slash + 1),
  };
}

export async function runCommand(
  dirArg: string,
  options: RunOptions,
  io: RunIO,
): Promise<number> {
  const dir = resolve(dirArg);
  const configPath = join(dir, 'probewright.config');

  let configRaw: unknown;
  try {
    configRaw = load(readFileSync(configPath, 'utf8'));
  } catch (error) {
    io.stderr(`Cannot read ${configPath}: ${errorMessage(error)}\n`);
    return 1;
  }

  let config: QaConfig;
  try {
    config = parseQaConfig(configRaw);
  } catch (error) {
    io.stderr(`Invalid ${configPath}: ${errorMessage(error)}\n`);
    return 1;
  }

  if (options.model !== undefined) {
    const override = splitModelOverride(options.model);
    if (!override) {
      io.stderr(`--model must be "provider/model", got "${options.model}"\n`);
      return 1;
    }
    config = {
      ...config,
      models: {
        planner: { ...config.models.planner, ...override },
        writer: { ...config.models.writer, ...override },
        judge: { ...config.models.judge, ...override },
      },
    };
  }

  const refusal = liveRunRefusalReason(
    config.baseUrl,
    config.models.planner.provider,
    options.live === true,
  );
  if (refusal !== undefined) {
    io.stderr(`${refusal}\n`);
    return 1;
  }

  let model;
  try {
    model = createModelAdapter(config.models.planner);
  } catch (error) {
    io.stderr(`${errorMessage(error)}\n`);
    return 1;
  }
  io.stdout(
    `Using model: ${config.models.planner.provider}/${config.models.planner.model}\n`,
  );

  // readdirSync(dir) itself isn't wrapped in try/catch: reading
  // probewright.config from this same dir already succeeded above, so
  // dir existing is already established — any later failure here would
  // be an unreachable-in-practice race, not a real user-facing case to
  // design a test around.
  const qaFileNames = readdirSync(dir)
    .filter((name) => name.endsWith('.qa.md'))
    .sort();

  if (qaFileNames.length === 0) {
    io.stderr(`No *.qa.md files found in ${dir}\n`);
    return 1;
  }

  const summaries: RunTestSummary[] = [];
  let exitCode = 0;

  for (const fileName of qaFileNames) {
    let qaFile;
    try {
      qaFile = parseQaFile(readFileSync(join(dir, fileName), 'utf8'), {
        knownRuleNames: KNOWN_RULE_NAMES,
      });
    } catch (error) {
      io.stderr(`${fileName}: ${errorMessage(error)}\n`);
      exitCode = 1;
      continue;
    }

    for (const test of qaFile.tests) {
      const session = await openScopedSession(config);
      try {
        const result = await driveQaTest({
          test,
          frontMatter: qaFile.frontMatter,
          config,
          session,
          model,
        });
        io.stdout(
          `${fileName}: ${test.title} — ${result.status} (cost $${result.costUsd.toFixed(6)})\n`,
        );
        for (const warning of result.warnings) {
          io.stdout(`  warning: ${warning}\n`);
        }
        summaries.push({
          file: fileName,
          title: test.title,
          status: result.status,
          costUsd: result.costUsd,
          warnings: result.warnings,
        });
        if (result.status === 'FAIL') exitCode = 1;
      } catch (error) {
        // Week 5 CLI, item 2: a thrown run (budget/policy/scope
        // violation) still made >=0 model calls before it threw —
        // getPartialUsage recovers their real cost so this line never
        // prints $0 for a run that actually spent something.
        const costUsd = getPartialUsage(error)?.costUsd ?? 0;
        // REPL item 6: a secret that's simply never been set (e.g. no
        // LOGIN_PASSWORD in the environment) isn't a policy/scope
        // violation or a model mistake — it's a test that can't run yet.
        // Reported as UNVERIFIED with a fix-it message, and doesn't fail
        // the overall exit code, unlike every other thrown error here.
        if (error instanceof MissingSecretError) {
          const message = `set ${error.secretName} to run this`;
          io.stdout(
            `${fileName}: ${test.title} — UNVERIFIED (${message}) (cost $${costUsd.toFixed(6)})\n`,
          );
          summaries.push({
            file: fileName,
            title: test.title,
            status: 'UNVERIFIED',
            costUsd,
            warnings: [],
            error: message,
          });
          continue;
        }
        const message = errorMessage(error);
        io.stdout(
          `${fileName}: ${test.title} — FAIL (violation: ${message}) (cost $${costUsd.toFixed(6)})\n`,
        );
        summaries.push({
          file: fileName,
          title: test.title,
          status: 'FAIL',
          costUsd,
          warnings: [],
          error: message,
        });
        exitCode = 1;
      } finally {
        await session.close();
      }
    }
  }

  const totalCostUsd = summaries.reduce((sum, s) => sum + s.costUsd, 0);
  io.stdout(`\nTotal cost: $${totalCostUsd.toFixed(6)}\n`);

  if (options.out !== undefined) {
    mkdirSync(options.out, { recursive: true });
    writeFileSync(
      join(options.out, 'results.json'),
      JSON.stringify({ summaries, totalCostUsd, exitCode }, null, 2) + '\n',
    );
  }

  return exitCode;
}
