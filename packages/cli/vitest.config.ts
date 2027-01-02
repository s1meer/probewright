import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@probewright/core': fileURLToPath(
        new URL('../core/src/index.ts', import.meta.url),
      ),
      '@probewright/runner': fileURLToPath(
        new URL('../runner/src/index.ts', import.meta.url),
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
      // src/bin/probewright.ts is the shebang entry point — thin glue
      // over real process.argv/stdio/exit, never exercised by the
      // automated suite (same treatment as packages/runner's
      // src/scripts/**), not counted as an uncovered gap.
      exclude: ['src/**/*.test.ts', 'src/bin/**'],
      thresholds: {
        lines: 95,
        branches: 95,
        functions: 95,
        statements: 95,
      },
    },
  },
});
