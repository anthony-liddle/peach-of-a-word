// @vitest-environment node
/**
 * The real thing, not a fake: a headless Chrome launched and shut down by the
 * helper the capture scripts use.
 *
 * At each launch Google Chrome on macOS copies its own app into a per-user
 * temp folder, and only its own shutdown deletes the copy. A Chrome that is
 * killed leaves the copy behind until the Mac restarts, and they pile up. This
 * checks that close() lets Chrome shut itself down.
 *
 * It launches a real browser, so it runs only on request: pnpm test:chrome.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { launchChrome } from './cdp.ts';

const CHROME =
  process.env.CHROME_PATH ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Where Chrome puts the copy of itself it makes at each launch. */
function cloneRoot(): string {
  const temp = execFileSync('getconf', ['DARWIN_USER_TEMP_DIR'], {
    encoding: 'utf8',
  }).trim();
  return join(dirname(temp), 'X', 'com.google.Chrome.code_sign_clone');
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw err;
  }
}

/** Polls until `ok` holds or `ms` runs out, and says which. */
async function within(ms: number, ok: () => boolean): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    if (ok()) return true;
  }
  return ok();
}

describe.skipIf(process.platform !== 'darwin' || !existsSync(CHROME))(
  'launchChrome',
  () => {
    it('close() quits Chrome and leaves no copy of it behind', async () => {
      const root = cloneRoot();
      const list = () => (existsSync(root) ? readdirSync(root) : []);
      const before = new Set(list());
      const newClones = () => list().filter((c) => !before.has(c));

      const chrome = await launchChrome();
      const pid = chrome.pid;
      try {
        expect(pid).toBeTypeOf('number');
        // Without a copy to watch, the test could pass by looking in the
        // wrong place.
        expect(newClones().length).toBeGreaterThan(0);

        await chrome.close();

        expect(await within(5000, () => !isRunning(pid!))).toBe(true);
        // The copy goes a moment after Chrome does: a helper Chrome leaves
        // behind deletes it.
        await within(5000, () => newClones().length === 0);
        expect(newClones()).toEqual([]);
      } finally {
        if (pid !== undefined && isRunning(pid)) await chrome.close();
        // A failing run must not leave the litter it reports. Only when no
        // Chrome is running at all, so a copy can't be one another Chrome
        // still needs.
        if (spawnSync('pgrep', ['-x', 'Google Chrome']).status !== 0) {
          for (const c of newClones()) {
            rmSync(join(root, c), { recursive: true, force: true });
          }
        }
      }
    }, 30_000);
  },
);
