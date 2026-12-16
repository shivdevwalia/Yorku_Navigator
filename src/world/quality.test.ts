import { describe, expect, it } from 'vitest';
import {
  createSampler,
  initialQuality,
  parseQuality,
  shouldDowngrade,
  stepSampler,
} from './quality';

describe('quality', () => {
  it('parses ?quality=', () => {
    expect(parseQuality('low')).toBe('low');
    expect(parseQuality('high')).toBe('high');
    expect(parseQuality('ultra')).toBeNull();
    expect(parseQuality(null)).toBeNull();
  });

  it('the URL pins the quality, whatever the core count', () => {
    expect(initialQuality('?quality=high', 2)).toEqual({ quality: 'high', pinned: true });
    expect(initialQuality('?quality=low', 16)).toEqual({ quality: 'low', pinned: true });
  });

  it('starts Low on machines with few cores, High otherwise or when unknown', () => {
    expect(initialQuality('', 4)).toEqual({ quality: 'low', pinned: false });
    expect(initialQuality('', 8)).toEqual({ quality: 'high', pinned: false });
    expect(initialQuality('?debug', undefined)).toEqual({ quality: 'high', pinned: false });
  });

  it('downgrades on a slow median, ignoring a few hitches and short samples', () => {
    const smooth = Array.from({ length: 60 }, () => 1 / 60);
    const slow = Array.from({ length: 60 }, () => 1 / 30);
    const hitchy = [...smooth.slice(0, 55), 0.5, 0.5, 0.5, 0.5, 0.5];
    expect(shouldDowngrade(smooth)).toBe(false);
    expect(shouldDowngrade(slow)).toBe(true);
    expect(shouldDowngrade(hitchy)).toBe(false);
    expect(shouldDowngrade(slow.slice(0, 5))).toBe(false);
  });
});

describe('quality sampler (intro-aware)', () => {
  const run = (
    s: ReturnType<typeof createSampler>,
    seconds: number,
    dt: number,
    paused: boolean,
  ) => {
    let down = false;
    for (let t = 0; t < seconds; t += dt) down = stepSampler(s, dt, paused) || down;
    return down;
  };

  it('does not sample during a slow intro, then judges only post-intro frames', () => {
    const s = createSampler();
    // 12 s of slow intro frames would have downgraded under the old clock.
    expect(run(s, 12, 1 / 20, true)).toBe(false);
    expect(s.done).toBe(false);
    expect(s.t).toBe(0);
    // Gameplay is smooth: warm-up 2 s + 3 s window, no downgrade.
    expect(run(s, 6, 1 / 60, false)).toBe(false);
    expect(s.done).toBe(true);
  });

  it('downgrades when the post-intro frames are slow', () => {
    const s = createSampler();
    run(s, 5, 1 / 60, true);
    expect(run(s, 6, 1 / 20, false)).toBe(true);
  });

  it('restarts the window if paused again mid-sample', () => {
    const s = createSampler();
    run(s, 3, 1 / 60, false);
    expect(s.frames.length).toBeGreaterThan(0);
    run(s, 0.1, 1 / 60, true);
    expect(s.frames.length).toBe(0);
  });
});
