/**
 * GLSL shared by the tree colour material and the tree shadow (depth) material, so the shadow pass
 * sways with the wind and cuts out exactly the same leaves as the colour pass.
 */

/** Uniform + varying declarations for the vertex stage (added after `#include <common>`). */
export const TREE_VERTEX_PARS = /* glsl */ `
uniform float uWindTime;
uniform float uWind;
varying vec3 vTPos;
varying vec3 vTNormal;
varying float vTHash;`;

/** Wind sway + per-instance hash (added after `#include <begin_vertex>`). */
export function treeVertexBody(evergreen: boolean): string {
  return /* glsl */ `
vTPos = position;
vTNormal = normal;
vec2 ip = vec2(0.0);
#ifdef USE_INSTANCING
ip = instanceMatrix[3].xz;
#endif
vTHash = fract(sin(dot(ip, vec2(12.9898, 78.233))) * 43758.5453);
float bend = position.y * position.y * uWind * ${evergreen ? '0.6' : '1.0'};
float ph = uWindTime * 1.5 + ip.x * 0.11 + ip.y * 0.13;
float gust = 0.65 + 0.35 * sin(uWindTime * 0.35 + ip.x * 0.02 - ip.y * 0.015);
transformed.x += bend * gust * (sin(ph) + 0.5 * sin(ph * 2.3 + 1.7) + 0.6);
transformed.z += bend * gust * 0.5 * sin(ph * 1.7 + 0.8);`;
}

/** Hash helper used by the leaf test. */
export const TREE_HASH_FN = /* glsl */ `
float tHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }`;

/** True (GLSL) for a green "leaf" vertex colour, false for trunk brown. */
export const TREE_IS_LEAF = /* glsl */ `step(max(c.r, c.b) + 0.02, c.g)`;

/** GLSL statement: discard this fragment if it is a leaf cell that has fallen (needs `c`, `uLeaves`). */
export const TREE_LEAF_DISCARD = /* glsl */ `if (tHash(floor(vTPos * 2.2) + vTHash * 40.0) > uLeaves) discard;`;

/** TS mirror of the shader's `fract(sin(..))` hash (for tests). */
export function treeHash3(x: number, y: number, z: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return v - Math.floor(v);
}

/** TS mirror of the shader's leaf test: does the leaf cell around `pos` stay on a tree with this hash? */
export function leafCellKept(
  pos: readonly [number, number, number],
  instanceHash: number,
  leaves: number,
): boolean {
  return (
    treeHash3(
      Math.floor(pos[0] * 2.2) + instanceHash * 40,
      Math.floor(pos[1] * 2.2) + instanceHash * 40,
      Math.floor(pos[2] * 2.2) + instanceHash * 40,
    ) <= leaves
  );
}
