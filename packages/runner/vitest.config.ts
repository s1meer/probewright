import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@probewright/core': fileURLToPath(
        new URL('../core/src/index.ts', import.meta.url),
      ),
      '@probewright/demo-app': fileURLToPath(
        new URL('../demo-app/src/server.ts', import.meta.url),
      ),
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // src/scripts/** is a manual CLI entry point (pnpm run demo:ai),
      // never exercised by the automated suite — excluded from coverage
      // the same way test files are, not counted as an uncovered gap.
      exclude: ['src/**/*.test.ts', 'src/scripts/**'],
      thresholds: {
        lines: 95,
        branches: 95,
        functions: 95,
        statements: 95,
      },
    },
  },
});
