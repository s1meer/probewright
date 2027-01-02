import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { load } from 'js-yaml';
import { parseQaConfig, type QaConfig } from '../config.js';
import { hostAllowed } from '../policy/hostAllowed.js';
import { parseQaFile, type QaStep } from './parseQaFile.js';

// Week 5 Round 2: a parse + policy test only — no browser, no model. It
// proves examples/live-sameerray/ is internally consistent and scope-safe
// before any live run against it happens in a later round.

const liveDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../examples/live-sameerray',
);

function readLive(name: string): string {
  return readFileSync(resolve(liveDir, name), 'utf8');
}

const QA_FILES = [
  'home.qa.md',
  'nav-links.qa.md',
  'projects.qa.md',
  'contact.qa.md',
];

// Every "Navigate to <path>" step names a path off the test's own
// baseUrl — this extracts it the same way a real run would resolve it,
// without needing a browser or a model.
const NAVIGATE_PATTERN = /^\d+\.\s+Navigate to (\S+)/;

// Mechanical guard against this round's own constraint ("no clicks on
// external links"): no step or expectation text may name a URL outside
// the allowed host at all, clicked or not.
const URL_PATTERN = /https?:\/\/\S+/g;

function allStepLines(steps: QaStep[]): string[] {
  return steps.flatMap((step) => [
    step.text,
    ...step.expects.map((e) => e.text),
  ]);
}

describe('examples/live-sameerray: parse + policy (no browser, no model)', () => {
  let config: QaConfig;

  beforeAll(() => {
    config = parseQaConfig(load(readLive('probewright.config')));
  });

  it('probewright.config parses and is passive-only, scoped to sameerray.com.np', () => {
    expect(config.scope.allowedHosts).toEqual(['sameerray.com.np']);
    expect(config.scan.mode).toBe('passive');
    expect(config.budgets.maxStepsPerRun).toBeGreaterThan(0);
    expect(config.budgets.maxCostUsd).toBeGreaterThan(0);
    expect(config.models.planner.costPerInputTokenUsd).toBeGreaterThan(0);
    expect(config.models.planner.costPerOutputTokenUsd).toBeGreaterThan(0);
    // No keys in the file — only a provider/model name and prices.
    expect(Object.keys(config.models.planner).sort()).toEqual([
      'costPerInputTokenUsd',
      'costPerOutputTokenUsd',
      'model',
      'provider',
    ]);
  });

  it('subresourceHosts lists exactly the three third-party hosts the real page loads, and none overlaps allowedHosts', () => {
    expect(config.scope.subresourceHosts).toEqual([
      'cdn.tailwindcss.com',
      'db.onlinewebfonts.com',
      'd8j0ntlcm91z4.cloudfront.net',
    ]);
    for (const host of config.scope.subresourceHosts) {
      expect(
        hostAllowed(`https://${host}/`, config.scope.subresourceHosts),
      ).toBe(true);
      expect(hostAllowed(`https://${host}/`, config.scope.allowedHosts)).toBe(
        false,
      );
    }
  });

  it.each(QA_FILES)('%s parses into exactly one in-scope test', (name) => {
    const file = parseQaFile(readLive(name));
    expect(file.tests).toHaveLength(1);

    const frontMatterBaseUrl = file.frontMatter.baseUrl;
    expect(typeof frontMatterBaseUrl).toBe('string');
    expect(
      hostAllowed(frontMatterBaseUrl as string, config.scope.allowedHosts),
    ).toBe(true);
  });

  it.each(QA_FILES)(
    '%s: every Navigate step targets an in-scope URL',
    (name) => {
      const file = parseQaFile(readLive(name));
      const navigateTargets = file.tests
        .flatMap((test) => test.steps)
        .map((step) => NAVIGATE_PATTERN.exec(step.text)?.[1])
        .filter((target): target is string => target !== undefined);

      expect(navigateTargets.length).toBeGreaterThan(0);
      for (const target of navigateTargets) {
        const resolved = new URL(target, config.baseUrl).toString();
        expect(hostAllowed(resolved, config.scope.allowedHosts)).toBe(true);
      }
    },
  );

  it.each(QA_FILES)(
    '%s: no step or expectation names a URL outside the allowed host',
    (name) => {
      const file = parseQaFile(readLive(name));
      const lines = file.tests.flatMap((test) => allStepLines(test.steps));
      const urls = lines.flatMap((line) => line.match(URL_PATTERN) ?? []);

      for (const url of urls) {
        expect(hostAllowed(url, config.scope.allowedHosts)).toBe(true);
      }
    },
  );

  it.each(QA_FILES)(
    '%s: no Navigate step or URL ever targets a subresourceHosts host',
    (name) => {
      const file = parseQaFile(readLive(name));
      const navigateTargets = file.tests
        .flatMap((test) => test.steps)
        .map((step) => NAVIGATE_PATTERN.exec(step.text)?.[1])
        .filter((target): target is string => target !== undefined)
        .map((target) => new URL(target, config.baseUrl).toString());
      const lines = file.tests.flatMap((test) => allStepLines(test.steps));
      const urls = lines.flatMap((line) => line.match(URL_PATTERN) ?? []);

      for (const url of [...navigateTargets, ...urls]) {
        expect(hostAllowed(url, config.scope.subresourceHosts)).toBe(false);
      }
    },
  );

  it('totals 4 tests across the 4 live-sameerray files', () => {
    const totalTests = QA_FILES.reduce(
      (sum, name) => sum + parseQaFile(readLive(name)).tests.length,
      0,
    );
    expect(totalTests).toBe(4);
  });
});
