/**
 * Ground layers draped on the terrain mesh: land use polygons, and walkway/road ribbons built from
 * navgraph edges. Everything is merged into a few BufferGeometries (flat vertex colours) and lifted a
 * few centimetres above the mesh; the materials use polygonOffset on top of that to avoid z-fighting.
 */
import * as THREE from 'three';
import { hashString } from './hash';
import { STYLE } from './style/style';
import type { GroundStyle } from './style/style';
import type { LandusePolygon, NavPath } from './worldData';
import type { Terrain } from './terrain';
import { terrainNormal } from './terrainMesh';
import type { Vec2 } from './WorldQuery';

/** Accumulates triangles (non-indexed) with per-vertex normals and colours. */
export class TriBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  /** −1…1 across a ribbon (0 elsewhere): lets the shader darken path edges. */
  readonly edges: number[] = [];
  /** Layer height above the terrain (the lift, m): the shader pulls higher layers towards the camera. */
  readonly layers: number[] = [];

  get triangleCount(): number {
    return this.positions.length / 9;
  }

  vertex(
    x: number,
    y: number,
    z: number,
    n: THREE.Vector3,
    c: THREE.Color,
    edge = 0,
    layer = 0,
  ): void {
    this.edges.push(edge);
    this.layers.push(layer);
    this.positions.push(x, y, z);
    this.normals.push(n.x, n.y, n.z);
    this.colors.push(c.r, c.g, c.b);
  }

  toGeometry(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setAttribute('aEdge', new THREE.Float32BufferAttribute(this.edges, 1));
    geo.setAttribute('aLayer', new THREE.Float32BufferAttribute(this.layers, 1));
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    return geo;
  }
}

// ---------------------------------------------------------------------------------------------
// Land use
// ---------------------------------------------------------------------------------------------

interface LandStyle {
  color: string;
  /** Height above the terrain mesh (m); higher kinds draw over lower ones. */
  lift: number;
}

export const LANDUSE_STYLE: Record<string, LandStyle> = {
  grass: { color: '#86c46a', lift: 0.03 },
  scrub: { color: '#6fa656', lift: 0.04 },
  garden: { color: '#8fbf63', lift: 0.045 },
  wood: { color: '#5d9a52', lift: 0.05 },
  sand: { color: '#e3d19a', lift: 0.055 },
  playground: { color: '#d9b36a', lift: 0.06 },
  pitch: { color: '#58b062', lift: 0.065 },
  island: { color: '#8aac6c', lift: 0.07 },
  parking: { color: '#6d7078', lift: 0.075 },
  road: { color: '#575961', lift: 0.08 },
  plaza: { color: '#d9d0c0', lift: 0.085 },
  water: { color: '#5aa9da', lift: 0.09 },
};
const DEFAULT_LAND: LandStyle = { color: '#86c46a', lift: 0.03 };

/** Broad natural areas sit on gently rolling ground, so they can use bigger triangles. */
const LARGE_AREA_KINDS = new Set(['grass', 'scrub', 'wood']);

type Tri = [number, number, number, number, number, number];

/** Split triangles (longest edge first) until every edge is at most `maxEdge`. */
export function subdivideTriangle(tri: Tri, maxEdge: number, out: Tri[]): void {
  const stack: Tri[] = [tri];
  const max2 = maxEdge * maxEdge;
  while (stack.length) {
    const t = stack.pop()!;
    const [ax, az, bx, bz, cx, cz] = t;
    const ab = (bx - ax) ** 2 + (bz - az) ** 2;
    const bc = (cx - bx) ** 2 + (cz - bz) ** 2;
    const ca = (ax - cx) ** 2 + (az - cz) ** 2;
    const longest = Math.max(ab, bc, ca);
    if (longest <= max2) {
      out.push(t);
      continue;
    }
    if (longest === ab) {
      const mx = (ax + bx) / 2;
      const mz = (az + bz) / 2;
      stack.push([ax, az, mx, mz, cx, cz], [mx, mz, bx, bz, cx, cz]);
    } else if (longest === bc) {
      const mx = (bx + cx) / 2;
      const mz = (bz + cz) / 2;
      stack.push([ax, az, bx, bz, mx, mz], [ax, az, mx, mz, cx, cz]);
    } else {
      const mx = (cx + ax) / 2;
      const mz = (cz + az) / 2;
      stack.push([ax, az, bx, bz, mx, mz], [mx, mz, bx, bz, cx, cz]);
    }
  }
}

