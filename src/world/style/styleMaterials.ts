/**
 * Material factory for the toon look: every lit surface is a `MeshToonMaterial` with vertex colours
 * and a stepped light gradient. Shader patches (buildings, ground) build on these.
 */
import * as THREE from 'three';
import { windUniforms } from '../atmosphere/wind';
import { seasonUniforms } from '../season/seasonState';
import { STYLE } from './style';

let gradient: THREE.DataTexture | null = null;

/** A 1-D nearest-filtered gradient map for `MeshToonMaterial`: one pixel per light band. */
function toonGradient(): THREE.DataTexture {
  if (!gradient) {
    const data = new Uint8Array(
      STYLE.toonBands.map((b) => Math.round(Math.min(1, Math.max(0, b)) * 255)),
    );
    gradient = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
    gradient.minFilter = THREE.NearestFilter;
    gradient.magFilter = THREE.NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

export interface SurfaceOptions {
  polygonOffset?: number;
}

/** A vertex-coloured toon-lit material. */
export function createSurfaceMaterial(opts: SurfaceOptions = {}): THREE.MeshToonMaterial {
  const po = opts.polygonOffset ?? 0;
  return new THREE.MeshToonMaterial({
    vertexColors: true,
    polygonOffset: po !== 0,
    polygonOffsetFactor: po,
    polygonOffsetUnits: po,
    gradientMap: toonGradient(),
  });
}

/**
 * Material for the instanced trees (vertex colours, flat facets) with:
 *   - wind sway in the vertex shader (bending grows with height�, phase from the instance position),
 *   - season: autumn recolour, bare deciduous trees in winter (leaf cells discarded), snow on
 *     upward-facing leaves.
 * `evergreen` trees (conifers) keep their needles and sway a little less.
 */
export function createTreeMaterial(evergreen = false): THREE.MeshToonMaterial {
  const material = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, windUniforms, seasonUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWindTime;
uniform float uWind;
varying vec3 vTPos;
varying vec3 vTNormal;
varying float vTHash;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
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
transformed.z += bend * gust * 0.5 * sin(ph * 1.7 + 0.8);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uSnow;
uniform float uLeaves;
uniform vec3 uFoliage;
uniform float uFoliageRecolor;
varying vec3 vTPos;
varying vec3 vTNormal;
varying float vTHash;
float tHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 c = diffuseColor.rgb;
  float leaf = step(max(c.r, c.b) + 0.02, c.g);
  if (leaf > 0.5) {
    ${evergreen ? '' : `if (tHash(floor(vTPos * 2.2) + vTHash * 40.0) > uLeaves) discard;`}
    float luma = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 autumn = vec3(luma) * uFoliage * vec3(1.0, 0.65 + 0.7 * vTHash, 1.0) * 1.15;
    c = mix(c * uFoliage, autumn, uFoliageRecolor);
    float top = smoothstep(${evergreen ? '0.2, 0.55' : '-0.2, 0.5'}, vTNormal.y);
    c = mix(c, vec3(0.94, 0.96, 1.0), uSnow * top * ${evergreen ? '0.85' : '0.9'});
  } else {
    c = mix(c, vec3(0.93, 0.95, 1.0), uSnow * 0.25 * step(0.5, vTPos.y));
  }
  diffuseColor.rgb = c;
}`,
      );
  };
  material.customProgramCacheKey = () => `yorku-tree-v1-${evergreen ? 'e' : 'd'}`;
  return material;
}
