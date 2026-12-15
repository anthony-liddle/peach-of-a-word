import { afterEach, beforeEach, describe, expect, test } from 'vitest';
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
import { deviceFlags } from '@/flags/device.ts';
import { FLAGS_KEY } from '@/flags/flags.ts';
import { Game } from './Game.tsx';
import type { TextSize } from './useTextSize.ts';
import type { Theme } from './useTheme.ts';

/**
 * The refused word's flag, in a real browser (step 3). jsdom has no layout
 * and presses no keys, so the two things Antoine holds the flag to are
 * checked here, in Chromium, Firefox and WebKit:
 *
 * - The refusal ("user: not in the word list.") stays exactly where it is
 *   with no flag, centred, at the default and the largest text size.
 *   Measured from the words themselves, a range over the text, since the
 *   line's box spans the well.
 *   "No flag" is the same word refused again once this device has suggested
 *   it, so the two are the same mount, the same text and the same well.
 * - Nothing is sent without the popup's Suggest, by any key, and after the
 *   popup the next letter types and Enter answers as with no flag at all.
 *
 * On a made-up board of REASSURE, whose list doesn't hold USER. The device's
 * flags are this browser's own, emptied before each test, and every request
 * goes to a fetch held here.
 */
const COMMON = ['reassure', 'sure', 'ease'];
const MYTHIC = ['reseaus', 'res'];
const REFUSED = 'user';
/** The refusal, which names the word it refused. */
const REFUSAL = `${REFUSED}: not in the word list.`;
/** A refused word as long as a word gets: eight letters, the rack's all. */
const LONGEST = 'ruseaser';

function fakeData(): GameData {
  return {
    dictionary: createListDictionary([...COMMON, ...MYTHIC]),
    commonPool: createListWordSource(COMMON),
    beyond70Pool: createListWordSource(MYTHIC),
    beyond95Pool: createListWordSource(MYTHIC),
    dailyCalendar: {
      epoch: { year: 2026, month: 1, day: 1 },
      words: ['reassure'],
    },
    sourceEntry: () => undefined,
  };
}

function fakeStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

let root: Root | null = null;
let host: HTMLElement | null = null;
const realFetch = window.fetch;
/** The methods of the requests made to the flag server. */
let requests: string[] = [];

beforeEach(() => {
  requests = [];
  // Only the flag server's requests are held here; the game's others, its
  // definitions among them, go on as usual.
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (!url.includes('/api/flag')) return realFetch(input, init);
    requests.push(init?.method ?? 'GET');
    return new Response(null, { status: 202 });
  }) as typeof fetch;
  // The device's flags outlive a test, as they outlive a page: empty them,
  // and have the device read the empty list.
  window.localStorage.removeItem(FLAGS_KEY);
  deviceFlags().refresh();
});

afterEach(() => {
  root?.unmount();
  host?.remove();
  document.getElementById('game-css')?.remove();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.textSize;
  window.fetch = realFetch;
  window.localStorage.removeItem(FLAGS_KEY);
  deviceFlags().refresh();
});

function mountGame(theme: Theme, textSize: TextSize, flagging = true) {
  const style = document.createElement('style');
  style.id = 'game-css';
  style.textContent = css;
  document.head.append(style);
  document.documentElement.dataset.theme = theme;
  if (textSize !== 'regular')
    document.documentElement.dataset.textSize = textSize;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  flushSync(() =>
    root!.render(
      createElement(Game, {
        // The flag ships hidden (`FLAGGING_SHOWN`); these tests hold it
        // shown, but for the one that plays the page as it ships.
        flagging,
        data: fakeData(),
        audio: new NullAudioEngine(),
        storage: new GameStorage(fakeStore()),
      }),
    ),
  );
}

async function until<T>(read: () => T | null | undefined): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const found = read();
    if (found) return found;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('timed out');
}

/**
 * Lets the refusal's nudge and any dialog's entrance finish. Only the ones
 * that end: the cute theme's decorations float forever.
 */
async function settled() {
  await Promise.all(
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations !== Infinity)
      .map((a) => a.finished.catch(() => undefined)),
  );
  await new Promise((r) => requestAnimationFrame(() => r(undefined)));
}

const stick = () => host!.querySelector<HTMLElement>('.stick')!;
const flagButton = () => host!.querySelector<HTMLButtonElement>('.stick__flag');
const ask = () => document.querySelector<HTMLElement>('[role="alertdialog"]');

/** The refusal's words, measured from the text itself. */
function words(): DOMRect {
  const message = stick().querySelector('.message')!;
  expect(message.textContent).toBe(REFUSAL);
  const range = document.createRange();
  range.selectNodeContents(message);
  return range.getBoundingClientRect();
}

