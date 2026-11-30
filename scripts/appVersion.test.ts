// @vitest-environment node
/**
 * The version a flag carries, which `vite.config.ts` takes from the commit a
 * build is made from.
 *
 * Vercel sets `VERCEL_GIT_COMMIT_SHA` on a build from git. A build sent from
 * its CLI gets the variable set to an empty string instead. An empty version
 * fails the flag's own check in `src/flags/wire.ts`, and the device drops a
 * flag that fails it, without a word. So a preview made from the CLI dropped
 * every flag made on it, where it should have kept each one waiting. Found on
 * 30 November by diffing such a preview's bundle against production's.
 */
import { afterEach, describe, expect, it } from 'vitest';
import viteConfig from '../vite.config.ts';
import { checkFlag } from '../src/flags/wire.ts';

const SHA = 'VERCEL_GIT_COMMIT_SHA';
const before = process.env[SHA];

afterEach(() => {
  if (before === undefined) delete process.env[SHA];
  else process.env[SHA] = before;
});

/** The version a build makes with this commit ID, or with none. */
function versionFor(sha: string | undefined): string {
  if (sha === undefined) delete process.env[SHA];
  else process.env[SHA] = sha;
  const define = viteConfig({ command: 'serve', mode: 'development' }).define;
  return JSON.parse(String(define?.__APP_VERSION__)) as string;
}

/** A flag as the device would send it, carrying this version. */
function flagWith(version: string) {
  return {
    id: '00000000-0000-4000-8000-000000000000',
    word: 'zzqqz',
    day: '2026-11-01',
    reason: 'definition',
    platform: 'web',
    version,
  };
}

describe("a flag's version", () => {
  it('is the first seven characters of the commit a build is made from', () => {
    expect(versionFor('2da68248abfcabc4440882cc81d92ed95ee26697')).toBe(
      '2da6824',
    );
  });

  it('is dev for a build with no commit', () => {
    expect(versionFor(undefined)).toBe('dev');
  });

  it("is dev for a build from Vercel's CLI, whose commit is empty", () => {
    expect(versionFor('')).toBe('dev');
  });

  it("passes the flag's own check on a build from Vercel's CLI", () => {
    expect(checkFlag(flagWith(versionFor('')), '2026-01-01')).not.toBeNull();
  });
});
