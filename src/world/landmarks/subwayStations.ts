/**
 * TTC subway stations at York University and Pioneer Village (OSM station buildings):
 *  - York University: the crescent station building: glass body under a thin white roof slab with a
 *    red fascia stripe, columns and a raised skylight band.
 *  - Pioneer Village terminal: a glass hall under a long white barrel vault.
 *  - Small entrance / bus-loop pavilions: glass kiosks with a pyramid roof and a red TTC sign pylon.
 */
import type { WorldBuilding } from '../worldData';
import {
  LandmarkBuilder,
  LM,
  centroidOf,
  litMat,
  plainMat,
  resampleRing,
  scaleRing,
  wallMat,
  STYLE_GLASS,
} from './builder';
import { inRing, insetOrNull, lineExtent, principalAxis, vault } from './shapes';

export const YORK_STATION_ID = 'w560848934';
export const YORK_ENTRANCE_IDS = ['w876212862', 'w876358839'] as const;
export const PIONEER_TERMINAL_ID = 'w687743202';
export const PIONEER_PAVILION_IDS = ['w687743217', 'w660832604'] as const;

function ringLength(ring: readonly { x: number; z: number }[]): number {
  let l = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    l += Math.hypot(q.x - p.x, q.z - p.z);
  }
  return l;
}

export function buildYorkStation(b: WorldBuilding, g: LandmarkBuilder): void {
  const y0 = b.base;
  const top = y0 + b.height;
  const slabBottom = top - 1.0;
  const glass = wallMat(LM.glass, STYLE_GLASS);
  const body = insetOrNull(b.outline, 1.3);
  if (body) g.walls(body, y0 - 0.6, slabBottom, glass, 1);
  // Roof slab with a red fascia stripe, white top and a dark underside.
  g.walls(b.outline, slabBottom, slabBottom + 0.45, plainMat(LM.ttcRed), 1);
  g.walls(b.outline, slabBottom + 0.45, top, plainMat(LM.white), 1);
  g.cap(b.outline, [], top, plainMat(LM.white), true);
  g.cap(b.outline, [], slabBottom, plainMat(LM.dark), false);
  // Columns round the edge.
  const colRing = insetOrNull(b.outline, 0.8) ?? b.outline;
  const n = Math.max(6, Math.round(ringLength(colRing) / 7));
  for (const p of resampleRing(colRing, n)) {
    g.cylinder(p.x, p.z, 0.4, y0 - 0.6, slabBottom, 6, plainMat(LM.white), null);
  }
  // Skylight band down the middle.
  const sky = insetOrNull(b.outline, 3.2);
  if (sky) g.prism(sky, [], top, top + 1.8, litMat(LM.glassPale), plainMat(LM.white));
}

/** Glass kiosk with a pyramid roof and a TTC sign pylon (small entrances / bus loop pavilions). */
export function buildPavilion(b: WorldBuilding, g: LandmarkBuilder): void {
  const y0 = b.base;
  const H = Math.max(3.2, b.height);
  const wallTop = y0 + H - 1.4;
  g.walls(b.outline, y0 - 0.6, wallTop, wallMat(LM.glass, STYLE_GLASS), 1);
  const c = centroidOf(b.outline);
  // Pyramid roof: the outline lofted to a small ring at the apex.
  const apex = scaleRing(b.outline, c, 0.25);
  g.loft(b.outline, wallTop, apex, wallTop + 1.8, plainMat(LM.white), 1, 1);
  g.cap(apex, [], wallTop + 1.8, plainMat(LM.white), true);
  // Red TTC sign pylon beside the entrance.
  const e = b.entrances[0];
  const px = e ? c.x + (e.x - c.x) * 0.55 : c.x;
  const pz = e ? c.z + (e.z - c.z) * 0.55 : c.z;
  const at = inRing({ x: px, z: pz }, b.outline) ? { x: px, z: pz } : c;
  g.box(at.x, at.z, 0.25, 0.25, 0, y0 - 0.6, y0 + H + 2.4, plainMat(LM.white), plainMat(LM.white));
  g.box(
    at.x,
    at.z,
    0.9,
    0.2,
    0,
    y0 + H + 1.2,
    y0 + H + 2.7,
    plainMat(LM.ttcRed),
    plainMat(LM.ttcRed),
  );
}

export function buildPioneerTerminal(b: WorldBuilding, g: LandmarkBuilder): void {
  const y0 = b.base;
  const wallTop = y0 + Math.min(7, b.height - 3);
  g.walls(b.outline, y0 - 0.6, wallTop, wallMat(LM.glass, STYLE_GLASS), 1);
  g.cap(b.outline, [], wallTop, plainMat(LM.white), true);
  const ax = principalAxis(b.outline);
  const ext = lineExtent(b.outline, ax.c, ax.dx, ax.dz, 0, 7);
  // Width across the axis at the centre.
  const across = lineExtent(b.outline, ax.c, -ax.dz, ax.dx, 0, 0);
  if (!ext || !across) return;
  const hw = Math.max(4, ((across[1] - across[0]) / 2) * 0.7);
  vault(
    g,
    ax.c,
    ax.dx,
    ax.dz,
    ext[0],
    ext[1],
    0,
    hw,
    wallTop,
    4.4,
    plainMat(LM.white),
    litMat(LM.glassPale),
    4.5,
    10,
  );
}
