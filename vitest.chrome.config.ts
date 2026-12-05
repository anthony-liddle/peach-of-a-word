import { defineConfig } from 'vitest/config';

/**
 * Tests against the installed Google Chrome, not a fake: they launch a real
 * headless browser, so they are slow, need macOS with Chrome in /Applications,
 * and run only on request. Kept out of the default suite and CI.
 *
 *   pnpm test:chrome
 */
export default defineConfig({
  test: {
    include: ['scripts/**/*.chrome.test.ts'],
    environment: 'node',
  },
});
