/**
 * Draws one frame of a map view (the round minimap or the full-screen map) onto a 2-D canvas:
 * blits the window of the pre-rendered static map, then the route, destination pin and player.
 */
import { placeLabels } from './labels';
import type { Box, LabelCandidate } from './labels';
import {
  clipPolylineToCircle,
  edgeIndicator,
  headingScreenAngle,
  rimMarginForAngle,
  visibleWorldRect,
  worldToScreen,
} from './mapMath';
import type { MapView, Pt, Vec2 } from './mapMath';
import { MAP_COLORS } from './staticMap';
import type { StaticMapSet } from './staticMap';

export const YORK_RED = '#E31837';
export const YORK_RED_DARK = '#8a0f26';

export interface MapDots {
  /** Token positions (stable array from the game store). */
  tokens: readonly { id: string; x: number; z: number }[];
  /** Ids already collected (stable array from the save; changes identity when updated). */
  collected: readonly string[];
}

export const DOT_COLOR = '#ffb300';

let cachedCollected: readonly string[] | null = null;
let cachedSet: ReadonlySet<string> = new Set();
function collectedSet(list: readonly string[]): ReadonlySet<string> {
  if (cachedCollected !== list) {
    cachedCollected = list;
    cachedSet = new Set(list);
  }
  return cachedSet;
}

export interface DrawParams {
  ctx: CanvasRenderingContext2D;
  /** CSS pixel size of the canvas. */
  width: number;
  height: number;
  dpr: number;
  shape: 'circle' | 'rect';
  view: MapView;
  statics: StaticMapSet | null;
  route?: readonly Pt[];
  destination?: Vec2;
  /** The viewer: the walking character, or the drone camera while flying. */
  player: { x: number; z: number; heading: number; kind?: 'walker' | 'drone' };
  /** Where the character waits on the ground while the drone flies. */
  parked?: Vec2 | null;
  /** Collectible dot radius in CSS px (default depends on the shape). */
  dotRadius?: number;
  /** Building names to draw (full-screen map), highest priority first, already filtered by zoom. */
  labels?: readonly MapLabel[] | null;
  /** Round minimap: half-width (px) of the buttons on the rim, which the edge arrow must avoid. */
  rimButtonPx?: number;
  /** Uncollected collectibles drawn as small dots (omit when the game is off). */
  dots?: MapDots | null;
  /** Polygon rings to tint (e.g. the building selected on the big map). */
  highlight?: { outline: readonly Vec2[]; holes: readonly (readonly Vec2[])[] } | null;
}

export interface MapLabel {
  text: string;
  x: number;
  z: number;
}

