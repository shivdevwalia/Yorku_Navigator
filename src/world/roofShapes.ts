/**
 * Roof shapes for the merged building mesh (pure geometry, no three.js): which roof a building gets
 * (from the OSM tags, else inferred from the building type), the oriented box a footprint is fitted
 * to, the roof surface as flat triangles + gable wall fill, and deterministic rooftop clutter.
 *
 * A sloped roof is a height function over the footprint's oriented bounding box (long axis `u`,
 * short axis `v`). The footprint is triangulated, the triangles are cut along the roof's crease
 * lines (ridge, hips), and each piece is then planar, so its vertices just sample the function.
 */
import { hashString, mulberry32 } from './hash';
import type { Vec2 } from './WorldQuery';

export type RoofKind = 'flat' | 'gabled' | 'hipped' | 'pyramidal' | 'skillion' | 'dome';

export interface RoofSource {
  id: string;
  buildingType: string;
  height: number;
  area: number;
  outline: readonly Vec2[];
  holes: readonly (readonly Vec2[])[];
  /** Number of `parts` the building has (sloped roofs are only made for single prisms). */
  partCount: number;
  roofShape?: string | null;
  roofHeight?: number;
  roofLevels?: number;
  roofColour?: string;
}

export interface RoofSpec {
  kind: RoofKind;
  /** How far the roof rises above the wall tops (m); 0 for flat. */
  height: number;
  /** `#rrggbb` explicit or chosen tile colour; null = the shader's default roof tint. */
  colour: string | null;
  /** True when the shape was guessed from the building type, not read from OSM. */
  inferred: boolean;
}

/** Wall height (m) kept under a sloped roof at least. */
export const MIN_EAVES = 2.2;

/** Tile colours for sloped roofs (toon palette, see `STYLE.building.roof`). */
export const ROOF_TILES = ['#7b62d0', '#8f6fe0', '#5f74d8', '#c8553d', '#e07b4a', '#9a58b8'];

/** Maps an OSM `roof:shape` value to a shape we draw; null if unknown. */
export function normaliseRoofShape(raw: string | null | undefined): RoofKind | null {
  if (!raw) return null;
  switch (raw.trim().toLowerCase()) {
    case 'flat':
      return 'flat';
    case 'gabled':
    case 'gambrel':
    case 'saltbox':
    case 'side_hipped':
      return 'gabled';
    case 'hipped':
    case 'half-hipped':
    case 'half_hipped':
    case 'mansard':
    case 'hip':
      return 'hipped';
    case 'pyramidal':
      return 'pyramidal';
    case 'skillion':
    case 'lean_to':
    case 'shed':
      return 'skillion';
    case 'dome':
    case 'round':
    case 'onion':
      return 'dome';
    default:
      return null;
  }
}

export interface OrientedBox {
  cx: number;
  cz: number;
  /** Unit vector of the long axis. */
  ux: number;
  uz: number;
  /** Half extents along the long (`hl`) and short (`hw`) axis. */
  hl: number;
  hw: number;
}

/** Minimum-area oriented rectangle around a ring (tries every edge direction). */
export function orientedBox(ring: readonly Vec2[]): OrientedBox {
  let best: OrientedBox | null = null;
  let bestArea = Infinity;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % n]!;
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const ex = dx / len;
    const ez = dz / len;
    let lo = Infinity;
    let hi = -Infinity;
    let vlo = Infinity;
    let vhi = -Infinity;
    for (const r of ring) {
      const u = r.x * ex + r.z * ez;
      const v = -r.x * ez + r.z * ex;
      lo = Math.min(lo, u);
      hi = Math.max(hi, u);
      vlo = Math.min(vlo, v);
      vhi = Math.max(vhi, v);
    }
    const area = (hi - lo) * (vhi - vlo);
    if (area < bestArea) {
      bestArea = area;
      const um = (lo + hi) / 2;
      const vm = (vlo + vhi) / 2;
      let ux = ex;
      let uz = ez;
      let hl = (hi - lo) / 2;
      let hw = (vhi - vlo) / 2;
      const cx = um * ex - vm * ez;
      const cz = um * ez + vm * ex;
      if (hw > hl) {
        // The long axis is the one that carries the ridge.
        [hl, hw] = [hw, hl];
        [ux, uz] = [-ez, ex];
      }
      best = { cx, cz, ux, uz, hl, hw };
    }
  }
  return best ?? { cx: 0, cz: 0, ux: 1, uz: 0, hl: 0.5, hw: 0.5 };
}

