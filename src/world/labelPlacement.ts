import type { WorldBuilding } from './worldData';

/** Label priority: buildings with a code first (the landmarks people search for), then bigger footprints. */
export function labelRank(b: Pick<WorldBuilding, 'code' | 'area'>): number {
  return (b.code ? 1e7 : 0) + b.area;
}

export interface LabelRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Minimum screen gap (px) between two labels. */
export const LABEL_GAP = 4;

/**
 * Greedy screen-space collision: returns true (and records the rect) when `r` overlaps nothing placed
 * so far. Visit candidates in priority order so lower-priority labels are the ones that get dropped.
 */
export function tryPlace(placed: LabelRect[], r: LabelRect, gap = LABEL_GAP): boolean {
  for (const p of placed) {
    if (r.x0 < p.x1 + gap && r.x1 > p.x0 - gap && r.y0 < p.y1 + gap && r.y1 > p.y0 - gap)
      return false;
  }
  placed.push(r);
  return true;
}

export interface Viewport {
  width: number;
  height: number;
}

/** Keep labels this far (px) below the top edge: the top bar band (title, search, profile). */
export const LABEL_TOP_MARGIN = 8;
/** Keep labels this far (px) from the other screen edges (no half-clipped pills). */
export const LABEL_EDGE_MARGIN = 4;
/** Padding (px) added around every HUD rectangle. */
export const HUD_PAD = 6;
/** HUD rectangles bigger than this share of the screen are backdrops/containers, not obstacles. */
export const HUD_MAX_AREA_SHARE = 0.35;

/**
 * Turns raw HUD element rectangles (`getBoundingClientRect`) into exclusion rectangles for the label
 * placement: drops empty and off-screen ones and full-screen containers, pads the rest.
 */
export function hudExclusions(
  raw: readonly LabelRect[],
  vp: Viewport,
  pad = HUD_PAD,
  maxShare = HUD_MAX_AREA_SHARE,
): LabelRect[] {
  const out: LabelRect[] = [];
  const screen = Math.max(1, vp.width * vp.height);
  for (const r of raw) {
    const w = r.x1 - r.x0;
    const h = r.y1 - r.y0;
    if (!(w > 0 && h > 0)) continue;
    if (r.x1 <= 0 || r.y1 <= 0 || r.x0 >= vp.width || r.y0 >= vp.height) continue;
    if ((w * h) / screen > maxShare) continue;
    out.push({ x0: r.x0 - pad, y0: r.y0 - pad, x1: r.x1 + pad, y1: r.y1 + pad });
  }
  return out;
}

/**
 * The starting "placed" list for one frame: the top band, the HUD exclusions and the character, so
 * `tryPlace` drops any label that would cover them. Returns a new array the caller may append to.
 */
export function seedPlacement(
  hud: readonly LabelRect[],
  vp: Viewport,
  character: LabelRect | null,
  topMargin = LABEL_TOP_MARGIN,
): LabelRect[] {
  const seeds: LabelRect[] = [{ x0: -1e5, y0: -1e5, x1: vp.width + 1e5, y1: topMargin }];
  for (const r of hud) seeds.push(r);
  if (character) seeds.push(character);
  return seeds;
}

/** True when the whole label lies on screen (inside the edge margin). */
export function onScreen(r: LabelRect, vp: Viewport, margin = LABEL_EDGE_MARGIN): boolean {
  return (
    r.x0 >= margin && r.x1 <= vp.width - margin && r.y0 >= margin && r.y1 <= vp.height - margin
  );
}

/**
 * Screen rectangle around the character from its projected feet and head-top points (px), so no
 * label is drawn over the player. Width scales with the on-screen height (min `minHalfWidth`).
 */
export function characterRect(
  feet: { x: number; y: number },
  head: { x: number; y: number },
  minHalfWidth = 22,
): LabelRect {
  const h = Math.max(0, feet.y - head.y);
  const hw = Math.max(minHalfWidth, h * 0.45);
  const cx = (feet.x + head.x) / 2;
  return { x0: cx - hw, x1: cx + hw, y0: Math.min(head.y, feet.y) - h * 0.15 - 6, y1: feet.y };
}

/** Label rectangle (px) for a pill anchored at its bottom centre `(sx, sy)`. */
export function labelRect(sx: number, sy: number, width: number, height: number): LabelRect {
  return { x0: sx - width / 2, x1: sx + width / 2, y0: sy - height, y1: sy };
}
