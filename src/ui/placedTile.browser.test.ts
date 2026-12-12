import { afterEach, describe, expect, test } from 'vitest';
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
import { Game } from './Game.tsx';
import { appearanceStore } from './useAppearance.ts';
import type { Theme } from './useTheme.ts';

/**
 * A placed tile, as a browser draws it, with color-mix() and without it
 * (fix 10 of the accessibility report). With it, the tile's face and edge dim
 * to 0.32 in their colours and the letter is drawn whole in --placed-letter,
 * which `appearanceContrast.test.ts` holds at 3:1. Without it, the tile keeps
 * the dim it had before the fix, the whole tile at 0.32 (Antoine, 11
 * December): iPhones that can't update past iOS 15 still play in Safari 15,
 * and a clear face with a coloured edge could read as a tile still to tap.
 *
 * A browser without color-mix() is stood in for by renaming the function in
 * the game's stylesheet, so every engine takes the path an old one would: the
 * `@supports not` test passes, and a declaration that uses it is dropped
 * where the page is drawn.
 */
const WORDS = ['serenade', 'sea', 'near'];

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

function store(): KeyValueStore {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
  };
}

type Look = 'light' | 'dark';
const LOOKS: [Theme, Look][] = [
  ['letterpress', 'light'],
  ['cute', 'light'],
  ['cute', 'dark'],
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

function mount(theme: Theme, look: Look, stylesheet: string) {
  const style = document.createElement('style');
  style.id = 'game-css';
  style.textContent = stylesheet;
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
        rush: false,
        data: fakeData(),
        audio: new NullAudioEngine(),
        storage: new GameStorage(store()),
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

/** The first tile, placed, once its settling in has finished. */
async function placed(): Promise<HTMLButtonElement> {
  const tile = await until(() =>
    host!.querySelector<HTMLButtonElement>('.case .sort'),
  );
  tile.click();
  await until(() => tile.disabled);
  await Promise.all(tile.getAnimations().map((a) => a.finished));
  return tile;
}

/** A computed colour as [r, g, b, a], in 0 to 255 and 0 to 1. */
function rgba(value: string): number[] {
  const legacy = value.match(/^rgba?\(([^)]+)\)$/);
  if (legacy) {
    const [r, g, b, a] = legacy[1]!.split(/[\s,/]+/).filter(Boolean);
    return [Number(r), Number(g), Number(b), a === undefined ? 1 : Number(a)];
  }
  const srgb = value.match(/^color\(srgb ([^)]+)\)$/);
  if (srgb) {
    const [r, g, b, a] = srgb[1]!.split(/[\s/]+/).filter(Boolean);
    return [
      Number(r) * 255,
      Number(g) * 255,
      Number(b) * 255,
      a === undefined ? 1 : Number(a),
    ];
  }
  throw new Error(`A colour this test can't read: ${value}`);
}

/** The colour a token is, here, in this theme and appearance. */
function token(name: string): number[] {
  const probe = document.createElement('span');
  probe.style.color = `var(${name})`;
  host!.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return rgba(colour);
}

/** `actual` is `name` at `alpha`, to within a level a channel. */
function expectToken(
  actual: string,
  name: string,
  alpha: number,
  what: string,
) {
  const [r, g, b, a] = rgba(actual);
  const [tr, tg, tb] = token(name);
  const said = `${what}: ${actual}, not ${name} at ${alpha}`;
  expect(Math.abs(r! - tr!), said).toBeLessThanOrEqual(1);
  expect(Math.abs(g! - tg!), said).toBeLessThanOrEqual(1);
  expect(Math.abs(b! - tb!), said).toBeLessThanOrEqual(1);
  expect(a!, said).toBeCloseTo(alpha, 2);
}

describe('a placed tile', () => {
  for (const [theme, look] of LOOKS) {
    test(`${theme}, ${look}, with color-mix(): its face and edge dim to 0.32, and its letter is whole`, async () => {
      mount(theme, look, css);
      const tile = await placed();
      const drawn = getComputedStyle(tile);
      expect(drawn.opacity, 'the tile').toBe('1');
      expectToken(drawn.backgroundColor, '--paper-deep', 0.32, 'the face');
      expectToken(drawn.borderTopColor, '--tile-edge', 0.32, 'the edge');
      expectToken(drawn.color, '--placed-letter', 1, 'the letter');
      expect(getComputedStyle(tile, '::after').opacity, 'the foot').toBe(
        '0.32',
      );
    });

    test(`${theme}, ${look}, without color-mix(): the whole tile dims to 0.32, as it did before`, async () => {
      expect(css).toContain('color-mix(');
      mount(theme, look, css.replaceAll('color-mix(', 'colour-mix('));
      const tile = await placed();
      const drawn = getComputedStyle(tile);
      expect(drawn.opacity, 'the tile').toBe('0.32');
      expectToken(drawn.backgroundColor, '--paper-deep', 1, 'the face');
      expectToken(drawn.borderTopColor, '--tile-edge', 1, 'the edge');
      expectToken(drawn.color, '--ink-faint', 1, 'the letter');
      expect(getComputedStyle(tile, '::after').opacity, 'the foot').toBe('1');
    });
  }
});