const HOUSES = new Set(['house', 'detached', 'semidetached_house', 'bungalow', 'cabin', 'hut']);
const SHEDS = new Set(['garage', 'garages', 'shed']);
const PITCHED = new Set(['church', 'barn', 'greenhouse', 'chapel']);

function unitHash(id: string, salt: number): number {
  return ((hashString(id) ^ Math.imul(salt, 0x9e3779b1)) >>> 0) / 4294967296;
}

/**
 * The roof a building gets. Explicit OSM shapes win; houses, garages, sheds and a few other types
 * get a plausible pitched roof; everything else is flat. A pitched roof is only made for a single
 * prism whose footprint is close to a rectangle (L-shapes and courtyard buildings stay flat).
 */
export function resolveRoof(b: RoofSource): RoofSpec {
  const flat: RoofSpec = { kind: 'flat', height: 0, colour: b.roofColour ?? null, inferred: false };
  const explicit = normaliseRoofShape(b.roofShape);
  let kind: RoofKind = explicit ?? 'flat';
  let inferred = false;
  if (explicit === null) {
    const r = unitHash(b.id, 1);
    if (b.buildingType === 'terrace') kind = 'gabled';
    else if (HOUSES.has(b.buildingType) || (b.buildingType === 'residential' && b.area < 400))
      kind = r < 0.62 ? 'gabled' : r < 0.92 ? 'hipped' : 'flat';
    else if (SHEDS.has(b.buildingType)) kind = r < 0.5 ? 'skillion' : r < 0.9 ? 'gabled' : 'flat';
    else if (PITCHED.has(b.buildingType)) kind = 'gabled';
    if (kind !== 'flat' && b.area > 1500) kind = 'flat';
    inferred = kind !== 'flat';
  }
  if (kind === 'flat') return flat;
  if (b.partCount > 0 || b.holes.length > 0 || b.outline.length > 24 || b.height < MIN_EAVES + 0.6)
    return flat;

  const box = orientedBox(b.outline);
  const boxArea = 4 * box.hl * box.hw;
  const likeness = boxArea > 0 ? b.area / boxArea : 0;
  const minLikeness = kind === 'dome' ? 0.55 : explicit ? 0.7 : 0.8;
  if (likeness < minLikeness || box.hw < 1.4) return flat;

  const pitch = ((26 + unitHash(b.id, 2) * 10) * Math.PI) / 180;
  let h: number;
  if (b.roofHeight && b.roofHeight > 0.3) h = b.roofHeight;
  else {
    switch (kind) {
      case 'gabled':
      case 'hipped':
        h = Math.min(box.hw * Math.tan(pitch), 4.5);
        break;
      case 'pyramidal':
        h = Math.min(Math.min(box.hl, box.hw) * 0.8, 6);
        break;
      case 'skillion':
        h = Math.min(2 * box.hw * Math.tan(pitch * 0.45), 2.6);
        break;
      default:
        h = Math.min(box.hl, box.hw) * 0.7;
    }
  }
  h = Math.min(h, b.height - MIN_EAVES, b.height * 0.6);
  if (h < 0.4) return flat;
  const colour =
    b.roofColour ??
    ROOF_TILES[Math.floor(unitHash(b.id, 3) * ROOF_TILES.length) % ROOF_TILES.length]!;
  return { kind, height: h, colour, inferred };
}

// ---------------------------------------------------------------------------------------------
// Roof surface
// ---------------------------------------------------------------------------------------------

type P3 = readonly [number, number, number];

/** Where the roof builder sends its faces (the building mesh turns them into vertices). */
export interface RoofSink {
  /** A roof triangle (any winding; the sink orients it upwards). */
  roof(a: P3, b: P3, c: P3): void;
  /** A vertical gable / wall-fill quad a, b, c, d (a→b along the bottom) facing (nx, nz). */
  gable(a: P3, b: P3, c: P3, d: P3, nx: number, nz: number): void;
}

interface Line {
  /** a·u + b·v = c in the box's local frame. */
  a: number;
  b: number;
  c: number;
}

interface RoofShapeDef {
  height(u: number, v: number): number;
  creases: Line[];
}

function shapeDef(kind: RoofKind, box: OrientedBox, H: number): RoofShapeDef {
  const { hl, hw } = box;
  switch (kind) {
    case 'gabled':
      return {
        height: (_u, v) => H * Math.max(0, 1 - Math.abs(v) / hw),
        creases: [{ a: 0, b: 1, c: 0 }],
      };
    case 'hipped': {
      const c = hl - hw;
      return {
        height: (u, v) => H * Math.max(0, Math.min(1 - Math.abs(v) / hw, (hl - Math.abs(u)) / hw)),
        creases: [
          { a: 0, b: 1, c: 0 },
          { a: 1, b: -1, c },
          { a: 1, b: 1, c },
          { a: -1, b: -1, c },
          { a: -1, b: 1, c },
        ],
      };
    }
    case 'pyramidal':
      return {
        height: (u, v) => H * Math.max(0, 1 - Math.max(Math.abs(u) / hl, Math.abs(v) / hw)),
        creases: [
          { a: -hw, b: hl, c: 0 },
          { a: hw, b: hl, c: 0 },
        ],
      };
    default: // skillion
      return {
        height: (_u, v) => H * Math.min(1, Math.max(0, (v + hw) / (2 * hw))),
        creases: [],
      };
  }
}

