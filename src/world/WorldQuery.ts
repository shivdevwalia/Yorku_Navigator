/**
 * The narrow interface the player controller and camera use to talk to "the world".
 *
 * The stub implementation (`StubWorld`) is used until the real campus (terrain, building outlines)
 * is available; the real world will implement the same interface. All coordinates use the shared
 * local frame (metres; x = east, y = up, z = south).
 */

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A camera / drone segment hit: distance along the segment and the unit normal of the surface. */
export interface CameraHit {
  distance: number;
  /** Points out of the solid, against the segment (a wall's horizontal normal, or ±y). */
  normal: Vec3;
}

export interface WorldQuery {
  /** Terrain height (metres above the origin's ground) at the given horizontal position. */
  groundHeight(x: number, z: number): number;

  /**
   * Move a circle of the given radius from `prev` towards `next`, sliding along any walls in the
   * way, and return where it ends up. `prev` is assumed to be a valid (non-penetrating) position.
   */
  resolveCollision(prev: Vec2, next: Vec2, radius: number): Vec2;

  /**
   * Distance along the segment `from` → `to` to the first obstruction (e.g. a building), or `null`
   * if the segment is clear. Used by the camera to avoid clipping into buildings.
   */
  cameraObstruction(from: Vec3, to: Vec3): number | null;

  /**
   * Optional: if a circle at `p` overlaps a solid footprint (a bad teleport target), the nearest
   * free position; `null` if `p` is already clear.
   */
  nearestFree?(p: Vec2, radius: number): Vec2 | null;

  /**
   * Optional: distance along `from` → `to` to the first soft camera obstruction (tree canopies),
   * or `null`. The camera avoids these by rising rather than treating them as walls.
   */
  canopyObstruction?(from: Vec3, to: Vec3): number | null;

  /** Optional: `cameraObstruction` plus the normal of the surface hit (the drone slides along it). */
  cameraHit?(from: Vec3, to: Vec3): CameraHit | null;

  /** Optional: true if `p` is inside a camera-blocking solid (footprint and height band). */
  insideCameraSolid?(p: Vec3): boolean;
}
