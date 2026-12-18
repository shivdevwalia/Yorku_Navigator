import { describe, expect, it } from 'vitest';
import {
  type AutoAction,
  type AutoContext,
  canvasDpr,
  createAutoSampler,
  decide,
  HITCH_S,
  MAX_DPR_STEP,
  MIN_DPR,
  SETTLE_S,
  stepAuto,
} from './autoQuality';

describe('canvasDpr', () => {
  it('uses the device ratio when the canvas is small', () => {
    expect(canvasDpr(1280, 720, 1, 1.5, 2.4e6)).toBe(1);
    expect(canvasDpr(400, 800, 3, 1.5, 2.4e6)).toBe(1.5);
  });

  it('caps the total pixels on big screens', () => {
    const d = canvasDpr(2560, 1300, 1.5, 1.5, 2.4e6); // the QA's 3840×1950 device-pixel canvas
    expect(2560 * 1300 * d * d).toBeLessThanOrEqual(2.4e6);
    expect(d).toBeGreaterThanOrEqual(MIN_DPR);
  });

  it('steps down with dprStep and never goes below the minimum', () => {
    const a = canvasDpr(1600, 900, 1.25, 1.5, 4e6, 0);
    const b = canvasDpr(1600, 900, 1.25, 1.5, 4e6, 1);
    const c = canvasDpr(1600, 900, 1.25, 1.5, 4e6, MAX_DPR_STEP);
    expect(b).toBeLessThan(a);
    expect(c).toBeLessThan(b);
    expect(canvasDpr(8000, 8000, 1, 1, 1e5, MAX_DPR_STEP)).toBe(MIN_DPR);
  });

  it('survives bad inputs', () => {
    expect(canvasDpr(0, 0, NaN, 1.5, 2e6)).toBeGreaterThanOrEqual(MIN_DPR);
    expect(canvasDpr(800, 600, 1, 1.5, 2e6, 99)).toBeGreaterThanOrEqual(MIN_DPR);
  });
});

describe('decide', () => {
  const ctx = (o: Partial<AutoContext> = {}): AutoContext => ({
    quality: 'high',
    dprStep: 0,
    pixels: 2e6,
    ...o,
  });
  it('keeps going when fast enough', () => {
    expect(decide(1 / 60, ctx())).toBe('none');
    expect(decide(1 / 30, ctx({ quality: 'low' }))).toBe('none');
  });
  it('lowers the resolution first, then drops to Low', () => {
    expect(decide(1 / 30, ctx())).toBe('lowerDpr');
    expect(decide(1 / 30, ctx({ dprStep: MAX_DPR_STEP }))).toBe('low');
    expect(decide(1 / 30, ctx({ pixels: 5e5 }))).toBe('low');
  });
  it('goes straight to Low when very slow', () => {
    expect(decide(1 / 8, ctx())).toBe('low');
  });
  it('on Low only lowers the resolution, and stops at the floor', () => {
    expect(decide(1 / 20, ctx({ quality: 'low' }))).toBe('lowerDpr');
    expect(decide(1 / 20, ctx({ quality: 'low', dprStep: MAX_DPR_STEP }))).toBe('none');
  });
});

describe('stepAuto', () => {
  const ctx: AutoContext = { quality: 'high', dprStep: 0, pixels: 2e6 };
  const run = (
    s: ReturnType<typeof createAutoSampler>,
    seconds: number,
    dt: number,
    paused = false,
    c = ctx,
  ): AutoAction[] => {
    const out: AutoAction[] = [];
    for (let t = 0; t < seconds; t += dt) {
      const a = stepAuto(s, dt, paused, c);
      if (a !== 'none') out.push(a);
    }
    return out;
  };

  it('does nothing when smooth, however long', () => {
    expect(run(createAutoSampler(), 60, 1 / 60)).toEqual([]);
  });

  it('acts within a few seconds at very low fps (few frames)', () => {
    const s = createAutoSampler();
    expect(run(s, SETTLE_S + 4, 1 / 5)).toEqual(['low']);
  });

  it('ignores compile hitches', () => {
    const s = createAutoSampler();
    const acts: AutoAction[] = [];
    for (let i = 0; i < 10; i++) {
      acts.push(stepAuto(s, 4, false, ctx)); // a 4 s shader-compile frame
      acts.push(...run(s, 3, 1 / 60));
    }
    expect(acts.filter((a) => a !== 'none')).toEqual([]);
    expect(HITCH_S).toBeLessThan(4);
  });

  it('keeps watching: a slow-down long after start is still caught', () => {
    const s = createAutoSampler();
    expect(run(s, 30, 1 / 60)).toEqual([]);
    expect(run(s, 8, 1 / 30)[0]).toBe('lowerDpr');
  });

  it('settles after an action before acting again', () => {
    const s = createAutoSampler();
    const first = run(s, SETTLE_S + 3.5, 1 / 30);
    expect(first).toEqual(['lowerDpr']);
    // Right after the action nothing happens for the settle time + window fill.
    expect(run(s, SETTLE_S, 1 / 30, false, { ...ctx, dprStep: 1 })).toEqual([]);
  });

  it('does not sample while paused (intro)', () => {
    const s = createAutoSampler();
    expect(run(s, 20, 1 / 10, true)).toEqual([]);
    expect(s.frames.length).toBe(0);
  });
});