/**
 * A wrapped line's lines, and how even they are: the shortest line's width
 * over the longest's. A refusal wraps balanced (Antoine, 14 December), so no
 * word is left alone on a line ("list." under "ruseaser: not in the word").
 */
function evenness(message: Element): { lines: number; ratio: number } {
  const range = document.createRange();
  range.selectNodeContents(message);
  const byTop = new Map<number, { left: number; right: number }>();
  for (const r of range.getClientRects()) {
    if (r.width === 0) continue;
    const top = Math.round(r.top);
    const line = byTop.get(top);
    byTop.set(
      top,
      line
        ? {
            left: Math.min(line.left, r.left),
            right: Math.max(line.right, r.right),
          }
        : { left: r.left, right: r.right },
    );
  }
  const widths = [...byTop.values()].map((l) => l.right - l.left);
  return {
    lines: widths.length,
    ratio: Math.min(...widths) / Math.max(...widths),
  };
}

/** A refusal on more than one line has its lines even. */
const EVEN = 0.6;

async function refuse() {
  await userEvent.keyboard(`${REFUSED}{Enter}`);
  await until(() => stick().querySelector('.message'));
  await settled();
}

describe('the refusal stays where it is, with the flag beside it', () => {
  for (const width of [320, 390]) {
    for (const theme of ['cute', 'letterpress'] as const) {
      for (const textSize of ['regular', 'largest'] as const) {
        test(`${width}px, ${theme}, ${textSize} text: the words don't move, and the flag is a 44px target clear of them, inside the well`, async () => {
          await page.viewport(width, 800);
          mountGame(theme, textSize);
          const empty = (await until(() => stick())).getBoundingClientRect();

          await refuse();
          const flag = await until(flagButton);
          const withFlag = words();
          const s = stick().getBoundingClientRect();
          const f = flag.getBoundingClientRect();
          const glyph = flag.querySelector('svg')!.getBoundingClientRect();

          // Centred in the well, as with no flag.
          expect(
            Math.abs(
              (withFlag.left + withFlag.right) / 2 - (s.left + s.right) / 2,
            ),
            'the words are centred in the well',
          ).toBeLessThanOrEqual(0.5);

          // A 44px target, inside the well, on top, and clear of the words.
          expect(f.width, 'the target').toBeGreaterThanOrEqual(44);
          expect(f.height, 'the target').toBeGreaterThanOrEqual(44);
          expect(f.left).toBeGreaterThanOrEqual(s.left - 0.5);
          expect(f.right).toBeLessThanOrEqual(s.right + 0.5);
          expect(f.top).toBeGreaterThanOrEqual(s.top - 0.5);
          expect(f.bottom).toBeLessThanOrEqual(s.bottom + 0.5);
          expect(f.left, 'the target clears the words').toBeGreaterThanOrEqual(
            withFlag.right,
          );
          expect(glyph.left).toBeGreaterThanOrEqual(withFlag.right);
          // The flag's room, kept on the left too (Antoine, 14 December), so
          // the words centre in the whole well with a gap before the flag.
          expect(
            withFlag.left - s.left,
            'as much room on the left as the flag takes on the right',
          ).toBeGreaterThanOrEqual(s.right - f.left - 0.5);
          expect(f.left - withFlag.right, 'the gap').toBeGreaterThanOrEqual(
            7.5,
          );
          const hit = document.elementFromPoint(
            (f.left + f.right) / 2,
            (f.top + f.bottom) / 2,
          );
          expect(hit?.closest('.stick__flag'), 'a tap lands on it').toBe(flag);
          expect(s.height, "the well's height").toBe(empty.height);

          // The longest word, eight letters, wraps rather than reach the
          // flag, and is never cut short.
          await userEvent.keyboard(`${LONGEST}{Enter}`);
          await until(() =>
            stick().textContent === `${LONGEST}: not in the word list.`
              ? true
              : null,
          );
          await settled();
          const long = stick().querySelector<HTMLElement>('.message')!;
          const longRange = document.createRange();
          longRange.selectNodeContents(long);
          const l = longRange.getBoundingClientRect();
          const lf = (await until(flagButton)).getBoundingClientRect();
          expect(
            Math.abs((l.left + l.right) / 2 - (s.left + s.right) / 2),
            'the longest word: centred in the well',
          ).toBeLessThanOrEqual(0.5);
          expect(
            lf.left - l.right,
            'the longest word: the gap',
          ).toBeGreaterThanOrEqual(7.5);
          expect(
            long.scrollHeight,
            'the longest word: whole, not cut short by the clamp',
          ).toBeLessThanOrEqual(long.clientHeight + 0.5);
          expect(stick().getBoundingClientRect().height).toBe(empty.height);
          const longEven = evenness(long);
          if (longEven.lines > 1)
            expect(
              longEven.ratio,
              'the longest word: wrapped, its lines even',
            ).toBeGreaterThanOrEqual(EVEN);

          // The same refusal with no flag: this device has suggested it.
          await deviceFlags().flag({
            word: REFUSED,
            reason: 'should-count',
            board: { day: '2026-07-01' },
          });
          await userEvent.keyboard('s{Backspace}');
          await refuse();
          expect(
            flagButton(),
            'no flag on a word already suggested',
          ).toBeNull();
          const without = words();
          for (const side of ['left', 'right', 'top', 'bottom'] as const) {
            expect(
              Math.abs(withFlag[side] - without[side]),
              `the words' ${side}, with and without the flag`,
            ).toBeLessThanOrEqual(0.5);
          }
          expect(
            document.documentElement.scrollWidth,
            'no sideways scroll',
          ).toBeLessThanOrEqual(document.documentElement.clientWidth);

          console.log(
            `REFUSED ${width} ${theme} ${textSize} words=${withFlag.left.toFixed(1)}..${withFlag.right.toFixed(1)} flag=${f.left.toFixed(1)}..${f.right.toFixed(1)} gap=${(f.left - withFlag.right).toFixed(1)} longest=${l.left.toFixed(1)}..${l.right.toFixed(1)} gap=${(lf.left - l.right).toFixed(1)} lines=${longEven.lines} even=${longEven.ratio.toFixed(2)}`,
          );
        });
      }
    }
  }
});

