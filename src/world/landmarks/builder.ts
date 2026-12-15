/**
 * Geometry toolkit for the hand-built landmark buildings. A `LandmarkBuilder` collects flat-shaded
 * triangles with exactly the attributes of the generic building mesh (`position`, `normal`, `color`,
 * `aInfo`, `aSmooth`), so landmarks use the same toon material, window shader, night glow, route
 * highlight and ink outline as every other building. All landmarks are written into one builder and
 * become a single mesh.
 *
 * `aInfo` = (building index, ground base height, style code, part). Parts 0–3 are those of
 * `buildingMesh.ts` (wall / roof / lip / parapet inside); `PART_PLAIN` is a landmark-only surface
 * that is painted in its vertex colour (no windows, no roof tint), see `landmarkMaterial.ts`.
 */
import * as THREE from 'three';
import { STYLE } from '../style/style';
import { ringArea } from '../worldData';
import type { Vec2 } from '../WorldQuery';
import {
  insetRing,
  STYLE_BRICK,
  STYLE_CONCRETE,
  STYLE_GLASS,
  CLASS_INSTITUTION,
} from '../buildingMesh';

export { STYLE_BRICK, STYLE_CONCRETE, STYLE_GLASS, CLASS_INSTITUTION };
export { insetRing };

export const PART_WALL = 0;
export const PART_ROOF = 1;
export const PART_LIP = 2;
/** Painted in the vertex colour exactly: no window pattern, no roof tint. */
export const PART_PLAIN = 4;
/** Like `PART_PLAIN`, and glows warmly at night (glazed roofs and curtain walls). */
export const PART_LIT = 5;

/** Surface description: colour plus how the building shader treats it. */
export interface Mat {
  color: THREE.Color;
  /** Facade style (`STYLE_CONCRETE` / `STYLE_BRICK` / `STYLE_GLASS`) for window surfaces. */
  style: number;
  /** Building class (`CLASS_*`), drives window size and the ground-floor row. */
  cls: number;
  part: number;
}

export type V3 = readonly [number, number, number];

const colorCache = new Map<string, THREE.Color>();
function hex(c: string | THREE.Color): THREE.Color {
  if (typeof c !== 'string') return c;
  let v = colorCache.get(c);
  if (!v) {
    v = new THREE.Color(c);
    colorCache.set(c, v);
  }
  return v;
}

/** Window surface (shader draws the windows). */
export function wallMat(
  color: string | THREE.Color,
  style = STYLE_CONCRETE,
  cls = CLASS_INSTITUTION,
): Mat {
  return { color: hex(color), style, cls, part: PART_WALL };
}
/** Flat painted surface in exactly this colour (before lighting). */
export function plainMat(color: string | THREE.Color): Mat {
  return { color: hex(color), style: STYLE_CONCRETE, cls: CLASS_INSTITUTION, part: PART_PLAIN };
}
/** Glass that glows at dusk and night (random panels), painted in its vertex colour by day. */
export function litMat(color: string | THREE.Color): Mat {
  return { color: hex(color), style: STYLE_CONCRETE, cls: CLASS_INSTITUTION, part: PART_LIT };
}
/** A roof surface: the shader tints the colour towards the style's roof colour. */
export function roofMat(color: string | THREE.Color): Mat {
  return { color: hex(color), style: STYLE_CONCRETE, cls: CLASS_INSTITUTION, part: PART_ROOF };
}
/** Parapet cap colour (cream). */
export function lipMat(color: string | THREE.Color = STYLE.building.lip): Mat {
  return { color: hex(color), style: STYLE_CONCRETE, cls: CLASS_INSTITUTION, part: PART_LIP };
}

/** Shared accent colours of the landmarks, aligned with the Toon palette in `style.ts`. */
export const LM = {
  concrete: STYLE.building.concrete[0]!,
  concreteDeep: '#f1c98c',
  brick: STYLE.building.brick[0]!,
  brickDeep: '#c93c35',
  glass: STYLE.building.glass[0]!,
  glassDeep: '#2d8fdc',
  glassPale: '#8fe3ff',
  white: '#ffffff',
  cream: '#fff4cf',
  roof: '#7b62d0',
  roofDark: '#5a45ad',
  dark: '#3b2f55',
  steel: '#b9c3e6',
  ttcRed: '#ff3b3b',
  yellow: '#ffd04a',
  copper: '#3fd0b0',
  green: '#5cc96a',
  seatBlue: '#3a7be0',
  court: '#3aa0e8',
} as const;

