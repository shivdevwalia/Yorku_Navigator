/**
 * All buildings merged into one BufferGeometry: flat-shaded walls (one quad per outline edge), a
 * triangulated roof per footprint, and a parapet lip (inset roof, flat cap, inner face), with
 * per-vertex data for the stylised building shader:
 *   - `color`  base wall colour (hash of the building id + palette: concrete, brick or glass)
 *   - `aInfo`  (building index, ground base height, style code, part)
 *              style code = facade style (0 concrete / 1 brick / 2 glass) + 4 × building class
 *              part = 0 wall, 1 roof, 2 parapet cap, 3 inside of the parapet, 4 gable wall (no windows),
 *              5 roof in its own vertex colour (tiles, OSM roof colour), 6 rooftop box
 *
 * Open passages (archways, see core/passage.ts) are cut into a volume: its walls open across the
 * passage up to the clear height (the wall above is the lintel's face), the passage gets side walls
 * and a ceiling (the lintel volume's underside). Same merged geometry, no extra draw calls.
 */
import * as THREE from 'three';
import { pointInRing, segmentInCuts, solidWalls, subtractIntervals } from '../core/passage';
import { closestPointOnSegment, pointInPolygon } from './collision';
import { hashString } from './hash';
import {
  emitDome,
  emitSlopedRoof,
  orientedBox,
  resolveRoof,
  rooftopBoxes,
  type RoofSink,
} from './roofShapes';
import { STYLE } from './style/style';
import type { BuildingStyle } from './style/style';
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
export const PART_GABLE = 4; // wall triangle under a pitched roof: plain wall colour, no windows
export const PART_ROOF_TILE = 5; // roof drawn in its vertex colour (pitched roofs, OSM roof:colour)
export const PART_ROOFBOX = 6; // rooftop mechanical box / penthouse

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
  b: Pick<WorldBuilding, 'id' | 'buildingType' | 'height'> & {
    area?: number;
    buildingColour?: string;
  },
  palette: LookPalette = STYLE.building,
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
  // A surveyed wall colour (OSM building:colour) pulls the palette colour towards it.
  if (b.buildingColour) color.lerp(new THREE.Color(b.buildingColour), 0.55);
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
}

