/**
 * Aviva Centre (Sobeys Stadium): the tennis stadium. The real outline is the outer wall, the OSM hole
 * is the court. Between them the seating bowl steps down in terraces (alternating seat colours) to a
 * blue court, with a cantilevered white roof canopy over the top rows and the corner light towers.
 */
import type { WorldBuilding } from '../worldData';
import {
  LandmarkBuilder,
  LM,
  centroidOf,
  plainMat,
  roofMat,
  wallMat,
  STYLE_CONCRETE,
} from './builder';
import { blendRings, radialRing } from './shapes';

export const AVIVA_CENTRE_ID = 'r9095761';

export function buildAvivaCentre(b: WorldBuilding, g: LandmarkBuilder): void {
  const y0 = b.base;
  const hole = b.holes[0];
  const H = b.height;
  const wall = wallMat(LM.concrete, STYLE_CONCRETE);
  const rimY = y0 + H;
  if (!hole) {
    g.prism(b.outline, [], y0 - 0.6, rimY, wall, roofMat(LM.concrete));
    return;
  }
  const c = centroidOf(hole);
  const N = 44;
  const outer = radialRing(b.outline, c, N);
  const inner = radialRing(hole, c, N);
  const courtY = y0 + 2.2;

  g.walls(outer, y0 - 0.6, rimY, wall, 1);
  // Seating bowl: steps from the rim down to the court.
  const steps = 7;
  const seat = [plainMat(LM.seatBlue), plainMat('#2a62c4')];
  let prev = outer;
  let prevY = rimY;
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    const ring = blendRings(outer, inner, t * 0.92);
    const y = rimY - (rimY - courtY - 1.4) * t;
    // Tread, then riser.
    g.loft(prev, prevY, ring, prevY, seat[k % 2]!, 1, 1);
    g.loft(ring, prevY, ring, y, plainMat(LM.cream), -1, 0);
    prev = ring;
    prevY = y;
  }
  // Apron down to the court, and the court itself.
  g.loft(prev, prevY, inner, courtY, plainMat(LM.concrete), 1, 1);
  g.cap(inner, [], courtY, plainMat(LM.court), true);
  // Cantilevered white roof canopy over the upper rows (slopes up and outward).
  const canopyIn = blendRings(outer, inner, 0.3);
  g.loft(canopyIn, rimY + 2.4, outer, rimY + 4.2, plainMat(LM.white), 1, 1);
  // Underside offset from the top so the thin sheet's two faces never share vertices (ink hull).
  g.loft(canopyIn, rimY + 2.1, outer, rimY + 3.8, plainMat(LM.steel), 1, -1);
  g.walls(outer, rimY + 3.1, rimY + 4.2, plainMat(LM.ttcRed), 1);
  // Corner light towers (OSM parts).
  for (const p of b.parts.filter((q) => q.height > H + 1.5)) {
    g.prism(p.outline, [], y0 - 0.6, y0 + p.height, plainMat(LM.steel), plainMat(LM.dark));
  }
}
