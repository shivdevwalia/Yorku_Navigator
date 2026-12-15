import type * as THREE from 'three';
import type { BuildingMaterial } from '../buildingMaterial';

/**
 * Landmark material: the generic building material (shared uniforms: time, night glow, route
 * highlight) plus one extra surface kind, `PART_PLAIN` (aInfo.w ≥ 4): painted in its vertex colour,
 * with no window pattern and no roof tint. Built as a clone whose `onBeforeCompile` runs the shared
 * material's patch first, so uniform values stay shared.
 */
export function patchLandmarkFragment(src: string): string {
  return src
    .replace(
      '#include <color_fragment>',
      '#include <color_fragment>\nvec3 lmPlain = diffuseColor.rgb;',
    )
    .replace(
      '#include <emissivemap_fragment>',
      'if (vBInfo.w > 3.5) diffuseColor.rgb = lmPlain;\n#include <emissivemap_fragment>',
    );
}

export function createLandmarkMaterial(shared: BuildingMaterial): THREE.MeshToonMaterial {
  const mat = shared.material.clone();
  const base = shared.material.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    base.call(mat, shader, renderer);
    shader.fragmentShader = patchLandmarkFragment(shader.fragmentShader);
  };
  mat.customProgramCacheKey = () => 'yorku-landmark-v1';
  return mat;
}
