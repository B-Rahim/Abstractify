import { configDefaults, defineConfig } from 'vitest/config';

// Workspace packages export their TypeScript sources under the `source`
// condition, so tests run against src without building first.
const conditions = ['source', 'module', 'node', 'default'];

// The tests that draw in a real browser. A build machine draws without a graphics
// card on a few cores, so they run after the other tests and one file at a time:
// side by side they starve each other and run past their time limit.
const browserTests = ['packages/cli/test/expand-page.test.ts', 'packages/cli/test/export-pictures.test.ts'];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions, externalConditions: ['source'] } },
  test: {
    testTimeout: 30000,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['packages/*/test/**/*.test.ts', 'spikes/*/test/**/*.test.ts'],
          exclude: [...configDefaults.exclude, ...browserTests],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: { name: 'browser', include: browserTests, fileParallelism: false, sequence: { groupOrder: 1 } },
      },
    ],
  },
});
