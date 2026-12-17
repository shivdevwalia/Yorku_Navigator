/** Mutable drone state shared between the drone camera, the follow camera and the UI. */
export const drone = {
  /** True while the drone camera owns the camera (entering, flying and the glide back). */
  active: false,
  /** Vertical intent −1..1 from keys (E/Space up, Q/Ctrl down) or the on-screen buttons. */
  keyUp: 0,
  touchUp: 0,
  /** Camera ground position and look yaw while active (read-only for the maps). */
  x: 0,
  z: 0,
  yaw: 0,
};

export function verticalIntent(): number {
  return Math.max(-1, Math.min(1, drone.keyUp + drone.touchUp));
}
