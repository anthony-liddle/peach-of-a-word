import { afterEach, describe, expect, test } from 'vitest';
import { page, server, userEvent } from 'vitest/browser';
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
import type { Theme } from './useTheme.ts';
import { browserLock } from '@/rush/lock.ts';
import { Game } from './Game.tsx';

/**
 * Space shuffles the letters while the board or a run is taking them (Bea, 6
 * December). A button or a link the player has moved onto keeps its Space:
 * the button is pressed, as it was, and a link leaves the page to scroll.
 *
 * Whether Space presses a button, scrolls the page or does nothing is the
 * browser's to decide, and jsdom presses no keys, so this runs in Chromium,
 * Firefox and WebKit. Shuffles are counted at the audio engine, where every
 * press makes its sound: `reassure` repeats its letters, so a shuffled rack
 * can read as it did.
 *
 * On a board of `reassure`: RES is a Mythic find, SURE and EASE are in the set.
 */
const COMMON = ['reassure', 'sure', 'ease'];
const MYTHIC = ['reseaus', 'res'];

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

function freshStore(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

/** A browser on its second day, so today starts with the run offered. */
function secondDay(): KeyValueStore {
  const store = freshStore();
  new GameStorage(store).saveDayProgress(
    dayIndex(new Date(), STORAGE_EPOCH) - 1,
    'reassure',
    [],
  );
  return store;
}

/** Counts the shuffles: each press of Shuffle, by any key or button, is one. */
class CountingAudio extends NullAudioEngine {
  shuffles = 0;
  override playShuffle(): void {
    this.shuffles++;
  }
}

let root: Root | null = null;
let host: HTMLElement | null = null;
let audio = new CountingAudio();

afterEach(async () => {
  // A run still going pauses as the page is left, and lets its lock go.
  window.dispatchEvent(new Event('pagehide'));
  root?.unmount();
  host?.remove();
  root = null;
  host = null;
  document.getElementById('game-css')?.remove();
  delete document.documentElement.dataset.theme;
  window.scrollTo(0, 0);
  // Or the next test's run finds it going in another tab.
  const gaveUp = new AbortController();
  const free = browserLock()?.whenFree(gaveUp.signal);
  if (!free) return;
  const late = setTimeout(() => gaveUp.abort(), 3000);
  await Promise.race([
    free,
    new Promise((_, no) =>
      gaveUp.signal.addEventListener('abort', () =>
        no(new Error("a run's lock was still held after the test")),
      ),
    ),
  ]);
  clearTimeout(late);
});

function mountGame({
  theme = 'cute',
  rush = false,
}: { theme?: Theme; rush?: boolean } = {}) {
  const style = document.createElement('style');
  style.id = 'game-css';
  style.textContent = css;
  document.head.append(style);
  document.documentElement.dataset.theme = theme;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  audio = new CountingAudio();
  flushSync(() =>
    root!.render(
      createElement(Game, {
        rush,
        data: fakeData(),
        audio,
        storage: new GameStorage(rush ? secondDay() : freshStore()),
      }),
    ),
  );
}

async function until<T>(
  read: () => T | null | undefined | false,
  why = 'timed out',
): Promise<T> {
  for (let i = 0; i < 300; i++) {
    const found = read();
    if (found) return found;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(why);
}

const settle = () => new Promise((r) => setTimeout(r, 400));
const tiles = () => host!.querySelector<HTMLElement>('.case')!;
const slots = () =>
  [...host!.querySelectorAll('.stick__slot')]
    .map((s) => s.textContent)
    .join('');
const runSlots = () =>
  [...host!.querySelectorAll('.board--run .stick__slot')]
    .map((s) => s.textContent)
    .join('');
const card = () => host!.querySelector('[role="dialog"]');
const button = (name: string) =>
  [...host!.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent)?.trim() === name,
  );
const control = (name: string) =>
  [...host!.querySelectorAll<HTMLButtonElement>('.controls button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent)?.trim() === name,
  )!;
const pickWord = () => control('Pick word');
const chip = (word: string) =>
  [...host!.querySelectorAll<HTMLButtonElement>('.found__word')].find(
    (b) => b.querySelector('.found__wordtext')!.textContent === word,
  );

/**
 * Tab to `el`, as a keyboard player gets there. Safari's Tab reaches fields
 * and links only, unless its reader asks for every item; Option-Tab reaches
 * every button. WebKit here keeps Safari's default, so it goes on with that.
 */
async function tabTo(el: Element) {
  for (const key of ['{Tab}', '{Alt>}{Tab}{/Alt}']) {
    for (let i = 0; i < 60 && document.activeElement !== el; i++) {
      await userEvent.keyboard(key);
    }
  }
  expect(document.activeElement, 'Tab never reached it').toBe(el);
}

/** The board at the top of a page taller than the screen, as on a phone. */
async function phoneBoard() {
  await page.viewport(375, 600);
  mountGame();
  await until(tiles);
  window.scrollTo(0, 0);
  await settle();
}

describe('Space shuffles while the board takes letters', () => {
  test('on the tiles: one shuffle, the word kept, and the page stays put', async () => {
    await phoneBoard();
    tiles().focus({ preventScroll: true });
    await userEvent.keyboard('su');
    await userEvent.keyboard(' ');
    await settle();
    expect(audio.shuffles, 'shuffles').toBe(1);
    expect(slots(), 'the word in the well').toBe('su');
    expect(window.scrollY, 'Space scrolled the page').toBe(0);
  });

  test('with nothing focused: one shuffle, and the page stays put', async () => {
    await phoneBoard();
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.keyboard(' ');
    await settle();
    expect(audio.shuffles, 'shuffles').toBe(1);
    expect(window.scrollY, 'Space scrolled the page').toBe(0);
  });

  test('Shift and Space shuffles too, rather than scrolling', async () => {
    await phoneBoard();
    window.scrollTo(0, 200);
    await settle();
    await userEvent.keyboard('{Shift>} {/Shift}');
    await settle();
    expect(audio.shuffles, 'shuffles').toBe(1);
    expect(window.scrollY, 'Shift and Space scrolled the page').toBe(200);
  });

  test('held down, it shuffles once', async () => {
    await phoneBoard();
    tiles().focus({ preventScroll: true });
    await userEvent.keyboard('[Space>4/]');
    expect(audio.shuffles, 'shuffles').toBe(1);
  });

  for (const modifier of ['Control', 'Meta', 'Alt']) {
    test(`${modifier} and Space is left to the browser`, async () => {
      await phoneBoard();
      tiles().focus({ preventScroll: true });
      await userEvent.keyboard(`{${modifier}>} {/${modifier}}`);
      expect(audio.shuffles, 'shuffles').toBe(0);
    });
  }
});

describe('a button the keyboard moved onto keeps its Space', () => {
  test('Shuffle: one shuffle, not two', async () => {
    await page.viewport(1024, 900);
    mountGame();
    await tabTo(control('Shuffle'));
    await userEvent.keyboard(' ');
    expect(audio.shuffles, 'shuffles').toBe(1);
  });

  test('Pick word: the word is set, and nothing shuffles', async () => {
    await page.viewport(1024, 900);
    mountGame();
    await userEvent.keyboard('res');
    await tabTo(pickWord());
    await userEvent.keyboard(' ');
    await until(() => chip('res'), 'Space did not set RES');
    expect(audio.shuffles, 'shuffles').toBe(0);
  });

  test('Delete: a letter goes, and nothing shuffles', async () => {
    await page.viewport(1024, 900);
    mountGame();
    await userEvent.keyboard('sure');
    await tabTo(control('Delete last letter'));
    await userEvent.keyboard(' ');
    expect(slots(), 'the word in the well').toBe('sur');
    expect(audio.shuffles, 'shuffles').toBe(0);
  });

  test('a letter tile: its letter goes in, and nothing shuffles', async () => {
    await page.viewport(1024, 900);
    mountGame();
    const tile = tiles().querySelector<HTMLButtonElement>('.sort')!;
    const letter = tile.textContent;
    await tabTo(tile);
    await userEvent.keyboard(' ');
    expect(slots(), 'the word in the well').toBe(letter);
    expect(audio.shuffles, 'shuffles').toBe(0);
  });

  test("a chip: its card opens, and again when it's closed by Escape", async () => {
    await page.viewport(1024, 900);
    mountGame();
    await userEvent.keyboard('res{Enter}');
    const res = await until(() => chip('res'));
    await tabTo(res);
    await userEvent.keyboard(' ');
    await until(card, "Space did not open the chip's card");
    await userEvent.keyboard('{Escape}');
    await until(() => (card() ? null : true));
    expect(document.activeElement, 'focus after Escape').toBe(res);
    await userEvent.keyboard(' ');
    await until(card, "Space did not open the chip's card again");
    expect(audio.shuffles, 'shuffles').toBe(0);
  });

  test('a link: Space scrolls the page, as it did, and nothing shuffles', async () => {
    await phoneBoard();
    const link = host!.querySelector<HTMLAnchorElement>('a[href]')!;
    await tabTo(link);
    window.scrollTo(0, 0);
    await settle();
    await userEvent.keyboard(' ');
    await settle();
    expect(audio.shuffles, 'shuffles').toBe(0);
    // Waited for, not given a fixed time: on main's CI (12 December) WebKit
    // hadn't scrolled yet 400 ms after Space. Nothing shuffling is still
    // read after the fixed wait, since nothing can't be waited for.
    await until(
      () => window.scrollY > 0,
      'Space on a link never scrolled the page',
    );
  });
});

describe("where Space doesn't shuffle", () => {
  test("with a word's card open", async () => {
    await page.viewport(1024, 900);
    mountGame();
    await userEvent.keyboard('res{Enter}');
    const res = await until(() => chip('res'));
    await tabTo(res);
    await userEvent.keyboard('{Enter}');
    await until(card);
    await userEvent.keyboard(' ');
    expect(audio.shuffles, 'shuffles').toBe(0);
  });

  test('with Settings open', async () => {
    await page.viewport(1024, 900);
    mountGame();
    await tabTo(host!.querySelector('.settings__button')!);
    await userEvent.keyboard('{Enter}');
    await until(() => host!.querySelector('.settings__panel'));
    await userEvent.keyboard(' ');
    expect(audio.shuffles, 'shuffles').toBe(0);
  });

  test("with the crown's card open; then, once it closes, under the completion card", async () => {
    await page.viewport(390, 900);
    mountGame();
    tiles().focus({ preventScroll: true });
    await userEvent.keyboard('sure{Enter}ease{Enter}reassure{Enter}');
    await until(card, "the crown's card did not open");
    await userEvent.keyboard(' ');
    expect(audio.shuffles, "shuffles under the crown's card").toBe(0);
    await userEvent.keyboard('{Escape}');
    await until(() => (card() ? null : true));
    await until(() => host!.querySelector('.edition'), 'no completion card');
    // The completion card isn't a dialog: play goes on under it, letters
    // and Space alike.
    tiles().focus({ preventScroll: true });
    await userEvent.keyboard(' ');
    expect(audio.shuffles, 'shuffles under the completion card').toBe(1);
  });
});

describe('Space in Peach rush', () => {
  /** Today's start, with the run offered: Play, and the run's button. */
  async function start() {
    await page.viewport(390, 900);
    mountGame({ rush: true });
    return until(() => host!.querySelector<HTMLElement>('.start__rush'));
  }

  /** The run's tiles are blank until its clock runs. */
  const lettersShow = () =>
    host!.querySelector('.board--run .case button')?.textContent;

  /** The run, open on its ready screen. */
  async function ready() {
    (await start()).click();
    await until(() => host!.querySelector('.board--run'));
    return until(() => button('Start'));
  }

  /** The run, going. */
  async function running() {
    (await ready()).click();
    await until(lettersShow);
    await until(() =>
      document.activeElement?.closest('.board--run .case') ? true : null,
    );
  }

  test('on the start, nothing shuffles', async () => {
    await start();
    await userEvent.keyboard(' ');
    expect(audio.shuffles, 'shuffles').toBe(0);
  });

  test('on the ready screen, nothing shuffles; Space presses Start, which has the focus, as Enter does', async () => {
    const startButton = await ready();
    await until(() => (document.activeElement === startButton ? true : null));
    await userEvent.keyboard(' ');
    await until(lettersShow, 'Space did not press Start, which has the focus');
    expect(audio.shuffles, 'shuffles').toBe(0);
  });

  test('while it runs: one shuffle, the word kept', async () => {
    await running();
    await userEvent.keyboard('su');
    await userEvent.keyboard(' ');
    expect(audio.shuffles, 'shuffles').toBe(1);
    expect(runSlots(), "the word in the run's well").toBe('su');
  });

  test('while paused, nothing shuffles', async () => {
    await running();
    window.dispatchEvent(new Event('pagehide'));
    const resume = await until(() => button('Resume'));
    await until(() => (document.activeElement === resume ? true : null));
    // Resume has the focus, so Space presses it, as Enter does: the run goes
    // on, unshuffled.
    await userEvent.keyboard(' ');
    await until(lettersShow, 'Space did not press Resume, which has the focus');
    expect(audio.shuffles, 'shuffles').toBe(0);
  });

  test('once it has ended, nothing shuffles', async () => {
    await running();
    await userEvent.click(button('End')!);
    const end = await until(() =>
      host!.querySelector<HTMLButtonElement>('.endask .btn--utility'),
    );
    await userEvent.click(end);
    await until(() => (host!.querySelector('.endask') ? null : true));
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.keyboard(' ');
    expect(audio.shuffles, 'shuffles').toBe(0);
  });
});

describe('Shuffle names its key, for the eye and for a screen reader', () => {
  const named = (shuffle: Element) => {
    expect(shuffle.getAttribute('title')).toBe('Space');
    expect(shuffle.getAttribute('aria-keyshortcuts')).toBe('Space');
  };

  for (const theme of ['cute', 'letterpress'] as const) {
    test(`on the board, in ${theme}`, async () => {
      await page.viewport(390, 900);
      mountGame({ theme });
      named(control('Shuffle'));
    });

    test(`in the run, in ${theme}`, async () => {
      await page.viewport(390, 900);
      mountGame({ theme, rush: true });
      (
        await until(() => host!.querySelector<HTMLElement>('.start__rush'))
      ).click();
      // On the ready screen: the run's controls are in the page, hidden
      // until Start.
      named(
        await until(() =>
          [...host!.querySelectorAll('.board--run .controls button')].find(
            (b) => b.textContent === 'Shuffle',
          ),
        ),
      );
    });
  }
});

/**
 * Pressing a button with a mouse or a finger leaves the focus on it, in
 * Chromium and Firefox, and Space would press it again, though the player
 * never moved onto it by keyboard. So Space is the shuffle's there, until the
 * player moves by Tab.
 */
describe('a button pressed by pointer leaves Space to the shuffle', () => {
  test('Pick word, pressed and slid off: Space shuffles and sets nothing', async () => {
    await page.viewport(1024, 900);
    mountGame();
    tiles().focus({ preventScroll: true });
    await userEvent.keyboard('res');
    const pick = pickWord();
    await userEvent.dragAndDrop(pick, host!.querySelector('.found')!);
    // Chromium and Firefox focus a button on a press. Safari doesn't, on a
    // Mac; WebKit on Linux, as CI runs it, does.
    if (server.browser !== 'webkit') {
      expect(document.activeElement, 'focus after the press').toBe(pick);
    }
    await userEvent.keyboard(' ');
    await settle();
    expect(audio.shuffles, 'shuffles').toBe(1);
    expect(slots(), 'the word in the well').toBe('res');
    expect(chip('res'), 'Space set RES').toBeUndefined();
  });

  test('Delete, clicked: Space shuffles and deletes nothing', async () => {
    await page.viewport(1024, 900);
    mountGame();
    await userEvent.keyboard('surer');
    await userEvent.click(control('Delete last letter'));
    expect(slots(), 'the click deleted a letter').toBe('sure');
    await userEvent.keyboard(' ');
    expect(audio.shuffles, 'shuffles').toBe(1);
    expect(slots(), 'the word in the well').toBe('sure');
  });

  test('Delete, clicked, then a letter typed: Space still shuffles', async () => {
    // Chromium marks a clicked button :focus-visible once the player types,
    // so that mark is read as the focus arrives, not as Space is pressed.
    await page.viewport(1024, 900);
    mountGame();
    await userEvent.keyboard('surer');
    await userEvent.click(control('Delete last letter'));
    await userEvent.keyboard('a');
    expect(slots(), 'the word in the well').toBe('surea');
    await userEvent.keyboard(' ');
    expect(audio.shuffles, 'shuffles').toBe(1);
    expect(slots(), 'the word in the well').toBe('surea');
  });

  test('a letter tile, clicked, then the well cleared: Space shuffles and adds nothing', async () => {
    await page.viewport(1024, 900);
    mountGame();
    await userEvent.click(tiles().querySelector<HTMLButtonElement>('.sort')!);
    await userEvent.keyboard('{Escape}');
    expect(slots(), 'Escape cleared the well').toBe('');
    await userEvent.keyboard(' ');
    expect(audio.shuffles, 'shuffles').toBe(1);
    expect(slots(), 'Space added a letter').toBe('');
  });

  test("a chip's card, opened and closed by mouse: Space shuffles and opens nothing", async () => {
    await page.viewport(1024, 900);
    mountGame();
    await userEvent.keyboard('res{Enter}');
    const res = await until(() => chip('res'));
    await userEvent.click(res);
    await until(card);
    await userEvent.click(host!.querySelector<HTMLElement>('.reveal__close')!);
    await until(() => (card() ? null : true));
    await userEvent.keyboard(' ');
    expect(audio.shuffles, 'shuffles').toBe(1);
    expect(card(), 'Space opened the card').toBeNull();
  });

  test('after a click, Tab onto Pick word: Space sets the word', async () => {
    await page.viewport(1024, 900);
    mountGame();
    await userEvent.click(control('Shuffle'));
    await userEvent.keyboard('res');
    await tabTo(pickWord());
    await userEvent.keyboard(' ');
    await until(() => chip('res'), 'Space did not set RES');
    expect(audio.shuffles, 'shuffles: the click only').toBe(1);
  });
});

/**
 * Where the browser marks a button's focus :focus-visible as it arrives, the
 * player came by keyboard, whatever the last press was: an arrow key, Escape
 * giving the focus back, or a screen reader moving it, as the browser judges.
 */
describe('a button the browser marks as reached by keyboard keeps its Space', () => {
  test('after a click, an arrow key moves the focus to a button: Space presses it', async () => {
    await page.viewport(1024, 900);
    mountGame();
    // Two buttons whose arrow key moves the focus between them, as a
    // toolbar's would. Nothing on the board moves the focus by arrow yet.
    const [a, b] = ['A', 'B'].map((text) => {
      const button = document.createElement('button');
      button.textContent = text;
      return button;
    }) as [HTMLButtonElement, HTMLButtonElement];
    let pressed = 0;
    b.addEventListener('click', () => pressed++);
    const arrow = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') b.focus();
    };
    window.addEventListener('keydown', arrow);
    document.body.prepend(a, b);
    try {
      await userEvent.click(a);
      await userEvent.keyboard('{ArrowRight}');
      expect(document.activeElement, 'focus after the arrow').toBe(b);
      await userEvent.keyboard(' ');
      expect(pressed, 'Space pressed the button').toBe(1);
      expect(audio.shuffles, 'shuffles').toBe(0);
    } finally {
      window.removeEventListener('keydown', arrow);
      a.remove();
      b.remove();
    }
  });

  test("a chip's card, opened by mouse and closed by Escape", async () => {
    await page.viewport(1024, 900);
    mountGame();
    await userEvent.keyboard('res{Enter}');
    const res = await until(() => chip('res'));
    await userEvent.click(res);
    await until(card);
    await userEvent.keyboard('{Escape}');
    await until(() => (card() ? null : true));
    expect(document.activeElement, 'focus after Escape').toBe(res);
    await userEvent.keyboard(' ');
    if (server.browser === 'firefox') {
      // Firefox doesn't mark the focus a card gives back, and the last move
      // was the click: the shuffle's.
      expect(audio.shuffles, 'shuffles').toBe(1);
      expect(card(), 'Space opened the card').toBeNull();
    } else {
      await until(card, "Space did not open the chip's card again");
      expect(audio.shuffles, 'shuffles').toBe(0);
    }
  });
});
