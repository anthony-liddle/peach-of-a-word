import { afterEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { createElement, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import css from '@/index.css?raw';
import { FlagsContext, type FlagsUI } from '@/flags/context.ts';
import { createFlags } from '@/flags/flags.ts';
import type { FlagReason } from '@/flags/model.ts';
import { Reveal } from './components/Reveal.tsx';
import { YourFlags } from './components/YourFlags.tsx';
import type { TextSize } from './useTextSize.ts';
import type { Theme } from './useTheme.ts';

/**
 * The flag's look, as the app's #181 has it (Antoine, 14 December), in a real
 * browser: jsdom has no layout. In Chromium, Firefox and WebKit, at 320 and
 * 390 wide, in both themes, at the default and the largest text:
 *
 * - The card's flag: the glyph and "Flag this word" on one line, a 44px
 *   target inside the card, with more room above it than the credit has.
 * - Once flagged, its line: a 44px target inside the card, the filled flag
 *   beside the line's first words, and nothing scrolls sideways; reopened,
 *   the choices with the reason flagged ticked, and a 44px Your flags.
 * - Your flags: each word over its reason, and "· Waiting to send" whole, on
 *   the reason's line or on its own, never broken inside.
 *
 * Made-up words; the flags live in a store of their own, and every request
 * goes to a fetch held here.
 */

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  root?.unmount();
  host?.remove();
  document.getElementById('game-css')?.remove();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.textSize;
});

/** Flags in a store of their own, answered with `status.now`. */
function harness() {
  const store = new Map<string, string>();
  const status = { now: 202 };
  let n = 0;
  const flags = createFlags({
    storage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
    },
    fetch: (async () =>
      new Response(null, { status: status.now })) as unknown as typeof fetch,
    now: () => Date.UTC(2026, 6, 1),
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    version: 'test',
  });
  const ui: FlagsUI = {
    flags,
    board: { day: '2026-07-01' },
    mode: 'daily',
    openYourFlags: () => {},
  };
  const flag = async (word: string, reason: FlagReason, answer: number) => {
    status.now = answer;
    await flags.flag({ word, reason, board: { day: '2026-07-01' } });
  };
  return { ui, flag };
}

function mount(ui: FlagsUI, theme: Theme, textSize: TextSize, node: ReactNode) {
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
    root!.render(createElement(FlagsContext.Provider, { value: ui }, node)),
  );
}

function card(theme: Theme) {
  return createElement(Reveal, {
    onClose: () => {},
    theme,
    register: 'quiet',
    word: 'zorp',
    category: 'uncommon',
    status: 'ready',
    definition: 'A made-up word, for a test of the flag at the foot of a card.',
  });
}

async function until<T>(read: () => T | null | undefined): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const found = read();
    if (found) return found;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('timed out');
}

async function settled() {
  await Promise.all(
    document
      .getAnimations()
      .filter((a) => a.effect?.getTiming().iterations !== Infinity)
      .map((a) => a.finished.catch(() => undefined)),
  );
  await new Promise((r) => requestAnimationFrame(() => r(undefined)));
}

/** The lines a piece of text sits on, by their tops. */
function lines(node: Node): DOMRect[] {
  const range = document.createRange();
  range.selectNodeContents(node);
  const byTop: DOMRect[] = [];
  for (const r of range.getClientRects()) {
    if (r.width === 0) continue;
    if (!byTop.some((l) => Math.abs(l.top - r.top) < r.height / 2))
      byTop.push(r);
  }
  return byTop;
}

const rootPx = () =>
  parseFloat(getComputedStyle(document.documentElement).fontSize);