export const LABEL_FONT = '600 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function drawMapView(p: DrawParams): void {
  const { ctx, width, height, dpr, view, statics } = p;
  const m = view.mPerPx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = MAP_COLORS.background;
  ctx.fillRect(0, 0, width, height);

  // World-space radius that covers the whole canvas whatever the rotation.
  const radius = (p.shape === 'circle' ? width / 2 : Math.hypot(width, height) / 2) * m;

  // --- static map window, drawn in world metres -------------------------------------------
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(view.rotation);
  ctx.scale(1 / m, 1 / m);
  ctx.translate(-view.cx, -view.cz);
  if (statics) {
    const level = statics.level(dpr / m);
    const rect = visibleWorldRect(view.cx, view.cz, radius, statics.bounds);
    if (rect) {
      const s = level.scale;
      const b = statics.bounds;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        level.canvas as CanvasImageSource,
        (rect.minX - b.minX) * s,
        (rect.minZ - b.minZ) * s,
        (rect.maxX - rect.minX) * s,
        (rect.maxZ - rect.minZ) * s,
        rect.minX,
        rect.minZ,
        rect.maxX - rect.minX,
        rect.maxZ - rect.minZ,
      );
    }
  }

  if (p.highlight) {
    ctx.beginPath();
    for (const ring of [p.highlight.outline, ...p.highlight.holes]) {
      ring.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.z) : ctx.moveTo(pt.x, pt.z)));
      ctx.closePath();
    }
    ctx.fillStyle = 'rgba(227, 24, 55, 0.35)';
    ctx.fill('evenodd');
    ctx.strokeStyle = YORK_RED;
    ctx.lineWidth = 2 * m;
    ctx.stroke();
  }

  // --- route: clipped to the visible window, red line with a white casing ------------------
  if (p.route && p.route.length > 1) {
    const pieces = clipPolylineToCircle(p.route, view.cx, view.cz, radius * 1.05);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [color, px] of [
      ['#ffffff', 7],
      [YORK_RED, 4],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = px * m;
      ctx.beginPath();
      for (const piece of pieces) {
        piece.forEach((pt, i) => (i ? ctx.lineTo(pt[0], pt[1]) : ctx.moveTo(pt[0], pt[1])));
      }
      ctx.stroke();
    }
  }
  ctx.restore();

  // --- screen-space markers ---------------------------------------------------------------
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const cxs = width / 2;
  const cys = height / 2;

  // Boxes the labels must keep clear of: the viewer, the parked character and the destination.
  const me = worldToScreen(view, p.player.x, p.player.z, width, height);
  const reserved: Box[] = [{ x: me.x, y: me.y, w: 28, h: 28 }];
  if (p.parked) {
    const q = worldToScreen(view, p.parked.x, p.parked.z, width, height);
    reserved.push({ x: q.x, y: q.y, w: 22, h: 22 });
  }
  if (p.destination) {
    const q = worldToScreen(view, p.destination.x, p.destination.z, width, height);
    reserved.push({ x: q.x, y: q.y - 14, w: 20, h: 30 });
  }
  if (p.labels && p.labels.length > 0) drawLabels(ctx, view, width, height, p.labels, reserved);

  if (p.dots) {
    const got = collectedSet(p.dots.collected);
    const r = p.dotRadius ?? (p.shape === 'circle' ? 2.6 : 3.4);
    const lim = p.shape === 'circle' ? width / 2 - r : 0;
    ctx.fillStyle = DOT_COLOR;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    const c = Math.cos(view.rotation);
    const sn = Math.sin(view.rotation);
    for (const t of p.dots.tokens) {
      if (got.has(t.id)) continue;
      const dx = t.x - view.cx;
      const dz = t.z - view.cz;
      const sx = cxs + (c * dx - sn * dz) / m;
      const sy = cys + (sn * dx + c * dz) / m;
      if (p.shape === 'circle') {
        if (Math.hypot(sx - cxs, sy - cys) > lim) continue;
      } else if (sx < -r || sy < -r || sx > width + r || sy > height + r) continue;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  if (p.destination) {
    const s = worldToScreen(view, p.destination.x, p.destination.z, width, height);
    const shape =
      p.shape === 'circle'
        ? ({ kind: 'circle', r: width / 2 } as const)
        : ({ kind: 'rect', hw: width / 2, hh: height / 2 } as const);
    let margin = p.shape === 'circle' ? 14 : 26;
    if (p.shape === 'circle' && p.rimButtonPx) {
      // Keep the arrow out from under the compass / zoom buttons on the rim (MAP-14).
      const angle = Math.atan2(s.x - cxs, -(s.y - cys));
      const half = (p.rimButtonPx + 10) / (width / 2);
      margin = rimMarginForAngle(angle, margin, p.rimButtonPx * 2 + 4, half);
    }
    const ind = edgeIndicator(s.x - cxs, s.y - cys, shape, margin);
    if (ind.onMap) drawPin(ctx, cxs + ind.x, cys + ind.y);
    else drawEdgeArrow(ctx, cxs + ind.x, cys + ind.y, ind.angle);
  }

  if (p.parked) {
    const q = worldToScreen(view, p.parked.x, p.parked.z, width, height);
    const inside =
      p.shape === 'circle'
        ? Math.hypot(q.x - cxs, q.y - cys) <= width / 2 - 8
        : q.x >= -10 && q.y >= -10 && q.x <= width + 10 && q.y <= height + 10;
    if (inside) drawParked(ctx, q.x, q.y);
  }

  const angle = headingScreenAngle(p.player.heading, view.rotation);
  if (p.player.kind === 'drone') drawDrone(ctx, me.x, me.y, angle);
  else drawPlayer(ctx, me.x, me.y, angle);
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  view: MapView,
  width: number,
  height: number,
  labels: readonly MapLabel[],
  reserved: readonly Box[],
): void {
  ctx.font = LABEL_FONT;
  const cands: LabelCandidate[] = [];
  for (const l of labels) {
    const s = worldToScreen(view, l.x, l.z, width, height);
    if (s.x < -200 || s.y < -20 || s.x > width + 200 || s.y > height + 20) continue;
    cands.push({ text: l.text, x: s.x, y: s.y, w: ctx.measureText(l.text).width + 6, h: 16 });
  }
  const placed = placeLabels(cands, width, height, reserved, 3);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.fillStyle = '#3a2a26';
  for (const l of placed) {
    ctx.strokeText(l.text, l.x, l.y);
    ctx.fillText(l.text, l.x, l.y);
  }
}

/** The character waiting on the ground while the drone flies: a small person badge. */
function drawParked(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, Math.PI * 2);
  ctx.fillStyle = YORK_RED;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  // Head and shoulders.
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(0, -2.5, 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 4.5, 4, Math.PI, 0);
  ctx.fill();
  ctx.restore();
}

/** The drone (fly mode): a dark-blue arrow inside a ring of four rotors, pointing along `angle`. */
function drawDrone(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(11, 87, 208, 0.16)';
  ctx.fill();
  ctx.rotate(angle);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = 'rgba(11, 87, 208, 0.55)';
  for (const [rx, ry] of [
    [-8, -8],
    [8, -8],
    [8, 8],
    [-8, 8],
  ] as const) {
    ctx.beginPath();
    ctx.arc(rx, ry, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 4;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(6.5, 7);
  ctx.lineTo(0, 3.5);
  ctx.lineTo(-6.5, 7);
  ctx.closePath();
  ctx.fillStyle = '#0b57d0';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.restore();
}

/** Destination pin: a red teardrop with a white centre, tip at (x, y). */
function drawPin(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-3, -6, -8, -10, -8, -16);
  ctx.arc(0, -16, 8, Math.PI, 0);
  ctx.bezierCurveTo(8, -10, 3, -6, 0, 0);
  ctx.closePath();
  ctx.fillStyle = YORK_RED;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -16, 3, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.restore();
}

/** Off-map destination: a red arrow on the rim pointing toward it, with a small pin dot. */
function drawEdgeArrow(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 4;
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.lineTo(9, 7);
  ctx.lineTo(0, 3);
  ctx.lineTo(-9, 7);
  ctx.closePath();
  ctx.fillStyle = YORK_RED;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

/** Player: a soft halo and a navigation arrow pointing along `angle` (clockwise from up). */
function drawPlayer(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, 13, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(227, 24, 55, 0.16)';
  ctx.fill();
  ctx.rotate(angle);
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(7, 8);
  ctx.lineTo(0, 4);
  ctx.lineTo(-7, 8);
  ctx.closePath();
  ctx.fillStyle = YORK_RED;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.restore();
}