/** Triangulate a polygon with holes into (x, z) triangles (any winding in, any winding out). */
export function triangulatePolygon(
  outline: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
): Tri[] {
  const contour = outline.map((p) => new THREE.Vector2(p.x, p.z));
  const holeV = holes.map((h) => h.map((p) => new THREE.Vector2(p.x, p.z)));
  let faces: number[][];
  try {
    faces = THREE.ShapeUtils.triangulateShape(contour, holeV);
  } catch {
    return [];
  }
  const all = [...contour, ...holeV.flat()];
  const out: Tri[] = [];
  for (const f of faces) {
    const a = all[f[0]!]!;
    const b = all[f[1]!]!;
    const c = all[f[2]!]!;
    out.push([a.x, a.y, b.x, b.y, c.x, c.y]);
  }
  return out;
}

/** Orient a triangle so that it faces up (+y) when x is east and z is south. */
function faceUp(t: Tri): Tri {
  const [ax, az, bx, bz, cx, cz] = t;
  const cross = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
  return cross > 0 ? t : [ax, az, cx, cz, bx, bz];
}

export function buildLanduseGeometry(
  polygons: readonly LandusePolygon[],
  mesh: Terrain,
  maxEdge = 10,
  ground: GroundStyle = STYLE.ground,
): THREE.BufferGeometry {
  const b = new TriBuilder();
  const n = new THREE.Vector3();
  const color = new THREE.Color();
  for (const poly of polygons) {
    const style = LANDUSE_STYLE[poly.kind] ?? DEFAULT_LAND;
    const jitter = (hashString(poly.id) % 1000) / 1000;
    color.set(ground.landuse[poly.kind] ?? style.color);
    if (poly.kind === 'pitch' && poly.sport === 'athletics') color.set(ground.athletics);
    // Slight per-polygon brightness variation so neighbouring lawns read as separate patches.
    color.multiplyScalar(0.94 + jitter * 0.1);
    const tris: Tri[] = [];
    for (const t of triangulatePolygon(poly.outline, poly.holes)) {
      subdivideTriangle(t, LARGE_AREA_KINDS.has(poly.kind) ? maxEdge * 2.4 : maxEdge, tris);
    }
    for (const t of tris) {
      const [ax, az, bx, bz, cx, cz] = faceUp(t);
      for (const [x, z] of [
        [ax, az],
        [bx, bz],
        [cx, cz],
      ] as const) {
        terrainNormal(mesh, x, z, n);
        b.vertex(x, mesh.meshHeightAt(x, z) + style.lift, z, n, color, 0, style.lift);
      }
    }
  }
  return b.toGeometry();
}

// ---------------------------------------------------------------------------------------------
// Walkways and roads
// ---------------------------------------------------------------------------------------------

interface PathStyle {
  width: number;
  color: string;
  lift: number;
}

export const PATH_STYLE: Record<string, PathStyle> = {
  road: { width: 7, color: '#4b4e56', lift: 0.1 },
  service: { width: 5, color: '#585b63', lift: 0.11 },
  cycleway: { width: 2.4, color: '#b0705f', lift: 0.12 },
  path: { width: 2.2, color: '#bfa982', lift: 0.125 },
  sidewalk: { width: 2, color: '#cfc8b9', lift: 0.13 },
  footway: { width: 2.5, color: '#d6cfc0', lift: 0.135 },
  connector: { width: 2, color: '#d6cfc0', lift: 0.14 },
  steps: { width: 2.5, color: '#e9e2d3', lift: 0.15 },
  crossing: { width: 4, color: '#4b4e56', lift: 0.155 },
};
const DEFAULT_PATH: PathStyle = { width: 2.5, color: '#d6cfc0', lift: 0.135 };
const MARK_LIFT = 0.2;

