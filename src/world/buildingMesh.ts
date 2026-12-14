/**
 * All buildings merged into one BufferGeometry: flat-shaded walls (one quad per outline edge), a
 * triangulated roof per footprint, and a parapet lip (inset roof, flat cap, inner face), with
 * per-vertex data for the stylised building shader:
 *   - `color`  base wall colour (hash of the building id + palette: concrete, brick or glass)
 *   - `aInfo`  (building index, ground base height, style code, part)
 *              style code = facade style (0 concrete / 1 brick / 2 glass) + 4 × building class
 *              part = 0 wall, 1 roof, 2 parapet cap, 3 inside of the parapet
 */
import * as THREE from 'three';
import { hashString } from './hash';
import { STYLE_PRESETS } from './style/stylePreset';
import type { BuildingStyle } from './style/stylePreset';
import type { WorldBuilding } from './worldData';
import { buildingVolumes, ringArea } from './worldData';
import type { Vec2 } from './WorldQuery';

export const STYLE_CONCRETE = 0;
export const STYLE_BRICK = 1;
export const STYLE_GLASS = 2;

/** Building class: drives window size and the ground-floor row (see the building shader). */
export const CLASS_SMALL = 0; // houses, garages, sheds: small windows, no storefront
export const CLASS_INSTITUTION = 1; // university / civic: big window strips, glassy ground floor
export const CLASS_COMMERCIAL = 2; // retail, industrial, stadiums: regular windows, storefront row

/** Values of the 4th `aInfo` component: which part of the building a vertex belongs to. */
export const PART_WALL = 0;
export const PART_ROOF = 1;
export const PART_LIP = 2; // the flat top of the parapet
export const PART_PARAPET_INNER = 3; // inside face of the parapet

/** Roofs sit this far below the wall tops so the walls form a small parapet. */
export const PARAPET = 0.4;
/** Width (m) of the parapet lip: the roof is inset by this much from the wall outline. */
export const LIP_WIDTH = 0.45;
/** Buildings smaller than this footprint (m²) get a plain roof (no inset lip). */
const LIP_MIN_AREA = 60;
/** Walls start this far below the base so they never float above sloping ground. */
export const SKIRT = 0.6;

const RESIDENTIAL = new Set([
  'house',
  'detached',
  'semidetached_house',
  'residential',
  'dormitory',
  'apartments',
  'terrace',
]);
const COMMERCIAL = new Set(['retail', 'commercial', 'industrial', 'stadium', 'grandstand']);
const INSTITUTION = new Set(['university', 'college', 'public', 'church', 'train_station']);

export function buildingClass(b: Pick<WorldBuilding, 'buildingType'> & { area?: number }): number {
  if (INSTITUTION.has(b.buildingType)) return CLASS_INSTITUTION;
  if (COMMERCIAL.has(b.buildingType)) return CLASS_COMMERCIAL;
  if (b.buildingType === 'yes') return (b.area ?? 0) > 500 ? CLASS_INSTITUTION : CLASS_SMALL;
  return CLASS_SMALL;
}

type LookPalette = Pick<BuildingStyle, 'concrete' | 'brick' | 'glass'>;
const colorCache = new WeakMap<readonly string[], THREE.Color[]>();
function colors(list: readonly string[]): THREE.Color[] {
  let c = colorCache.get(list);
  if (!c) {
    c = list.map((h) => new THREE.Color(h));
    colorCache.set(list, c);
  }
  return c;
}

/**
 * Choose a facade style (and class) and base colour for a building from its id, type and height.
 * `style` is the facade style (concrete / brick / glass); `cls` the building class.
 */
export function buildingLook(
  b: Pick<WorldBuilding, 'id' | 'buildingType' | 'height'> & { area?: number },
  palette: LookPalette = STYLE_PRESETS.a.building,
): { style: number; cls: number; color: THREE.Color } {
  const h = hashString(b.id);
  const r = (h % 997) / 997;
  const r2 = ((h >>> 10) % 991) / 991;
  let style: number;
  if (RESIDENTIAL.has(b.buildingType)) {
    style = r < 0.8 ? STYLE_BRICK : STYLE_CONCRETE;
  } else if (b.height > 30) {
    style = r < 0.5 ? STYLE_GLASS : STYLE_CONCRETE;
  } else {
    style = r < 0.5 ? STYLE_CONCRETE : r < 0.8 ? STYLE_BRICK : STYLE_GLASS;
  }
  const list =
    style === STYLE_BRICK
      ? palette.brick
      : style === STYLE_GLASS
        ? palette.glass
        : palette.concrete;
  const swatches = colors(list);
  const color = swatches[Math.floor(r2 * swatches.length) % swatches.length]!.clone();
  // Subtle brightness / hue wobble per building.
  color.offsetHSL((r - 0.5) * 0.015, 0, (r2 - 0.5) * 0.06);
  return { style, cls: buildingClass(b), color };
}

