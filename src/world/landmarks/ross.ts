/**
 * Ross Building: a long concrete podium with the tall slab tower rising from it (the OSM
 * `building:part`), rooftop service cores and a recessed arcade. Footprint = the real OSM outline.
 */
import type { WorldBuilding } from '../worldData';
import { LandmarkBuilder, LM, plainMat, roofMat, wallMat, STYLE_CONCRETE } from './builder';
import { insetOrNull, parapetRoof, principalAxis } from './shapes';

export const ROSS_ID = 'w839466831';

export function buildRoss(b: WorldBuilding, g: LandmarkBuilder): void {
  const y0 = b.base;
  const H = b.height;
  const podium = wallMat(LM.concreteDeep, STYLE_CONCRETE);
  const arcadeTop = y0 + 4.6;
  // Recessed ground-floor arcade under the overhanging upper storeys.
  const recess = insetOrNull(b.outline, 1.4);
  if (recess) g.walls(recess, y0 - 0.6, arcadeTop, wallMat(LM.concrete, STYLE_CONCRETE), 1);
  else g.walls(b.outline, y0 - 0.6, arcadeTop, podium, 1);
  g.cap(b.outline, b.holes, arcadeTop, plainMat(LM.dark), false);
  g.walls(b.outline, arcadeTop, y0 + H, podium, 1);
  parapetRoof(g, b.outline, b.holes, y0 + H, roofMat(LM.concrete), podium);

  const tower = [...b.parts]
    .filter((p) => p.height > H + 1.5)
    .sort((p, q) => q.height - p.height)[0];
  if (!tower) return;
  const top = y0 + tower.height;
  const wall = wallMat(LM.concrete, STYLE_CONCRETE);
  g.walls(tower.outline, y0 + H - 1, top, wall, 1);
  parapetRoof(g, tower.outline, [], top, roofMat(LM.concreteDeep), wall);
  // Service cores on the tower roof.
  const ax = principalAxis(tower.outline);
  const L = tower.outline.reduce(
    (m, p) => Math.max(m, Math.abs((p.x - ax.c.x) * ax.dx + (p.z - ax.c.z) * ax.dz)),
    0,
  );
  const rot = Math.atan2(ax.dz, ax.dx);
  for (const t of [-0.45, 0.05, 0.5]) {
    g.box(
      ax.c.x + ax.dx * L * t,
      ax.c.z + ax.dz * L * t,
      2.4,
      2.0,
      rot,
      top - 0.2,
      top + 3,
      plainMat(LM.concreteDeep),
      plainMat(LM.dark),
    );
  }
}
