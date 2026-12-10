import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

/*
 * The Swift vectors must say which days a payload ends, or the app's test of
 * an ended day would read it as a plain one and pass without checking the end.
 * Each vector lists its ended days beside its days, so every day keeps the
 * shape the app's test already reads.
 */
describe('the days payloads, written as Swift vectors', () => {
  const swift = () => {
    const run = spawnSync(
      process.execPath,
      ['scripts/days-payload-parity.mjs'],
      { encoding: 'utf8' },
    );
    expect(run.status).toBe(0);
    return run.stdout;
  };
  const vector = (out: string, name: string) => {
    const at = out.indexOf(`name: "${name}"`);
    expect(at).toBeGreaterThan(-1);
    return out.slice(at, out.indexOf('DaysPayloadVector(', at));
  };

  it('gives every vector its ended days', () => {
    const out = swift();
    expect(out).toContain('let ended: [Int]');
    expect(
      vector(
        out,
        'a day whose board was ended, beside one ended under another word',
      ),
    ).toContain('ended: [317]');
    expect(vector(out, 'never a day cleared, so no streak')).toContain(
      'ended: []',
    );
  });
});
