/** Vehicles driving along road polylines: speed, smoothed heading, right-hand lane offset. */
import { advanceWalker, sampleWalker } from './lifeGraph';
import type { LifeGraph, PointDir, Walker } from './lifeGraph';
import { approachFactor, dwellTime, nextStop } from './stops';
import type { StopIndex } from './stops';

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
  /** Seconds left waiting at a bus stop (0 = driving) and the id of the stop last served (-1 = none). */
  dwell: number;
  lastStop: number;
  /** Edge the vehicle was on at the last step (to forget `lastStop` after leaving it). */
  lastEdge: number;
}

export function createVehicle(walker: Walker, cruise: number, lane: number): Vehicle {
  return {
    walker,
    speed: cruise,
    cruise,
    heading: 0,
    lane,
    x: 0,
    z: 0,
    dwell: 0,
    lastStop: -1,
    lastEdge: walker.edge,
  };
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
export function stepVehicle(
  g: LifeGraph,
  v: Vehicle,
  dt: number,
  rng: () => number,
  stops?: StopIndex,
): void {
  let stopFactor = 1;
  if (stops) {
    if (v.walker.edge !== v.lastEdge) {
      v.lastEdge = v.walker.edge;
      v.lastStop = -1;
    }
    const ns = v.dwell > 0 ? null : nextStop(stops, g, v.walker, v.lastStop);
    if (v.dwell > 0) {
      v.dwell -= dt;
      stopFactor = 0;
      if (v.dwell <= 0) v.dwell = 0;
    } else if (ns) {
      stopFactor = approachFactor(ns.ahead);
      if (ns.ahead < 0.6) {
        v.dwell = dwellTime(rng);
        v.lastStop = ns.stop.id;
        stopFactor = 0;
      }
    }
  }
  advanceWalker(g, v.walker, v.speed * dt, rng);
  const p = sampleWalker(g, v.walker, scratch);
  const diff = wrapAngle(Math.atan2(p.dx, p.dz) - v.heading);
  v.heading = wrapAngle(v.heading + diff * Math.min(1, dt * 5));
  const target = v.cruise * Math.max(0.35, 1 - Math.abs(diff) / Math.PI) * stopFactor;
  v.speed += (target - v.speed) * Math.min(1, dt * (stopFactor === 0 ? 4 : 2));
  if (stopFactor === 0 && v.speed < 0.05) v.speed = 0;
  // Right of travel (x east, z south, y up) is (-fz, fx) of the smoothed heading.
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  v.x = p.x - fz * v.lane;
  v.z = p.z + fx * v.lane;
}