/** Regular polygon ring (positive area in the data's winding). */
export function circleRing(cx: number, cz: number, r: number, segs: number, phase = 0): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < segs; i++) {
    // Data rings have positive shoelace area with z pointing south: x = cos, z = sin gives that.
    const a = phase + (i / segs) * Math.PI * 2;
    out.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
  }
  return out;
}

/** Rotated rectangle ring (positive area). `rot` turns it clockwise seen from above. */
export function rectRing(cx: number, cz: number, hx: number, hz: number, rot = 0): Vec2[] {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return (
    [
      [-hx, -hz],
      [hx, -hz],
      [hx, hz],
      [-hx, hz],
    ] as const
  ).map(([x, z]) => ({ x: cx + x * c - z * s, z: cz + x * s + z * c }));
}

/** Resample a ring into `n` points evenly by arc length (for lofting between different rings). */
export function resampleRing(ring: readonly Vec2[], n: number): Vec2[] {
  const m = ring.length;
  const len: number[] = [0];
  for (let i = 0; i < m; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % m]!;
    len.push(len[i]! + Math.hypot(q.x - p.x, q.z - p.z));
  }
  const total = len[m]!;
  const out: Vec2[] = [];
  let seg = 0;
  for (let k = 0; k < n; k++) {
    const t = (k / n) * total;
    while (seg < m - 1 && len[seg + 1]! < t) seg++;
    const p = ring[seg]!;
    const q = ring[(seg + 1) % m]!;
    const l = len[seg + 1]! - len[seg]! || 1;
    const u = (t - len[seg]!) / l;
    out.push({ x: p.x + (q.x - p.x) * u, z: p.z + (q.z - p.z) * u });
  }
  return out;
}

export function centroidOf(ring: readonly Vec2[]): Vec2 {
  let x = 0;
  let z = 0;
  for (const p of ring) {
    x += p.x;
    z += p.z;
  }
  return { x: x / ring.length, z: z / ring.length };
}

/** Scale a ring about a centre. */
export function scaleRing(ring: readonly Vec2[], c: Vec2, k: number): Vec2[] {
  return ring.map((p) => ({ x: c.x + (p.x - c.x) * k, z: c.z + (p.z - c.z) * k }));
}

/** Best-fit circle of a roughly round ring: centroid, mean radius and the smallest radius. */
export function fitCircle(ring: readonly Vec2[]): {
  x: number;
  z: number;
  r: number;
  rMin: number;
} {
  const c = centroidOf(ring);
  const d = ring.map((p) => Math.hypot(p.x - c.x, p.z - c.z));
  return { x: c.x, z: c.z, r: d.reduce((a, b) => a + b, 0) / d.length, rMin: Math.min(...d) };
}

/** Ring with the winding of the data's outer rings (positive area). */
export function positive(ring: readonly Vec2[]): Vec2[] {
  return ringArea(ring) >= 0 ? [...ring] : [...ring].reverse();
}

export class LandmarkBuilder {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly info: number[] = [];
  readonly idx: number[] = [];
  /** Building index (for the highlight) and ground height of the current building. */
  index = 0;
  base = 0;

  /** Start writing the next building. */
  begin(index: number, base: number): void {
    this.index = index;
    this.base = base;
  }

  get vertexCount(): number {
    return this.pos.length / 3;
  }
  get triangleCount(): number {
    return this.idx.length / 3;
  }

  private vert(p: V3, n: V3, m: Mat): number {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.col.push(m.color.r, m.color.g, m.color.b);
    this.info.push(this.index, this.base, m.style + 4 * m.cls, m.part);
    return this.pos.length / 3 - 1;
  }

