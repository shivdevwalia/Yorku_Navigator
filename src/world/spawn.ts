import type { RealWorld } from './RealWorld';
import type { WorldBuilding } from './worldData';
import type { Vec2 } from './WorldQuery';

/**
 * A walkable start position in front of a building: the navgraph node closest to one of its
 * entrances that is clear of every building. Falls back to the building's entrance, then `fallback`.
 */
export function findSpawn(
  buildings: readonly WorldBuilding[],
  navNodes: readonly Vec2[],
  world: RealWorld,
  code = 'VH',
  fallback: Vec2 = { x: 0, z: 0 },
): Vec2 {
  const b = buildings.find((x) => x.code === code);
  if (!b) return fallback;
  const real = b.entrances.filter((e) => !e.synthetic);
  const anchors: Vec2[] = (real.length ? real : b.entrances).map((e) => ({ x: e.x, z: e.z }));
  if (anchors.length === 0) anchors.push(b.centroid);

  const clear = (p: Vec2) => {
    const out = world.resolveCollision(p, p, 0.5);
    return world.buildingAt(p.x, p.z) === null && Math.hypot(out.x - p.x, out.z - p.z) < 0.05;
  };
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (const a of anchors) {
    for (const n of navNodes) {
      const d = Math.hypot(n.x - a.x, n.z - a.z);
      if (d < bestD && d < 60 && clear(n)) {
        bestD = d;
        best = n;
      }
    }
  }
  return best ?? anchors.find(clear) ?? fallback;
}