/** Splits a convex polygon by the line f = 0 (f given per vertex); returns the two sides. */
function splitConvex(poly: readonly Vec2[], f: (p: Vec2) => number): { pos: Vec2[]; neg: Vec2[] } {
  const pos: Vec2[] = [];
  const neg: Vec2[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % n]!;
    const fp = f(p);
    const fq = f(q);
    if (fp >= -1e-6) pos.push(p);
    if (fp <= 1e-6) neg.push(p);
    if ((fp > 1e-6 && fq < -1e-6) || (fp < -1e-6 && fq > 1e-6)) {
      const t = fp / (fp - fq);
      const m = { x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t };
      pos.push(m);
      neg.push(m);
    }
  }
  return { pos, neg };
}

function polyArea(poly: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p.x * q.z - q.x * p.z;
  }
  return Math.abs(a) / 2;
}

/**
 * Emits a sloped roof (gabled, hipped, pyramidal, skillion) over `ring` (no holes) whose walls end
 * at height `wallTop`, plus the gable-end wall fill between `wallTop` and the roof edge.
 * `triangles` are the footprint's triangles (indices into `ring`).
 */
export function emitSlopedRoof(
  kind: Exclude<RoofKind, 'flat' | 'dome'>,
  ring: readonly Vec2[],
  triangles: readonly (readonly number[])[],
  box: OrientedBox,
  roofHeight: number,
  wallTop: number,
  sink: RoofSink,
): void {
  const def = shapeDef(kind, box, roofHeight);
  const toU = (p: Vec2) => (p.x - box.cx) * box.ux + (p.z - box.cz) * box.uz;
  const toV = (p: Vec2) => -(p.x - box.cx) * box.uz + (p.z - box.cz) * box.ux;
  const hAt = (p: Vec2) => def.height(toU(p), toV(p));
  const lineF = (l: Line) => (p: Vec2) => l.a * toU(p) + l.b * toV(p) - l.c;

  let pieces: Vec2[][] = triangles.map((t) => t.map((i) => ring[i]!));
  for (const l of def.creases) {
    const f = lineF(l);
    const next: Vec2[][] = [];
    for (const piece of pieces) {
      const { pos, neg } = splitConvex(piece, f);
      for (const s of [pos, neg]) if (s.length >= 3 && polyArea(s) > 1e-4) next.push(s);
    }
    pieces = next;
  }
  const v3 = (p: Vec2): P3 => [p.x, wallTop + hAt(p), p.z];
  for (const piece of pieces) {
    for (let i = 1; i + 1 < piece.length; i++) {
      sink.roof(v3(piece[0]!), v3(piece[i]!), v3(piece[i + 1]!));
    }
  }

  // Wall fill under the roof edge: every boundary edge, split where it crosses a crease.
  const sign = signedArea(ring) >= 0 ? 1 : -1;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % n]!;
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const ts = [0, 1];
    for (const l of def.creases) {
      const f = lineF(l);
      const fp = f(p);
      const fq = f(q);
      if ((fp > 1e-6 && fq < -1e-6) || (fp < -1e-6 && fq > 1e-6)) ts.push(fp / (fp - fq));
    }
    ts.sort((a, b) => a - b);
    const nx = (sign * dz) / len;
    const nz = (-sign * dx) / len;
    for (let k = 0; k + 1 < ts.length; k++) {
      const a = { x: p.x + dx * ts[k]!, z: p.z + dz * ts[k]! };
      const b = { x: p.x + dx * ts[k + 1]!, z: p.z + dz * ts[k + 1]! };
      const ha = hAt(a);
      const hb = hAt(b);
      if (ha < 0.02 && hb < 0.02) continue;
      sink.gable(
        [a.x, wallTop, a.z],
        [b.x, wallTop, b.z],
        [b.x, wallTop + hb, b.z],
        [a.x, wallTop + ha, a.z],
        nx,
        nz,
      );
    }
  }
}

function signedArea(ring: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p.x * q.z - q.x * p.z;
  }
  return a / 2;
}