/** Move each ring vertex `d` metres towards the solid (miter-joined, clamped). */
export function insetRing(ring: readonly Vec2[], d: number, outward: 1 | -1): Vec2[] {
  const s = (ringArea(ring) >= 0 ? 1 : -1) * outward;
  const n = ring.length;
  const nor: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % n]!;
    const dx = q.x - p.x;
    const dz = q.z - p.z;
    const len = Math.hypot(dx, dz) || 1;
    nor.push({ x: (s * dz) / len, z: (-s * dx) / len }); // wall normal (away from the solid)
  }
  return ring.map((p, i) => {
    const a = nor[(i + n - 1) % n]!;
    const b = nor[i]!;
    let bx = a.x + b.x;
    let bz = a.z + b.z;
    const bl = Math.hypot(bx, bz);
    if (bl < 1e-6) return { x: p.x, z: p.z };
    bx /= bl;
    bz /= bl;
    const k = d / Math.max(0.5, bx * b.x + bz * b.z); // miter length, limited to 2d
    return { x: p.x - bx * k, z: p.z - bz * k };
  });
}

export interface BuildingGeometryOptions {
  palette?: LookPalette;
  /** Add `aSmooth` (welded corner normals) for the inverted-hull outline. */
  smoothNormals?: boolean;
}

/**
 * Geometry for all buildings. Building `i` of the input gets index `i` in the `aInfo` attribute
 * (used by the shader to highlight one building).
 */
