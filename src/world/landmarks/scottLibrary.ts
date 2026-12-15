/**
 * Scott Library: a brutalist concrete mass that steps back in terraces. The real OSM outline is the
 * base tier; the upper tiers are inset copies of it with terrace ledges and parapets.
 */
import type { WorldBuilding } from '../worldData';
import { LandmarkBuilder, LM, roofMat, wallMat, STYLE_CONCRETE } from './builder';
import { steppedTiers } from './shapes';

export const SCOTT_LIBRARY_ID = 'w29003851';

export function buildScottLibrary(b: WorldBuilding, g: LandmarkBuilder): void {
  const H = b.height;
  steppedTiers(g, b.outline, b.holes, b.base, [
    {
      top: H * 0.36,
      inset: 0,
      wall: wallMat(LM.concreteDeep, STYLE_CONCRETE),
      terrace: roofMat(LM.concrete),
    },
    {
      top: H * 0.68,
      inset: 4.5,
      wall: wallMat(LM.concrete, STYLE_CONCRETE),
      terrace: roofMat(LM.concreteDeep),
    },
    {
      top: H,
      inset: 10,
      wall: wallMat(LM.concreteDeep, STYLE_CONCRETE),
      terrace: roofMat(LM.concrete),
    },
  ]);
}
