import { CAMERA_DEFAULT_DISTANCE, CAMERA_DEFAULT_PITCH } from './cameraMath';

/**
 * Orbit state shared by the camera rig (which owns it) and the controller (which reads `yaw` to
 * move relative to the camera). Mutable singleton, updated every frame.
 */
export const cameraState = {
  yaw: 0,
  pitch: CAMERA_DEFAULT_PITCH,
  distance: CAMERA_DEFAULT_DISTANCE,
  /** 0..1: the rig fades the character out when an obstruction forces the camera right up to it. */
  characterOpacity: 1,
};
