/**
 * Pure geometry for the minimap: world <-> screen transforms, rotation, clipping and the
 * "is a redraw needed" test. No DOM, no canvas: everything here is unit tested.
 *
 * Frame: world x = east, z = south (north is -z). Screen: x right, y down, in CSS pixels, the
 * view centre at (width / 2, height / 2). The map is rotated by `rotation` radians (applied to
 * the (x, z) offset as a 2-D rotation matrix), so a clockwise-from-up screen angle `phi` of a
 * world direction becomes `phi + rotation`.
 */

export interface Vec2 {
  x: number;
  z: number;
}

export type Pt = readonly [number, number];

export type RotationMode = 'rotate' | 'north';

export interface MapView {
  /** World point shown at the centre of the screen. */
  cx: number;
  cz: number;
  /** Map rotation in radians (0 = north up). */
  rotation: number;
  /** Metres per CSS pixel (smaller = zoomed in). */
  mPerPx: number;
}

/** Zoom levels of the minimap, in metres per CSS pixel (index 0 = closest). */
export const ZOOM_LEVELS: readonly number[] = [0.8, 1.6, 3.2];
export const DEFAULT_ZOOM_INDEX = 1;

/** Limits of the full-screen map, in metres per CSS pixel. */
export const BIG_MIN_M_PER_PX = 0.25;
export const BIG_MAX_M_PER_PX = 8;

const TWO_PI = Math.PI * 2;

/** Wraps an angle to (-π, π]. */
export function wrapAngle(a: number): number {
  let r = a % TWO_PI;
  if (r > Math.PI) r -= TWO_PI;
  else if (r <= -Math.PI) r += TWO_PI;
  return r;
}

/**
 * Map rotation for a mode. `heading` is the player's yaw (0 = facing +z/south, π/2 = east, π = north).
 * "rotate" turns the map so the player's facing direction points up.
 */
export function viewRotation(mode: RotationMode, heading: number): number {
  return mode === 'rotate' ? wrapAngle(heading - Math.PI) : 0;
}

export function worldToScreen(
  view: MapView,
  x: number,
  z: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const dx = x - view.cx;
  const dz = z - view.cz;
  const c = Math.cos(view.rotation);
  const s = Math.sin(view.rotation);
  return {
    x: width / 2 + (c * dx - s * dz) / view.mPerPx,
    y: height / 2 + (s * dx + c * dz) / view.mPerPx,
  };
}

export function screenToWorld(
  view: MapView,
  sx: number,
  sy: number,
  width: number,
  height: number,
): Vec2 {
  const rx = (sx - width / 2) * view.mPerPx;
  const ry = (sy - height / 2) * view.mPerPx;
  const c = Math.cos(view.rotation);
  const s = Math.sin(view.rotation);
  return { x: view.cx + c * rx + s * ry, z: view.cz - s * rx + c * ry };
}

/** Clockwise-from-up screen angle of true north (radians): the compass needle rotation. */
export function northScreenAngle(rotation: number): number {
  return rotation;
}

/** Clockwise-from-up screen angle of the player's facing direction. */
export function headingScreenAngle(heading: number, rotation: number): number {
  return wrapAngle(Math.PI - heading + rotation);
}

/** Nearest zoom index for a metres-per-pixel value. */
export function nearestZoomIndex(mPerPx: number): number {
  let best = 0;
  for (let i = 1; i < ZOOM_LEVELS.length; i++) {
    if (
      Math.abs(Math.log(ZOOM_LEVELS[i]! / mPerPx)) < Math.abs(Math.log(ZOOM_LEVELS[best]! / mPerPx))
    ) {
      best = i;
    }
  }
  return best;
}

export function clampZoomIndex(i: number): number {
  return Math.max(0, Math.min(ZOOM_LEVELS.length - 1, Math.round(i)));
}

// ---------------------------------------------------------------------------------------------
// Clipping
// ---------------------------------------------------------------------------------------------

