import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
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
import { dayIndex, STORAGE_EPOCH } from '@/engine/index.ts';
import { browserLock } from '@/rush/lock.ts';
import { appearanceStore } from './useAppearance.ts';
import { Game } from './Game.tsx';

/**
 * Every screen of today, in a real browser with the game's own stylesheet
 * and fonts, at 390 by 664, the SE's 375 by 548 and 1280 by 800, in cute
 * light, cute dark and letterpress, at Default and Largest:
 *
 * - **Nothing covers anything.** No two of the game's visible things, the
 *   well, a tile, a button, the start's line or the run's clock, overlap
 *   unless one holds the other. Peach rush's Start sat over the middle tiles
 *   like a popup.
 * - **No control shows where it does nothing.** No button with a word or an
 *   icon is on screen inside an inert part of the page. Shuffle, Pick word,
 *   Clear and Delete showed on the start and before the run's Start, and did
 *   nothing. A blank tile shows no letter, so it isn't counted: the app's
 *   ready screen has them too.
 *
 * Both were in the pictures of 26 November and weren't caught (Antoine, on
 * #220's preview). The screens: the start, the board after Play, the board
 * after a first find with the button under the key, the board ended with its
 * missing words shown (decided 10 December 2026), and the run ready, going,
 * paused, and going in another tab. A dialog's page is
 * inert behind it by design, so the result and End's question aren't among
 * them.
 *
 * - **No drawing sits over a control.** The page's drawings, the peaches, the
 *   dino and the florettes, take no tap and no screen reader sees them, but
 *   one over a button or a link hides part of what it says. The peach sat
 *   over Daily's end on a phone, and a drawing over the footer's way to the
 *   app (Antoine, after #220).
 *
 * Two limits, on purpose:
 * - A drawing over words that aren't a control isn't counted. The masthead's
 *   drawings sit over its kicker, title and rule by design.
 * - "Does nothing" is read from `[inert]`. A control left reachable but
 *   wired to nothing would pass.
 */
const WORDS = ['serenade', 'sea', 'near', 'dean', 'ease'];

function fakeData(): GameData {
  return {
    dictionary: createListDictionary(WORDS),
    commonPool: createListWordSource(WORDS),
    beyond70Pool: createListWordSource([]),
    beyond95Pool: createListWordSource([]),
    dailyCalendar: {
      epoch: { year: 2026, month: 1, day: 1 },
      words: ['serenade'],
    },
    sourceEntry: () => undefined,
  };
}

/** A browser on its second day, yesterday opened with no find: the start. */
function secondDay(elsewhere = false): KeyValueStore {
  const map = new Map<string, string>();
  const s: KeyValueStore = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
  new GameStorage(s).saveDayProgress(
    dayIndex(new Date(), STORAGE_EPOCH) - 1,
    'serenade',
    [],
  );
  // Another tab has today's run going: saved running, and its lock held.
  if (elsewhere)
    new GameStorage(s).saveRunInFlight({
      dayIndex: dayIndex(new Date(), STORAGE_EPOCH),
      sourceWord: 'serenade',
      words: ['sea'],
      leftMs: 48_000,
      clockMs: 90_000,
      phase: 'running',
      tab: 'other',
    });
  return s;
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
  for (const face of FACES) expect(document.fonts.check(face), face).toBe(true);
});

let root: Root | null = null;
let host: HTMLElement | null = null;
let otherTab: (() => Promise<void>) | null = null;

function unmount() {
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
  document.getElementById('game-css')?.remove();
}

afterEach(async () => {
  unmount();
  await otherTab?.();
  otherTab = null;
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.textSize;
  appearanceStore.set('system');
  localStorage.removeItem('e8-appearance');
});

const LOOKS = [
  { look: 'cute light', theme: 'cute', dark: false },
  { look: 'cute dark', theme: 'cute', dark: true },
  { look: 'letterpress', theme: 'letterpress', dark: false },
] as const;
type Look = (typeof LOOKS)[number];

function mount(
  { theme, dark }: Look,
  size: 'largest' | null,
  elsewhere = false,
) {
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
        rush: true,
        data: fakeData(),
        audio: new NullAudioEngine(),
        storage: new GameStorage(secondDay(elsewhere)),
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

const button = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.trim() === text,
  );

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

const visible = (e: Element) => {
  const r = e.getBoundingClientRect();
  return (
    r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'
  );
};

/** What an element is, for a failure: its first class and its words. */
const named = (e: Element) => {
  const words = (e.getAttribute('aria-label') ?? e.textContent ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 24);
  const cls = typeof e.className === 'string' ? e.className.split(' ')[0] : '';
  return words ? `${cls || e.tagName} "${words}"` : cls || e.tagName;
};

/** Every pair of the game's visible things that overlap, neither holding the other. */
function covered(): string[] {
  const things = [
    ...new Set(
      document.querySelectorAll(
        '.board .stick, .board .sort, .board .ended-letters__letter, .board button, .board .start__line, .board .runhead__clock',
      ),
    ),
  ].filter(visible);
  const pairs: string[] = [];
  for (const [i, a] of things.entries())
    for (const b of things.slice(i + 1)) {
      if (a.contains(b) || b.contains(a)) continue;
      const p = a.getBoundingClientRect();
      const q = b.getBoundingClientRect();
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
      const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (w > 0.5 && h > 0.5) pairs.push(`${named(a)} under ${named(b)}`);
    }
  return [...new Set(pairs)];
}

