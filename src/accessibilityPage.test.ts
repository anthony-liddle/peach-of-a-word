import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

/**
 * The accessibility page, at peachofaword.com/accessibility: the address
 * App Store Connect's App Accessibility section links to (Antoine, 13
 * December 2026, once all seven labels were published).
 *
 * It's a standalone document under public/, like the privacy and support
 * pages, so nothing keeps it honest but these tests. Its claims come from
 * `reports/2026-11-25 Accessibility Labels.md` in the vault, and the ones a
 * test can tie to this repo are tied here: the website's keys, its text sizes
 * and its clock are read from the game's own source.
 *
 * The page is read inside each test, never at collection, so with no page
 * every test fails on its own name.
 */
const PAGE = 'public/accessibility.html';

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), 'utf8');

const html = () => read(PAGE);
const parse = () => new DOMParser().parseFromString(html(), 'text/html');

/** An element's words, with its line breaks and runs of spaces as one. */
const words = (node: Element | null | undefined) =>
  (node?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** Apple's seven, as App Store Connect lists them, in its order. */
const SEVEN = [
  'VoiceOver',
  'Voice Control',
  'Larger Text',
  'Dark Interface',
  'Differentiate Without Color Alone',
  'Sufficient Contrast',
  'Reduced Motion',
];

describe('the accessibility page', () => {
  test('is served at /accessibility', () => {
    const config = JSON.parse(read('vercel.json')) as {
      rewrites: { source: string; destination: string }[];
    };
    expect(config.rewrites).toContainEqual({
      source: '/accessibility',
      destination: '/accessibility.html',
    });
    expect(existsSync(resolve(process.cwd(), PAGE))).toBe(true);
  });

  test('has one h1, and its headings in order, none skipped', () => {
    const doc = parse();
    const h1s = doc.querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(words(h1s[0])).toBe('Accessibility');

    const headings = [...doc.querySelectorAll('h1, h2, h3, h4, h5, h6')];
    expect(headings[0]?.tagName).toBe('H1');
    let level = 1;
    for (const heading of headings) {
      const next = Number(heading.tagName[1]);
      expect(next, `"${words(heading)}" skips a level`).toBeLessThanOrEqual(
        level + 1,
      );
      level = next;
    }
  });

  test('takes the iPhone app, what is harder, the website and how to reach him, in that order', () => {
    const sections = [...parse().querySelectorAll('main > section')].map(
      (section) => ({
        id: section.id,
        heading: section.firstElementChild?.tagName,
      }),
    );
    expect(sections).toEqual([
      { id: 'iphone', heading: 'H2' },
      { id: 'harder', heading: 'H2' },
      { id: 'website', heading: 'H2' },
      { id: 'contact', heading: 'H2' },
    ]);
  });

  test('names the seven labels the App Store lists for iPhone, in its order, and no others', () => {
    const labels = [...parse().querySelectorAll('#iphone h3')].map(words);
    expect(labels).toEqual(SEVEN);
  });

  test('says how to turn each label on, or that there is nothing to turn on', () => {
    for (const label of parse().querySelectorAll('#iphone h3')) {
      let text = '';
      for (
        let node = label.nextElementSibling;
        node && node.tagName !== 'H3';
        node = node.nextElementSibling
      )
        text += ` ${words(node)}`;
      expect(text, words(label)).toMatch(/Settings|nothing to turn on/i);
    }
  });

  /**
   * What the report backs, and nothing past it. Captions and Audio
   * Descriptions are named only as not applying: the app has no video and no
   * speech. Nothing was checked with Switch Control or Full Keyboard Access,
   * the app takes no keys from a keyboard, and the labels are iPhone only.
   */
  test('claims nothing the checks did not cover', () => {
    const doc = parse();
    const page = words(doc.body);
    const harder = words(doc.querySelector('#harder'));
    const iphone = words(doc.querySelector('#iphone'));

    for (const label of ['Captions', 'Audio Descriptions']) {
      expect(page.split(label)).toHaveLength(2);
      expect(harder).toContain(label);
    }
    expect(harder).toMatch(/no video/);

    for (const unchecked of [
      /Switch Control/i,
      /Full Keyboard Access/i,
      /\biPad\b/,
      /Apple Watch/i,
      /Vision Pro/i,
    ])
      expect(page).not.toMatch(unchecked);
    expect(iphone).not.toMatch(/keyboard/i);
  });

  /**
   * The website was checked with TalkBack, in the Android emulator, and from
   * the browsers' accessibility trees. No VoiceOver result on the website is
   * recorded, so its section names no screen reader it wasn't checked with.
   */
  test('the website section names no screen reader the website was not checked with', () => {
    const website = words(parse().querySelector('#website'));
    expect(website).toMatch(/screen reader/i);
    expect(website).not.toMatch(/VoiceOver|NVDA|JAWS|Narrator|Orca/);
  });

  test("the website's keys are the ones the game answers", () => {
    const website = words(parse().querySelector('#website'));
    const keys = read('src/ui/useGlobalKeys.ts');
    for (const [name, key] of [
      ['Enter', "'Enter'"],
      ['Backspace', "'Backspace'"],
      ['Escape', "'Escape'"],
      ['Space', "' '"],
    ] as const) {
      expect(website, name).toContain(name);
      expect(keys, name).toContain(`e.key === ${key}`);
    }
    expect(website).toContain('Tab');
  });

  test("the website's text sizes are the ones its Settings offers", () => {
    const website = words(parse().querySelector('#website'));
    const settings = read('src/ui/components/SettingsMenu.tsx');
    expect(settings).toContain('<legend>Text size</legend>');
    for (const size of ['Regular', 'Large', 'Largest']) {
      expect(settings).toContain(`'${size}']`);
      expect(website).toContain(size);
    }
  });

  test("Peach rush's clock is the one the game runs, with Longer clock's", () => {
    const harder = words(parse().querySelector('#harder'));
    const settings = read('src/ui/components/SettingsMenu.tsx');
    expect(settings).toContain(
      'Runs against the clock last 3:00 instead of 1:30.',
    );
    expect(harder).toContain('1:30');
    expect(harder).toContain('3:00');
    expect(harder).toContain('Longer clock');
  });

  test('uses no em dash', () => {
    expect(html()).not.toContain('—');
    expect(html()).not.toMatch(/&mdash;|&#8212;|&#x2014;/i);
  });

  // Bea reads this page, and anything Bea can see calls him Anthony
  // (Antoine, 24 November).
  test('sends problems to Anthony, never Antoine', () => {
    const contact = parse().querySelector('#contact');
    expect(words(contact)).toContain('Anthony');
    expect(
      contact?.querySelector('a[href="mailto:anthony@anthonyliddle.dev"]'),
    ).not.toBeNull();
    expect(html()).not.toMatch(/Antoine/);
  });

  test('says when it last changed', () => {
    expect(words(parse().querySelector('.updated'))).toMatch(
      /^Last updated \d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d$/,
    );
  });

  test('leads back to the game', () => {
    expect(parse().querySelector('footer a[href="/"]')).not.toBeNull();
  });

  /**
   * It reads the player's theme, appearance and text size, as the game does,
   * and nothing else: no storage written, nothing fetched, nothing sent, and
   * nothing loaded from another site.
   */
  test('sends nothing and stores nothing', () => {
    const page = html();
    for (const call of [
      /setItem/,
      /removeItem/,
      /localStorage\.clear/,
      /sessionStorage/,
      /indexedDB/,
      /document\.cookie/,
      /fetch\(/,
      /XMLHttpRequest/,
      /sendBeacon/,
      /WebSocket/,
      /EventSource/,
    ])
      expect(page).not.toMatch(call);
    const doc = parse();
    expect(doc.querySelector('form, iframe, img, object, embed')).toBeNull();
    expect(doc.querySelector('script[src]')).toBeNull();
    for (const node of doc.querySelectorAll('[src], [href]')) {
      const address =
        node.getAttribute('src') ?? node.getAttribute('href') ?? '';
      expect(address, address).toMatch(/^(\/(?!\/)|mailto:)/);
    }
  });
});

/**
 * The site's text size, as the game has it: Regular, Large or Largest in
 * Settings, kept under `e8-text-size`. The privacy page doesn't follow it yet;
 * this page does, by index.html's own pre-paint rule, run, not reread.
 */
describe('the accessibility page, at each text size', () => {
  const root = document.documentElement;

  /** Runs a document's classic head scripts here, against `root`. */
  const run = (doc: string) => {
    const head = new DOMParser().parseFromString(doc, 'text/html').head;
    for (const script of head.querySelectorAll('script:not([type])'))
      new Function(script.textContent ?? '')();
  };

  const sizeIn = (doc: string, saved: string | undefined, blocked: boolean) => {
    localStorage.clear();
    if (saved) localStorage.setItem('e8-text-size', saved);
    const getItem = Storage.prototype.getItem;
    if (blocked)
      Storage.prototype.getItem = () => {
        throw new Error('storage blocked');
      };
    delete root.dataset.textSize;
    try {
      run(doc);
    } finally {
      Storage.prototype.getItem = getItem;
    }
    return root.dataset.textSize;
  };

  afterEach(() => {
    localStorage.clear();
    delete root.dataset.textSize;
    delete root.dataset.theme;
    delete root.dataset.appearance;
    root.style.colorScheme = '';
  });

  test('sets the text size before the first paint, as index.html does', () => {
    const index = read('index.html');
    let larger = 0;
    for (const saved of [undefined, 'regular', 'large', 'largest', 'huge'])
      for (const blocked of [false, true]) {
        const game = sizeIn(index, saved, blocked);
        const page = sizeIn(html(), saved, blocked);
        expect(page, JSON.stringify({ saved, blocked })).toBe(game);
        if (page) larger++;
      }
    // Not two scripts that agree by doing nothing: Large and Largest set it.
    expect(larger).toBe(2);
  });

  test("its sizes are the game's percentages, never pixels", () => {
    const step = (css: string, size: string) =>
      new RegExp(
        `:root\\[data-text-size='${size}'\\]\\s*\\{\\s*font-size:\\s*([^;]+);`,
      ).exec(css)?.[1];
    const game = read('src/index.css');
    for (const size of ['large', 'largest']) {
      expect(step(html(), size), size).toBe(step(game, size));
      expect(step(html(), size), size).toMatch(/%$/);
    }
  });
});
