/**
 * One shader patch for every ambient-life mesh (people, buses, cars, birds): a toon material that
 * swings limbs around a pivot, flaps wing tips and applies a per-instance colour to the parts that
 * ask for it. Attributes: `aPart` (per vertex) and `aTint` (per instance); see `lifeGeometry.ts`.
 */
import * as THREE from 'three';
import { createSurfaceMaterial } from '../style/styleMaterials';

/** Shared clock (seconds) for all life materials. */
export const lifeTime = { value: 0 };

export const LIFE_COMMON = /* glsl */ `
attribute vec4 aPart;
attribute vec4 aTint;
uniform float uLifeTime;
`;

export const LIFE_COLOR = /* glsl */ `
vColor.xyz *= mix(vec3(1.0), aTint.xyz, aPart.z);
`;

export const LIFE_VERTEX = /* glsl */ `
{
  float swingA = sin(uLifeTime * 7.0 + aTint.w) * aPart.x;
  float cs = cos(swingA);
  float sn = sin(swingA);
  float yy = transformed.y - aPart.y;
  transformed.y = aPart.y + yy * cs - transformed.z * sn;
  transformed.z = yy * sn + transformed.z * cs;
  transformed.y += sin(uLifeTime * 9.0 + aTint.w) * aPart.w;
}
`;

export function patchLifeVertex(src: string): string {
  return src
    .replace('#include <common>', `#include <common>\n${LIFE_COMMON}`)
    .replace('#include <color_vertex>', `#include <color_vertex>\n${LIFE_COLOR}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${LIFE_VERTEX}`);
}

export function createLifeMaterial(doubleSide = false): THREE.MeshToonMaterial {
  const m = createSurfaceMaterial();
  if (doubleSide) m.side = THREE.DoubleSide;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uLifeTime = lifeTime;
    shader.vertexShader = patchLifeVertex(shader.vertexShader);
  };
  m.customProgramCacheKey = () => (doubleSide ? 'life-double' : 'life');
  return m;
}
