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
import { RUSH_OFFER_KEY } from './useRushOffer.ts';
import { appearanceStore } from './useAppearance.ts';
import { Game } from './Game.tsx';
import type { Theme } from './useTheme.ts';

/**
 * The start and the toolbar, in a real browser with the game's stylesheet
 * and its own web fonts, loaded from `public/fonts` as the page loads them.
 * Measured with each engine's fallback fonts instead, a Linux machine's wider
 * sans wrapped the toolbar's "PEACH RUSH 0:48 LEFT" at Largest where the
 * game's own Nunito doesn't, so the fonts are loaded and checked first.
 *
 * - The start's Play and Peach rush are on screen as the page loads, on the
 *   SE's Safari (375 by 548) and at 390 by 664, at the largest text.
 * - The toolbar is `main`'s height in every state the run puts it in, so its
 *   button never pushes Settings onto a row of its own. A browser's first day
 *   stands in for `main`: no start and no button.
 * - The start's blank tiles sit under the well exactly where the board's do
 *   after Play, and nothing is under them: the controls come with Play. On a
 *   computer in cute dark the start's tiles sat on its controls, and then the
 *   controls did nothing there (Antoine, on #220's preview).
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

const today = () => dayIndex(new Date(), STORAGE_EPOCH);

function fresh(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

type State =
  | 'first day'
  | 'the start'
  | 'after Play'
  | 'a run waiting'
  | 'a run played, with the peach';

/** The save for a state: from the second day on, yesterday opened, no find. */
function saveFor(state: State): KeyValueStore {
  const s = fresh();
  if (state === 'first day') return s;
  const storage = new GameStorage(s);
  storage.saveDayProgress(today() - 1, 'serenade', []);
  if (state === 'a run waiting')
    storage.saveRunInFlight({
      dayIndex: today(),
      sourceWord: 'serenade',
      words: ['sea'],
      leftMs: 48_000,
      clockMs: 90_000,
      phase: 'paused',
      tab: 'another',
    });
  if (state === 'a run played, with the peach') {
    storage.saveRun(today(), {
      sourceWord: 'serenade',
      words: ['sea', 'near', 'serenade'],
      points: 57,
      peach: true,
      best: { word: 'serenade', points: 50 },
      endedEarly: false,
      leftMs: 0,
      clockMs: 90_000,
      peachCardOwed: false,
    });
    storage.saveDayProgress(today(), 'serenade', ['sea', 'near', 'serenade']);
  }
  return s;
}

let root: Root | null = null;
let host: HTMLElement | null = null;

/** The game's four families, at the weights its type uses. */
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
  // The measurements below mean nothing in a fallback font: say so here.
  for (const face of FACES) expect(document.fonts.check(face), face).toBe(true);
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  document.getElementById('game-css')?.remove();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.textSize;
  localStorage.removeItem(RUSH_OFFER_KEY);
  appearanceStore.set('system');
  localStorage.removeItem('e8-appearance');
});

async function mount(
  theme: Theme,
  size: 'largest' | null,
  state: State,
): Promise<void> {
  // A run waiting shows in the toolbar only with the start turned off.
  if (state === 'a run waiting') localStorage.setItem(RUSH_OFFER_KEY, 'off');
  const style = document.createElement('style');
  style.id = 'game-css';
  style.textContent = css;
  document.head.append(style);
  document.documentElement.dataset.theme = theme;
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
        storage: new GameStorage(saveFor(state)),
      }),
    ),
  );
  if (state === 'after Play')
    document.querySelector<HTMLButtonElement>('.start__play')!.click();
  for (let i = 0; i < 100; i++) {
    if (document.querySelector('.toolbar')) break;
    await new Promise((r) => setTimeout(r, 10));
  }
  await document.fonts.ready;
  await new Promise((r) =>
    requestAnimationFrame(() => requestAnimationFrame(r)),
  );
  window.scrollTo(0, 0);
}

const toolbarHeight = () =>
  Math.round(
    document.querySelector('.toolbar')!.getBoundingClientRect().height,
  );
const bottom = (sel: string) =>
  document.querySelector(sel)!.getBoundingClientRect().bottom;