/** True if every vertex of `ring` lies inside `outline` or within 0.5 m of its boundary. */
function ringWithin(ring: readonly Vec2[], outline: readonly Vec2[]): boolean {
  return ring.every((p) => {
    if (pointInPolygon(p, outline)) return true;
    for (let i = 0; i < outline.length; i++) {
      const q = closestPointOnSegment(p, outline[i]!, outline[(i + 1) % outline.length]!);
      if (Math.hypot(q.x - p.x, q.z - p.z) <= 0.5) return true;
    }
    return false;
  });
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
    const roofSpec = resolveRoof({
      id: b.id,
      buildingType: b.buildingType,
      height: b.height,
      area: b.area,
      outline: b.outline,
      holes: b.holes,
      partCount: b.parts.length,
      roofShape: b.roofShape,
      roofHeight: b.roofHeight,
      roofLevels: b.roofLevels,
      roofColour: b.roofColour,
    });
    const pitched = roofSpec.kind !== 'flat';
    const roofColour = roofSpec.colour ? new THREE.Color(roofSpec.colour) : color;
    const volumes = buildingVolumes(b);
    // Parts that stand on the ground (not overhangs): rooftop boxes of the main roof must avoid them.
    const standing = b.parts.filter((p) => p.minHeight <= 0);
    const push = (
      x: number,
      y: number,
      z: number,
      nx: number,
      ny: number,
      nz: number,
      kind = PART_WALL,
      c: THREE.Color = color,
    ) => {
      pos.push(x, y, z);
      nor.push(nx, ny, nz);
      col.push(c.r, c.g, c.b);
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
    /** A vertical quad p→q from y0 to y1 facing (nx, nz). */
    const wallQuad = (
      p: Vec2,
      q: Vec2,
      y0: number,
      y1: number,
      nx: number,
      nz: number,
      kind: number,
    ) => {
      const a0 = push(p.x, y0, p.z, nx, 0, nz, kind);
      const a1 = push(q.x, y0, q.z, nx, 0, nz, kind);
      const a2 = push(q.x, y1, q.z, nx, 0, nz, kind);
      const a3 = push(p.x, y1, p.z, nx, 0, nz, kind);
      tri(a0, a1, a2, nx, 0, nz);
      tri(a0, a2, a3, nx, 0, nz);
    };
    /** A downward-facing horizontal face (canopy / overhang underside, passage ceiling) at y. */
    const emitUnderside = (
      outline: readonly Vec2[],
      holes: readonly (readonly Vec2[])[],
      y: number,
    ) => {
      const contour = outline.map((p) => new THREE.Vector2(p.x, p.z));
      const holeV = holes.map((h) => h.map((p) => new THREE.Vector2(p.x, p.z)));
      let faces: number[][];
      try {
        faces = THREE.ShapeUtils.triangulateShape(contour, holeV);
      } catch {
        faces = [];
      }
      const first = pos.length / 3;
      for (const v of [...contour, ...holeV.flat()]) push(v.x, y, v.y, 0, -1, 0, PART_GABLE);
      for (const f of faces) tri(first + f[0]!, first + f[1]!, first + f[2]!, 0, -1, 0);
    };

    for (const part of volumes) {
      if (part.outline.length < 3) continue;
      const isMain = part.main === true;
      if (part.lintel) {
        // Over a passage: the walls and roof belong to the volume it is cut from; draw the ceiling.
        emitUnderside(part.outline, [], b.base + part.minHeight);
        continue;
      }
      // A part inside the main outline repeats its walls up to the main roof: start it there (or
      // skip it when it does not rise above) to avoid coplanar walls and wasted triangles.
      let from = part.minHeight > 0 ? b.base + part.minHeight : b.base - SKIRT;
      if (!isMain && ringWithin(part.outline, b.outline)) {
        if (part.height <= b.height + 0.05) continue;
        from = Math.max(from, b.base + b.height);
      }
      const bottom = from;
      const wallTop = b.base + part.height - (pitched ? roofSpec.height : 0);
      const roofY = part.height > 4 && !pitched ? wallTop - PARAPET : wallTop;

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
          if (cutRings.length === 0) {
            wallQuad(p, q, bottom, wallTop, nx, nz, PART_WALL);
            continue;
          }
          // A passage crosses this wall: open below its clear height, lintel face above.
          const open = segmentInCuts(p, q, cutRings);
          const at = (t: number) => ({ x: p.x + dx * t, z: p.z + dz * t });
          for (const [t0, t1] of subtractIntervals([[0, 1]], open)) {
            wallQuad(at(t0), at(t1), bottom, wallTop, nx, nz, PART_WALL);
          }
          for (const [t0, t1] of open) {
            // Never below the part's own wall start (a raised part over a passage).
            const y0 = Math.max(bottom, b.base + clearAt(at((t0 + t1) / 2)));
            if (y0 < wallTop) wallQuad(at(t0), at(t1), y0, wallTop, nx, nz, PART_WALL);
          }
        }
      };
      const cuts = part.cuts ?? [];
      const cutRings = cuts.map((c) => c.ring);
      /** Clear height (above the base) of the passage at a point: the lowest cut covering it. */
      const clearAt = (pt: Vec2) => {
        let c = Infinity;
        for (const cut of cuts) if (pointInRing(pt.x, pt.z, cut.ring)) c = Math.min(c, cut.clear);
        return Number.isFinite(c) ? c : 0;
      };
      addWalls(part.outline, 1);
      for (const hole of part.holes) addWalls(hole, -1); // hole walls face into the courtyard
      // The sides (and dead-end walls) of each passage, from the ground to its clear height, facing
      // into the passage. Plain wall (PART_GABLE): no window bands inside a tunnel.
      if (cuts.length > 0) {
        for (const w of solidWalls(part.outline, part.holes, cutRings)) {
          if (w.cut === undefined) continue;
          const top = Math.min(wallTop, b.base + cuts[w.cut]!.clear);
          if (top <= bottom) continue;
          wallQuad({ x: w.ax, z: w.az }, { x: w.bx, z: w.bz }, bottom, top, w.nx, w.nz, PART_GABLE);
        }
      }

      // Raised volumes (canopy slabs, overhangs) are seen from below: close them with a
      // downward-facing underside (plain wall colour, no windows) in the same merged geometry.
      if (part.minHeight > 0) emitUnderside(part.outline, part.holes, bottom);

      if (pitched) {
        // Pitched / domed roof: faces from the roof builder, gable walls under it.
        const sink: RoofSink = {
          roof(a, b2, c) {
            const ux = b2[0] - a[0];
            const uy = b2[1] - a[1];
            const uz = b2[2] - a[2];
            const vx = c[0] - a[0];
            const vy = c[1] - a[1];
            const vz = c[2] - a[2];
            let nx = uy * vz - uz * vy;
            let ny = uz * vx - ux * vz;
            let nz = ux * vy - uy * vx;
            const l = Math.hypot(nx, ny, nz);
            if (l < 1e-9) return;
            const f = ny < 0 ? -1 / l : 1 / l;
            nx *= f;
            ny *= f;
            nz *= f;
            const i0 = push(a[0], a[1], a[2], nx, ny, nz, PART_ROOF_TILE, roofColour);
            const i1 = push(b2[0], b2[1], b2[2], nx, ny, nz, PART_ROOF_TILE, roofColour);
            const i2 = push(c[0], c[1], c[2], nx, ny, nz, PART_ROOF_TILE, roofColour);
            tri(i0, i1, i2, nx, ny, nz);
          },
          gable(a, b2, c, d, nx, nz) {
            const i0 = push(a[0], a[1], a[2], nx, 0, nz, PART_GABLE);
            const i1 = push(b2[0], b2[1], b2[2], nx, 0, nz, PART_GABLE);
            const i2 = push(c[0], c[1], c[2], nx, 0, nz, PART_GABLE);
            const i3 = push(d[0], d[1], d[2], nx, 0, nz, PART_GABLE);
            tri(i0, i1, i2, nx, 0, nz);
            tri(i0, i2, i3, nx, 0, nz);
          },
        };
        const obox = orientedBox(part.outline);
        const kind = roofSpec.kind;
        if (kind === 'dome') {
          emitDome(part.outline, obox, roofSpec.height, wallTop, sink);
        } else if (kind !== 'flat') {
          const contour = part.outline.map((p) => new THREE.Vector2(p.x, p.z));
          let faces: number[][];
          try {
            faces = THREE.ShapeUtils.triangulateShape(contour, []);
          } catch {
            faces = [];
          }
          emitSlopedRoof(kind, part.outline, faces, obox, roofSpec.height, wallTop, sink);
        }
        continue;
      }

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
      // An explicit OSM roof:colour paints the flat roof in that colour.
      const flatKind = b.roofColour ? PART_ROOF_TILE : PART_ROOF;
      for (const v of all) push(v.x, roofY, v.y, 0, 1, 0, flatKind, roofColour);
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

      // Mechanical boxes and penthouses on large flat roofs (deterministic per building).
      if (isMain && part.height > 6) {
        for (const rb of rooftopBoxes(b.id, part.outline, part.holes, b.area)) {
          // Not under a tower / rotunda that stands on this roof.
          if (standing.some((sp) => pointInPolygon({ x: rb.x, z: rb.z }, sp.outline))) continue;
          const c = Math.cos(rb.angle);
          const sn = Math.sin(rb.angle);
          const tint = boxColour(b.id, rb.x);
          const corner = (sx: number, sz: number): [number, number] => [
            rb.x + sx * rb.hx * c - sz * rb.hz * sn,
            rb.z + sx * rb.hx * sn + sz * rb.hz * c,
          ];
          const cs = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
          const y1 = roofY + rb.h;
          // Four sides.
          for (let k = 0; k < 4; k++) {
            const p0 = cs[k]!;
            const p1 = cs[(k + 1) % 4]!;
            const dx = p1[0] - p0[0];
            const dz = p1[1] - p0[1];
            const l = Math.hypot(dx, dz) || 1;
            const nx = dz / l;
            const nz = -dx / l;
            const i0 = push(p0[0], roofY - 0.05, p0[1], nx, 0, nz, PART_ROOFBOX, tint);
            const i1 = push(p1[0], roofY - 0.05, p1[1], nx, 0, nz, PART_ROOFBOX, tint);
            const i2 = push(p1[0], y1, p1[1], nx, 0, nz, PART_ROOFBOX, tint);
            const i3 = push(p0[0], y1, p0[1], nx, 0, nz, PART_ROOFBOX, tint);
            tri(i0, i1, i2, nx, 0, nz);
            tri(i0, i2, i3, nx, 0, nz);
          }
          // Lid.
          const t = cs.map((q) => push(q[0], y1, q[1], 0, 1, 0, PART_ROOFBOX, tint));
          tri(t[0]!, t[1]!, t[2]!, 0, 1, 0);
          tri(t[0]!, t[2]!, t[3]!, 0, 1, 0);
        }
      }
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
  // Welded corner normals: the ink outline hull pushes vertices out along these.
  geo.setAttribute('aSmooth', smoothNormalAttribute(pos, nor));
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

const BOX_COLOURS = ['#b9c2d8', '#cfd4e2', '#a4b0cc', '#e2b46a', '#c7ccd9'].map(
  (h) => new THREE.Color(h),
);
function boxColour(id: string, salt: number): THREE.Color {
  return BOX_COLOURS[(hashString(id) + Math.floor(Math.abs(salt) * 7)) % BOX_COLOURS.length]!;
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
