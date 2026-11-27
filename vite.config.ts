import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: 'ui',
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true, target: 'safari15' },
  test: {
    include: ['test/**/*.test.ts'],
  },
});
