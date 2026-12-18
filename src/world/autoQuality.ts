/**
 * Pure logic for the canvas resolution and the Auto quality watcher (no three.js, no React).
 *
 * Resolution: the canvas never renders more than a pixel budget (the fill rate on integrated GPUs is
 * the main cost: a 4K canvas at DPR 1.5 is ~7.5 M pixels), and the Auto watcher can scale it down
 * further in steps before it drops High to Low.
 *
 * Auto watcher: a rolling, time-based window of recent frame times that keeps running for the whole
 * session. Shader-compile hitches (very long single frames) are ignored, it settles after each change,
 * and it needs only a handful of frames so it still decides at 2–5 fps.
 */

/** Smallest device pixel ratio the canvas is ever scaled down to. */
export const MIN_DPR = 0.6;
/** Extra resolution multipliers the watcher steps through (index = `dprStep`). */
export const DPR_STEPS = [1, 0.85, 0.7] as const;
export const MAX_DPR_STEP = DPR_STEPS.length - 1;

/**
 * Device pixel ratio for a canvas of `cssW`×`cssH` CSS pixels: the device's own ratio, capped by the
 * quality's `maxDpr` and by the pixel budget `maxPixels`, then scaled by the watcher's `dprStep`.
 * Rounded down to 0.05 so tiny resizes don't reallocate every render target.
 */
export function canvasDpr(
  cssW: number,
  cssH: number,
  deviceDpr: number,
  maxDpr: number,
  maxPixels: number,
  dprStep = 0,
): number {
  const area = Math.max(1, cssW) * Math.max(1, cssH);
  const device = Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1;
  const budget = Math.sqrt(maxPixels / area);
  const step = DPR_STEPS[Math.min(MAX_DPR_STEP, Math.max(0, Math.floor(dprStep)))]!;
  const d = Math.min(device, maxDpr, budget) * step;
  return Math.max(MIN_DPR, Math.floor(d * 20 + 1e-6) / 20);
}

/** A single frame longer than this (s) is a hitch (shader compile, tab switch, GC): not sampled. */
export const HITCH_S = 0.75;
/** After start-up, a hitch or a change, frames are ignored for this long (s). */
export const SETTLE_S = 2;
/** Length of the rolling window (s) and the share of it that must be filled before judging. */
export const WINDOW_S = 4;
export const WINDOW_FILL = 0.75;
/** At least this many frames in the window (so 2 fps still gives a verdict after ~3 s). */
export const MIN_FRAMES = 6;
/** Median frame time above which the watcher acts: High aims for 40 fps, Low for 28 fps. */
export const SLOW_DT = { high: 1 / 40, low: 1 / 28 } as const;
/** Median frame time so bad that High goes straight to Low instead of first lowering resolution. */
export const VERY_SLOW_DT = 1 / 15;
/** Below this many canvas pixels, lowering the resolution further is not worth the blur. */
export const MIN_PIXELS_FOR_DPR = 0.9e6;

export type AutoAction = 'none' | 'lowerDpr' | 'low';

export interface AutoContext {
  quality: 'high' | 'low';
  /** Current index into `DPR_STEPS`. */
  dprStep: number;
  /** Current canvas size in device pixels (width × height). */
  pixels: number;
}

export interface AutoSampler {
  /** Recent frame durations (s), oldest first. */
  frames: number[];
  /** Sum of `frames`. */
  total: number;
  /** Seconds left before frames are sampled again. */
  settle: number;
  /** Seconds since the window was last judged (it is judged at most every `EVAL_EVERY_S`). */
  sinceEval: number;
}

/** The window is judged at most this often (s). */
export const EVAL_EVERY_S = 0.5;

export function createAutoSampler(): AutoSampler {
  return { frames: [], total: 0, settle: SETTLE_S, sinceEval: EVAL_EVERY_S };
}

function reset(s: AutoSampler, settle: number): void {
  s.frames.length = 0;
  s.total = 0;
  s.settle = Math.max(s.settle, settle);
  s.sinceEval = EVAL_EVERY_S;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

/** What to do for a window whose median frame time is `dt`. */
export function decide(dt: number, ctx: AutoContext): AutoAction {
  if (dt <= SLOW_DT[ctx.quality]) return 'none';
  if (ctx.quality === 'high' && dt > VERY_SLOW_DT) return 'low';
  if (ctx.pixels > MIN_PIXELS_FOR_DPR && ctx.dprStep < MAX_DPR_STEP) return 'lowerDpr';
  return ctx.quality === 'high' ? 'low' : 'none';
}

/**
 * Feed one frame. While `paused` (intro flyover, hidden tab) nothing is sampled. Returns the action to
 * take now; after any action the window restarts and the watcher settles again, so it can step down
 * once more later (resolution first, then Low) but never oscillates.
 */
export function stepAuto(
  s: AutoSampler,
  dt: number,
  paused: boolean,
  ctx: AutoContext,
): AutoAction {
  if (paused) {
    reset(s, SETTLE_S);
    return 'none';
  }
  if (!(dt > 0) || dt > HITCH_S) {
    reset(s, SETTLE_S * 0.5);
    return 'none';
  }
  if (s.settle > 0) {
    s.settle -= dt;
    return 'none';
  }
  s.frames.push(dt);
  s.total += dt;
  s.sinceEval += dt;
  while (s.total > WINDOW_S && s.frames.length > MIN_FRAMES) s.total -= s.frames.shift()!;
  if (s.total < WINDOW_S * WINDOW_FILL || s.frames.length < MIN_FRAMES) return 'none';
  if (s.sinceEval < EVAL_EVERY_S) return 'none';
  s.sinceEval = 0;
  const action = decide(median(s.frames), ctx);
  if (action !== 'none') reset(s, SETTLE_S);
  return action;
}
