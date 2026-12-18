/**
 * Materials for entrance details. Both reuse the toon surface material and add a distance cull in
 * the vertex shader: details farther than `uMaxDist` from the camera collapse to nothing (they are
 * sub-pixel there anyway), which keeps their vertex and fragment work near zero on weak GPUs.
 * Door instances also hide their awning / accessible-sign parts by a per-instance flag.
 */
import * as THREE from 'three';
import { createSurfaceMaterial } from '../style/styleMaterials';

export interface CullUniforms {
  uMaxDist: THREE.IUniform<number>;
}

/**
 * Awnings of doors closer than this to the camera (m, from the door's origin) are hidden: a low
 * follow/bike camera right in front of an entrance otherwise looks through a screen-filling red
 * slab (MODE-18 / WORLD-06 at the Ross spawn). Per instance, so whole awnings vanish at once.
 */
export const AWNING_NEAR_HIDE = 4.5;

function patch(
  shader: { vertexShader: string; uniforms: Record<string, THREE.IUniform> },
  u: CullUniforms,
  flags: boolean,
): void {
  shader.uniforms.uMaxDist = u.uMaxDist;
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
uniform float uMaxDist;
${flags ? 'attribute float aPart;\nattribute float aFlag;' : ''}`,
    )
    .replace(
      '#include <begin_vertex>',
      `vec3 transformed = vec3(position);
{
  #ifdef USE_INSTANCING
  vec4 cullPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
  #else
  vec4 cullPos = modelMatrix * vec4(position, 1.0);
  #endif
  bool hide = distance(cullPos.xyz, cameraPosition) > uMaxDist;
  ${
    flags
      ? `// aFlag bit 0: awning, bit 1: accessible sign
  if (aPart > 0.5 && aPart < 1.5 && mod(aFlag, 2.0) < 0.5) hide = true;
  #ifdef USE_INSTANCING
  vec3 doorPos = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  if (aPart > 0.5 && aPart < 1.5 && distance(doorPos, cameraPosition) < ${AWNING_NEAR_HIDE.toFixed(1)}) hide = true;
  #endif
  if (aPart > 1.5 && aFlag < 1.5) hide = true;`
      : ''
  }
  if (hide) transformed = vec3(0.0);
}`,
    );
}

export function createDoorMaterial(maxDist: number): {
  material: THREE.MeshToonMaterial;
  uniforms: CullUniforms;
} {
  const uniforms: CullUniforms = { uMaxDist: { value: maxDist } };
  const material = createSurfaceMaterial();
  material.onBeforeCompile = (shader) => patch(shader, uniforms, true);
  material.customProgramCacheKey = () => 'yorku-door-v2';
  return { material, uniforms };
}

export function createSignMaterial(
  map: THREE.Texture,
  maxDist: number,
): { material: THREE.MeshToonMaterial; uniforms: CullUniforms } {
  const uniforms: CullUniforms = { uMaxDist: { value: maxDist } };
  const material = createSurfaceMaterial();
  material.vertexColors = false;
  material.map = map;
  // A little self-light so plaques stay readable at dusk and night.
  material.emissive = new THREE.Color(0.22, 0.22, 0.22);
  material.emissiveMap = map;
  material.onBeforeCompile = (shader) => patch(shader, uniforms, false);
  material.customProgramCacheKey = () => 'yorku-sign-v2';
  return { material, uniforms };
}