/** Every visible control, a word or an icon on it, that nothing can reach. */
function dead(): string[] {
  const shows = (e: Element) =>
    (e.textContent ?? '').trim() !== '' || !!e.querySelector('svg, img');
  return [
    ...new Set(
      [...document.querySelectorAll('button, a[href], input, [role="button"]')]
        .filter((e) => visible(e) && e.closest('[inert]') && shows(e))
        .map(named),
    ),
  ];
}

/** Every drawing that sits over a control, by how much. */
function drawnOver(): string[] {
  const drawings = [
    ...new Set(document.querySelectorAll('.decorations > *, .bloom')),
  ].filter(visible);
  const controls = [
    ...document.querySelectorAll('button, a[href], input, [role="button"]'),
  ].filter((e) => visible(e) && !e.closest('.decorations'));
  const pairs: string[] = [];
  for (const d of drawings)
    for (const c of controls) {
      const p = d.getBoundingClientRect();
      const q = c.getBoundingClientRect();
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
      const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
      if (w > 0.5 && h > 0.5) {
        const drawing = d.getAttribute('class')?.split(' ')[1] ?? d.tagName;
        pairs.push(
          `${drawing} over ${named(c)}, ${Math.round(w)} by ${Math.round(h)}`,
        );
      }
    }
  return [...new Set(pairs)];
}

type Screen =
  | 'the start'
  | 'the board'
  | 'a first find'
  | 'ended'
  | 'ready'
  | 'going'
  | 'paused'
  | 'in another tab';

const ENDS = /^(Shake the tree|Show the rest)$/;
const endButton = (within: string) =>
  [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].find(
    (b) => ENDS.test(b.textContent?.trim() ?? ''),
  );

/** Each screen, reached the way a player reaches it, read by `read`. */
async function everyScreen(
  look: Look,
  size: 'largest' | null,
  read: () => string[],
): Promise<Partial<Record<Screen, string[]>>> {
  const found: Partial<Record<Screen, string[]>> = {};
  const note = async (screen: Screen) => {
    window.scrollTo(0, 0);
    await settled();
    const problems = read();
    if (problems.length) found[screen] = problems;
  };
  mount(look, size);
  await until(() => document.querySelector('.start__play'));
  await note('the start');
  document.querySelector<HTMLButtonElement>('.start__play')!.click();
  await until(() => document.querySelector('.board .case .sort')?.textContent);
  await note('the board');
  // A first find, each key a render apart, as a player's come.
  for (const [i, key] of [...'sea', 'Enter'].entries()) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    if (key !== 'Enter')
      await until(() =>
        document
          .querySelector('.board .stick')
          ?.textContent?.toLowerCase()
          .includes('sea'.slice(0, i + 1)),
      );
  }
  await until(() => endButton('.found'));
  await note('a first find');
  endButton('.found')!.click();
  (await until(() => endButton('[role="alertdialog"]'))).click();
  await until(() => document.querySelector('.ended-letters'));
  await note('ended');
  unmount();
  mount(look, size);
  (
    await until(() => document.querySelector<HTMLElement>('.start__rush'))
  ).click();
  await until(() => button('Start'));
  await note('ready');
  button('Start')!.click();
  await until(() => document.querySelector('.board .case .sort')?.textContent);
  await note('going');
  window.dispatchEvent(new Event('pagehide'));
  await until(() => button('Resume'));
  await note('paused');
  unmount();
  otherTab = await browserLock()!.take();
  mount(look, size, true);
  (
    await until(() => document.querySelector<HTMLElement>('.start__rush'))
  ).click();
  await until(() =>
    document.querySelector('.stick')?.textContent?.includes('another tab'),
  );
  await note('in another tab');
  await otherTab?.();
  otherTab = null;
  return found;
}

const CASES = [
  [390, 664],
  [375, 548],
  [1280, 800],
] as const;

describe('nothing covers anything, on every screen', () => {
  for (const [w, h] of CASES)
    for (const look of LOOKS)
      for (const size of [null, 'largest'] as const)
        test(`${w} wide, ${look.look}, ${size ?? 'default'}`, async () => {
          await page.viewport(w, h);
          const found = await everyScreen(look, size, covered);
          console.log(
            `covered ${w} ${look.look} ${size ?? 'default'}: ${JSON.stringify(found)}`,
          );
          expect(found).toEqual({});
        });
});

describe('no control shows where it does nothing, on every screen', () => {
  for (const [w, h] of CASES)
    for (const look of LOOKS)
      for (const size of [null, 'largest'] as const)
        test(`${w} wide, ${look.look}, ${size ?? 'default'}`, async () => {
          await page.viewport(w, h);
          const found = await everyScreen(look, size, dead);
          console.log(
            `dead ${w} ${look.look} ${size ?? 'default'}: ${JSON.stringify(found)}`,
          );
          expect(found).toEqual({});
        });
});

/** And between them: the drawings were over controls up to about 900px wide. */
const DRAWN_CASES = [...CASES, [768, 1024]] as const;

describe('no drawing sits over a control, on every screen', () => {
  for (const [w, h] of DRAWN_CASES)
    for (const look of LOOKS)
      for (const size of [null, 'largest'] as const)
        test(`${w} wide, ${look.look}, ${size ?? 'default'}`, async () => {
          await page.viewport(w, h);
          const found = await everyScreen(look, size, drawnOver);
          console.log(
            `drawn over ${w} ${look.look} ${size ?? 'default'}: ${JSON.stringify(found)}`,
          );
          expect(found).toEqual({});
        });
});
