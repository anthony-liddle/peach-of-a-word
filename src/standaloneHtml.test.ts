import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { DEFAULT_THEME } from './ui/useTheme.ts';
import { faviconHref } from './ui/favicon.ts';
import { FLAGS_KEY } from './flags/flags.ts';
import { FLAGGING_SHOWN } from './flags/shown.ts';

/**
 * The standalone documents under public/, copied verbatim by Vite rather than
 * processed as entries, so nothing keeps them in step with index.html
 * automatically.
 *
 * privacy.html shipped declaring the classic crown as its tab icon while the
 * rest of the site showed the peach, and defaulting to the letterpress palette
 * while the app defaults to cute. Both were the same mistake: the page treated
 * the non-default theme as its baseline.
 *
 * These mirror the index.html battery against the same single source of truth,
 * so the documents cannot drift apart again without a test saying so. The suite
 * runs over every standalone page rather than one, because the second such page
 * was written by copying the first and would have inherited the bug just as
 * easily.
 */
const PAGES = [
  'public/privacy.html',
  'public/support.html',
  'public/accessibility.html',
  'public/404.html',
  'transfer.html',
];

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8');

const exists = (path: string): boolean => {
  try {
    read(path);
    return true;
  } catch {
    return false;
  }
};

describe.each(PAGES)('%s', (path) => {
  const html = read(path);

  test('the pre-paint <html> default agrees with the app default theme', () => {
    // The no-preference visitor never has the inline script touch the
    // attribute, and most visitors are that: the app writes e8-theme only on an
    // explicit toggle, so anyone who has never switched has no stored key.
    expect(html).toMatch(
      new RegExp(`<html[^>]*\\bdata-theme="${DEFAULT_THEME}"`),
    );
  });

  test('the declared favicon default matches the default theme mark', () => {
    // The bug this file exists for: this href was the letterpress crown, so
    // every visitor who had not switched themes saw a crown on this one page.
    const href = faviconHref(DEFAULT_THEME).replace(/\./g, '\\.');
    expect(html).toMatch(new RegExp(`<link[^>]*rel="icon"[^>]*href="${href}"`));
  });

  test('declares the same default icon as index.html', () => {
    const index = read('index.html');
    const declared = (doc: string) =>
      doc.match(/<link[^>]*rel="icon"[^>]*href="([^"]+)"/)?.[1];
    expect(declared(html)).toBe(declared(index));
  });

  test('the pre-paint script points the icon at the resolved theme', () => {
    // Applying the saved theme without also swapping the icon is exactly what
    // left a crown on a cute-styled page for anyone who had toggled to cute.
    expect(html).toContain("getElementById('favicon')");
    expect(html).toContain('/favicon-cute.svg');
    expect(html).toContain('/favicon-classic.svg');
  });

  test('the retired 8-tile favicon is gone from this page too', () => {
    expect(html).not.toContain('/favicon.ico');
    expect(html).not.toContain('/favicon.svg');
  });
});

/**
 * The appearance, on every standalone page (Antoine, 12 November 2026): a
 * player whose computer or phone is dark, or who chose Dark in the game, reads
 * the policy, the support page and the 404 dark too.
 *
 * **By index.html's own rule, run, not reread.** Each page's script and
 * index.html's run against the same storage and the same system, in every
 * combination, and must leave the root alike. The pages' copies of the rule
 * are their own, as their theme scripts are, so this is what keeps them in
 * step with the game's.
 */
