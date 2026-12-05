import { configDefaults, defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  // Injected by the versioned-data plugin in a real build. Empty here, matching
  // dev, so tests assert against the unversioned paths.
  define: { __DATA_VERSION__: '""', __APP_VERSION__: '"test"' },
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
  test: {
    // archive/ holds retired pages kept as a record. Nothing there is built or
    // served, and nothing there should be collected as a test.
    // Real-browser tests run through vitest.browser.config.ts instead, and
    // real-Chrome ones through vitest.chrome.config.ts (pnpm test:chrome).
    exclude: [
      ...configDefaults.exclude,
      'archive/**',
      'src/**/*.browser.test.ts',
      'scripts/**/*.chrome.test.ts',
    ],
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    css: false,
  },
});
