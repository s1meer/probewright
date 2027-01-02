#!/usr/bin/env node
// Regenerates assets/brand/stats.svg from the repo's own state — never
// hand-typed numbers. Run after anything that could change test count,
// coverage, or the provider list: `node scripts/gen-stats.mjs`.
//
// Sources:
// - Test count: every package's "Tests N passed" line from a root
//   `pnpm test:coverage` run, summed (full-suite total across
//   packages/core, packages/demo-app, packages/runner — not one
//   package's count).
// - Coverage: each package's coverage/clover.xml project-level
//   <metrics statements= coveredstatements=.../>, summed across all
//   three packages, then coveredstatements/statements as one repo-wide
//   percentage (a weighted aggregate, not an average of three
//   percentages).
// - Providers: the distinct provider keys in createModelAdapter.ts's
//   switch, excluding 'fake' — i.e. real providers only
//   (anthropic/ollama/openai-compatible/gemini), not the fake test
//   adapter and not internal preset helpers.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function countTestsPassed() {
  const output = execFileSync('pnpm', ['test:coverage'], {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const matches = [
    ...output.matchAll(/Tests\s+(\d+)\s+passed(?:\s*\(\d+\))?/g),
  ];
  if (matches.length === 0) {
    throw new Error(
      'gen-stats: no "Tests N passed" lines found in `pnpm test:coverage` output',
    );
  }
  return matches.reduce((sum, m) => sum + Number(m[1]), 0);
}

function aggregateCoverage() {
  const packages = ['core', 'demo-app', 'runner'];
  let statements = 0;
  let coveredStatements = 0;
  for (const pkg of packages) {
    const cloverPath = join(
      repoRoot,
      'packages',
      pkg,
      'coverage',
      'clover.xml',
    );
    const xml = readFileSync(cloverPath, 'utf8');
    const projectMetrics = xml.match(/<project[^>]*>\s*<metrics ([^/]*)\/>/);
    if (!projectMetrics) {
      throw new Error(`gen-stats: no project-level <metrics> in ${cloverPath}`);
    }
    const attrs = Object.fromEntries(
      [...projectMetrics[1].matchAll(/(\w+)="(\d+)"/g)].map((m) => [
        m[1],
        Number(m[2]),
      ]),
    );
    statements += attrs.statements;
    coveredStatements += attrs.coveredstatements;
  }
  return (coveredStatements / statements) * 100;
}

function countRealProviders() {
  const adapterPath = join(
    repoRoot,
    'packages',
    'runner',
    'src',
    'model',
    'createModelAdapter.ts',
  );
  const source = readFileSync(adapterPath, 'utf8');
  const cases = [...source.matchAll(/case\s+'([^']+)':/g)].map((m) => m[1]);
  const realProviders = cases.filter((name) => name !== 'fake');
  return new Set(realProviders).size;
}

function renderTile(x, value, label) {
  return `
  <g transform="translate(${x}, 0)">
    <rect x="0" y="0" width="380" height="180" rx="12" fill="#11263B"/>
    <text x="190" y="92" text-anchor="middle" font-size="56" font-weight="700" fill="#FFFFFF" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif">${value}</text>
    <text x="190" y="136" text-anchor="middle" font-size="22" fill="#9FB3C8" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif">${label}</text>
    <rect x="165" y="152" width="50" height="4" rx="2" fill="#22C55E"/>
  </g>`;
}

function renderStatsSvg({ tests, coveragePct, providers }) {
  const coverageLabel = `${coveragePct.toFixed(1)}%`;
  const tiles = [
    renderTile(0, tests, 'tests passing'),
    renderTile(450, coverageLabel, 'coverage'),
    renderTile(900, providers, 'model providers'),
  ].join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="180" viewBox="0 0 1280 180" role="img" aria-labelledby="pw-stats-title">
  <title id="pw-stats-title">Probewright stats: ${tests} tests passing, ${coverageLabel} coverage, ${providers} model providers</title>
  <rect x="0" y="0" width="1280" height="180" fill="#0B1B2B"/>
${tiles}
</svg>
`;
}

function main() {
  const tests = countTestsPassed();
  const coveragePct = aggregateCoverage();
  const providers = countRealProviders();

  const svg = renderStatsSvg({ tests, coveragePct, providers });
  const outPath = join(repoRoot, 'assets', 'brand', 'stats.svg');
  writeFileSync(outPath, svg);

  console.log(
    `gen-stats: tests=${tests} coverage=${coveragePct.toFixed(1)}% providers=${providers}`,
  );
  console.log(`gen-stats: wrote ${outPath}`);
}

main();
