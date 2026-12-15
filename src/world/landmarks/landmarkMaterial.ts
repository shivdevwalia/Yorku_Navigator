import type * as THREE from 'three';
import type { BuildingMaterial } from '../buildingMaterial';

/**
 * Landmark material: the generic building material (shared uniforms: time, night glow, route
 * highlight) plus two extra surface kinds:
 *  - `PART_PLAIN` (aInfo.w = 4): painted in its vertex colour, no window pattern, no roof tint;
 *  - `PART_LIT` (5): the same, and about half of the panels glow warmly at dusk and night.
 * Built as a clone whose `onBeforeCompile` runs the shared material's patch first, so the uniform
 * objects (time, night, highlight) stay shared with the generic buildings.
 */
export function patchLandmarkFragment(src: string): string {
  return src
    .replace(
      '#include <color_fragment>',
      '#include <color_fragment>\nvec3 lmPlain = diffuseColor.rgb;',
    )
    .replace(
      '#include <emissivemap_fragment>',
      `if (vBInfo.w > 3.5) {
  diffuseColor.rgb = lmPlain;
  if (vBInfo.w > 4.5) {
    vec3 lmCell = floor(vBPos / 1.8);
    float lmLit = step(0.5, bHash(lmCell.xz + lmCell.y * 7.0 + 3.0));
    bEmit = uLit * 0.4 * uNight * lmLit * uLitStr;
  }
}
#include <emissivemap_fragment>`,
    );
}

export function createLandmarkMaterial(shared: BuildingMaterial): THREE.MeshToonMaterial {
  const mat = shared.material.clone();
  const base = shared.material.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    base.call(mat, shader, renderer);
    shader.fragmentShader = patchLandmarkFragment(shader.fragmentShader);
  };
  mat.customProgramCacheKey = () => 'yorku-landmark-v3';
  return mat;
}
