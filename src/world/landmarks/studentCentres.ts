/**
 * The two Student Centres. First Student Centre: a glass-walled hall under a glazed barrel-vault
 * ridge. Second Student Centre: a stacked, stepped tower of glass, brick and coloured bands.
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
  STYLE_GLASS,
} from './builder';
import { lineExtent, parapetRoof, principalAxis, steppedTiers, vault } from './shapes';

export const FIRST_STUDENT_CENTRE_ID = 'w29003676';
export const SECOND_STUDENT_CENTRE_ID = 'w611977369';

export function buildFirstStudentCentre(b: WorldBuilding, g: LandmarkBuilder): void {
  const y0 = b.base;
  const top = y0 + b.height;
  const wall = wallMat(LM.glass, STYLE_GLASS);
  g.walls(b.outline, y0 - 0.6, top, wall, 1);
  parapetRoof(g, b.outline, b.holes, top, roofMat(LM.concreteDeep), wall);
  const ax = principalAxis(b.outline);
  const ext = lineExtent(b.outline, ax.c, ax.dx, ax.dz, 0, 7);
  if (!ext) return;
  vault(
    g,
    ax.c,
    ax.dx,
    ax.dz,
    ext[0],
    ext[1],
    0,
    6.5,
    top - 0.3,
    3.6,
    litMat(LM.glassPale),
    plainMat(LM.white),
    3.5,
  );
}

export function buildSecondStudentCentre(b: WorldBuilding, g: LandmarkBuilder): void {
  const H = b.height;
  steppedTiers(g, b.outline, b.holes, b.base, [
    {
      top: H * 0.34,
      inset: 0,
      wall: wallMat(LM.glass, STYLE_GLASS),
      terrace: roofMat(LM.concrete),
    },
    {
      top: H * 0.5,
      inset: 1.4,
      wall: wallMat(LM.brick, STYLE_BRICK),
      terrace: roofMat(LM.concrete),
    },
    {
      top: H * 0.78,
      inset: 2.8,
      wall: wallMat(LM.glass, STYLE_GLASS),
      terrace: roofMat(LM.concrete),
    },
    {
      top: H,
      inset: 4.2,
      wall: wallMat(LM.yellow, STYLE_GLASS),
      terrace: roofMat(LM.roof),
    },
  ]);
}