/**
 * Clips a polyline to a circle (world space; a circle is rotation invariant, so this also works for
 * the rotated minimap). Returns the visible pieces as separate polylines; consecutive visible
 * segments stay joined.
 */
export function clipPolylineToCircle(
  pts: readonly Pt[],
  cx: number,
  cz: number,
  r: number,
): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] | null = null;
  const r2 = r * r;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const fx = a[0] - cx;
    const fz = a[1] - cz;
    const A = dx * dx + dz * dz;
    const B = 2 * (fx * dx + fz * dz);
    const C = fx * fx + fz * fz - r2;
    let t0 = 0;
    let t1 = 1;
    let visible: boolean;
    if (A < 1e-12) {
      visible = C <= 0;
    } else {
      const disc = B * B - 4 * A * C;
      if (disc < 0) {
        visible = false;
      } else {
        const sq = Math.sqrt(disc);
        const ta = (-B - sq) / (2 * A);
        const tb = (-B + sq) / (2 * A);
        t0 = Math.max(0, ta);
        t1 = Math.min(1, tb);
        visible = t0 <= t1;
      }
    }
    if (!visible) {
      cur = null;
      continue;
    }
    const p0: Pt = t0 === 0 ? a : [a[0] + dx * t0, a[1] + dz * t0];
    const p1: Pt = t1 === 1 ? b : [a[0] + dx * t1, a[1] + dz * t1];
    if (cur && t0 === 0) {
      cur.push(p1);
    } else {
      cur = [p0, p1];
      out.push(cur);
    }
    if (t1 < 1) cur = null;
  }
  return out;
}

export interface Rect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

