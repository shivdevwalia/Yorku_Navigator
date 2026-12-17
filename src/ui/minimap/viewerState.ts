import { drone } from '../../modes/droneRuntime';
import { cameraState } from '../../player/cameraState';
import { usePlayerStore } from '../../player/playerStore';
import { viewerOf } from './viewer';
import type { Viewer } from './viewer';

/** The current viewer (walker or drone), read from the live stores each frame. */
export function currentViewer(): Viewer {
  return viewerOf({ player: usePlayerStore.getState(), drone, cameraYaw: cameraState.yaw });
}