describe('the start at load, at the largest text', () => {
  for (const [w, h, label] of [
    [375, 548, "the SE's Safari"],
    [390, 664, 'Safari at 390 wide'],
  ] as const)
    for (const theme of ['cute', 'letterpress'] as const)
      test(`${theme}: Play and Peach rush on screen in ${label}`, async () => {
        await page.viewport(w, h);
        await mount(theme, 'largest', 'the start');
        const play = bottom('.start__play');
        const rush = bottom('.start__rush');
        console.log(
          `start fit ${w}x${h} ${theme}: Play ends ${Math.round(play)}, Peach rush ${Math.round(rush)}, of ${innerHeight}`,
        );
        expect(play).toBeLessThanOrEqual(innerHeight);
        expect(rush).toBeLessThanOrEqual(innerHeight);
      });
});

describe("the toolbar, main's height in every state", () => {
  const states: State[] = [
    'the start',
    'after Play',
    'a run waiting',
    'a run played, with the peach',
  ];
  for (const [w, h] of [
    [375, 548],
    [390, 664],
  ] as const)
    for (const theme of ['cute', 'letterpress'] as const)
      for (const size of [null, 'largest'] as const)
        test(`${w} wide, ${theme}, ${size ?? 'default'}`, async () => {
          await page.viewport(w, h);
          await mount(theme, size, 'first day');
          const main = toolbarHeight();
          root!.unmount();
          host!.remove();
          document.getElementById('game-css')?.remove();
          const heights: Record<string, number> = {};
          for (const state of states) {
            await mount(theme, size, state);
            heights[state] = toolbarHeight();
            root!.unmount();
            host!.remove();
            document.getElementById('game-css')?.remove();
            localStorage.removeItem(RUSH_OFFER_KEY);
          }
          root = null;
          host = null;
          for (const state of states)
            expect({ state, height: heights[state] }).toEqual({
              state,
              height: main,
            });
        });
});

/** A tenth of a pixel: finer than any two engines agree on, coarser than any gap. */
const tenth = (n: number) => Math.round(n * 10) / 10;

/** Where the tiles sit, in pixels down from the well's bottom. */
function rack() {
  const box = (sel: string) =>
    document.querySelector(`.board ${sel}`)!.getBoundingClientRect();
  const well = box('.stick');
  const tiles = box('.case');
  return {
    gapAboveTiles: tenth(tiles.top - well.bottom),
    tiles: tenth(tiles.height),
  };
}

/** Two frames, then every animation that ends, ended. */
async function settled(): Promise<void> {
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

describe("the start's tiles, where the board's are, with nothing under them", () => {
  const looks = [
    { look: 'cute light', theme: 'cute', dark: false },
    { look: 'cute dark', theme: 'cute', dark: true },
    { look: 'letterpress', theme: 'letterpress', dark: false },
  ] as const;
  for (const [w, h] of [
    [390, 664],
    [375, 548],
    [1280, 800],
  ] as const)
    for (const { look, theme, dark } of looks)
      for (const size of [null, 'largest'] as const)
        test(`${w} wide, ${look}, ${size ?? 'default'}`, async () => {
          await page.viewport(w, h);
          document.documentElement.dataset.theme = theme;
          appearanceStore.set(dark ? 'dark' : 'light');
          await mount(theme, size, 'the start');
          // The look is the one named, or the numbers below are another's.
          expect(document.documentElement.dataset.appearance).toBe(
            dark ? 'dark' : 'light',
          );
          await settled();
          const start = rack();
          // Nothing under the blank tiles: the column ends with them.
          const play = document.querySelector('.board .play')!;
          expect(document.querySelector('.board .controls')).toBeNull();
          expect(
            play.lastElementChild!.contains(play.querySelector('.case')),
          ).toBe(true);
          document.querySelector<HTMLButtonElement>('.start__play')!.click();
          await settled();
          expect(document.querySelector('.start')).toBeNull();
          const board = rack();
          console.log(
            `rack ${w} ${look} ${size ?? 'default'}: start ${JSON.stringify(start)}, board ${JSON.stringify(board)}`,
          );
          // The board's gap, so two zeros can't agree.
          expect(board.gapAboveTiles).toBeGreaterThan(0);
          expect(start).toEqual(board);
          expect(document.querySelector('.board .controls')).not.toBeNull();
        });
});
