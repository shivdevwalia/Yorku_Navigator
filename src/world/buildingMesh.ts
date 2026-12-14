/**
 * All buildings merged into one BufferGeometry: flat-shaded walls (one quad per outline edge) and a
 * triangulated roof per footprint, with per-vertex data for the stylised building shader:
 *   - `color`  base wall colour (hash of the building id + palette: concrete, brick or glass)
 *   - `aInfo`  (building index, ground base height, style 0 concrete / 1 brick / 2 glass)
 */
import * as THREE from 'three';
import { hashString } from './hash';
import type { BuildingPart, WorldBuilding } from './worldData';
import { ringArea } from './worldData';
import type { Vec2 } from './WorldQuery';

export const STYLE_CONCRETE = 0;
export const STYLE_BRICK = 1;
export const STYLE_GLASS = 2;

/** Roofs sit this far below the wall tops so the walls form a small parapet. */
export const PARAPET = 0.4;
/** Walls start this far below the base so they never float above sloping ground. */
export const SKIRT = 0.6;

const CONCRETE = ['#d6c9b2', '#cdbfa8', '#dbcdb5', '#c7b9a3', '#d3c4a6'].map(
  (c) => new THREE.Color(c),
);
const BRICK = ['#b8654b', '#a95b45', '#c1745a', '#9f5a48'].map((c) => new THREE.Color(c));
const GLASS = ['#86a9bd', '#7a9eb5', '#93b3c4'].map((c) => new THREE.Color(c));

/** Choose a facade style and base colour for a building from its id, type and height. */
export function buildingLook(b: Pick<WorldBuilding, 'id' | 'buildingType' | 'height'>): {
  style: number;
  color: THREE.Color;
} {
  const h = hashString(b.id);
  const r = (h % 997) / 997;
  const r2 = ((h >>> 10) % 991) / 991;
  let style: number;
  if (
    ['house', 'detached', 'residential', 'dormitory', 'apartments', 'terrace'].includes(
      b.buildingType,
    )
  ) {
    style = r < 0.8 ? STYLE_BRICK : STYLE_CONCRETE;
  } else if (b.height > 30) {
    style = r < 0.5 ? STYLE_GLASS : STYLE_CONCRETE;
  } else {
    style = r < 0.5 ? STYLE_CONCRETE : r < 0.8 ? STYLE_BRICK : STYLE_GLASS;
  }
  const palette = style === STYLE_BRICK ? BRICK : style === STYLE_GLASS ? GLASS : CONCRETE;
  const color = palette[Math.floor(r2 * palette.length) % palette.length]!.clone();
  // Subtle brightness / hue wobble per building.
  color.offsetHSL((r - 0.5) * 0.015, 0, (r2 - 0.5) * 0.06);
  return { style, color };
}

/** The volumes to draw / collide for a building: its `parts` if the data has them, else the building. */
export function buildingVolumes(
  b: Pick<WorldBuilding, 'outline' | 'holes' | 'height' | 'parts'>,
): BuildingPart[] {
  if (b.parts.length > 0) return b.parts;
  return [{ outline: b.outline, holes: b.holes, height: b.height, minHeight: 0 }];
}

/**
 * Geometry for all buildings. Building `i` of the input gets index `i` in the `aInfo` attribute
 * (used by the shader to highlight one building).
 */
export function buildBuildingsGeometry(buildings: readonly WorldBuilding[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const info: number[] = [];
  const idx: number[] = [];

  buildings.forEach((b, bi) => {
    const { style, color } = buildingLook(b);
    for (const part of buildingVolumes(b)) {
      const bottom = part.minHeight > 0 ? b.base + part.minHeight : b.base - SKIRT;
      const wallTop = b.base + part.height;
      const roofY = part.height > 4 ? wallTop - PARAPET : wallTop;

      const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
        pos.push(x, y, z);
        nor.push(nx, ny, nz);
        col.push(color.r, color.g, color.b);
        info.push(bi, b.base, style);
        return pos.length / 3 - 1;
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

      // Roof.
      const contour = part.outline.map((p) => new THREE.Vector2(p.x, p.z));
      const holeV = part.holes.map((h) => h.map((p) => new THREE.Vector2(p.x, p.z)));
      let faces: number[][] = [];
      try {
        faces = THREE.ShapeUtils.triangulateShape(contour, holeV);
      } catch {
        faces = [];
      }
      const all = [...contour, ...holeV.flat()];
      const first = pos.length / 3;
      for (const v of all) push(v.x, roofY, v.y, 0, 1, 0);
      for (const f of faces) {
        const a = all[f[0]!]!;
        const bb = all[f[1]!]!;
        const c = all[f[2]!]!;
        const cross = (bb.y - a.y) * (c.x - a.x) - (bb.x - a.x) * (c.y - a.y);
        if (cross > 0) idx.push(first + f[0]!, first + f[1]!, first + f[2]!);
        else idx.push(first + f[0]!, first + f[2]!, first + f[1]!);
      }
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}
