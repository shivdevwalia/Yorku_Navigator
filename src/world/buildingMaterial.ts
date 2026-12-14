import * as THREE from 'three';

export interface BuildingMaterial {
  material: THREE.MeshStandardMaterial;
  setHighlight: (index: number) => void;
  setTime: (t: number) => void;
  uniforms: {
    /** Index of the highlighted building (see `aInfo.x`), or −1. */
    uHighlight: THREE.IUniform<number>;
    uTime: THREE.IUniform<number>;
  };
}

/**
 * Stylised building material: MeshStandardMaterial plus a facade pattern in world space (window grid
 * on ~3.8 m floors, floor bands, darker base trim) and lighter roofs. Walls are detected by their
 * normal, so no UVs are needed. Windows fade out with screen-space frequency to avoid moiré.
 */
export function createBuildingMaterial(): BuildingMaterial {
  const uniforms = {
    uHighlight: { value: -1 },
    uTime: { value: 0 },
  };
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.0,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uHighlight = uniforms.uHighlight;
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aInfo;
varying vec3 vBPos;
varying vec3 vBNormal;
varying vec3 vBInfo;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vBPos = position;
vBNormal = normal;
vBInfo = aInfo;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uHighlight;
uniform float uTime;
varying vec3 vBPos;
varying vec3 vBNormal;
varying vec3 vBInfo;
float bHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(bHash(i), bHash(i + vec2(1.0, 0.0)), f.x), mix(bHash(i + vec2(0.0, 1.0)), bHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 N = normalize(vBNormal);
  vec3 wall = diffuseColor.rgb;
  float style = floor(vBInfo.z + 0.5);
  float bid = floor(vBInfo.x + 0.5); // varyings interpolate with tiny errors: round before hashing
  if (N.y > 0.5) {
    // Roof: lighter, slightly mottled.
    vec3 roof = mix(wall, vec3(0.86, 0.84, 0.80), 0.62);
    roof *= 0.93 + 0.1 * bNoise(vBPos.xz * 0.4);
    diffuseColor.rgb = roof;
  } else {
    vec2 tangent = vec2(-N.z, N.x);
    float u = dot(vBPos.xz, tangent);
    float h = vBPos.y - vBInfo.y;
    const float FLOOR_H = 3.8;
    // Facade parameters per style: window pitch, window width/height as a share of the bay, sill.
    float pitch = 3.0; float ww = 0.55; float wh = 0.52; float sill = 0.26;
    if (style > 1.5) { pitch = 1.9; ww = 0.92; wh = 0.80; sill = 0.10; }
    else if (style > 0.5) { pitch = 2.6; ww = 0.42; wh = 0.50; sill = 0.28; }
    vec2 cell = vec2(u / pitch, h / FLOOR_H);
    vec2 f = fract(cell);
    float px = max(fwidth(cell.x), fwidth(cell.y));
    float aa = clamp(px, 0.01, 0.5);
    float wx = smoothstep(0.5 - ww * 0.5 - aa, 0.5 - ww * 0.5 + aa, f.x) - smoothstep(0.5 + ww * 0.5 - aa, 0.5 + ww * 0.5 + aa, f.x);
    float wy = smoothstep(sill - aa, sill + aa, f.y) - smoothstep(sill + wh - aa, sill + wh + aa, f.y);
    float fade = 1.0 - smoothstep(0.22, 0.55, px);
    float groundFloor = 1.0 - smoothstep(FLOOR_H * 0.95, FLOOR_H * 1.05, h);
    float winMask = wx * wy * fade * (1.0 - 0.0 * groundFloor);
    // Window glass: sky-blue gradient with per-window variation (blinds, reflections).
    vec2 id = floor(cell);
    float r = bHash(id + bid * 7.31);
    vec3 glass = mix(vec3(0.13, 0.20, 0.28), vec3(0.46, 0.63, 0.78), f.y);
    glass *= 0.75 + 0.5 * r;
    if (style > 1.5) glass = mix(glass, vec3(0.55, 0.72, 0.85), 0.35);
    // Floor bands and a darker base trim.
    float band = 1.0 - 0.14 * (1.0 - smoothstep(0.0, 0.07, f.y)) * fade;
    float trim = mix(0.68, 1.0, smoothstep(0.2, 1.1, h));
    // Slight vertical grime gradient and per-bay variation of the wall colour.
    vec3 w = wall * band * trim * (0.94 + 0.08 * bHash(vec2(floor(u / pitch), bid)));
    diffuseColor.rgb = mix(w, glass, winMask * 0.92);
  }
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
if (abs(vBInfo.x - uHighlight) < 0.5) {
  float pulse = 0.55 + 0.45 * sin(uTime * 3.0);
  totalEmissiveRadiance += vec3(1.0, 0.32, 0.30) * (0.25 + 0.35 * pulse);
}`,
      );
  };
  material.customProgramCacheKey = () => 'yorku-building-v1';
  return {
    material,
    uniforms,
    setHighlight: (index) => {
      uniforms.uHighlight.value = index;
    },
    setTime: (t) => {
      uniforms.uTime.value = t;
    },
  };
}