describe("the flag's look", () => {
  for (const width of [320, 390]) {
    for (const theme of ['cute', 'letterpress'] as const) {
      for (const textSize of ['regular', 'largest'] as const) {
        test(`${width}px, ${theme}, ${textSize} text: the card's flag, its line, and the choices reopened`, async () => {
          await page.viewport(width, 800);
          const { ui, flag } = harness();
          mount(ui, theme, textSize, card(theme));
          await settled();

          const dialog = document.querySelector<HTMLElement>('.reveal')!;
          const inside = (r: DOMRect, what: string) => {
            const d = dialog.getBoundingClientRect();
            expect(r.left, `${what} inside the card`).toBeGreaterThanOrEqual(
              d.left - 0.5,
            );
            expect(r.right, `${what} inside the card`).toBeLessThanOrEqual(
              d.right + 0.5,
            );
          };

          // The flag: glyph and words on one line, a 44px target, with more
          // room above it than the credit has.
          const button = await until(() =>
            document.querySelector<HTMLButtonElement>('.flag__button'),
          );
          expect(button.textContent).toBe('Flag this word');
          const b = button.getBoundingClientRect();
          expect(b.height, 'the target').toBeGreaterThanOrEqual(44);
          inside(b, 'the flag');
          const label = button.querySelector('.flag__words')!;
          const labelLines = lines(label);
          expect(labelLines, 'its words on one line').toHaveLength(1);
          const glyph = button.querySelector('svg')!.getBoundingClientRect();
          const mid = (glyph.top + glyph.bottom) / 2;
          expect(mid, 'the glyph beside its words').toBeGreaterThan(
            labelLines[0]!.top,
          );
          expect(mid).toBeLessThan(labelLines[0]!.bottom);
          expect(glyph.right).toBeLessThanOrEqual(labelLines[0]!.left);
          const credit = dialog
            .querySelector('.reveal__attribution')!
            .getBoundingClientRect();
          expect(
            labelLines[0]!.top - credit.bottom,
            'more room above it than the credit has',
          ).toBeGreaterThanOrEqual(2 * rootPx() - 0.5);

          // Flagged twice, still waiting: the longest line a card gets.
          await flag('zorp', 'not-a-word', 503);
          await flag('zorp', 'definition', 503);
          const line = await until(() =>
            document.querySelector<HTMLButtonElement>('.flag__line'),
          );
          await settled();
          expect(line.textContent).toBe(
            'Flagged: not a real word, its definition. Waiting to send.',
          );
          const l = line.getBoundingClientRect();
          expect(l.height, 'the line as a target').toBeGreaterThanOrEqual(44);
          inside(l, 'the line');
          const lineWords = lines(line.querySelector('.flag__words')!);
          const filled = line.querySelector('svg')!.getBoundingClientRect();
          const filledMid = (filled.top + filled.bottom) / 2;
          expect(
            filledMid,
            'the filled flag by the first line',
          ).toBeGreaterThan(lineWords[0]!.top);
          expect(filledMid).toBeLessThan(lineWords[0]!.bottom);
          expect(dialog.scrollWidth, 'no sideways scroll').toBeLessThanOrEqual(
            dialog.clientWidth,
          );

          // Reopened: the reasons flagged ticked, the grade still offered,
          // Your flags under Cancel.
          line.click();
          const ask = await until(() =>
            document.querySelector<HTMLElement>('.flag__ask'),
          );
          await settled();
          expect(ask.querySelectorAll('.flag__reason--flagged')).toHaveLength(
            2,
          );
          const link = ask.querySelector<HTMLButtonElement>('.flag__link')!;
          expect(link.textContent).toBe('Your flags');
          expect(
            link.getBoundingClientRect().height,
            'Your flags as a target',
          ).toBeGreaterThanOrEqual(44);
          for (const r of ask.querySelectorAll(
            'button, .flag__reason--flagged',
          ))
            inside(r.getBoundingClientRect(), r.textContent ?? '');
          expect(dialog.scrollWidth, 'no sideways scroll').toBeLessThanOrEqual(
            dialog.clientWidth,
          );
          console.log(
            `FLAG ${width} ${theme} ${textSize}: flag ${b.height.toFixed(1)} tall, line ${lineWords.length} line(s) ${l.height.toFixed(1)} tall`,
          );
        });

        test(`${width}px, ${theme}, ${textSize} text: Your flags, each word over its reason, Waiting to send whole`, async () => {
          await page.viewport(width, 800);
          const { ui, flag } = harness();
          await flag('zorp', 'definition', 202);
          await flag('ruseaser', 'not-a-word', 503);
          await flag('ruseaser', 'more-common', 503);
          mount(
            ui,
            theme,
            textSize,
            createElement(YourFlags, { onClose: () => {}, overCard: false }),
          );
          await settled();
          const dialog = document.querySelector<HTMLElement>('.your-flags')!;
          const rows = [...dialog.querySelectorAll('li')];
          expect(rows).toHaveLength(3);
          for (const row of rows) {
            const word = row.querySelector('.flag__word')!;
            const reason = row.querySelector('.flag__reason-line')!;
            expect(
              word.getBoundingClientRect().bottom,
              'the word over its reason',
            ).toBeLessThanOrEqual(reason.getBoundingClientRect().top + 0.5);
            const take = row.querySelector('button')!.getBoundingClientRect();
            expect(take.height, 'Take back as a target').toBeGreaterThanOrEqual(
              44,
            );
            const waiting = row.querySelector('.flag__waiting');
            if (waiting) {
              expect(
                lines(waiting),
                '"Waiting to send" never broken inside',
              ).toHaveLength(1);
              // Beside the reason, after the dot, with room for it; on a
              // line of its own, without it, as the app's row: the dot is
              // drawn outside the piece, where the line clips it.
              const w = waiting.getBoundingClientRect();
              const said = reason.querySelector('.flag__reason-words')!;
              const r = said.getBoundingClientRect();
              const own = w.top >= r.bottom - 0.5;
              if (own) {
                expect(
                  Math.abs(w.left - reason.getBoundingClientRect().left),
                  'on its own line, at the line start',
                ).toBeLessThanOrEqual(0.5);
                expect(
                  getComputedStyle(reason).overflowX,
                  'the dot clipped at the line start',
                ).not.toBe('visible');
              } else {
                expect(
                  w.left - r.right,
                  'room for the dot between the reason and the wait',
                ).toBeGreaterThanOrEqual(8);
              }
              console.log(
                `WAITING ${width} ${theme} ${textSize}: ${own ? 'own line' : 'beside'}`,
              );
            }
          }
          expect(
            rows.filter((r) => r.querySelector('.flag__waiting')),
          ).toHaveLength(2);
          expect(dialog.scrollWidth, 'no sideways scroll').toBeLessThanOrEqual(
            dialog.clientWidth,
          );
        });
      }
    }
  }
});
