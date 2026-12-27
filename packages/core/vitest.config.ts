import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/qa/*.fixture.ts'],
      thresholds: {
        'src/policy/**': {
          lines: 100,
          branches: 100,
          functions: 100,
        },
        'src/parser/**': {
          lines: 100,
          branches: 100,
          functions: 100,
        },
        'src/qa/**': {
          lines: 100,
          branches: 100,
          functions: 100,
        },
      },
    },
  },
});
