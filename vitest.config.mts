import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Next.js keeps JSX untouched (tsconfig "jsx": "preserve"); tests must compile it themselves.
  oxc: {
    jsx: { runtime: 'automatic' },
  },
  test: {
    environment: 'node',
    include: ['lib/**/*.test.ts', 'lib/**/*.test.tsx', 'app/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