describe.each(PAGES)('%s, in each appearance', (path) => {
  const html = read(path);
  const index = read('index.html');
  const root = document.documentElement;
  const original = window.matchMedia;

  /** The system's scheme, and the page's listener on it. */
  let systemDark: boolean | 'throws' = false;
  let onChange: (() => void) | null = null;

  /** Runs a document's classic head scripts here, against `root`. */
  const run = (doc: string) => {
    const head = new DOMParser().parseFromString(doc, 'text/html').head;
    for (const script of head.querySelectorAll('script:not([type])'))
      new Function(script.textContent ?? '')();
  };

  const resolveIn = (
    doc: string,
    saved: { theme?: string | undefined; appearance?: string | undefined },
    blocked = false,
  ) => {
    localStorage.clear();
    if (saved.theme) localStorage.setItem('e8-theme', saved.theme);
    if (saved.appearance)
      localStorage.setItem('e8-appearance', saved.appearance);
    const getItem = Storage.prototype.getItem;
    if (blocked)
      Storage.prototype.getItem = () => {
        throw new Error('storage blocked');
      };
    delete root.dataset.theme;
    delete root.dataset.appearance;
    root.style.colorScheme = '';
    try {
      run(doc);
    } finally {
      Storage.prototype.getItem = getItem;
    }
    return {
      theme: root.dataset.theme,
      appearance: root.dataset.appearance,
      scheme: root.style.colorScheme,
    };
  };

  beforeEach(() => {
    systemDark = false;
    onChange = null;
    window.matchMedia = ((query: string) => {
      if (systemDark === 'throws') throw new Error('no matchMedia');
      return {
        get matches() {
          return query === '(prefers-color-scheme: dark)' && !!systemDark;
        },
        media: query,
        addEventListener: (_: string, fn: () => void) => {
          onChange = fn;
        },
        removeEventListener: () => {},
      };
    }) as unknown as typeof window.matchMedia;
  });

  afterEach(() => {
    window.matchMedia = original;
    localStorage.clear();
    delete root.dataset.theme;
    delete root.dataset.appearance;
    root.style.colorScheme = '';
  });

  test('resolves as index.html does, in every combination', () => {
    const themes = [undefined, 'cute', 'letterpress', 'sepia'];
    const appearances = [undefined, 'system', 'light', 'dark', 'dusk'];
    const systems = [false, true, 'throws'] as const;
    let darks = 0;
    for (const theme of themes)
      for (const appearance of appearances)
        for (const system of systems)
          for (const blocked of [false, true]) {
            systemDark = system;
            const saved = { theme, appearance };
            const game = resolveIn(index, saved, blocked);
            const page = resolveIn(html, saved, blocked);
            const named = JSON.stringify({ ...saved, system, blocked });
            expect(page, named).toEqual(game);
            if (page.appearance === 'dark') darks++;
          }
    // Not two scripts that agree by doing nothing: some combinations are dark.
    expect(darks).toBeGreaterThan(0);
  });

  test('a dark computer, nothing chosen: dark; letterpress: light', () => {
    systemDark = true;
    expect(resolveIn(html, {})).toMatchObject({
      appearance: 'dark',
      scheme: 'dark',
    });
    expect(resolveIn(html, { theme: 'letterpress' })).toMatchObject({
      appearance: 'light',
      scheme: 'light',
    });
  });

  test('on System, a page left open follows the system', () => {
    resolveIn(html, { appearance: 'system' });
    expect(root.dataset.appearance).toBe('light');
    systemDark = true;
    onChange?.();
    expect(root.dataset.appearance).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
    systemDark = false;
    onChange?.();
    expect(root.dataset.appearance).toBe('light');
  });

  test('a chosen Light stays light when the system turns dark', () => {
    resolveIn(html, { appearance: 'light' });
    systemDark = true;
    onChange?.();
    expect(root.dataset.appearance).toBe('light');
  });

  /**
   * Each colour the page's cute block sets is set again for dark, at the
   * game's Cocoa value for the same token, so the pages and the game can't
   * drift apart. The game's pairs are measured in appearanceContrast.test.ts.
   */
  test("its dark colours are the game's Cocoa, token for token", () => {
    const block = (css: string, selector: string) => {
      const at = css.indexOf(`${selector} {`);
      expect(at, `no ${selector} block`).toBeGreaterThan(-1);
      const body = css.slice(at, css.indexOf('}', at));
      return Object.fromEntries(
        [...body.matchAll(/(--[a-z-]+):\s*(#[0-9a-f]{3,8})\b/gi)].map(
          ([, name, value]) => [name, value!.toLowerCase()],
        ),
      );
    };
    const dark = "[data-theme='cute'][data-appearance='dark']";
    const light = block(html, "[data-theme='cute']");
    const cocoa = block(read('src/index.css'), dark);
    const page = block(html, dark);
    expect(Object.keys(page).sort()).toEqual(Object.keys(light).sort());
    for (const [name, value] of Object.entries(page))
      expect(value, name).toBe(cocoa[name]);
  });
});

/**
 * The support page, which is the App Store listing's Support URL.
 *
 * Apple requires that URL to "lead to actual contact information", so the
 * address is the one thing on this page that must never be tidied away.
 */
describe('support.html', () => {
  const html = read('public/support.html');

  test('carries a contact address', () => {
    expect(html).toContain('href="mailto:anthony@anthonyliddle.dev"');
  });

  test('links the privacy page', () => {
    expect(html).toContain('href="/privacy"');
  });

  test('uses no em dash', () => {
    expect(html).not.toContain('—');
  });
});

/**
 * The page Vercel serves, with a 404, for any address the site doesn't have,
 * in place of Vercel's own, which never said Peach of a Word. One line and the
 * way back: / always opens today's daily board, since the game starts in Daily
 * and doesn't keep the mode.
 */
describe('404.html', () => {
  const html = read('public/404.html');

  test('says it in one line, then links back to today’s board', () => {
    expect(html).toContain("<h1>There's nothing at this address.</h1>");
    expect(html).toContain('<a href="/">Back to today\'s board</a>');
  });

  test('is not indexed', () => {
    expect(html).toContain('name="robots" content="noindex"');
  });

  test('uses no em dash', () => {
    expect(html).not.toContain('—');
  });
});

/**
 * The privacy page, which the iOS app opens in a Safari view of its own, at
 * /privacy?from=app.
 *
 * There the way back is the view's Done button. "Back to the game" would open
 * the web game inside the app instead, so the page drops it for that address
 * and keeps it for everyone else.
 *
 * The page's own style and pre-paint script run against each address, so this
 * checks what a visitor there is shown rather than searching the markup.
 */
describe('privacy.html', () => {
  const html = read('public/privacy.html');

  const visit = (address: string) => {
    window.history.replaceState(null, '', address);
    const page = new DOMParser().parseFromString(html, 'text/html');
    document.documentElement.removeAttribute('data-from');
    document.head.innerHTML = page.head.innerHTML;
    document.body.innerHTML = page.body.innerHTML;
    // Scripts set through innerHTML never run, so run the page's own.
    for (const script of page.head.querySelectorAll('script')) {
      new Function(script.textContent ?? '')();
    }
    const back = Array.from(document.querySelectorAll('a')).find(
      (link) => link.textContent === 'Back to the game',
    );
    return back;
  };

  afterEach(() => {
    window.history.replaceState(null, '', '/');
    document.documentElement.removeAttribute('data-from');
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  test('from the web, it leads back to the game', () => {
    const back = visit('/privacy');
    expect(back).toBeDefined();
    expect(back).toHaveAttribute('href', '/');
    expect(back).toBeVisible();
  });

  test('from the app, it offers no way back to the web game', () => {
    const back = visit('/privacy?from=app');
    expect(back).toBeDefined();
    expect(back).not.toBeVisible();
  });

  test('only the app is told apart', () => {
    expect(visit('/privacy?from=elsewhere')).toBeVisible();
    expect(visit('/privacy#from=app')).toBeVisible();
  });

  /**
   * The app reaches the web only when tapped, three ways: the explainer's two
   * links, and Settings' privacy row, which opens this page. The policy named
   * only the first two until 5 November 2026.
   */
  /**
   * The website's paragraph names each key the game keeps in the browser's
   * local storage. The appearance's, `e8-appearance`, went unnamed until 12
   * November 2026, when the setting that writes it was ready to ship. Read from
   * the source, by the keys' own prefixes, so a new key fails here until the
   * policy names it too.
   */
  test('names every key the game keeps in local storage', () => {
    const keys = new Set<string>();
    // While flagging is hidden the game writes nothing under the flag's key
    // (`flagHidden.flow.test.tsx`), so the page doesn't name it (Antoine, 24
    // November). Turned back on, the key must be named again.
    const dir = resolve(process.cwd(), 'src');
    for (const file of readdirSync(dir, { recursive: true }) as string[]) {
      if (!/\.tsx?$/.test(file) || /\.test\.|^testing\//.test(file)) continue;
      const source = readFileSync(resolve(dir, file), 'utf8');
      for (const [, key] of source.matchAll(
        /'(e8-[a-z-]+|eight-letters\/v\d+)'/g,
      ))
        keys.add(key!);
    }
    expect([...keys].sort()).toEqual(
      expect.arrayContaining(['e8-theme', 'eight-letters/v1']),
    );
    if (!FLAGGING_SHOWN) keys.delete(FLAGS_KEY);
    for (const key of keys) expect(html).toContain(`<code>${key}</code>`);
  });

  test("says how a streak moves to the app, in Antoine's two sentences", () => {
    const text = new DOMParser()
      .parseFromString(html, 'text/html')
      .body.textContent!.replace(/\s+/g, ' ');
    // Antoine's two sentences, approved in Game Copy on 16 November 2026.
    expect(text).toContain(
      'You can move your streak to the iOS app from peachofaword.com/transfer. ' +
        'That page reads it from this browser and hands it to the app in a link ' +
        'you tap on your iPhone.',
    );
    // His two sentences are the whole of it.
    expect(text).not.toContain("From a computer, you copy the page's address");
    expect(text).not.toContain('The page counts no visits.');
  });

  test('names every way from the app to the web', () => {
    const text = new DOMParser()
      .parseFromString(html, 'text/html')
      .body.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('"How the words work" has two links');
    // The review row, from 1.5: the App Store's page, outside the app.
    expect(text).toContain(
      '"Love the game? Leave a review", at the foot of the app\'s Settings, ' +
        "opens the game's page in the App Store, outside the app, where you " +
        'can write a review. Apple sees a visit to that page, and the app ' +
        'sends Apple nothing.',
    );
    // The page says only what the app does. How Apple counts the visit is
    // Apple's, so it doesn't claim the visit looks like any other.
    expect(text).not.toContain('the same as if you had gone there yourself');
    expect(text).toContain(
      'The last way out is "Privacy policy", also in the app\'s Settings',
    );
    expect(text).not.toContain('The other way out');
    expect(text).toContain('?from=app');
  });

  test('says when it last changed: the day 1.5 came out with its review row', () => {
    visit('/privacy');
    // 1.5 was released on 13 December 2026 (Antoine), and with it the review
    // row this page now names.
    expect(document.querySelector('.updated')).toHaveTextContent(
      /^Last updated 13 December 2026$/,
    );
  });
});

/**
 * The rewrite that serves the page, checked here because the pairing is the
 * part that breaks silently: removing one of the two leaves either a dead
 * /support or an orphaned file nobody can reach.
 */
describe('vercel.json rewrites', () => {
  const config = JSON.parse(read('vercel.json')) as {
    rewrites: { source: string; destination: string }[];
  };

  const viteConfig = read('vite.config.ts');

  test('/support serves the support page', () => {
    expect(config.rewrites).toContainEqual({
      source: '/support',
      destination: '/support.html',
    });
  });

  test('/transfer serves the transfer page', () => {
    expect(config.rewrites).toContainEqual({
      source: '/transfer',
      destination: '/transfer.html',
    });
  });

  test('/sounds serves the sounds page', () => {
    expect(config.rewrites).toContainEqual({
      source: '/sounds',
      destination: '/sounds.html',
    });
  });

  /**
   * A destination is served one of two ways, and the check has to know both or
   * it fails the moment a page stops being a verbatim copy.
   *
   * A file under public/ is copied as-is. A document at the repo root is a
   * build entry, compiled to the same name in dist. The date night page was
   * both in turn, and this test failed on the move between them, which is what
   * it is for. It has since been retired: its rewrite and its entry are gone
   * together, which is the pairing this file exists to keep honest.
   */
  test('every rewrite destination is served, from public/ or as an entry', () => {
    for (const { destination } of config.rewrites) {
      const inPublic = exists(`public${destination}`);
      const atRoot = exists(destination.replace(/^\//, ''));
      expect(
        inPublic || atRoot,
        `${destination} is neither a file in public/ nor a document at the repo root`,
      ).toBe(true);
    }
  });

  /**
   * A root document that is not named as an entry is never built, so the
   * rewrite would 404 in production while every local check passed. The pairing
   * this file already guards, one level further out.
   */
  test('every root-document destination is a build entry', () => {
    for (const { destination } of config.rewrites) {
      const name = destination.replace(/^\//, '');
      if (exists(`public${destination}`) || !exists(name)) continue;
      expect(viteConfig).toContain(name);
    }
  });
});
