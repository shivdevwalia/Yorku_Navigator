import * as THREE from 'three';
import { seasonUniforms } from '../season/seasonState';
import { STYLE } from './style';
import { createSurfaceMaterial } from './styleMaterials';

export interface GroundMaterialOptions {
  /** Draw order bias against the layer below (negative = in front). */
  polygonOffset?: number;
  /** The geometry has an `aEdge` attribute (−1…1 across a ribbon): darken path edges. */
  pathEdge?: boolean;
  /** Add colour noise on green surfaces. */
  grassNoise?: boolean;
  /**
   * The geometry has an `aLayer` attribute (lift above the terrain, m; see `TriBuilder`): pull the
   * layer towards the camera by a share of its view distance, so stacked ground layers keep their
   * order far away where depth precision runs out (MODE-13 horizon speckle). Defaults to true for
   * layers drawn with a negative polygon offset (land use, walkways, marks).
   */
  layered?: boolean;
}

/**
 * Relative depth pull per metre of layer lift: a 0.2 m mark layer is drawn 0.6 % of its distance
 * closer (6 cm at 10 m, 9 m at 1.5 km). Screen position is unchanged (scaling towards the eye).
 */
export const LAYER_PULL = 0.03;

/** TS mirror of the shader's depth pull: view distance a layer of `lift` metres is drawn at. */
export function pulledDistance(distance: number, lift: number): number {
  return distance * (1 - lift * LAYER_PULL);
}

/**
 * Ground material: the toon-lit surface plus in-shader detail, with no textures:
 *   - grass colour noise (three octaves of value noise in world space, only on green surfaces and
 *     faded out with distance so the far field stays calm),
 *   - darker edges on walkways and roads, driven by the ribbon's cross coordinate.
 */
export function createGroundMaterial(opts: GroundMaterialOptions = {}): THREE.Material {
  const material = createSurfaceMaterial({ polygonOffset: opts.polygonOffset });
  const uniforms = {
    uGrassNoise: { value: opts.grassNoise ? STYLE.ground.grassNoise : 0 },
    uPathEdge: { value: opts.pathEdge ? STYLE.ground.pathEdge : 0 },
  };
  const edge = opts.pathEdge === true;
  const layered = opts.layered ?? (opts.polygonOffset ?? 0) < 0;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, seasonUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vGPos;
${edge ? 'attribute float aEdge;\nvarying float vGEdge;' : ''}
${layered ? 'attribute float aLayer;' : ''}`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
${layered ? `gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - clamp(aLayer, 0.0, 1.0) * ${LAYER_PULL.toFixed(4)}), 1.0);` : ''}`,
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
uniform float uSnow;
uniform vec3 uGrassTint;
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
${edge ? 'diffuseColor.rgb *= 1.0 - uPathEdge * smoothstep(0.6, 1.0, abs(vGEdge));' : ''}
{
  // Season: tint grass, then cover with snow (roads and dark asphalt stay mostly clear).
  float g0 = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * 8.0, 0.0, 1.0);
  diffuseColor.rgb *= mix(vec3(1.0), uGrassTint, g0);
  if (uSnow > 0.0) {
    float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    // Only paved surfaces (dark and not green) stay partly clear; dark greens (wood, scrub, pitch)
    // get the full snow cover, otherwise they show as grey-green patches.
    float dark = (1.0 - smoothstep(0.28, 0.45, luma)) * (1.0 - g0);
    float sn = gNoise(vGPos.xz * 0.9) * 0.5 + gNoise(vGPos.xz * 3.7) * 0.5;
    vec3 snowCol = mix(vec3(0.88, 0.95, 1.08), vec3(1.0, 1.04, 1.1), sn);
    diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, uSnow * mix(0.94, 0.38, dark));
  }
}`,
      );
  };
  material.customProgramCacheKey = () =>
    `yorku-ground-v4-${edge ? 'e' : 'n'}-${opts.grassNoise ? 'g' : 'n'}-${layered ? 'l' : 'n'}`;
  return material;
}
