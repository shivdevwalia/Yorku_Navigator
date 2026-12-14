// Toronto 3D Massing: footprints with `bldgheight` (m above `baseelev`). Used for heights only.
import fs from 'node:fs';
import path from 'node:path';
import { RAW_DIR } from './lib/config.js';
import { bboxOf, pointInRing, project, signedArea, type XZ } from './lib/geo.js';

export interface MassingPoly {
  id: number;
  height: number;
  baseElev: number;
  outer: XZ[];
  holes: XZ[][];
  bbox: [number, number, number, number];
  /** total (unique) footprint area sharing this buildingid, m². Large values mean the dataset lumps several buildings together. */
  idArea: number;
  /** this polygon's own footprint area, m² */
  area: number;
  /**
   * `gcc` = "Geospatial Competency Centre" (per-part heights from LiDAR: every polygon has its own height, so the
   * height of a polygon is trustworthy even though one buildingid groups many parts / buildings);
   * `cp` = "City Planning" (one height per buildingid, usually the block maximum; exactly 30 m is a placeholder).
   */
  source: 'gcc' | 'cp';
}

interface GeoFeature {
  properties: { buildingid: number; bldgheight: number; baseelev: number; source?: string };
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] };
}

export function loadMassing(): MassingPoly[] {
  const file = path.join(RAW_DIR, 'massing', 'keele.geojson');
  if (!fs.existsSync(file)) throw new Error('No massing subset in raw/massing — run `npm run fetch` first.');
  const j = JSON.parse(fs.readFileSync(file, 'utf8')) as { features: GeoFeature[] };
  const toRing = (r: number[][]): XZ[] => {
    const out = r.map((p) => {
      const { x, z } = project(p[1], p[0]);
      return [x, z] as XZ;
    });
    const a = out[0],
      b = out[out.length - 1];
    if (a[0] === b[0] && a[1] === b[1]) out.pop();
    return out;
  };
  const polys: MassingPoly[] = [];
  const idArea = new Map<number, number>();
  const seenGeom = new Set<string>();
  for (const f of j.features) {
    const h = f.properties.bldgheight;
    if (!(h > 0)) continue;
    const source = f.properties.source === 'City Planning' ? 'cp' : 'gcc';
    // City Planning gives 6194 of the ~9500 campus footprints exactly 30.0 m under one buildingid: a placeholder, not a measurement.
    if (source === 'cp' && h === 30) continue;
    const parts = f.geometry.type === 'Polygon' ? [f.geometry.coordinates as number[][][]] : (f.geometry.coordinates as number[][][][]);
    for (const part of parts) {
      const rings = part.map(toRing).filter((r) => r.length >= 3);
      if (!rings.length) continue;
      const a = Math.abs(signedArea(rings[0]));
      const gk = `${f.properties.buildingid}|${a.toFixed(2)}|${rings[0][0][0].toFixed(2)}`;
      if (!seenGeom.has(gk)) {
        seenGeom.add(gk);
        idArea.set(f.properties.buildingid, (idArea.get(f.properties.buildingid) ?? 0) + a);
      }
      polys.push({
        idArea: 0,
        area: a,
        source,
        id: f.properties.buildingid,
        height: h,
        baseElev: f.properties.baseelev,
        outer: rings[0],
        holes: rings.slice(1),
        bbox: bboxOf(rings[0]),
      });
    }
  }
  for (const p of polys) p.idArea = idArea.get(p.id) ?? 0;
  return polys;
}

/** Uniform-grid spatial index over massing polygon bboxes. */
export class MassingIndex {
  private cells = new Map<string, MassingPoly[]>();
  constructor(
    polys: MassingPoly[],
    private cell = 50,
  ) {
    for (const p of polys) {
      const [x0, z0, x1, z1] = p.bbox;
      for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++)
        for (let cz = Math.floor(z0 / cell); cz <= Math.floor(z1 / cell); cz++) {
          const k = `${cx},${cz}`;
          const a = this.cells.get(k);
          if (a) a.push(p);
          else this.cells.set(k, [p]);
        }
    }
  }
  at(x: number, z: number): MassingPoly | null {
    const a = this.cells.get(`${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`);
    if (!a) return null;
    let best: MassingPoly | null = null;
    for (const p of a) {
      if (x < p.bbox[0] || x > p.bbox[2] || z < p.bbox[1] || z > p.bbox[3]) continue;
      if (!pointInRing(x, z, p.outer)) continue;
      if (p.holes.some((h) => pointInRing(x, z, h))) continue;
      if (!best || p.height > best.height) best = p; // overlapping parts: take the tallest
    }
    return best;
  }
}
