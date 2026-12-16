import {
  CAMERA_GROUND_CLEARANCE,
  CAMERA_PIVOT_HEIGHT,
  limitDistance,
  orbitOffset,
} from '../player/cameraMath';
import { cameraState } from '../player/cameraState';
import { usePlayerStore } from '../player/playerStore';
import type { WorldQuery } from '../world/WorldQuery';
import type { Waypoint } from './introPath';

/**
 * Where the follow camera (`CameraRig`) will sit on its first frame: same maths, so handing over
 * from the intro or the drone is seamless.
 */
export function followPose(world: WorldQuery): Waypoint {
  const p = usePlayerStore.getState().position;
  const pivot = { x: p.x, y: p.y + CAMERA_PIVOT_HEIGHT, z: p.z };
  const off = orbitOffset(cameraState.yaw, cameraState.pitch, 1);
  const wanted = cameraState.distance;
  const far = {
    x: pivot.x + off.x * wanted,
    y: pivot.y + off.y * wanted,
    z: pivot.z + off.z * wanted,
  };
  const dist = limitDistance(wanted, world.cameraObstruction(pivot, far));
  const x = pivot.x + off.x * dist;
  const z = pivot.z + off.z * dist;
  const y = Math.max(pivot.y + off.y * dist, world.groundHeight(x, z) + CAMERA_GROUND_CLEARANCE);
  return { pos: { x, y, z }, look: pivot };
}
