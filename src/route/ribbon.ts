/**
 * Geometry for the glowing route ribbon: a strip of triangles along the polyline, draped on the
 * terrain. Pure arrays (no three.js) so it can be tested.
 *
 * Per vertex: position (x, y, z), `dist` (metres along the route) and `side` (-1 left edge ..
 * +1 right edge). The shader uses `dist` for the flowing chevrons and for hiding the part already
 * walked, and `side` for the soft edges.
 */
import { densify } from './polyline';
import type { XZPoint } from './polyline';

export interface RibbonData {
  positions: Float32Array;
  dist: Float32Array;
  side: Float32Array;
  /** Outward unit-ish direction (x, z) of each vertex, for widening the ribbon at a distance. */
  normal: Float32Array;
  indices: Uint32Array;
  length: number;
}

export interface RibbonOptions {
  /** Full width (m). Default 2.4. */
  width?: number;
  /** Lift above the ground (m). Default 0.45. */
  lift?: number;
  /** Longest segment (m) before the line is subdivided to follow the terrain. Default 2. */
  maxSegment?: number;
}

export function buildRibbon(
  polyline: readonly XZPoint[],
  groundHeight: (x: number, z: number) => number,
  options: RibbonOptions = {},
): RibbonData {
  const half = (options.width ?? 2.4) / 2;
  const lift = options.lift ?? 0.45;
  const pts = densify(polyline, options.maxSegment ?? 2);
  const n = pts.length;
  const positions = new Float32Array(n * 2 * 3);
  const dist = new Float32Array(n * 2);
  const side = new Float32Array(n * 2);
  const normal = new Float32Array(n * 2 * 2);
  const indices = new Uint32Array(Math.max(0, n - 1) * 6);

  // Segment directions (unit), perpendicular is (-dz, dx).
  const dirs: [number, number][] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1]![0] - pts[i]![0];
    const dz = pts[i + 1]![1] - pts[i]![1];
    const l = Math.hypot(dx, dz) || 1;
    dirs.push([dx / l, dz / l]);
  }

  let acc = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) acc += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    const a = dirs[Math.max(0, i - 1)] ?? [0, -1];
    const b = dirs[Math.min(dirs.length - 1, i)] ?? a;
    // Mitre: average the two perpendiculars, widen so the edges stay `half` from the centre line.
    let nx = -a[1] - b[1];
    let nz = a[0] + b[0];
    const nl = Math.hypot(nx, nz);
    let scale = 1;
    if (nl < 1e-6) {
      nx = -a[1];
      nz = a[0];
    } else {
      nx /= nl;
      nz /= nl;
      scale = Math.min(2, 1 / Math.max(0.5, nx * -a[1] + nz * a[0]));
    }
    const [x, z] = pts[i]!;
    const y = groundHeight(x, z) + lift;
    for (let s = 0; s < 2; s++) {
      const sign = s === 0 ? -1 : 1;
      const v = i * 2 + s;
      positions[v * 3] = x + nx * half * scale * sign;
      positions[v * 3 + 1] = y;
      positions[v * 3 + 2] = z + nz * half * scale * sign;
      dist[v] = acc;
      side[v] = sign;
      normal[v * 2] = nx * scale * sign;
      normal[v * 2 + 1] = nz * scale * sign;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const v = i * 2;
    const o = i * 6;
    indices[o] = v;
    indices[o + 1] = v + 1;
    indices[o + 2] = v + 2;
    indices[o + 3] = v + 1;
    indices[o + 4] = v + 3;
    indices[o + 5] = v + 2;
  }
  return { positions, dist, side, normal, indices, length: acc };
}
