import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

/**
 * Safari's Smart App Banner (asked for 10 December 2026): the game page and the
 * transfer page offer the app above the page, and no other page does. The tag
 * names the app by its App Store ID and nothing else. With no app-argument,
 * the banner opens or installs the app and hands it no address.
 *
 * Every page is read, found by listing rather than by name, so a page added
 * later is held to no banner until someone decides otherwise.
 */
const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8');

const htmlIn = (dir: string) =>
  readdirSync(resolve(process.cwd(), dir)).filter((f) => f.endsWith('.html'));

const PAGES = [
  ...htmlIn('.'),
  ...htmlIn('public').map((f) => `public/${f}`),
].sort();

const WITH_BANNER = ['index.html', 'transfer.html'];

/**
 * The ID in the App Store link the transfer page already carries, so the
 * banner and the link can't name two different apps.
 */
const APP_ID = /apps\.apple\.com\/[^"]*\/id(\d+)/.exec(
  read('transfer.html'),
)?.[1];

const banners = (path: string) =>
  [
    ...new DOMParser()
      .parseFromString(read(path), 'text/html')
      .querySelectorAll('meta[name="apple-itunes-app"]'),
  ].map((meta) => meta.getAttribute('content'));

describe('the Smart App Banner', () => {
  test('the pages are all found, so "every other page" means something', () => {
    expect(PAGES).toEqual(
      expect.arrayContaining([
        ...WITH_BANNER,
        'public/privacy.html',
        'public/accessibility.html',
      ]),
    );
    expect(APP_ID).toMatch(/^\d+$/);
  });

  test.each(WITH_BANNER)('%s offers the app, by its ID alone', (path) => {
    expect(banners(path)).toEqual([`app-id=${APP_ID}`]);
  });

  test.each(PAGES.filter((p) => !WITH_BANNER.includes(p)))(
    '%s offers no banner',
    (path) => {
      expect(banners(path)).toEqual([]);
    },
  );
});