/** Resample a flat polyline so that no segment is longer than `maxStep`. */
export function resamplePolyline(pts: readonly number[], maxStep: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i + 1 < pts.length; i += 2) {
    const x = pts[i]!;
    const z = pts[i + 1]!;
    if (out.length === 0) {
      out.push({ x, z });
      continue;
    }
    const p = out[out.length - 1]!;
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < 1e-6) continue;
    const parts = Math.max(1, Math.ceil(d / maxStep));
    for (let k = 1; k <= parts; k++) {
      out.push({ x: p.x + ((x - p.x) * k) / parts, z: p.z + ((z - p.z) * k) / parts });
    }
  }
  return out;
}

/** Add a ribbon of the given width along a polyline, offset sideways by `offset` metres. */
export function addRibbon(
  b: TriBuilder,
  line: readonly Vec2[],
  width: number,
  offset: number,
  lift: number,
  color: THREE.Color,
  mesh: Terrain,
): void {
  const m = line.length;
  if (m < 2) return;
  // Left normal of each segment (x east, z south): n = (−dz, dx).
  const segN: Vec2[] = [];
  for (let i = 0; i < m - 1; i++) {
    const dx = line[i + 1]!.x - line[i]!.x;
    const dz = line[i + 1]!.z - line[i]!.z;
    const l = Math.hypot(dx, dz) || 1;
    segN.push({ x: -dz / l, z: dx / l });
  }
  const A: Vec2[] = [];
  const B: Vec2[] = [];
  const h = width / 2;
  for (let i = 0; i < m; i++) {
    const n0 = segN[Math.max(0, i - 1)]!;
    const n1 = segN[Math.min(m - 2, i)]!;
    let nx = n0.x + n1.x;
    let nz = n0.z + n1.z;
    const l = Math.hypot(nx, nz);
    if (l < 1e-6) {
      nx = n1.x;
      nz = n1.z;
    } else {
      nx /= l;
      nz /= l;
    }
    const miter = 1 / Math.max(0.45, nx * n1.x + nz * n1.z);
    const p = line[i]!;
    A.push({ x: p.x + nx * (offset + h * miter), z: p.z + nz * (offset + h * miter) });
    B.push({ x: p.x + nx * (offset - h * miter), z: p.z + nz * (offset - h * miter) });
  }
  const n = new THREE.Vector3();
  const v = (p: Vec2, edge: number) => {
    terrainNormal(mesh, p.x, p.z, n);
    b.vertex(p.x, mesh.meshHeightAt(p.x, p.z) + lift, p.z, n, color, edge, lift);
  };
  for (let i = 0; i < m - 1; i++) {
    v(A[i]!, 1);
    v(A[i + 1]!, 1);
    v(B[i]!, -1);
    v(B[i]!, -1);
    v(A[i + 1]!, 1);
    v(B[i + 1]!, -1);
  }
}

/** Add a small rectangle centred at `c`, `along` metres in direction d and `across` in its normal. */
function addBar(
  b: TriBuilder,
  c: Vec2,
  d: Vec2,
  along: number,
  across: number,
  lift: number,
  color: THREE.Color,
  mesh: Terrain,
): void {
  const nx = -d.z;
  const nz = d.x;
  const corner = (sa: number, sn: number): Vec2 => ({
    x: c.x + d.x * sa * (along / 2) + nx * sn * (across / 2),
    z: c.z + d.z * sa * (along / 2) + nz * sn * (across / 2),
  });
  const n = new THREE.Vector3();
  const v = (p: Vec2) => {
    terrainNormal(mesh, p.x, p.z, n);
    b.vertex(p.x, mesh.meshHeightAt(p.x, p.z) + lift, p.z, n, color, 0, lift);
  };
  const a = corner(-1, 1);
  const bb = corner(1, 1);
  const cc = corner(-1, -1);
  const dd = corner(1, -1);
  v(a);
  v(bb);
  v(cc);
  v(cc);
  v(bb);
  v(dd);
}

function segDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

/**
 * Which crossings get zebra stripes: OSM often maps one crosswalk as several overlapping or fanned
 * ways (e.g. at Pioneer Village), which drew crossed stripe sets. Longest first, a crossing is
 * striped unless more than `maxShare` of its length lies within `minGap` metres of a crossing that is
 * already striped (it then keeps its asphalt but no stripes). Two crosswalks that only touch at a
 * corner both stay striped.
 */
