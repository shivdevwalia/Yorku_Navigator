import * as THREE from 'three';
import type { StylePreset } from './stylePreset';
import { createSurfaceMaterial } from './styleMaterials';

export interface GroundMaterialOptions {
  /** Draw order bias against the layer below (negative = in front). */
  polygonOffset?: number;
  /** The geometry has an `aEdge` attribute (−1…1 across a ribbon): darken path edges. */
  pathEdge?: boolean;
  /** Add colour noise on green surfaces. */
  grassNoise?: boolean;
}

/**
 * Ground material: the preset's lit material plus in-shader detail, with no textures:
 *   - grass colour noise (three octaves of value noise in world space, only on green surfaces and
 *     faded out with distance so the far field stays calm),
 *   - darker edges on walkways and roads, driven by the ribbon's cross coordinate.
 */
export function createGroundMaterial(
  preset: StylePreset,
  opts: GroundMaterialOptions = {},
): THREE.Material {
  const material = createSurfaceMaterial(preset, { polygonOffset: opts.polygonOffset });
  const uniforms = {
    uGrassNoise: { value: opts.grassNoise ? preset.ground.grassNoise : 0 },
    uPathEdge: { value: opts.pathEdge ? preset.ground.pathEdge : 0 },
  };
  const edge = opts.pathEdge === true;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGPos;
${edge ? 'attribute float aEdge;\nvarying float vGEdge;' : ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vGPos = position;
${edge ? 'vGEdge = aEdge;' : ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uGrassNoise;
uniform float uPathEdge;
varying vec3 vGPos;
${edge ? 'varying float vGEdge;' : ''}
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (uGrassNoise > 0.0) {
  float green = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * 8.0, 0.0, 1.0);
  float near = 1.0 - smoothstep(90.0, 320.0, distance(cameraPosition, vGPos));
  float n = gNoise(vGPos.xz * 0.28) * 0.5 + gNoise(vGPos.xz * 1.3) * 0.3 + gNoise(vGPos.xz * 6.0) * 0.2;
  diffuseColor.rgb *= 1.0 + (n - 0.5) * 2.0 * uGrassNoise * green * (0.45 + 0.55 * near);
}
${edge ? 'diffuseColor.rgb *= 1.0 - uPathEdge * smoothstep(0.6, 1.0, abs(vGEdge));' : ''}`,
      );
  };
  material.customProgramCacheKey = () =>
    `yorku-ground-v1-${preset.material}-${edge ? 'e' : 'n'}-${opts.grassNoise ? 'g' : 'n'}`;
  return material;
}
