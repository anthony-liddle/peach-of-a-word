import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import css from '@/index.css?raw';
import {
  createListDictionary,
  createListWordSource,
} from '@/data/listSource.ts';
import type { GameData } from '@/data/gameData.ts';
import { NullAudioEngine } from '@/audio/AudioEngine.ts';
import { GameStorage, type KeyValueStore } from '@/persistence/storage.ts';
import { appearanceStore } from './useAppearance.ts';
import { Game } from './Game.tsx';

/**
 * Seeing what you missed, measured in a real browser with the game's own
 * stylesheet and fonts, at 390 by 664, the SE's 375 by 548, 540 by 800, 820
 * by 1180 and 1280 by 800, in cute light, cute dark and letterpress, at
 * Default and Largest (decided 10 December 2026):
 *
 * - **The button is small and out of the way, and still easy to hit.** Its
 *   pill is drawn under the key, centred on the word list, and at Default
 *   shorter than a tap target. The button around it is at least 44 by 44.
 *   Its words and outline are the soft ink, which clears 4.5 to 1 and 3 to 1
 *   against both ends of the page.
 * - **The reveal comes into view,** above the key, with the focus on its
 *   heading and its first missing word on screen.
 * - **The ended board's letters are letters, not tiles:** no fill, no edge,
 *   no shadow. They're text, so they keep text's rules: never smaller than
 *   the body text, and bigger at Largest as the page's text is. And smaller
 *   than the tiles' letters, at every width.
 */
const BASKET = ['serenade', 'sea', 'near', 'dean', 'sane', 'read', 'dare'];

function fakeData(): GameData {
  return {
    dictionary: createListDictionary([...BASKET, 'ease']),
    commonPool: createListWordSource(BASKET),
    beyond70Pool: createListWordSource([]),
    beyond95Pool: createListWordSource([]),
    dailyCalendar: {
      epoch: { year: 2026, month: 1, day: 1 },
      words: ['serenade'],
    },
    sourceEntry: () => undefined,
  };
}