export function buildBuildingsGeometry(
  buildings: readonly WorldBuilding[],
  opts: BuildingGeometryOptions = {},
): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const info: number[] = [];
  const idx: number[] = [];

  buildings.forEach((b, bi) => {
    const { style, cls, color } = buildingLook(b, opts.palette);
    const styleCode = style + 4 * cls;
    for (const part of buildingVolumes(b)) {
      const bottom = part.minHeight > 0 ? b.base + part.minHeight : b.base - SKIRT;
      const wallTop = b.base + part.height;
      const roofY = part.height > 4 ? wallTop - PARAPET : wallTop;

      const push = (
        x: number,
        y: number,
        z: number,
        nx: number,
        ny: number,
        nz: number,
        kind = PART_WALL,
      ) => {
        pos.push(x, y, z);
        nor.push(nx, ny, nz);
        col.push(color.r, color.g, color.b);
        info.push(bi, b.base, styleCode, kind);
        return pos.length / 3 - 1;
      };
      /** Triangle wound so that its geometric normal agrees with (nx, ny, nz). */
      const tri = (a: number, b2: number, c: number, nx: number, ny: number, nz: number) => {
        const ux = pos[b2 * 3]! - pos[a * 3]!;
        const uy = pos[b2 * 3 + 1]! - pos[a * 3 + 1]!;
        const uz = pos[b2 * 3 + 2]! - pos[a * 3 + 2]!;
        const vx = pos[c * 3]! - pos[a * 3]!;
        const vy = pos[c * 3 + 1]! - pos[a * 3 + 1]!;
        const vz = pos[c * 3 + 2]! - pos[a * 3 + 2]!;
        const dot = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
        if (dot >= 0) idx.push(a, b2, c);
        else idx.push(a, c, b2);
      };

      const addWalls = (ring: readonly Vec2[], outward: 1 | -1) => {
        const area2 = ringArea(ring);
        const s = (area2 >= 0 ? 1 : -1) * outward;
        for (let i = 0; i < ring.length; i++) {
          const p = ring[i]!;
          const q = ring[(i + 1) % ring.length]!;
          const dx = q.x - p.x;
          const dz = q.z - p.z;
          const len = Math.hypot(dx, dz);
          if (len < 0.05) continue;
          // Outward normal for a positively wound ring is (dz, −dx) / len.
          const nx = (s * dz) / len;
          const nz = (-s * dx) / len;
          const a0 = push(p.x, bottom, p.z, nx, 0, nz);
          const a1 = push(q.x, bottom, q.z, nx, 0, nz);
          const a2 = push(q.x, wallTop, q.z, nx, 0, nz);
          const a3 = push(p.x, wallTop, p.z, nx, 0, nz);
          // (a1−a0) × (a2−a0) = (−dz, 0, dx)·h: choose the winding whose normal matches (nx, nz).
          if (nx * -dz + nz * dx > 0) idx.push(a0, a1, a2, a0, a2, a3);
          else idx.push(a0, a2, a1, a0, a3, a2);
        }
      };
      addWalls(part.outline, 1);
      for (const hole of part.holes) addWalls(hole, -1); // hole walls face into the courtyard

      // Roof: with a parapet lip (inset roof, flat cap, inner face) on all but small buildings.
      const lip = roofY < wallTop && Math.abs(ringArea(part.outline)) >= LIP_MIN_AREA;
      const roofOutline = lip ? insetRing(part.outline, LIP_WIDTH, 1) : part.outline;
      const roofHoles = lip ? part.holes.map((h) => insetRing(h, LIP_WIDTH, -1)) : part.holes;
      const roofPoly = (outline: readonly Vec2[], holes: readonly (readonly Vec2[])[]) => {
        const contour = outline.map((p) => new THREE.Vector2(p.x, p.z));
        const holeV = holes.map((h) => h.map((p) => new THREE.Vector2(p.x, p.z)));
        let faces: number[][];
        try {
          faces = THREE.ShapeUtils.triangulateShape(contour, holeV);
        } catch {
          faces = [];
        }
        return { all: [...contour, ...holeV.flat()], faces };
      };
      let { all, faces } = roofPoly(roofOutline, roofHoles);
      let lipOk = lip;
      if (faces.length === 0 && lip) {
        // The inset outline collapsed (very thin part): fall back to a plain roof.
        lipOk = false;
        ({ all, faces } = roofPoly(part.outline, part.holes));
      }
      const first = pos.length / 3;
      for (const v of all) push(v.x, roofY, v.y, 0, 1, 0, PART_ROOF);
      for (const f of faces) tri(first + f[0]!, first + f[1]!, first + f[2]!, 0, 1, 0);

      if (lipOk) {
        const addLip = (ring: readonly Vec2[], inner: readonly Vec2[], outward: 1 | -1) => {
          const s = (ringArea(ring) >= 0 ? 1 : -1) * outward;
          const m = ring.length;
          for (let i = 0; i < m; i++) {
            const k = (i + 1) % m;
            const p = ring[i]!;
            const q = ring[k]!;
            const dx = q.x - p.x;
            const dz = q.z - p.z;
            const len = Math.hypot(dx, dz);
            if (len < 0.05) continue;
            const nx = (s * dz) / len;
            const nz = (-s * dx) / len;
            const pi = inner[i]!;
            const qi = inner[k]!;
            // Flat cap between the wall outline and the inset roof edge.
            const c0 = push(p.x, wallTop, p.z, 0, 1, 0, PART_LIP);
            const c1 = push(q.x, wallTop, q.z, 0, 1, 0, PART_LIP);
            const c2 = push(qi.x, wallTop, qi.z, 0, 1, 0, PART_LIP);
            const c3 = push(pi.x, wallTop, pi.z, 0, 1, 0, PART_LIP);
            tri(c0, c1, c2, 0, 1, 0);
            tri(c0, c2, c3, 0, 1, 0);
            // Inner face of the parapet, facing the roof (opposite to the outer wall normal).
            const w0 = push(pi.x, roofY, pi.z, -nx, 0, -nz, PART_PARAPET_INNER);
            const w1 = push(qi.x, roofY, qi.z, -nx, 0, -nz, PART_PARAPET_INNER);
            const w2 = push(qi.x, wallTop, qi.z, -nx, 0, -nz, PART_PARAPET_INNER);
            const w3 = push(pi.x, wallTop, pi.z, -nx, 0, -nz, PART_PARAPET_INNER);
            tri(w0, w1, w2, -nx, 0, -nz);
            tri(w0, w2, w3, -nx, 0, -nz);
          }
        };
        addLip(part.outline, roofOutline, 1);
        part.holes.forEach((h, hi) => addLip(h, roofHoles[hi]!, -1));
      }
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
  if (opts.smoothNormals) geo.setAttribute('aSmooth', smoothNormalAttribute(pos, nor));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/** Normals averaged over vertices that share a position (to 1 cm): corners push out evenly. */
function smoothNormalAttribute(pos: number[], nor: number[]): THREE.BufferAttribute {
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
