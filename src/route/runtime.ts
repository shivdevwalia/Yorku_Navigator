/**
 * Mutable per-frame state shared between the live tracker (10 Hz) and the 3D visuals (60 Hz).
 * Plain singletons avoid React re-renders.
 */

/** Distance (m) walked along the current route; the ribbon hides everything behind it. */
export const routeRuntime = {
  along: 0,
  /** Bumped whenever a new route is installed, so visuals reset their smoothing. */
  routeVersion: 0,
};

/** One-shot request for the player controller to jump somewhere. */
export interface TeleportRequest {
  x: number;
  z: number;
  /** Facing (radians, 0 = south). */
  heading: number;
  /**
   * Orbit yaw for the follow camera once it snaps to the new spot (`cameraYawBehind(heading)`
   * puts it behind the player); omitted = keep the current view direction.
   */
  cameraYaw?: number;
}

export const teleport: {
  request: TeleportRequest | null;
  cameraSnap: boolean;
  cameraYaw: number | null;
} = {
  request: null,
  /** Set by the controller after a teleport: the follow camera jumps instead of gliding. */
  cameraSnap: false,
  /** The yaw the follow camera takes when it handles `cameraSnap` (null = keep its own). */
  cameraYaw: null,
};

/** Follow-camera orbit yaw that looks over the shoulder of a player facing `heading`. */
export function cameraYawBehind(heading: number): number {
  return heading + Math.PI;
}

/**
 * Called by the player controller when it performs a teleport: the follow camera should snap to
 * the new spot, turned to the requested yaw.
 */
export function requestCameraSnap(req: TeleportRequest): void {
  teleport.cameraSnap = true;
  teleport.cameraYaw = req.cameraYaw ?? null;
}

/**
 * Called by the follow camera (only while it owns the camera: not in the overview, fly mode, the
 * fly-over or the intro, so those views are never turned). Returns the pending snap, if any, and
 * clears it. `yaw` is unwrapped next to `currentYaw`, so the orbit does not spin a full turn.
 */
export function takeCameraSnap(currentYaw: number): { yaw: number | null } | null {
  if (!teleport.cameraSnap) return null;
  teleport.cameraSnap = false;
  const y = teleport.cameraYaw;
  teleport.cameraYaw = null;
  if (y === null) return { yaw: null };
  const twoPi = Math.PI * 2;
  let d = (((y - currentYaw) % twoPi) + twoPi) % twoPi;
  if (d > Math.PI) d -= twoPi;
  return { yaw: currentYaw + d };
}

/** True while the fly-over camera owns the camera (the follow camera stands down). */
export const flight = { active: false };
