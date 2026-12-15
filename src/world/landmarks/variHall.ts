/**
 * Vari Hall: the round rotunda (concrete drum, clerestory ring, shallow copper dome with a glass
 * lantern) at the head of two long wings. The wings keep the real OSM outline: an arcade storey
 * (recessed, glassy) under a slightly overhanging upper floor, with a parapet roof. The rotunda is
 * fitted to the OSM `building:part` that rises above the wings.
 */
import type { WorldBuilding } from '../worldData';
import {
  LandmarkBuilder,
  LM,
  fitCircle,
  plainMat,
  roofMat,
  wallMat,
  STYLE_CONCRETE,
} from './builder';
import { insetOrNull, parapetRoof } from './shapes';

export const VARI_HALL_ID = 'r11524916';

export function buildVariHall(b: WorldBuilding, g: LandmarkBuilder): void {
  const y0 = b.base;
  const H = b.height;
  const outline = b.outline;
  const wall = wallMat(LM.concrete, STYLE_CONCRETE);
  const ground = wallMat(LM.concreteDeep, STYLE_CONCRETE);
  const arcadeTop = y0 + 4.8;

  // Arcade storey, set back from the overhanging upper floor.
  const recess = insetOrNull(outline, 1.3);
  if (recess) {
    g.prism(recess, [], y0 - 0.6, arcadeTop, ground, null);
    for (const h of b.holes) g.walls(h, y0 - 0.6, arcadeTop, ground, -1);
  } else {
    g.walls(outline, y0 - 0.6, arcadeTop, ground, 1);
  }
  // Underside of the overhang, then the upper floors.
  g.cap(outline, b.holes, arcadeTop, plainMat(LM.dark), false);
  g.walls(outline, arcadeTop, y0 + H, wall, 1);
  for (const h of b.holes) g.walls(h, y0 - 0.6, y0 + H, wall, -1);
  parapetRoof(g, outline, b.holes, y0 + H, roofMat(LM.concreteDeep), wall);

  // Rotunda.
  const part = [...b.parts]
    .filter((p) => p.height > H + 1.5)
    .sort((p, q) => q.height - p.height)[0];
  if (!part) return;
  const c = fitCircle(part.outline);
  const r = c.rMin * 0.98;
  // A touch taller than the data so the rotunda reads as the head of the building.
  const top = y0 + part.height + 1.5;
  const drumTop = top - 3.2;
  g.cylinder(c.x, c.z, r, y0 + H - 2, drumTop, 28, wall, plainMat(LM.concreteDeep));
  // Cornice ring and the glazed clerestory band.
  g.cylinder(c.x, c.z, r + 0.0, drumTop, drumTop + 0.5, 28, plainMat(LM.cream), null);
  g.cylinder(c.x, c.z, r * 0.9, drumTop + 0.5, top - 0.6, 28, plainMat(LM.glassPale), null);
  g.cylinder(
    c.x,
    c.z,
    r * 0.94,
    top - 0.6,
    top,
    28,
    plainMat(LM.concreteDeep),
    plainMat(LM.concreteDeep),
  );
  // Shallow copper dome and lantern.
  g.dome(c.x, c.z, r * 0.94, top, 4.4, 28, 4, plainMat(LM.copper), (t) => 1 - t * 0.78);
  g.cylinder(
    c.x,
    c.z,
    r * 0.2,
    top + 4,
    top + 6.4,
    12,
    plainMat(LM.glassPale),
    plainMat(LM.copper),
  );
}
