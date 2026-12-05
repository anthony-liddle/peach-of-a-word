import { afterEach, describe, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';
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
import { Game } from './Game.tsx';
import { appearanceStore } from './useAppearance.ts';
import type { Theme } from './useTheme.ts';

/**
 * A found word wherever the page colours it, in the colour the app gives it,
 * in cute's light and dark: a word in the basket in the basket's pink or the
 * ink, and a word found outside it in the discovery purple, in the well as in
 * the list (Bea, 5 December: the well said a find outside the basket in the
 * basket's pink, where the app says it in purple). Letterpress has its own
 * palette, and these hold it as it is.
 *
 * In a real browser with the game's own stylesheet, since jsdom has no
 * cascade. Each colour is read off a probe set to the token it should be, so
 * a failure says which ink, not which hex.
 */
const BASKET = ['serenade', 'sea', 'near', 'dean', 'ease'];
/** In the word list and in no pool: a Mythic find, outside the basket. */
const OUTSIDE = 'erne';

function fakeData(): GameData {
  return {
    dictionary: createListDictionary([...BASKET, OUTSIDE]),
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

function store(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

/** A browser on its second day, so the run is offered. */
function secondDay(): KeyValueStore {
  const s = store();
  new GameStorage(s).saveDayProgress(
    dayIndex(new Date(), STORAGE_EPOCH) - 1,
    'serenade',
    [],
  );
  return s;
}

type Look = 'light' | 'dark';
const LOOKS: [Theme, Look][] = [
  ['cute', 'light'],
  ['cute', 'dark'],
  ['letterpress', 'light'],
];

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  root?.unmount();
  host?.remove();
  document.getElementById('game-css')?.remove();
  appearanceStore.set('system');
  localStorage.removeItem('e8-appearance');
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.appearance;
});

function mount(theme: Theme, look: Look, save: KeyValueStore) {
  const style = document.createElement('style');
  style.id = 'game-css';
  style.textContent = css;
  document.head.append(style);
  document.documentElement.dataset.theme = theme;
  appearanceStore.set(look);
  expect(document.documentElement.dataset.appearance).toBe(look);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  flushSync(() =>
    root!.render(
      createElement(Game, {
        rush: true,
        data: fakeData(),
        audio: new NullAudioEngine(),
        storage: new GameStorage(save),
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

/** The colour a token paints text in, here, in this theme and appearance. */
function ink(token: string): string {
  const probe = document.createElement('span');
  probe.style.color = `var(${token})`;
  host!.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

const colour = (el: Element) => getComputedStyle(el).color;

/** Finds `word` and returns the well's line once it says so. */
async function find(word: string): Promise<HTMLElement> {
  await userEvent.keyboard(`${word}{Enter}`);
  return until(() => {
    const line = host!.querySelector<HTMLElement>('.stick .message');
    return line?.textContent?.startsWith(`${word},`) ? line : null;
  });
}

/** The chip's word in `within`. */
function chip(within: Element, word: string): HTMLElement {
  const text = [
    ...within.querySelectorAll<HTMLElement>('.found__wordtext'),
  ].find((el) => el.textContent === word);
  if (!text) throw new Error(`no chip for ${word}`);
  return text;
}

const buttons = (name: string) =>
  [...host!.querySelectorAll<HTMLButtonElement>('button')].filter(
    (b) => (b.getAttribute('aria-label') ?? b.textContent)?.trim() === name,
  );

describe('a found word, in the colour the app gives it', () => {
  for (const [theme, look] of LOOKS) {
    const cute = theme === 'cute';
    // Letterpress's well says every find in its green, a find outside the
    // basket too, though its list sets that word in its blue: its own
    // palette, held as it is.
    const outsideLine = cute ? '--discovery' : '--good';

    test(`${theme}, ${look}: the well's line, after a find in the basket and one outside it`, async () => {
      mount(theme, look, store());
      await until(() => host!.querySelector('.stick'));
      expect(ink('--discovery'), 'the two inks are told apart').not.toBe(
        ink('--good'),
      );
      expect(colour(await find('sea')), 'a find in the basket').toBe(
        ink('--good'),
      );
      expect(colour(await find(OUTSIDE)), 'a find outside the basket').toBe(
        ink(outsideLine),
      );
    });

    test(`${theme}, ${look}: the basket's list, and a found word's card`, async () => {
      mount(theme, look, store());
      await until(() => host!.querySelector('.stick'));
      await find('sea');
      await find(OUTSIDE);
      const list = await until(() => host!.querySelector('.found'));
      expect(colour(chip(list, 'sea')), 'a basket word').toBe(ink('--ink'));
      expect(colour(chip(list, OUTSIDE)), 'a word outside the basket').toBe(
        ink('--discovery'),
      );

      chip(list, OUTSIDE).closest('button')!.click();
      const card = await until(() =>
        host!.querySelector<HTMLElement>('[role="dialog"]'),
      );
      expect(
        colour(card.querySelector('.reveal__word')!),
        "the card's word",
      ).toBe(ink('--ink'));
      expect(
        getComputedStyle(card.querySelector('.reveal__sep')!).backgroundColor,
        "the card's rule",
      ).toBe(ink('--discovery'));
    });

    // The app's peach card sets the word in the ink, under its pink line;
    // letterpress's card keeps its amber.
    test(`${theme}, ${look}: the peach of a word's card, and its chip`, async () => {
      mount(theme, look, store());
      await until(() => host!.querySelector('.stick'));
      await userEvent.keyboard('serenade{Enter}');
      const card = await until(() =>
        host!.querySelector<HTMLElement>('[role="dialog"]'),
      );
      expect(
        colour(card.querySelector('.reveal__word')!),
        "the card's word",
      ).toBe(ink(cute ? '--ink' : '--crown-deep'));
      await userEvent.keyboard('{Escape}');
      await until(() => (host!.querySelector('[role="dialog"]') ? null : true));
      const list = host!.querySelector('.found')!;
      expect(colour(chip(list, 'serenade')), 'its chip').toBe(
        ink('--crown-deep'),
      );
    });

    // The app's result says its best word in the soft ink of the lines
    // around it; letterpress's says it in its ink.
    test(`${theme}, ${look}: a run's well, its list and its result`, async () => {
      mount(theme, look, secondDay());
      (
        await until(() => host!.querySelector<HTMLElement>('.start__rush'))
      ).click();
      await until(() => host!.querySelector('.board--run'));
      (await until(() => buttons('Start')[0])).click();
      await until(() => host!.querySelector('.case button')?.textContent);

      expect(colour(await find('sea')), 'a find in the basket').toBe(
        ink('--good'),
      );
      expect(colour(await find(OUTSIDE)), 'a find outside the basket').toBe(
        ink(outsideLine),
      );
      const board = host!.querySelector('.board--run')!;
      expect(colour(chip(board, 'sea')), 'a basket word').toBe(ink('--ink'));
      expect(colour(chip(board, OUTSIDE)), 'a word outside the basket').toBe(
        ink('--discovery'),
      );

      (await until(() => buttons('End')[0])).click();
      // The question's End, after the clock's.
      (await until(() => buttons('End')[1])).click();
      const result = await until(() =>
        host!.querySelector<HTMLElement>('.runend'),
      );
      expect(colour(chip(result, 'sea')), "the result's basket word").toBe(
        ink('--ink'),
      );
      expect(
        colour(chip(result, OUTSIDE)),
        "the result's word outside the basket",
      ).toBe(ink('--discovery'));
      expect(
        colour(result.querySelector('.runend__best')!),
        'its best word',
      ).toBe(ink(cute ? '--ink-soft' : '--ink'));
    });
  }
});
