/**
 * Prop materials. Most props share one vertex-coloured toon material; the lamp material also reads
 * the `aGlow` attribute (see `propGeometry.ts`) so the lantern and the pool of light on the ground
 * come on at dusk (driven by `lightingState.windowGlow`).
 */
import * as THREE from 'three';
import { createSurfaceMaterial } from '../style/styleMaterials';

export interface LampMaterial {
  material: THREE.MeshToonMaterial;
  /** 0 by day … 1 at night. */
  setNight(v: number): void;
  dispose(): void;
}

export function createPropMaterial(): THREE.MeshToonMaterial {
  return createSurfaceMaterial();
}

export const LAMP_GLOW_COLOR = [1.0, 0.84, 0.46] as const;

/** Shader patches, exported for tests. */
export function patchLampVertex(src: string): string {
  return src
    .replace('#include <common>', '#include <common>\nattribute vec2 aGlow;\nvarying vec2 vGlow;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
}

export function patchLampFragment(src: string): string {
  const [r, g, b] = LAMP_GLOW_COLOR;
  return src
    .replace('#include <common>', '#include <common>\nvarying vec2 vGlow;\nuniform float uNight;')
    .replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(${r}, ${g}, ${b}) * vGlow.x * (1.0 - vGlow.y) * (0.12 + 1.2 * uNight);`,
    )
    .replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
if (vGlow.y > 0.5) {
  float poolA = vGlow.x * (0.4 + 0.6 * vGlow.x) * 0.8 * uNight;
  if (poolA < 0.01) discard;
  gl_FragColor = vec4(${r}, ${g * 0.96}, ${b * 0.8}, poolA);
}`,
    );
}

export function createLampMaterial(): LampMaterial {
  const material = createSurfaceMaterial();
  const uNight = { value: 0 };
  // The light pool is a see-through disc; poles and lanterns are opaque (alpha 1) in the same draw call.
  material.transparent = true;
  material.polygonOffset = true;
  material.polygonOffsetFactor = -4;
  material.polygonOffsetUnits = -4;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uNight;
    shader.vertexShader = patchLampVertex(shader.vertexShader);
    shader.fragmentShader = patchLampFragment(shader.fragmentShader);
  };
  material.customProgramCacheKey = () => 'yorku-lamp-v1';
  return {
    material,
    setNight(v) {
      uNight.value = v;
    },
    dispose() {
      material.dispose();
    },
  };
}