function emptySave(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

const FACES = ['Nunito', 'Fredoka', 'Spectral', 'Fraunces'].flatMap((family) =>
  [400, 600].map((weight) => `${weight} 16px ${family}`),
);

beforeAll(async () => {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/fonts/fonts.css';
  const loaded = new Promise((r) => (link.onload = r));
  document.head.append(link);
  await loaded;
  await Promise.all(FACES.map((face) => document.fonts.load(face)));
});

let root: Root | null = null;
let host: HTMLElement | null = null;

function unmount() {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
  document.getElementById('game-css')?.remove();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.textSize;
  appearanceStore.set('system');
  localStorage.removeItem('e8-appearance');
  window.scrollTo(0, 0);
}
afterEach(unmount);

const LOOKS = [
  { look: 'cute light', theme: 'cute', dark: false },
  { look: 'cute dark', theme: 'cute', dark: true },
  { look: 'letterpress', theme: 'letterpress', dark: false },
] as const;
type Look = (typeof LOOKS)[number];

function mount({ theme, dark }: Look, size: 'largest' | null) {
  const style = document.createElement('style');
  style.id = 'game-css';
  style.textContent = css;
  document.head.append(style);
  document.documentElement.dataset.theme = theme;
  appearanceStore.set(dark ? 'dark' : 'light');
  if (size) document.documentElement.dataset.textSize = size;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  flushSync(() =>
    root!.render(
      createElement(Game, {
        rush: false,
        data: fakeData(),
        audio: new NullAudioEngine(),
        storage: new GameStorage(emptySave()),
      }),
    ),
  );
}

async function until<T>(read: () => T | null | undefined | false): Promise<T> {
  for (let i = 0; i < 300; i++) {
    const found = read();
    if (found) return found;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('timed out');
}

/** Two frames, then every animation that ends, ended. */
async function settled(): Promise<void> {
  await document.fonts.ready;
  await new Promise((r) =>
    requestAnimationFrame(() => requestAnimationFrame(r)),
  );
  await Promise.all(
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations !== Infinity)
      .map((a) => a.finished.catch(() => {})),
  );
}

/**
 * Each key, then a wait for the well to show it, as a player's keys come a
 * render apart: sent in one go, Enter would submit before the letters land.
 */
async function type(word: string) {
  const press = (key: string) =>
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  for (const [i, key] of [...word].entries()) {
    press(key);
    const typed = word.slice(0, i + 1);
    await until(() =>
      document
        .querySelector('.board .stick')
        ?.textContent?.toLowerCase()
        .includes(typed),
    );
  }
  press('Enter');
}

const WORDS = /^(Shake the tree|Show the rest)$/;
const endButton = () =>
  [...document.querySelectorAll<HTMLButtonElement>('.found button')].find((b) =>
    WORDS.test(b.textContent?.trim() ?? ''),
  );

/** The part of the button that's drawn: the box inside it with an edge. */
function drawnPill(button: HTMLElement): HTMLElement {
  const edged = [button, ...button.querySelectorAll<HTMLElement>('*')].filter(
    (e) => parseFloat(getComputedStyle(e).borderTopWidth) > 0,
  );
  expect(edged, 'one outlined pill in the button').toHaveLength(1);
  return edged[0]!;
}

/** sRGB relative luminance from a computed colour, `rgb(r, g, b)`. */
function luminance(colour: string): number {
  const [r, g, b] = colour
    .match(/[\d.]+/g)!
    .slice(0, 3)
    .map((n) => {
      const c = Number(n) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
/** A colour token, as the browser computes it. */
function token(name: string): string {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}
/** The page's two ends: its top, and its foot or deepest paper. */
function pageEnds(): string[] {
  const root = getComputedStyle(document.documentElement);
  const foot = root.getPropertyValue('--page-foot').trim()
    ? '--page-foot'
    : '--paper-deep';
  return [token('--paper'), token(foot)];
}

// The phones, then each of the tiles' wider bands at its narrowest, where
// the width makes the tiles' letters smallest: 540, the single column's
// floor, and 820, the iPad Air upright and the two columns' first width.
// Then 1280.
const CASES = [
  [390, 664],
  [375, 548],
  [540, 800],
  [820, 1180],
  [1280, 800],
] as const;

describe('seeing what you missed, on screen', () => {
  for (const [w, h] of CASES)
    for (const look of LOOKS)
      for (const size of [null, 'largest'] as const)
        test(`${w} wide, ${look.look}, ${size ?? 'default'}`, async () => {
          await page.viewport(w, h);
          mount(look, size);
          await until(
            () => document.querySelector('.board .case .sort')?.textContent,
          );
          await type('sea');
          const button = await until(endButton);
          await settled();

          // The button: a 44 by 44 target at least, its pill inside it,
          // under the key, centred on the list.
          const target = button.getBoundingClientRect();
          expect(target.height, 'tap height').toBeGreaterThanOrEqual(44);
          expect(target.width, 'tap width').toBeGreaterThanOrEqual(44);
          const pill = drawnPill(button);
          const drawn = pill.getBoundingClientRect();
          expect(drawn.top).toBeGreaterThanOrEqual(target.top - 0.5);
          expect(drawn.bottom).toBeLessThanOrEqual(target.bottom + 0.5);
          if (size === null)
            expect(drawn.height, 'pill drawn smaller').toBeLessThan(44);
          const key = document.querySelector('.found .legend')!;
          expect(drawn.top).toBeGreaterThanOrEqual(
            key.getBoundingClientRect().bottom,
          );
          const list = document
            .querySelector('.found')!
            .getBoundingClientRect();
          expect(
            Math.abs(
              drawn.left + drawn.width / 2 - (list.left + list.width / 2),
            ),
            'centred on the list',
          ).toBeLessThan(1);

          // Its words and outline keep their contrast against the page.
          const ink = getComputedStyle(pill);
          for (const paper of pageEnds()) {
            expect(contrast(ink.color, paper), 'words').toBeGreaterThanOrEqual(
              4.5,
            );
            expect(
              contrast(ink.borderTopColor, paper),
              'outline',
            ).toBeGreaterThanOrEqual(3);
          }

          // End the board, from the bottom of the page where the button is.
          button.scrollIntoView({ block: 'center' });
          button.click();
          const go = await until(() =>
            [
              ...document.querySelectorAll<HTMLButtonElement>(
                '[role="alertdialog"] button',
              ),
            ].find((b) => WORDS.test(b.textContent?.trim() ?? '')),
          );
          go.click();
          const heading = await until(() =>
            document.querySelector<HTMLElement>('.found section h3:focus'),
          );
          await settled();

          // The reveal: in view, above the key, the focus on its heading.
          expect(heading.textContent).toMatch(
            /^Left (on the tree|in the case)$/,
          );
          const top = heading.getBoundingClientRect();
          expect(top.top, 'heading on screen').toBeGreaterThanOrEqual(0);
          expect(top.bottom, 'heading on screen').toBeLessThanOrEqual(
            innerHeight,
          );
          const section = heading.closest('section')!;
          const first = section.querySelector('button')!;
          expect(
            first.getBoundingClientRect().bottom,
            'first missing word on screen',
          ).toBeLessThanOrEqual(innerHeight);
          expect(section.getBoundingClientRect().bottom).toBeLessThanOrEqual(
            document.querySelector('.found .legend')!.getBoundingClientRect()
              .top,
          );

          // The ended board's letters: letters, not tiles.
          const letters = document.querySelector<HTMLElement>(
            '.board [role="group"][aria-label="The letters"]',
          )!;
          expect(letters.querySelectorAll('button')).toHaveLength(0);
          const each = [...letters.children] as HTMLElement[];
          expect(each).toHaveLength(8);
          for (const letter of each) {
            const s = getComputedStyle(letter);
            expect(s.backgroundColor, 'no fill').toBe('rgba(0, 0, 0, 0)');
            expect(s.backgroundImage, 'no fill').toBe('none');
            expect(parseFloat(s.borderTopWidth), 'no edge').toBe(0);
            expect(parseFloat(s.borderBottomWidth), 'no edge').toBe(0);
            expect(s.boxShadow, 'no shadow').toBe('none');
          }
        });
});

/**
 * The ended board's letters are text, so they keep text's rules (decided 10
 * December 2026): never smaller than the body text, and bigger at Largest by
 * as much as the page's text is. They stay smaller than the tiles' letters.
 * The same board is ended at Default and at Largest, and the two compared.
 */
describe('the ended letters, as text', () => {
  async function ended(look: Look, size: 'largest' | null) {
    mount(look, size);
    const tile = await until(() =>
      document.querySelector<HTMLElement>('.board .case .sort'),
    );
    await until(() => tile.textContent);
    const tileSize = parseFloat(getComputedStyle(tile).fontSize);
    await type('sea');
    (await until(endButton)).click();
    (
      await until(() =>
        [
          ...document.querySelectorAll<HTMLButtonElement>(
            '[role="alertdialog"] button',
          ),
        ].find((b) => WORDS.test(b.textContent?.trim() ?? '')),
      )
    ).click();
    const letter = await until(() =>
      document.querySelector<HTMLElement>(
        '.board [role="group"][aria-label="The letters"] > *',
      ),
    );
    await settled();
    const sizes = {
      letter: parseFloat(getComputedStyle(letter).fontSize),
      body: parseFloat(getComputedStyle(document.body).fontSize),
      tile: tileSize,
    };
    unmount();
    return sizes;
  }

  for (const [w, h] of CASES)
    for (const look of LOOKS)
      test(`${w} wide, ${look.look}`, async () => {
        await page.viewport(w, h);
        const usual = await ended(look, null);
        const largest = await ended(look, 'largest');
        for (const [name, s] of [
          ['Default', usual],
          ['Largest', largest],
        ] as const) {
          expect(
            s.letter,
            `${name}: the body text or bigger`,
          ).toBeGreaterThanOrEqual(s.body);
          expect(s.letter, `${name}: under the tiles`).toBeLessThan(s.tile);
        }
        expect(
          largest.letter / usual.letter,
          'grown at Largest by as much as the body text',
        ).toBeCloseTo(largest.body / usual.body, 2);
      });
});

/**
 * The question with a player's own clicks and keys. jsdom has no `inert`, so
 * only a browser shows whether the focus can reach Cancel, stay in the
 * question, and come back to the button under a board that was inert while
 * it asked.
 */
describe('the question, with real clicks and keys', () => {
  const ask = () => document.querySelector<HTMLElement>('[role="alertdialog"]');

  async function open(): Promise<HTMLElement> {
    await page.viewport(390, 664);
    mount(LOOKS[0], null);
    await until(
      () => document.querySelector('.board .case .sort')?.textContent,
    );
    await type('sea');
    const button = await until(endButton);
    await settled();
    await userEvent.click(button);
    return until(ask);
  }

  test('Cancel has the focus, and nothing around it is inert', async () => {
    await open();
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(document.activeElement?.closest('[inert]')).toBeNull();
  });

  test('Tab and Shift+Tab go between its two buttons and never leave it', async () => {
    const dialog = await open();
    const seen: string[] = [];
    for (const key of ['{Tab}', '{Tab}', '{Tab}']) {
      await userEvent.keyboard(key);
      expect(dialog.contains(document.activeElement), `after ${key}`).toBe(
        true,
      );
      seen.push(document.activeElement?.textContent ?? '');
    }
    for (const key of ['{Shift>}{Tab}{/Shift}', '{Shift>}{Tab}{/Shift}']) {
      await userEvent.keyboard(key);
      expect(dialog.contains(document.activeElement), 'after Shift+Tab').toBe(
        true,
      );
      seen.push(document.activeElement?.textContent ?? '');
    }
    expect(seen.map((t) => (t === 'Cancel' ? 'Cancel' : 'end'))).toEqual([
      'end',
      'Cancel',
      'end',
      'Cancel',
      'end',
    ]);
  });

  test('Cancel gives the focus back to the button', async () => {
    await open();
    const cancel = [...ask()!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Cancel',
    )!;
    await userEvent.click(cancel);
    await until(() => ask() === null);
    await settled();
    expect(document.activeElement).toBe(endButton());
  });

  test('Escape gives the focus back to the button', async () => {
    await open();
    await userEvent.keyboard('{Escape}');
    await until(() => ask() === null);
    await settled();
    expect(document.activeElement).toBe(endButton());
  });
});
