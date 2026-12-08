import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts'],
  format: ['esm'],
  target: 'node24',
  platform: 'node',
  outDir: 'dist',
  tsconfig: 'tsconfig.json',
  clean: true,
  sourcemap: true,
  minify: false,
  dts: false,
});
