/**
 * Material factory for the toon look: every lit surface is a `MeshToonMaterial` with vertex colours
 * and a stepped light gradient. Shader patches (buildings, ground) build on these.
 */
import * as THREE from 'three';
import { windUniforms } from '../atmosphere/wind';
import { seasonUniforms } from '../season/seasonState';
import { STYLE } from './style';
import { TREE_VERTEX_PARS, treeVertexBody } from './treeShader';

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
 *   - wind sway in the vertex shader (bending grows with height², phase from the instance position),
 *   - season: autumn recolour of the (solid) canopy; bare deciduous trees in winter (the canopy is
 *     collapsed in the vertex shader, leaving trunk + branches), snow on upward-facing surfaces.
 * `evergreen` trees (conifers) keep their needles and sway a little less.
 */
export function createTreeMaterial(evergreen = false): THREE.MeshToonMaterial {
  const material = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, windUniforms, seasonUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${TREE_VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${treeVertexBody(evergreen)}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uSnow;
uniform vec3 uFoliage;
uniform float uFoliageRecolor;
varying vec3 vTPos;
varying vec3 vTNormal;
varying float vTHash;
varying float vTPart;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 c = diffuseColor.rgb;
  float up = clamp(vTNormal.y, -1.0, 1.0);
  if (vTPart > 0.5 && vTPart < 1.5) {
    float luma = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 autumn = vec3(luma) * uFoliage * vec3(1.0, 0.65 + 0.7 * vTHash, 1.0) * 1.15;
    c = mix(c * uFoliage, autumn, uFoliageRecolor);
    float top = smoothstep(${evergreen ? '0.2, 0.55' : '-0.2, 0.5'}, up);
    c = mix(c, vec3(0.94, 0.96, 1.0), uSnow * top * ${evergreen ? '0.85' : '0.9'});
  } else if (vTPart > 1.5) {
    // Bare branches: snow-dusted on their upper side.
    c = mix(c, vec3(0.93, 0.95, 1.0), uSnow * (0.2 + 0.6 * smoothstep(-0.1, 0.5, up)));
  } else {
    c = mix(c, vec3(0.93, 0.95, 1.0), uSnow * 0.25 * step(0.5, vTPos.y));
  }
  diffuseColor.rgb = c;
}`,
      );
  };
  material.customProgramCacheKey = () => `yorku-tree-v2-${evergreen ? 'e' : 'd'}`;
  return material;
}

/**
 * Shadow-pass twin of {@link createTreeMaterial} (assign as the instanced mesh's `customDepthMaterial`).
 * Same wind sway and the same canopy drop, so a bare winter tree casts only its trunk and branches,
 * and a leafy tree keeps its canopy shadow. Conifers never drop leaves, so they use three's plain
 * depth material and do not need this.
 */
export function createTreeDepthMaterial(): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, windUniforms, seasonUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${TREE_VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${treeVertexBody(false)}`);
  };
  material.customProgramCacheKey = () => 'yorku-tree-depth-v2';
  return material;
}
