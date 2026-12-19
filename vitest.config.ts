import { defineConfig } from 'vitest/config';

// Workspace packages export their TypeScript sources under the `source`
// condition, so tests run against src without building first.
const conditions = ['source', 'module', 'node', 'default'];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: ['source'] } },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'spikes/*/test/**/*.test.ts'],
    testTimeout: 30000,
  },
});
