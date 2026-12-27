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
import { RUSH_OFFER_KEY } from './useRushOffer.ts';
import { Game } from './Game.tsx';

/**
 * The questions keep the keyboard (Antoine, 27 December 2026, question 4 of
 * Play Asks First): from the start's Play, Tab and Shift+Tab go between the
 * question's two answers and never leave it, in Play's question and in End's.
 * Before, Tab went on past the question to the toolbar and the footer.
 *
 * jsdom moves no focus on a key, and where a browser's Tab goes is the
 * browser's to decide, so this runs in Chromium, Firefox and WebKit. A
 * made-up board, SERENADE.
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

/** Yesterday opened, a run kept yesterday, and today's run waiting or not. */
function save(waiting: boolean): KeyValueStore {
  const map = new Map<string, string>();
  const s: KeyValueStore = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
  const storage = new GameStorage(s);
  storage.saveDayProgress(today() - 1, 'serenade', []);
  storage.saveRun(today() - 1, {
    sourceWord: 'serenade',
    words: ['sea', 'near'],
    points: 3,
    peach: false,
    best: { word: 'near', points: 2 },
    endedEarly: false,
    leftMs: 0,
    clockMs: 90_000,
    peachCardOwed: false,
  });
  if (waiting)
    storage.saveRunInFlight({
      dayIndex: today(),
      sourceWord: 'serenade',
      words: ['sea'],
      leftMs: 48_000,
      clockMs: 90_000,
      phase: 'paused',
      tab: 'another',
    });
  return s;
}

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  root?.unmount();
  host?.remove();
  document.getElementById('game-css')?.remove();
  localStorage.removeItem(RUSH_OFFER_KEY);
});

/** The game on the start, Play pressed: the question it asks. */
async function ask(waiting: boolean): Promise<HTMLElement> {
  const style = document.createElement('style');
  style.id = 'game-css';
  style.textContent = css;
  document.head.append(style);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  flushSync(() =>
    root!.render(
      createElement(Game, {
        rush: true,
        data: fakeData(),
        audio: new NullAudioEngine(),
        storage: new GameStorage(save(waiting)),
      }),
    ),
  );
  for (let i = 0; i < 100; i++) {
    if (document.querySelector('.start__play')) break;
    await new Promise((r) => setTimeout(r, 10));
  }
  await userEvent.click(document.querySelector<HTMLElement>('.start__play')!);
  for (let i = 0; i < 100; i++) {
    const dialog = document.querySelector<HTMLElement>('[role=alertdialog]');
    if (dialog) return dialog;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('Play asked nothing');
}

/** Tab three times and Shift+Tab twice: the answer each lands on. */
async function walk(dialog: HTMLElement): Promise<string[]> {
  const seen: string[] = [];
  for (const key of [
    '{Tab}',
    '{Tab}',
    '{Tab}',
    '{Shift>}{Tab}{/Shift}',
    '{Shift>}{Tab}{/Shift}',
  ]) {
    await userEvent.keyboard(key);
    expect(dialog.contains(document.activeElement), `after ${key}`).toBe(true);
    seen.push(document.activeElement?.textContent ?? '');
  }
  return seen;
}

describe('the questions keep the keyboard', () => {
  test("Play's question: Tab goes between Peach rush and Play and never leaves it", async () => {
    const dialog = await ask(false);
    expect(document.activeElement?.textContent).toBe('Peach rush');
    expect(await walk(dialog)).toEqual([
      'Play',
      'Peach rush',
      'Play',
      'Peach rush',
      'Play',
    ]);
  });

  test("End's question from Play: Tab goes between Keep playing and End and never leaves it", async () => {
    const dialog = await ask(true);
    expect(document.activeElement?.textContent).toBe('Keep playing');
    expect(await walk(dialog)).toEqual([
      'End',
      'Keep playing',
      'End',
      'Keep playing',
      'End',
    ]);
  });

  // The board is inert while End's question asks from Play, and an inert
  // element takes no focus, silently: End's answer has to reach the letters
  // once the question has gone.
  test("End's question from Play: End puts the focus on the letters", async () => {
    const dialog = await ask(true);
    const end = [...dialog.querySelectorAll('button')].find(
      (b) => b.textContent === 'End',
    )!;
    await userEvent.click(end);
    for (let i = 0; i < 100; i++) {
      if (document.activeElement?.closest('.case')) break;
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(document.querySelector('[role=alertdialog]')).toBeNull();
    expect(document.activeElement?.closest('.case')).not.toBeNull();
    expect(document.activeElement?.closest('[inert]')).toBeNull();
  });
});
