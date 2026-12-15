/**
 * Registry of the hand-built landmark buildings. Each landmark builds geometry for one OSM building
 * (by id) from the real outline plus hand-tuned shape parameters; `buildLandmarks` writes them all
 * into one `LandmarkBuilder` (one mesh). `LANDMARK_IDS` is what `WorldMeshes` filters out of the
 * generic building mesh.
 */
import type * as THREE from 'three';
import type { WorldBuilding } from '../worldData';
import { LandmarkBuilder } from './builder';
import { buildVariHall, VARI_HALL_ID } from './variHall';

export type LandmarkFn = (b: WorldBuilding, g: LandmarkBuilder) => void;

export const LANDMARKS: Readonly<Record<string, LandmarkFn>> = {
  [VARI_HALL_ID]: buildVariHall,
};

export const LANDMARK_IDS: ReadonlySet<string> = new Set(Object.keys(LANDMARKS));

export interface LandmarkResult {
  geometry: THREE.BufferGeometry | null;
  /** Ids of buildings that were built (the generic mesh must skip these). */
  built: ReadonlySet<string>;
  triangles: number;
}

/**
 * Build all landmarks present in `buildings`. Index `i` of a building in the input is what its
 * vertices carry in `aInfo.x`, so route highlighting works the same as for generic buildings.
 */
export function buildLandmarks(buildings: readonly WorldBuilding[]): LandmarkResult {
  const g = new LandmarkBuilder();
  const built = new Set<string>();
  buildings.forEach((b, i) => {
    const fn = LANDMARKS[b.id];
    if (!fn) return;
    g.begin(i, b.base);
    fn(b, g);
    built.add(b.id);
  });
  return {
    geometry: built.size ? g.toGeometry() : null,
    built,
    triangles: g.triangleCount,
  };
}

/**
 * The building list for the generic mesh: landmarks are replaced by empty stubs (same index and
 * order, no outline), so the building index in the shader and the highlight keep matching.
 */
export function withoutLandmarks(buildings: readonly WorldBuilding[]): WorldBuilding[] {
  return buildings.map((b) =>
    LANDMARK_IDS.has(b.id) ? { ...b, outline: [], holes: [], parts: [], height: 0, area: 0 } : b,
  );
}
