/**
 * Collision for the props that are solid: lamp posts (a small square) and the back wall of bus
 * shelters (you can step in from the open front). They are handed to `RealWorld` as low "buildings"
 * that do not block the camera (a thin post must not make the camera jump).
 */
import type { SolidBuilding } from '../RealWorld';
import type { Vec2 } from '../WorldQuery';
import type { PropInstance, PropSet } from './placement';

/** Half size of the lamp post footprint (m). */
export const LAMP_HALF = 0.22;
/** Shelter back wall, in the prop's local frame: along x ±`SHELTER_HALF_LENGTH`, z around `SHELTER_BACK_Z`. */
export const SHELTER_HALF_LENGTH = 1.75;
export const SHELTER_BACK_Z = -0.75;
export const SHELTER_BACK_HALF = 0.18;

function rect(p: PropInstance, cx: number, cz: number, hx: number, hz: number): Vec2[] {
  // Local (x, z) → world: x' = x·cos + z·sin, z' = −x·sin + z·cos (rotation about +y by yaw).
  const c = Math.cos(p.yaw) * p.scale;
  const s = Math.sin(p.yaw) * p.scale;
  const corner = (lx: number, lz: number): Vec2 => ({
    x: p.x + lx * c + lz * s,
    z: p.z - lx * s + lz * c,
  });
  return [
    corner(cx - hx, cz - hz),
    corner(cx + hx, cz - hz),
    corner(cx + hx, cz + hz),
    corner(cx - hx, cz + hz),
  ];
}

/** Solid props as `RealWorld` obstacles. Ids start with `prop:` so they are never mistaken for buildings. */
export function propColliders(set: Pick<PropSet, 'lamp' | 'shelter'>): SolidBuilding[] {
  const out: SolidBuilding[] = [];
  set.lamp.forEach((p, i) => {
    out.push({
      id: `prop:lamp:${i}`,
      outline: rect(p, 0, 0, LAMP_HALF, LAMP_HALF),
      top: p.y + 4.6,
      blocksCamera: false,
    });
  });
  set.shelter.forEach((p, i) => {
    out.push({
      id: `prop:shelter:${i}`,
      outline: rect(p, 0, SHELTER_BACK_Z, SHELTER_HALF_LENGTH, SHELTER_BACK_HALF),
      top: p.y + 3,
      blocksCamera: false,
    });
  });
  return out;
}
