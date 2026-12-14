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
}
