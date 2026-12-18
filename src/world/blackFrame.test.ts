import { describe, expect, it } from 'vitest';
import { allBlack, BLACK_STREAK, feedBlack, sampleRow } from './blackFrame';

describe('black-frame watchdog', () => {
  const px = (vals: number[][]) => Uint8Array.from(vals.flatMap((v) => [...v, 255]));

  it('detects an all-black readback', () => {
    expect(
      allBlack(
        px([
          [0, 0, 0],
          [1, 2, 0],
          [0, 0, 0],
        ]),
      ),
    ).toBe(true);
  });

  it('a dark night scene is not black', () => {
    expect(
      allBlack(
        px([
          [0, 0, 0],
          [8, 12, 30],
          [0, 0, 0],
        ]),
      ),
    ).toBe(false);
  });

  it('needs a streak, and resets on a good frame', () => {
    const s = { count: 0 };
    const hits: boolean[] = [];
    for (let i = 0; i < BLACK_STREAK - 1; i++) hits.push(feedBlack(s, true));
    hits.push(feedBlack(s, false));
    for (let i = 0; i < BLACK_STREAK; i++) hits.push(feedBlack(s, true));
    hits.push(feedBlack(s, true)); // fires once, not on every later frame
    expect(hits.filter(Boolean)).toHaveLength(1);
    expect(hits[hits.length - 2]).toBe(true);
  });

  it('samples the middle row, flipped to the GL origin and inside the canvas', () => {
    expect(sampleRow(100)).toBe(50);
    expect(sampleRow(1)).toBe(0);
    expect(sampleRow(1001)).toBeLessThan(1001);
  });

  it('empty input is never black', () => {
    expect(allBlack(new Uint8Array(0))).toBe(false);
  });
});
