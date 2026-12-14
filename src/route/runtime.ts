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
}

export const teleport: { request: TeleportRequest | null } = { request: null };

/** True while the fly-over camera owns the camera (the follow camera stands down). */
export const flight = { active: false };