/**
 * The refusal names its word (Antoine, 14 December: "naming the word helps
 * without the flag"), so the line grows from 21 characters to 26 with a
 * 3-letter word and 31 with an 8-letter one, the longest. As the page ships,
 * with no flag: the well keeps no room for one, and the line is whole, never
 * cut short by the well's three-line clamp, centred, and inside the well.
 */
describe('the refusal names its word, whole and centred, as the page ships', () => {
  for (const width of [320, 390]) {
    for (const theme of ['cute', 'letterpress'] as const) {
      for (const textSize of ['regular', 'largest'] as const) {
        test(`${width}px, ${theme}, ${textSize} text`, async () => {
          await page.viewport(width, 800);
          mountGame(theme, textSize, false);
          const empty = (await until(() => stick())).getBoundingClientRect();
          const padding = getComputedStyle(stick()).paddingInline;
          for (const word of ['sur', LONGEST]) {
            await userEvent.keyboard(`${word}{Enter}`);
            await until(() => stick().querySelector('.message'));
            await settled();
            expect(flagButton(), 'no flag as the page ships').toBeNull();
            expect(
              getComputedStyle(stick()).paddingInline,
              "no room kept for a flag: the empty well's padding",
            ).toBe(padding);
            const message = stick().querySelector<HTMLElement>('.message')!;
            expect(message.textContent).toBe(`${word}: not in the word list.`);
            const range = document.createRange();
            range.selectNodeContents(message);
            const w = range.getBoundingClientRect();
            const lines = new Set(
              [...range.getClientRects()].map((r) => Math.round(r.top)),
            ).size;
            const s = stick().getBoundingClientRect();
            expect(
              message.scrollHeight,
              `${word}: whole, not cut short by the clamp`,
            ).toBeLessThanOrEqual(message.clientHeight + 0.5);
            expect(lines, `${word}: lines`).toBeLessThanOrEqual(3);
            const even = evenness(message);
            if (even.lines > 1)
              expect(
                even.ratio,
                `${word}: wrapped, its lines even`,
              ).toBeGreaterThanOrEqual(EVEN);
            expect(
              Math.abs((w.left + w.right) / 2 - (s.left + s.right) / 2),
              `${word}: centred in the well`,
            ).toBeLessThanOrEqual(0.5);
            expect(w.left, `${word}: inside the well`).toBeGreaterThanOrEqual(
              s.left,
            );
            expect(w.right, `${word}: inside the well`).toBeLessThanOrEqual(
              s.right,
            );
            expect(s.height, "the well's height").toBe(empty.height);
            expect(
              document.documentElement.scrollWidth,
              'no sideways scroll',
            ).toBeLessThanOrEqual(document.documentElement.clientWidth);
            console.log(
              `NAMED ${width} ${theme} ${textSize} ${word.length} lines=${lines} words=${w.left.toFixed(1)}..${w.right.toFixed(1)} well=${s.left.toFixed(1)}..${s.right.toFixed(1)}`,
            );
          }
        });
      }
    }
  }
});

