import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Vite resolves tsconfig `paths` (@/*, @test/*) natively — no plugin needed.
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    include: ['src/**/*.test.ts'],
    environment: 'node',
    clearMocks: true,
    coverage: {
      exclude: [
        'src/**/*.test.ts',
        'src/**/*.fixtures.ts',
        'src/main.ts',
        'src/capture/cli.ts',
        'tests/**/*.ts',
      ],
      include: ['src/**/*.ts'],
      provider: 'v8',
      reporter: ['text', 'html'],
      thresholds: {
        lines: 90,
        statements: 90,
        functions: 90,
        branches: 90,
        'src/protocol/crypto.ts': { lines: 100, functions: 100, branches: 100, statements: 100 },
      },
    },
  },
});
