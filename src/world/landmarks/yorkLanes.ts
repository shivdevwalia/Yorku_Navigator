/**
 * York Lanes: the long retail mall. Brick storefront walls on the real OSM outline, a parapet roof
 * and three long glazed barrel-vault skylights (the curved roof) running along the mall.
 */
import type { WorldBuilding } from '../worldData';
import {
  LandmarkBuilder,
  LM,
  litMat,
  plainMat,
  roofMat,
  wallMat,
  STYLE_BRICK,
  CLASS_INSTITUTION,
} from './builder';
import { lineExtent, parapetRoof, principalAxis, vault } from './shapes';

export const YORK_LANES_ID = 'w144346950';

export function buildYorkLanes(b: WorldBuilding, g: LandmarkBuilder): void {
  const y0 = b.base;
  const top = y0 + b.height;
  const wall = wallMat(LM.brick, STYLE_BRICK, CLASS_INSTITUTION);
  g.walls(b.outline, y0 - 0.6, top, wall, 1);
  parapetRoof(g, b.outline, b.holes, top, roofMat(LM.concrete), wall);
  const ax = principalAxis(b.outline);
  for (const side of [-11, 0, 11]) {
    const ext = lineExtent(b.outline, ax.c, ax.dx, ax.dz, side, 9);
    if (!ext) continue;
    vault(
      g,
      ax.c,
      ax.dx,
      ax.dz,
      ext[0],
      ext[1],
      side,
      4.2,
      top - 0.3,
      3,
      litMat(LM.glassPale),
      plainMat(LM.steel),
      4,
    );
  }
}