  /**
   * One flat triangle. The normal is the geometric one, flipped to agree with `hint` (a direction
   * the surface should face). Degenerate triangles are dropped.
   */
  tri(a: V3, b: V3, c: V3, m: Mat, hint: V3): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-7) return;
    nx /= l;
    ny /= l;
    nz /= l;
    const flip = nx * hint[0] + ny * hint[1] + nz * hint[2] < 0;
    if (flip) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const n: V3 = [nx, ny, nz];
    const i0 = this.vert(a, n, m);
    const i1 = this.vert(flip ? c : b, n, m);
    const i2 = this.vert(flip ? b : c, n, m);
    this.idx.push(i0, i1, i2);
  }

  /** Planar quad a-b-c-d (in order around its edge). */
  quad(a: V3, b: V3, c: V3, d: V3, m: Mat, hint: V3): void {
    this.tri(a, b, c, m, hint);
    this.tri(a, c, d, m, hint);
  }

  /** Horizontal polygon (with holes) at height `y`, facing up or down. */
  cap(
    outline: readonly Vec2[],
    holes: readonly (readonly Vec2[])[],
    y: number,
    m: Mat,
    up = true,
  ): void {
    const contour = outline.map((p) => new THREE.Vector2(p.x, p.z));
    const holeV = holes.map((h) => h.map((p) => new THREE.Vector2(p.x, p.z)));
    let faces: number[][];
    try {
      faces = THREE.ShapeUtils.triangulateShape(contour, holeV);
    } catch {
      faces = [];
    }
    const all = [...contour, ...holeV.flat()];
    const hint: V3 = [0, up ? 1 : -1, 0];
    for (const f of faces) {
      const p = (i: number): V3 => [all[f[i]!]!.x, y, all[f[i]!]!.y];
      this.tri(p(0), p(1), p(2), m, hint);
    }
  }

  /** Same as `cap` but each vertex gets its own height (sloped roofs). */
  slopedCap(
    outline: readonly Vec2[],
    heightAt: (x: number, z: number) => number,
    m: Mat,
    holes: readonly (readonly Vec2[])[] = [],
  ): void {
    const contour = outline.map((p) => new THREE.Vector2(p.x, p.z));
    const holeV = holes.map((h) => h.map((p) => new THREE.Vector2(p.x, p.z)));
    let faces: number[][];
    try {
      faces = THREE.ShapeUtils.triangulateShape(contour, holeV);
    } catch {
      faces = [];
    }
    const all = [...contour, ...holeV.flat()];
    for (const f of faces) {
      const p = (i: number): V3 => {
        const q = all[f[i]!]!;
        return [q.x, heightAt(q.x, q.y), q.y];
      };
      this.tri(p(0), p(1), p(2), m, [0, 1, 0]);
    }
  }

  /** Outward horizontal normal direction of ring edge p→q (rings are normalised to positive area). */
  private static outward(p: Vec2, q: Vec2, s: number): V3 {
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const l = Math.hypot(dx, dz) || 1;
    return [(s * dz) / l, 0, (-s * dx) / l];
  }

  /**
   * Walls between two rings with the same vertex count: `lower` at height `y0`, `upper` at `y1`.
   * `outward` is 1 for a solid's outer wall, −1 for a hole (faces into the courtyard). `tilt` adds an
   * upward (+) or downward (−) lean to the facing hint (roof-like lofts, undersides).
   */
  loft(
    lower: readonly Vec2[],
    y0: number,
    upper: readonly Vec2[],
    y1: number,
    m: Mat,
    outward: 1 | -1 = 1,
    tilt = 0,
  ): void {
    const n = lower.length;
    const s = (ringArea(lower) >= 0 ? 1 : -1) * outward;
    for (let i = 0; i < n; i++) {
      const k = (i + 1) % n;
      const p0 = lower[i]!;
      const q0 = lower[k]!;
      const p1 = upper[i]!;
      const q1 = upper[k]!;
      const o = LandmarkBuilder.outward(p0, q0, s);
      const hint: V3 = [o[0], tilt, o[2]];
      this.quad([p0.x, y0, p0.z], [q0.x, y0, q0.z], [q1.x, y1, q1.z], [p1.x, y1, p1.z], m, hint);
    }
  }

  /** Vertical walls of a ring from `y0` to `y1`. */
  walls(ring: readonly Vec2[], y0: number, y1: number, m: Mat, outward: 1 | -1 = 1): void {
    this.loft(ring, y0, ring, y1, m, outward);
  }

  /**
   * Extruded solid: walls plus a flat top (and optionally a parapet lip). Holes get inward walls.
   * `roof` of `null` leaves the top open (a following part covers it).
   */
  prism(
    outline: readonly Vec2[],
    holes: readonly (readonly Vec2[])[],
    y0: number,
    y1: number,
    wall: Mat,
    roof: Mat | null = roofMat(wall.color),
  ): void {
    this.walls(outline, y0, y1, wall, 1);
    for (const h of holes) this.walls(h, y0, y1, wall, -1);
    if (roof) this.cap(outline, holes, y1, roof, true);
  }

  /** Vertical cylinder (or prism with `segs` sides). */
  cylinder(
    cx: number,
    cz: number,
    r: number,
    y0: number,
    y1: number,
    segs: number,
    wall: Mat,
    roof: Mat | null = roofMat(wall.color),
  ): void {
    this.prism(circleRing(cx, cz, r, segs), [], y0, y1, wall, roof);
  }

  /** Axis-aligned-in-its-own-frame box. */
  box(
    cx: number,
    cz: number,
    hx: number,
    hz: number,
    rot: number,
    y0: number,
    y1: number,
    wall: Mat,
    roof: Mat | null = roofMat(wall.color),
  ): void {
    this.prism(rectRing(cx, cz, hx, hz, rot), [], y0, y1, wall, roof);
  }

  /**
   * Dome / cone: rings from `r0` at height `y0` to a point (or a flat top of radius `rTop`) following
   * `profile(t)` (t in 0..1 → radius factor 1..0, e.g. a spherical or conical profile).
   */
  dome(
    cx: number,
    cz: number,
    r: number,
    y0: number,
    height: number,
    segs: number,
    steps: number,
    m: Mat,
    profile: (t: number) => number = (t) => Math.sqrt(Math.max(0, 1 - t * t)),
    rotation = 0,
  ): void {
    let prev = circleRing(cx, cz, r, segs, rotation);
    let prevY = y0;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const rr = Math.max(0.001, r * profile(t));
      const y = y0 + height * t;
      const ring = circleRing(cx, cz, rr, segs, rotation);
      this.loft(prev, prevY, ring, y, m, 1, 1);
      prev = ring;
      prevY = y;
    }
    // Close the apex.
    this.cap(prev, [], prevY, m, true);
  }

  /** The geometry for everything collected so far. */
  toGeometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.info, 4));
    geo.setAttribute('aSmooth', smoothNormals(this.pos, this.nor));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(this.idx), 1));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    return geo;
  }
}

/**
 * Normals averaged over vertices at the same position (1 cm): the ink hull pushes corners out
 * evenly. Same as the generic building mesh.
 */
function smoothNormals(pos: number[], nor: number[]): THREE.BufferAttribute {
  const sums = new Map<string, [number, number, number]>();
  const n = pos.length / 3;
  const key = (i: number) =>
    `${Math.round(pos[i * 3]! * 100)},${Math.round(pos[i * 3 + 1]! * 100)},${Math.round(pos[i * 3 + 2]! * 100)}`;
  for (let i = 0; i < n; i++) {
    const k = key(i);
    const s = sums.get(k);
    if (s) {
      s[0] += nor[i * 3]!;
      s[1] += nor[i * 3 + 1]!;
      s[2] += nor[i * 3 + 2]!;
    } else sums.set(k, [nor[i * 3]!, nor[i * 3 + 1]!, nor[i * 3 + 2]!]);
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = sums.get(key(i))!;
    const l = Math.hypot(s[0], s[1], s[2]) || 1;
    out[i * 3] = s[0] / l;
    out[i * 3 + 1] = s[1] / l;
    out[i * 3 + 2] = s[2] / l;
  }
  return new THREE.BufferAttribute(out, 3);
}
