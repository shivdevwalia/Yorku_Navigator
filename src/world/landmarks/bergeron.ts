/**
 * Bergeron Centre for Engineering Excellence: a faceted glass facade of triangular panels
 * (alternating pushed-out vertices, blue / white / yellow panes) under a single-pitch green roof that
 * rises towards the north. Footprint = the real OSM outline.
 */
import type { WorldBuilding } from '../worldData';
import type { Vec2 } from '../WorldQuery';
import { hashString } from '../hash';
import { LandmarkBuilder, LM, litMat, plainMat, wallMat, STYLE_GLASS } from './builder';
import type { Mat, V3 } from './builder';
import { ringBounds } from './shapes';

export const BERGERON_ID = 'w239605501';

const PANES = [
  LM.glass,
  LM.glass,
  LM.glassDeep,
  LM.glassPale,
  LM.glassPale,
  LM.white,
  LM.glassDeep,
  LM.yellow,
].map((c) => litMat(c));

/** Faceted wall: rows of triangles with every other vertex pushed out by `amp`. */
export function facetedWalls(
  g: LandmarkBuilder,
  ring: readonly Vec2[],
  yBottom: number,
  topAt: (x: number, z: number) => number,
  rows: number,
  bay: number,
  amp: number,
  panes: readonly Mat[],
  seed: string,
): void {
  const n = ring.length;
  const s =
    Math.sign(
      ring.reduce((a, p, i) => a + (p.x * ring[(i + 1) % n]!.z - ring[(i + 1) % n]!.x * p.z), 0),
    ) || 1;
  for (let e = 0; e < n; e++) {
    const p = ring[e]!;
    const q = ring[(e + 1) % n]!;
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.3) continue;
    const nx = (s * dz) / len;
    const nz = (-s * dx) / len;
    const bays = Math.max(1, Math.round(len / bay));
    const pt = (i: number, r: number): V3 => {
      const u = i / bays;
      const x = p.x + dx * u;
      const z = p.z + dz * u;
      const y = yBottom + ((topAt(x, z) - yBottom) * r) / rows;
      const interior = i > 0 && i < bays && r > 0 && r < rows;
      const push = interior && (i + r) % 2 === 0 ? amp : 0;
      return [x + nx * push, y, z + nz * push];
    };
    for (let r = 0; r < rows; r++) {
      for (let i = 0; i < bays; i++) {
        const a = pt(i, r);
        const b = pt(i + 1, r);
        const c = pt(i + 1, r + 1);
        const d = pt(i, r + 1);
        const hint: V3 = [nx, 0, nz];
        const pick = (k: number) =>
          panes[(hashString(`${seed}${e}.${i}.${r}.${k}`) >>> 3) % panes.length]!;
        if ((i + r) % 2 === 0) {
          g.tri(a, b, c, pick(0), hint);
          g.tri(a, c, d, pick(1), hint);
        } else {
          g.tri(a, b, d, pick(0), hint);
          g.tri(b, c, d, pick(1), hint);
        }
      }
    }
  }
}

export function buildBergeron(b: WorldBuilding, g: LandmarkBuilder): void {
  const y0 = b.base;
  const bb = ringBounds(b.outline);
  const cz = (bb.minZ + bb.maxZ) / 2;
  const depth = bb.maxZ - bb.minZ;
  const lo = y0 + b.height * 0.8;
  const rise = Math.min(8, b.height * 0.3);
  // Roof height rises towards the north (−z).
  const topAt = (_x: number, z: number) =>
    lo + rise * Math.min(1, Math.max(0, 0.5 + (cz - z) / depth));
  const groundTop = y0 + 4.6;
  // Glass ground floor.
  g.walls(b.outline, y0 - 0.6, groundTop, wallMat(LM.glass, STYLE_GLASS), 1);
  // Faceted upper facade.
  facetedWalls(g, b.outline, groundTop, topAt, 3, 4.2, 0.45, PANES, b.id);
  g.slopedCap(b.outline, topAt, plainMat(LM.green));
}
