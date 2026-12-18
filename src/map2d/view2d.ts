/**
 * Pure maths for the plain 2D map: fitting the campus, keyboard pan/zoom, geolocation → map point,
 * label visibility. Transforms (worldToScreen, zoomAbout, panBy…) are reused from the minimap.
 */
import { CAMPUS_BBOX, latLonToLocal } from '../core/geo';
import { panBy, zoomAbout } from '../ui/minimap/mapMath';
import type { Bounds, MapView } from '../ui/minimap/mapMath';

export const MIN_M_PER_PX = 0.2;
export const MAX_M_PER_PX = 12;

/** View that fits `bounds` in a `width` × `height` viewport (north up). */
export function fitView(bounds: Bounds, width: number, height: number, margin = 0.95): MapView {
  const w = Math.max(1, bounds.maxX - bounds.minX);
  const h = Math.max(1, bounds.maxZ - bounds.minZ);
  const mPerPx = Math.min(
    MAX_M_PER_PX,
    Math.max(MIN_M_PER_PX, Math.max(w / (width * margin), h / (height * margin))),
  );
  return {
    cx: (bounds.minX + bounds.maxX) / 2,
    cz: (bounds.minZ + bounds.maxZ) / 2,
    rotation: 0,
    mPerPx,
  };
}

/** View centred on a point at a given scale. */
export function centerOn(view: MapView, x: number, z: number, mPerPx = view.mPerPx): MapView {
  return { ...view, cx: x, cz: z, mPerPx: Math.min(MAX_M_PER_PX, Math.max(MIN_M_PER_PX, mPerPx)) };
}

export const ZOOM_STEP = 1.4;
/** Pixels moved by one arrow-key press (fraction of the viewport, so it feels the same everywhere). */
export const KEY_PAN_FRACTION = 0.2;

export type NavKey =
  'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | '+' | '=' | '-' | '_' | '0';

/** The view after a keyboard command, or `null` if the key is not a map command. `home` is the fitted view. */
export function applyMapKey(
  view: MapView,
  key: string,
  width: number,
  height: number,
  home: MapView,
): MapView | null {
  const dx = width * KEY_PAN_FRACTION;
  const dy = height * KEY_PAN_FRACTION;
  switch (key) {
    // The map follows the "finger": moving the view right means dragging the map left.
    case 'ArrowLeft':
      return panBy(view, dx, 0);
    case 'ArrowRight':
      return panBy(view, -dx, 0);
    case 'ArrowUp':
      return panBy(view, 0, dy);
    case 'ArrowDown':
      return panBy(view, 0, -dy);
    case '+':
    case '=':
      return zoomAbout(
        view,
        1 / ZOOM_STEP,
        width / 2,
        height / 2,
        width,
        height,
        MIN_M_PER_PX,
        MAX_M_PER_PX,
      );
    case '-':
    case '_':
      return zoomAbout(
        view,
        ZOOM_STEP,
        width / 2,
        height / 2,
        width,
        height,
        MIN_M_PER_PX,
        MAX_M_PER_PX,
      );
    case '0':
      return home;
    default:
      return null;
  }
}

/** Wheel / pinch zoom about the pointer. `deltaY > 0` zooms out. */
export function wheelZoom(
  view: MapView,
  deltaY: number,
  sx: number,
  sy: number,
  w: number,
  h: number,
): MapView {
  const factor = Math.exp(Math.max(-300, Math.min(300, deltaY)) * 0.0015);
  return zoomAbout(view, factor, sx, sy, w, h, MIN_M_PER_PX, MAX_M_PER_PX);
}

/**
 * A geolocation fix as a map point, or `null` when it is invalid or outside the campus box
 * (so "You are here" is never shown for someone browsing from elsewhere).
 */
export function geolocateToCampus(lat: number, lon: number): { x: number; z: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const b = CAMPUS_BBOX;
  if (lat < b.minLat || lat > b.maxLat || lon < b.minLon || lon > b.maxLon) return null;
  const p = latLonToLocal(lat, lon);
  return { x: p.x, z: p.z };
}

/** Labels are drawn only when zoomed in enough, and big buildings first. */
export function labelMinArea(mPerPx: number): number {
  if (mPerPx > 4) return Infinity;
  if (mPerPx > 2.5) return 6000;
  if (mPerPx > 1.5) return 2000;
  if (mPerPx > 0.8) return 600;
  return 0;
}

/** Bounding box of points (and optionally rings), padded by `pad` metres. Empty input → ±100 m box. */
export function boundsOfPoints(points: Iterable<readonly [number, number]>, pad = 40): Bounds {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) return { minX: -100, minZ: -100, maxX: 100, maxZ: 100 };
  return { minX: minX - pad, minZ: minZ - pad, maxX: maxX + pad, maxZ: maxZ + pad };
}

/**
 * Top-left of a popup of size `pw` × `ph` opened at (sx, sy) inside a `w` × `h` area, kept fully
 * inside it with `margin` px to spare (MAP-11). Prefers below-right of the point, flips when needed.
 */
export function clampPopup(
  sx: number,
  sy: number,
  pw: number,
  ph: number,
  w: number,
  h: number,
  margin = 8,
): { left: number; top: number } {
  let left = sx + pw + margin > w ? sx - pw : sx;
  let top = sy + ph + margin > h ? sy - ph : sy;
  left = Math.max(margin, Math.min(left, w - pw - margin));
  top = Math.max(margin, Math.min(top, h - ph - margin));
  return { left, top };
}

/** Walkway lines get busy when zoomed out: dashed only when zoomed in, else thin and faint (MAP-13). */
export function walkwayStyle(mPerPx: number): 'dashed' | 'faint' | 'hidden' {
  if (mPerPx <= 1.4) return 'dashed';
  if (mPerPx <= 3.5) return 'faint';
  return 'hidden';
}