describe('the popup, by key and by pointer', () => {
  async function open() {
    await page.viewport(390, 800);
    mountGame('cute', 'regular');
    await refuse();
    (await until(flagButton)).click();
    const dialog = await until(ask);
    await settled();
    return dialog;
  }

  const cancel = () =>
    [...ask()!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Cancel',
    )!;

  /** After the popup, the page's keys answer as with no flag at all. */
  async function answersAsWithNoFlag() {
    // A frame, in case a key that closed it landed a second press anywhere.
    await new Promise((r) => requestAnimationFrame(() => r(undefined)));
    expect(ask(), 'nothing opened again').toBeNull();
    expect(requests, 'nothing sent').toEqual([]);
    expect(window.localStorage.getItem(FLAGS_KEY) ?? '').not.toContain(REFUSED);
    await userEvent.keyboard('s');
    expect(stick().querySelectorAll('.stick__slot')).toHaveLength(1);
    await userEvent.keyboard('{Backspace}{Enter}');
    await until(() =>
      stick().textContent === 'Three letters or more.' ? true : null,
    );
  }

  test('Enter on the focused Cancel sends nothing', async () => {
    await open();
    expect(document.activeElement).toBe(cancel());
    await userEvent.keyboard('{Enter}');
    await until(() => (ask() ? null : true));
    await answersAsWithNoFlag();
  });

  test('Escape sends nothing', async () => {
    await open();
    await userEvent.keyboard('{Escape}');
    await until(() => (ask() ? null : true));
    expect(stick().textContent).toContain(REFUSAL);
    await answersAsWithNoFlag();
  });

  test('Cancel, clicked, sends nothing', async () => {
    await open();
    await userEvent.click(cancel());
    await until(() => (ask() ? null : true));
    await answersAsWithNoFlag();
  });

  test('a tap outside it sends nothing', async () => {
    const dialog = await open();
    const backdrop = dialog.parentElement!;
    await userEvent.click(backdrop, { position: { x: 5, y: 5 } });
    await until(() => (ask() ? null : true));
    await answersAsWithNoFlag();
  });

  test("a letter typed while it asks doesn't reach the well", async () => {
    await open();
    await userEvent.keyboard('s');
    expect(stick().querySelectorAll('.stick__slot')).toHaveLength(0);
    expect(ask()).not.toBeNull();
    await userEvent.keyboard('{Escape}');
    await until(() => (ask() ? null : true));
    await answersAsWithNoFlag();
  });

  for (const key of ['{Enter}', ' '] as const) {
    const name = key === ' ' ? 'Space' : 'Enter';
    test(`${name} on the focused flag opens it, as on any button; a second ${name} cancels, and nothing sends`, async () => {
      // Antoine, 23 November: Enter on the flag is the flag's, as Space is.
      // Cancel has the focus as it opens, so the same key twice cancels.
      await page.viewport(390, 800);
      mountGame('cute', 'regular');
      await refuse();
      const flag = await until(flagButton);
      // As a keyboard player gets there, so its Space is the flag's and not
      // the shuffle's (`lastMove.ts`). Safari's Tab reaches a button only
      // with Option.
      for (const tab of ['{Tab}', '{Alt>}{Tab}{/Alt}']) {
        for (let i = 0; i < 60 && document.activeElement !== flag; i++) {
          await userEvent.keyboard(tab);
        }
      }
      expect(document.activeElement, 'Tab never reached the flag').toBe(flag);
      await userEvent.keyboard(key);
      await until(ask);
      expect(document.activeElement).toBe(cancel());
      expect(stick().textContent).toContain(REFUSAL);

      await userEvent.keyboard(key);
      await until(() => (ask() ? null : true));
      expect(document.activeElement, 'focus back on the flag').toBe(
        flagButton(),
      );
      await answersAsWithNoFlag();
    });
  }

  test('typing and setting words never moves the focus to the flag', async () => {
    await page.viewport(390, 800);
    mountGame('cute', 'regular');
    await until(() => stick());
    const tiles = host!.querySelector<HTMLElement>('.case')!;
    tiles.focus();
    for (const word of [REFUSED, 'se', REFUSED, 'sure', 'rues', 'sure']) {
      await userEvent.keyboard(`${word}{Enter}`);
      await settled();
      expect(document.activeElement, `after ${word}`).not.toBe(flagButton());
      expect(document.activeElement, `after ${word}`).toBe(tiles);
    }
    await refuse();
    expect(flagButton()).not.toBeNull();
    expect(document.activeElement).toBe(tiles);
    expect(requests).toEqual([]);
  });

  test('Suggest sends it, once, and the line names it, suggested', async () => {
    await open();
    const send = [...ask()!.querySelectorAll('button')].find(
      (b) => b.textContent === 'Suggest',
    )!;
    await userEvent.click(send);
    await until(() =>
      stick().textContent === `${REFUSED}: suggested.` ? true : null,
    );
    expect(requests).toEqual(['POST']);
    expect(flagButton()).toBeNull();
  });
});