/** A dome: the footprint shrunk towards its centre in a few steps while rising on a quarter circle. */
export function emitDome(
  ring: readonly Vec2[],
  box: OrientedBox,
  roofHeight: number,
  wallTop: number,
  sink: RoofSink,
): void {
  const steps = 3;
  const rings: P3[][] = [];
  for (let k = 0; k <= steps; k++) {
    const th = (k * (Math.PI / 2)) / (steps + 1);
    const s = Math.cos(th);
    const y = wallTop + roofHeight * Math.sin(th);
    rings.push(
      ring.map((p) => [box.cx + (p.x - box.cx) * s, y, box.cz + (p.z - box.cz) * s] as P3),
    );
  }
  const apex: P3 = [box.cx, wallTop + roofHeight, box.cz];
  const n = ring.length;
  for (let k = 0; k < steps; k++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = rings[k]![i]!;
      const b = rings[k]![j]!;
      const c = rings[k + 1]![j]!;
      const d = rings[k + 1]![i]!;
      sink.roof(a, b, c);
      sink.roof(a, c, d);
    }
  }
  const top = rings[steps]!;
  for (let i = 0; i < n; i++) sink.roof(top[i]!, top[(i + 1) % n]!, apex);
}

// ---------------------------------------------------------------------------------------------
// Rooftop clutter
// ---------------------------------------------------------------------------------------------

export interface RoofBox {
  x: number;
  z: number;
  /** Half extents along the box's own axes. */
  hx: number;
  hz: number;
  /** Height above the roof (m). */
  h: number;
  /** Rotation about the vertical axis (radians). */
  angle: number;
  /** Penthouse (stair / elevator housing) rather than an air handler. */
  big: boolean;
}

export function pointInRing(x: number, z: number, ring: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function distToRing(x: number, z: number, ring: readonly Vec2[]): number {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
    d = Math.min(d, Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)));
  }
  return d;
}

/** Smallest footprint (m²) of a flat roof that gets mechanical boxes. */
export const CLUTTER_MIN_AREA = 300;
const EDGE_MARGIN = 2.2;

/**
 * Deterministic mechanical boxes for a large flat roof: air handlers, vents and, on big roofs, a
 * penthouse. All boxes stay at least `EDGE_MARGIN` m from walls and courtyards, and never overlap.
 */
export function rooftopBoxes(
  id: string,
  outline: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
  area: number,
): RoofBox[] {
  if (area < CLUTTER_MIN_AREA) return [];
  const rand = mulberry32(hashString(id) ^ 0x51ed270b);
  const box = orientedBox(outline);
  const angle = Math.atan2(box.uz, box.ux);
  let lox = Infinity;
  let hix = -Infinity;
  let loz = Infinity;
  let hiz = -Infinity;
  for (const p of outline) {
    lox = Math.min(lox, p.x);
    hix = Math.max(hix, p.x);
    loz = Math.min(loz, p.z);
    hiz = Math.max(hiz, p.z);
  }
  const count = Math.max(1, Math.min(9, Math.round(area / 450)));
  const out: RoofBox[] = [];
  const fits = (x: number, z: number, hx: number, hz: number, ang: number): boolean => {
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const r = Math.hypot(hx, hz);
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const px = x + sx * hx * c - sz * hz * s;
      const pz = z + sx * hx * s + sz * hz * c;
      if (!pointInRing(px, pz, outline)) return false;
      if (distToRing(px, pz, outline) < EDGE_MARGIN) return false;
      for (const h of holes) {
        if (pointInRing(px, pz, h) || distToRing(px, pz, h) < EDGE_MARGIN) return false;
      }
    }
    for (const o of out)
      if (Math.hypot(o.x - x, o.z - z) < Math.hypot(o.hx, o.hz) + r + 1.2) return false;
    return true;
  };
  const wantBig = area >= 1200;
  for (let n = 0; n < count + (wantBig ? 1 : 0); n++) {
    const big = wantBig && n === 0;
    for (let attempt = 0; attempt < 14; attempt++) {
      const x = lox + rand() * (hix - lox);
      const z = loz + rand() * (hiz - loz);
      const hx = big ? 2 + rand() * 1.2 : 0.8 + rand() * 1.3;
      const hz = big ? 2 + rand() * 1.2 : 0.8 + rand() * 1.3;
      const h = big ? 2.4 + rand() * 0.9 : 0.9 + rand() * 1.1;
      const ang = rand() < 0.15 ? rand() * Math.PI : angle;
      if (fits(x, z, hx, hz, ang)) {
        out.push({ x, z, hx, hz, h, angle: ang, big });
        break;
      }
    }
  }
  return out;
}