/** Liang–Barsky clipping of a polyline to an axis-aligned rectangle (world space). */
export function clipPolylineToRect(pts: readonly Pt[], rect: Rect): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] | null = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    let t0 = 0;
    let t1 = 1;
    const p = [-dx, dx, -dz, dz];
    const q = [a[0] - rect.minX, rect.maxX - a[0], a[1] - rect.minZ, rect.maxZ - a[1]];
    let visible = true;
    for (let k = 0; k < 4; k++) {
      if (p[k] === 0) {
        if (q[k]! < 0) {
          visible = false;
          break;
        }
      } else {
        const t = q[k]! / p[k]!;
        if (p[k]! < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
      }
    }
    if (!visible || t0 > t1) {
      cur = null;
      continue;
    }
    const p0: Pt = t0 === 0 ? a : [a[0] + dx * t0, a[1] + dz * t0];
    const p1: Pt = t1 === 1 ? b : [a[0] + dx * t1, a[1] + dz * t1];
    if (cur && t0 === 0) {
      cur.push(p1);
    } else {
      cur = [p0, p1];
      out.push(cur);
    }
    if (t1 < 1) cur = null;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Destination indicator
// ---------------------------------------------------------------------------------------------

export type ViewShape = { kind: 'circle'; r: number } | { kind: 'rect'; hw: number; hh: number };

export interface Indicator {
  /** True if the target is inside the visible area (draw a pin on it). */
  onMap: boolean;
  /** Offset from the view centre, in screen pixels (clamped to the edge when off-map). */
  x: number;
  y: number;
  /** Clockwise-from-up angle of the direction to the target (for the edge arrow). */
  angle: number;
}

/**
 * Where to draw a destination marker. `vx, vy` is the target's screen offset from the view centre.
 * Inside the shape (less `margin`) the pin sits on the target; outside it is pushed to the edge,
 * `margin` px in, and `angle` points toward the target.
 */
export function edgeIndicator(vx: number, vy: number, shape: ViewShape, margin: number): Indicator {
  const angle = Math.atan2(vx, -vy);
  let t: number; // scale factor needed to reach the edge from the centre
  if (shape.kind === 'circle') {
    const len = Math.hypot(vx, vy);
    t = len === 0 ? Infinity : (shape.r - margin) / len;
  } else {
    const tx = vx === 0 ? Infinity : (shape.hw - margin) / Math.abs(vx);
    const ty = vy === 0 ? Infinity : (shape.hh - margin) / Math.abs(vy);
    t = Math.min(tx, ty);
  }
  if (t >= 1) return { onMap: true, x: vx, y: vy, angle };
  return { onMap: false, x: vx * t, y: vy * t, angle };
}

// ---------------------------------------------------------------------------------------------
// Redraw gating
// ---------------------------------------------------------------------------------------------

export interface DrawState {
  x: number;
  z: number;
  heading: number;
  mPerPx: number;
  mode: RotationMode;
  width: number;
  height: number;
  dpr: number;
  route: unknown;
  destX: number | null;
  destZ: number | null;
  /** Bumps whenever the static map or anything else drawn changes (e.g. a new pre-render). */
  version: number;
  /** Identity of the collected-token list (repaint when it changes). Optional. */
  dotsKey?: unknown;
  /** Map rotation (radians), when it does not follow `heading` (camera-up minimap). Optional. */
  rotation?: number;
  /** Anything else drawn that changes discretely (e.g. the parked character while flying). */
  extraKey?: unknown;
}

/** Minimum movement before the map is redrawn, in CSS pixels. */
export const MOVE_EPS_PX = 0.4;
/** Minimum turn before the map is redrawn (radians, about 0.6°). */
export const TURN_EPS = 0.01;

/**
 * True when `next` differs from `prev` enough to repaint: any discrete change (zoom, mode, size,
 * route, destination, version), a move of at least MOVE_EPS_PX on screen, or a visible turn.
 */
export function needsRedraw(prev: DrawState | null, next: DrawState): boolean {
  if (!prev) return true;
  if (
    prev.mPerPx !== next.mPerPx ||
    prev.mode !== next.mode ||
    prev.width !== next.width ||
    prev.height !== next.height ||
    prev.dpr !== next.dpr ||
    prev.route !== next.route ||
    prev.destX !== next.destX ||
    prev.destZ !== next.destZ ||
    prev.version !== next.version ||
    prev.dotsKey !== next.dotsKey ||
    prev.extraKey !== next.extraKey
  ) {
    return true;
  }
  if (Math.hypot(next.x - prev.x, next.z - prev.z) >= MOVE_EPS_PX * next.mPerPx) return true;
  if (Math.abs(wrapAngle((next.rotation ?? 0) - (prev.rotation ?? 0))) >= TURN_EPS) return true;
  return Math.abs(wrapAngle(next.heading - prev.heading)) >= TURN_EPS;
}

// ---------------------------------------------------------------------------------------------
// Pre-render sizing
// ---------------------------------------------------------------------------------------------

export interface Bounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export function padBounds(b: Bounds, pad: number): Bounds {
  return { minX: b.minX - pad, minZ: b.minZ - pad, maxX: b.maxX + pad, maxZ: b.maxZ + pad };
}

/**
 * Pixels per metre for the offscreen pre-render: the `requested` value, reduced so neither side
 * exceeds `maxSide` and the total stays under `maxPixels`.
 */
export function chooseStaticScale(
  b: Bounds,
  requested: number,
  maxSide = 4096,
  maxPixels = 12_000_000,
): number {
  const w = Math.max(1, b.maxX - b.minX);
  const h = Math.max(1, b.maxZ - b.minZ);
  const bySide = maxSide / Math.max(w, h);
  const byArea = Math.sqrt(maxPixels / (w * h));
  return Math.min(requested, bySide, byArea);
}

/** Source rectangle (in world metres) a view needs, for a given visible radius, clipped to `bounds`. */
export function visibleWorldRect(
  cx: number,
  cz: number,
  radius: number,
  bounds: Bounds,
): Rect | null {
  const minX = Math.max(bounds.minX, cx - radius);
  const maxX = Math.min(bounds.maxX, cx + radius);
  const minZ = Math.max(bounds.minZ, cz - radius);
  const maxZ = Math.min(bounds.maxZ, cz + radius);
  if (minX >= maxX || minZ >= maxZ) return null;
  return { minX, minZ, maxX, maxZ };
}

/** Zoom about a screen point: returns the new view keeping the world point under it fixed. */
export function zoomAbout(
  view: MapView,
  factor: number,
  sx: number,
  sy: number,
  width: number,
  height: number,
  minM = BIG_MIN_M_PER_PX,
  maxM = BIG_MAX_M_PER_PX,
): MapView {
  const target = Math.max(minM, Math.min(maxM, view.mPerPx * factor));
  const before = screenToWorld(view, sx, sy, width, height);
  const next = { ...view, mPerPx: target };
  const after = screenToWorld(next, sx, sy, width, height);
  return { ...next, cx: view.cx + (before.x - after.x), cz: view.cz + (before.z - after.z) };
}

/** Pan by a screen delta (the map follows the finger). */
export function panBy(view: MapView, dxPx: number, dyPx: number): MapView {
  const c = Math.cos(view.rotation);
  const s = Math.sin(view.rotation);
  const rx = -dxPx * view.mPerPx;
  const ry = -dyPx * view.mPerPx;
  return { ...view, cx: view.cx + c * rx + s * ry, cz: view.cz - s * rx + c * ry };
}

// ---------------------------------------------------------------------------------------------
// Camera-relative rotation, view limits, marker sizing (QA MAP-07 / MAP-09 / MAP-14)
// ---------------------------------------------------------------------------------------------

/**
 * Map rotation that matches what the 3D view shows: `yaw` is an orbit-camera or drone yaw (the
 * camera looks along (−sin yaw, −cos yaw)), so the camera's forward direction points up.
 * Equivalent to `viewRotation('rotate', yaw − π)` with the yaw treated as a heading.
 */
export function cameraRotation(mode: RotationMode, yaw: number): number {
  return mode === 'rotate' ? wrapAngle(yaw) : 0;
}

/** Player-style heading (0 = facing +z) for a camera / drone yaw (looking along −sin, −cos). */
export function yawToHeading(yaw: number): number {
  return wrapAngle(yaw + Math.PI);
}

/** Keeps the view centre over the campus so panning can never leave a blank screen. */
export function clampViewCenter(view: MapView, b: Bounds): MapView {
  const cx = Math.max(b.minX, Math.min(b.maxX, view.cx));
  const cz = Math.max(b.minZ, Math.min(b.maxZ, view.cz));
  return cx === view.cx && cz === view.cz ? view : { ...view, cx, cz };
}

/**
 * Farthest useful zoom-out for a `width` × `height` view: the whole of `b` just fits (with a
 * little margin), capped by `cap`. Never below `floor`.
 */
export function fitMaxMPerPx(
  b: Bounds,
  width: number,
  height: number,
  cap = BIG_MAX_M_PER_PX,
  floor = BIG_MIN_M_PER_PX * 4,
): number {
  if (width <= 0 || height <= 0) return cap;
  const fit = Math.max((b.maxX - b.minX) / width, (b.maxZ - b.minZ) / height) * 1.05;
  return Math.max(floor, Math.min(cap, fit));
}

/** Collectible dot radius (CSS px) on the big map: shrinks as you zoom out. */
export function dotRadius(mPerPx: number): number {
  return Math.max(1.6, Math.min(4.2, 3.4 * Math.sqrt(1.2 / mPerPx)));
}

/** Screen angles (clockwise from up) of the minimap's rim buttons: compass, zoom in, zoom out. */
export const RIM_BUTTON_ANGLES: readonly number[] = [-Math.PI / 4, Math.PI / 4, (3 * Math.PI) / 4];

/**
 * Edge-arrow inset for a direction: `base` normally, `base + extra` when the arrow would sit under
 * one of the rim buttons (within `halfWidth` radians of its angle), so it is never hidden by them.
 */
export function rimMarginForAngle(
  angle: number,
  base: number,
  extra: number,
  halfWidth: number,
  buttons: readonly number[] = RIM_BUTTON_ANGLES,
): number {
  for (const b of buttons) {
    if (Math.abs(wrapAngle(angle - b)) < halfWidth) return base + extra;
  }
  return base;
}