export function zebraCrossings(
  lines: readonly (readonly Vec2[])[],
  minGap: number,
  maxShare = 0.3,
): boolean[] {
  const fine = lines.map((l) => resamplePolyline(l.flatMap((p) => [p.x, p.z]), 1));
  const len = (l: readonly Vec2[]) => {
    let s = 0;
    for (let i = 0; i + 1 < l.length; i++)
      s += Math.hypot(l[i + 1]!.x - l[i]!.x, l[i + 1]!.z - l[i]!.z);
    return s;
  };
  const order = lines
    .map((l, i) => ({ i, len: len(l) }))
    .sort((a, b) => b.len - a.len || a.i - b.i);
  const keep = lines.map(() => false);
  const kept: number[] = [];
  for (const { i } of order) {
    const pts = fine[i]!;
    let near = 0;
    for (const p of pts) {
      const hit = kept.some((k) => {
        const q = lines[k]!;
        for (let j = 0; j + 1 < q.length; j++) if (segDist(p, q[j]!, q[j + 1]!) < minGap) return true;
        return false;
      });
      if (hit) near++;
    }
    if (pts.length > 0 && near / pts.length <= maxShare) {
      keep[i] = true;
      kept.push(i);
    }
  }
  return keep;
}

export interface PathGeometries {
  /** Roads and walkways (asphalt, concrete, dirt, steps). */
  surface: THREE.BufferGeometry;
  /** Zebra stripes and step bars drawn over `surface`. */
  marks: THREE.BufferGeometry;
}

export function buildPathGeometries(
  paths: readonly NavPath[],
  mesh: Terrain,
  ground: GroundStyle = STYLE.ground,
): PathGeometries {
  const surface = new TriBuilder();
  const marks = new TriBuilder();
  const mark = new THREE.Color(ground.mark);
  const stepBar = new THREE.Color(ground.stepBar);
  const color = new THREE.Color();
  const crossings = paths.filter((p) => p.layer === 0 && p.kind === 'crossing');
  const zebraOk = zebraCrossings(
    crossings.map((p) => resamplePolyline(p.pts, 5)),
    (PATH_STYLE.crossing?.width ?? 4) * 0.9,
  );
  const striped = new Set(crossings.filter((_, i) => zebraOk[i]));
  for (const path of paths) {
    if (path.layer !== 0 || path.kind === 'plaza') continue; // tunnels/bridges aren't ground; plazas are polygons
    const style = PATH_STYLE[path.kind] ?? DEFAULT_PATH;
    const line = resamplePolyline(path.pts, 5);
    if (line.length < 2) continue;
    addRibbon(
      surface,
      line,
      style.width,
      0,
      style.lift,
      color.set(ground.path[path.kind] ?? style.color),
      mesh,
    );
    if (path.kind === 'crossing') {
      if (!striped.has(path)) continue; // overlaps a striped crossing (see zebraCrossings)
      // Zebra: stripes parallel to the walking direction, spread across the crossing's width.
      for (let o = -1.8; o <= 1.81; o += 0.9)
        addRibbon(marks, line, 0.45, o, MARK_LIFT, mark, mesh);
    } else if (path.kind === 'steps') {
      // Step edges: short bars across the stairs every 0.8 m.
      let carry = 0.4;
      for (let i = 0; i + 1 < line.length; i++) {
        const p = line[i]!;
        const q = line[i + 1]!;
        const len = Math.hypot(q.x - p.x, q.z - p.z);
        if (len < 1e-6) continue;
        const d = { x: (q.x - p.x) / len, z: (q.z - p.z) / len };
        for (let s = carry; s < len; s += 0.8) {
          const c = { x: p.x + d.x * s, z: p.z + d.z * s };
          addBar(marks, c, d, 0.18, style.width * 0.92, MARK_LIFT, stepBar, mesh);
          carry = s + 0.8 - len;
        }
        if (carry < 0) carry = 0.4;
      }
    }
  }
  return { surface: surface.toGeometry(), marks: marks.toGeometry() };
}

/** Distance-query helper for keeping trees off walkways: cells of path segments with half widths. */
export function pathHalfWidth(kind: string): number {
  return (PATH_STYLE[kind] ?? DEFAULT_PATH).width / 2;
}
