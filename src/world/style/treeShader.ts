/**
 * GLSL shared by the tree colour material and the tree shadow (depth) material, so the shadow pass
 * sways with the wind and drops exactly the same canopy as the colour pass.
 *
 * Tree geometry carries a baked per-vertex `aPart` attribute (see `treeGeometry.ts`):
 *   0 = trunk, 1 = canopy (leaves), 2 = bare branches (hidden inside the canopy while it has leaves).
 * A bare (winter) deciduous tree collapses its canopy in the vertex shader to a single point, so the
 * triangles become zero-area and produce no fragments: no per-fragment discard, no hash-based
 * leaf cut-out (the old `fract(sin(..))` cut-out drew shredded shards on Intel/ANGLE).
 */

/** Canopy part id in the `aPart` attribute. */
export const PART_TRUNK = 0;
export const PART_CANOPY = 1;
export const PART_BRANCH = 2;

/** Below this `uLeaves` value deciduous canopies are dropped (bare tree). */
export const BARE_BELOW = 0.5;

/** Uniform + varying declarations for the vertex stage (added after `#include <common>`). */
export const TREE_VERTEX_PARS = /* glsl */ `
uniform float uWindTime;
uniform float uWind;
uniform float uLeaves;
attribute float aPart;
varying vec3 vTPos;
varying vec3 vTNormal;
varying float vTHash;
varying float vTPart;
float tHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}`;

/**
 * Canopy drop + wind sway + per-instance hash (added after `#include <begin_vertex>`).
 * The sway oscillates around the rest pose (no constant lean).
 */
export function treeVertexBody(evergreen: boolean): string {
  return /* glsl */ `
vTPos = position;
vTNormal = normal;
vTPart = aPart;
vec2 ip = vec2(0.0);
#ifdef USE_INSTANCING
ip = instanceMatrix[3].xz;
#endif
vTHash = tHash2(floor(ip * 4.0) + 0.5);
${
  evergreen
    ? ''
    : `if (aPart > 0.5 && aPart < 1.5 && uLeaves < ${BARE_BELOW.toFixed(2)}) transformed = vec3(0.0, 2.0, 0.0);`
}
float bend = transformed.y * transformed.y * uWind * ${evergreen ? '0.6' : '1.0'};
float ph = uWindTime * 1.5 + ip.x * 0.11 + ip.y * 0.13;
float gust = 0.65 + 0.35 * sin(uWindTime * 0.35 + ip.x * 0.02 - ip.y * 0.015);
transformed.x += bend * gust * (sin(ph) + 0.5 * sin(ph * 2.3 + 1.7));
transformed.z += bend * gust * 0.5 * sin(ph * 1.7 + 0.8);`;
}

/**
 * TS mirror of the shader's sin-free hash (Dave Hoskins' hash12), for tests. Uses float32 rounding
 * at each step like the GPU does.
 */
export function treeHash2(x: number, y: number): number {
  const f = Math.fround;
  const fr = (v: number) => f(v - Math.floor(v));
  let a = fr(f(x * 0.1031));
  let b = fr(f(y * 0.1031));
  let c = fr(f(x * 0.1031));
  // p3 += dot(p3, p3.yzx + 33.33)
  const d = f(a * f(b + 33.33) + b * f(c + 33.33) + c * f(a + 33.33));
  a = f(a + d);
  b = f(b + d);
  c = f(c + d);
  return fr(f(f(a + b) * c));
}

/** TS mirror of the vertex shader's per-instance hash input. */
export function instanceHash(x: number, z: number): number {
  return treeHash2(Math.floor(x * 4) + 0.5, Math.floor(z * 4) + 0.5);
}

/** TS mirror: does a vertex of this part stay visible for a deciduous (or evergreen) tree? */
export function partVisible(part: number, leaves: number, evergreen = false): boolean {
  if (evergreen) return true;
  return !(part === PART_CANOPY && leaves < BARE_BELOW);
}
