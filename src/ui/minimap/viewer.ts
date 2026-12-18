/**
 * Who the maps are centred on: the walking character, or the drone while fly mode owns the camera
 * (QA MAP-01). The drone state is read-only here (`src/modes/droneRuntime.ts`).
 */
import { yawToHeading } from './mapMath';
import type { Vec2 } from './mapMath';

export interface Viewer {
  x: number;
  z: number;
  /** Player-style heading (0 = facing +z) of the marker. */
  heading: number;
  kind: 'walker' | 'drone';
  /** Yaw of the camera the 3D view shows (orbit or drone), for the camera-up minimap. */
  cameraYaw: number;
  /** The character on the ground while the drone flies, else null. */
  parked: Vec2 | null;
}

export interface ViewerInputs {
  player: { position: { x: number; z: number }; heading: number };
  drone: { active: boolean; x: number; z: number; yaw: number };
  /** The orbit camera's yaw (camera looks along (−sin, −cos)). */
  cameraYaw: number;
}

export function viewerOf({ player, drone, cameraYaw }: ViewerInputs): Viewer {
  if (drone.active && Number.isFinite(drone.x) && Number.isFinite(drone.z)) {
    return {
      x: drone.x,
      z: drone.z,
      heading: yawToHeading(drone.yaw),
      kind: 'drone',
      cameraYaw: drone.yaw,
      parked: { x: player.position.x, z: player.position.z },
    };
  }
  return {
    x: player.position.x,
    z: player.position.z,
    heading: player.heading,
    kind: 'walker',
    cameraYaw,
    parked: null,
  };
}
