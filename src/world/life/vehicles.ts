/** Vehicles driving along road polylines: speed, smoothed heading, right-hand lane offset. */
import { advanceWalker, sampleWalker } from './lifeGraph';
import type { LifeGraph, PointDir, Walker } from './lifeGraph';

export interface Vehicle {
  walker: Walker;
  /** Speed now (m/s) and what it wants to be on a straight road. */
  speed: number;
  cruise: number;
  /** Yaw (radians): 0 faces +z (south), positive turns toward +x (east). */
  heading: number;
  /** Distance (m) of the right-hand lane from the road centre line. */
  lane: number;
  /** World position (lane offset applied). */
  x: number;
  z: number;
}

export function createVehicle(walker: Walker, cruise: number, lane: number): Vehicle {
  return { walker, speed: cruise, cruise, heading: 0, lane, x: 0, z: 0 };
}

const scratch: PointDir = { x: 0, z: 0, dx: 0, dz: 1 };

function wrapAngle(a: number): number {
  let d = a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Sets the heading and position from the walker (call once after creating a vehicle). */
export function placeVehicle(g: LifeGraph, v: Vehicle): void {
  const p = sampleWalker(g, v.walker, scratch);
  v.heading = Math.atan2(p.dx, p.dz);
  v.x = p.x - p.dz * v.lane;
  v.z = p.z + p.dx * v.lane;
}

/** Advances one vehicle by `dt` seconds. Slows through sharp turns, eases back up afterwards. */
export function stepVehicle(g: LifeGraph, v: Vehicle, dt: number, rng: () => number): void {
  advanceWalker(g, v.walker, v.speed * dt, rng);
  const p = sampleWalker(g, v.walker, scratch);
  const diff = wrapAngle(Math.atan2(p.dx, p.dz) - v.heading);
  v.heading = wrapAngle(v.heading + diff * Math.min(1, dt * 5));
  const target = v.cruise * Math.max(0.35, 1 - Math.abs(diff) / Math.PI);
  v.speed += (target - v.speed) * Math.min(1, dt * 2);
  // Right of travel (x east, z south, y up) is (-fz, fx) of the smoothed heading.
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  v.x = p.x - fz * v.lane;
  v.z = p.z + fx * v.lane;
}
