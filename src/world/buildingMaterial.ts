import * as THREE from 'three';
import { seasonUniforms } from './season/seasonState';
import { STYLE } from './style/style';
import { createSurfaceMaterial } from './style/styleMaterials';

export interface BuildingMaterial {
  material: THREE.MeshToonMaterial;
  /** Ink outline hull material (inverted hull; needs the `aSmooth` attribute). */
  outline: THREE.MeshBasicMaterial;
  /** Multiplies the outline width (quality setting). */
  setOutlineScale: (k: number) => void;
  setHighlight: (index: number) => void;
  setTime: (t: number) => void;
  /** 0 by day … 1 at night: how many windows glow. */
  setNight: (n: number) => void;
  uniforms: {
    /** Index of the highlighted building (see `aInfo.x`), or −1. */
    uHighlight: THREE.IUniform<number>;
    uTime: THREE.IUniform<number>;
    uNight: THREE.IUniform<number>;
  };
  dispose: () => void;
}

const col = (hex: string) => new THREE.Color(hex);

/**
 * Stylised building material: the toon-lit surface plus a facade pattern in world space.
 * Walls are detected by their normal and `aInfo.w` (wall / roof / parapet), so no UVs are needed:
 *   - window grid on floors, varying with the building class (small residential windows, wide
 *     university strips, glass curtain walls) and a taller storefront row on the ground floor,
 *   - floor bands, a darker plinth and a soft vertical gradient (cheap ambient occlusion feel),
 *   - roofs with a parapet lip, and warm emissive windows (random per window) at dusk and night.
 * Windows fade out with screen-space frequency to avoid moiré.
 */
export function createBuildingMaterial(): BuildingMaterial {
  const b = STYLE.building;
  const uniforms = {
    uHighlight: { value: -1 },
    uTime: { value: 0 },
    uNight: { value: 0 },
    uRoof: { value: col(b.roof) },
    uRoofMix: { value: b.roofMix },
    uLip: { value: col(b.lip) },
    uBaseDark: { value: b.baseDark },
    uBaseH: { value: b.baseHeight },
    uBand: { value: b.floorBand },
    uGlassTop: { value: col(b.glassTop) },
    uGlassBot: { value: col(b.glassBottom) },
    uGlassVar: { value: b.glassVariation },
    uGlassStr: { value: b.glassStrength },
    uStore: { value: col(b.storefront) },
    uLit: { value: col(b.litWindow) },
    uLitShare: { value: b.litShare },
    uLitStr: { value: b.litStrength },
    uWallGrad: { value: b.wallGradient },
  };
  const material = createSurfaceMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uSnow: seasonUniforms.uSnow });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aInfo;
varying vec3 vBPos;
varying vec3 vBNormal;
varying vec4 vBInfo;`,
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
uniform float uSnow;
uniform float uHighlight, uTime, uNight, uRoofMix, uBaseDark, uBaseH, uBand;
uniform float uGlassVar, uGlassStr, uLitShare, uLitStr, uWallGrad;
uniform vec3 uRoof, uLip, uGlassTop, uGlassBot, uStore, uLit;
varying vec3 vBPos;
varying vec3 vBNormal;
varying vec4 vBInfo;
vec3 bEmit = vec3(0.0);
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
  vec3 wall = diffuseColor.rgb;
  float code = floor(vBInfo.z + 0.5);
  float style = mod(code, 4.0);
  float cls = floor(code / 4.0);
  float part = floor(vBInfo.w + 0.5);
  float bid = floor(vBInfo.x + 0.5); // varyings interpolate with tiny errors: round before hashing
  if (part > 0.5 && part < 1.5) {
    // Roof: tinted, slightly mottled.
    vec3 roof = mix(wall, uRoof, uRoofMix);
    roof *= 0.94 + 0.1 * bNoise(vBPos.xz * 0.4);
    diffuseColor.rgb = roof;
  } else if (part > 1.5 && part < 2.5) {
    diffuseColor.rgb = mix(wall, uLip, 0.85); // parapet cap
  } else if (part > 2.5 && part < 3.5) {
    diffuseColor.rgb = mix(wall, uRoof, uRoofMix * 0.6) * 0.86; // inside of the parapet
  } else if (part > 3.5 && part < 4.5) {
    diffuseColor.rgb = wall * (0.97 + 0.05 * bNoise(vBPos.xy * 0.7 + vBPos.zz * 0.7)); // gable wall, no windows
  } else if (part > 4.5 && part < 5.5) {
    diffuseColor.rgb = wall * (0.93 + 0.12 * bNoise(vBPos.xz * 0.9)); // roof in its own colour
  } else if (part > 5.5) {
    diffuseColor.rgb = wall; // rooftop box
  } else {
    vec3 N = normalize(vBNormal + vec3(0.0, 1e-6, 0.0)); // never normalize a zero vector
    vec2 tangent = vec2(-N.z, N.x);
    float u = dot(vBPos.xz, tangent);
    float h = vBPos.y - vBInfo.y;
    // Window pitch, width/height as a share of the bay, sill: concrete / brick / glass.
    float pitch = 3.0; float ww = 0.55; float wh = 0.52; float sill = 0.26;
    if (style > 1.5) { pitch = 1.9; ww = 0.92; wh = 0.80; sill = 0.10; }
    else if (style > 0.5) { pitch = 2.6; ww = 0.42; wh = 0.50; sill = 0.28; }
    float floorH = 3.8;
    float gfH = 0.0; // ground-floor row height (storefront)
    if (cls < 0.5) {
      // Houses, garages, sheds: small windows on lower floors.
      floorH = 3.0; pitch = 2.4; ww *= 0.62; wh *= 0.82; sill = 0.30;
    } else {
      gfH = 4.6;
      // Institutions: wide strip windows (unless it is a curtain wall); commercial: regular bays.
      if (cls < 1.5 && style < 1.5) { pitch = 3.6; ww = 0.88; wh = 0.46; sill = 0.30; }
    }
    // Houses have no storefront row (gfH = 0): never treat them as "ground", or the wall just below the
    // footprint base (h < 0) would divide by zero here and write NaN, which the night bloom spreads
    // over the whole frame (QA WORLD-01, the black screen).
    bool ground = gfH > 0.0 && h < gfH;
    float gp = 4.2;
    vec2 cell = ground ? vec2(u / gp, h / max(gfH, 1.0)) : vec2(u / pitch, (h - gfH) / floorH);
    vec2 f = fract(cell);
    float cww = ground ? 0.92 : ww;
    float cwh = ground ? 0.74 : wh;
    float csill = ground ? 0.1 : sill;
    float px = max(fwidth(u) / (ground ? gp : pitch), fwidth(h) / (ground ? max(gfH, 1.0) : floorH));
    float aa = clamp(px, 0.01, 0.5);
    float wx = smoothstep(0.5 - cww * 0.5 - aa, 0.5 - cww * 0.5 + aa, f.x) - smoothstep(0.5 + cww * 0.5 - aa, 0.5 + cww * 0.5 + aa, f.x);
    float wy = smoothstep(csill - aa, csill + aa, f.y) - smoothstep(csill + cwh - aa, csill + cwh + aa, f.y);
    float fade = 1.0 - smoothstep(0.22, 0.55, px);
    float winMask = wx * wy * fade;
    // Window glass: gradient with per-window variation (blinds, reflections); tinted storefront row.
    vec2 id = floor(cell) + (ground ? vec2(0.0, 50.0) : vec2(0.0));
    float r = bHash(id + bid * 7.31);
    vec3 glass = mix(uGlassBot, uGlassTop, f.y);
    if (ground) glass = mix(uStore * 0.8, uStore * 1.3, f.y);
    glass *= 1.0 - uGlassVar * 0.5 + uGlassVar * r;
    // Lit windows at dusk and night: warm, random per window.
    float lr = bHash(id * 1.37 + bid * 3.17 + 11.0);
    float litChance = ground ? max(uLitShare, 0.75) : uLitShare;
    float lit = step(1.0 - litChance, lr) * uNight;
    glass *= 1.0 - 0.35 * uNight * (1.0 - lit);
    vec3 litCol = uLit * (0.75 + 0.5 * bHash(id + 5.0));
    bEmit = litCol * winMask * lit * uLitStr;
    // Floor bands, a darker plinth, a soft sky-light gradient up the wall.
    float fy = ground ? 1.0 : fract((h - gfH) / floorH);
    float band = 1.0 - uBand * (1.0 - smoothstep(0.0, 0.07, fy)) * fade;
    float plinth = mix(1.0 - uBaseDark, 1.0, smoothstep(0.1, uBaseH, h));
    float grad = 1.0 - uWallGrad * 0.5 * (1.0 - smoothstep(0.0, 16.0, h));
    float groundRow = ground ? 0.84 : 1.0;
    vec3 w = wall * band * plinth * grad * groundRow * (0.94 + 0.08 * bHash(vec2(floor(u / pitch), bid)));
    diffuseColor.rgb = mix(w, glass, winMask * uGlassStr);
  }
  // Snow settles on everything that faces up (flat and pitched roofs, parapet caps).
  float up = smoothstep(0.5, 0.8, normalize(vBNormal + vec3(0.0, 1e-6, 0.0)).y);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.97, 1.0), up * uSnow * 0.93);
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += bEmit;
if (abs(vBInfo.x - uHighlight) < 0.5) {
  float pulse = 0.55 + 0.45 * sin(uTime * 3.0);
  totalEmissiveRadiance += vec3(1.0, 0.32, 0.30) * (0.25 + 0.35 * pulse);
}`,
      );
  };
  material.customProgramCacheKey = () => 'yorku-building-v6';

  const width = b.outline.width;
  const outlineScale = { value: 1 };
  const outline = new THREE.MeshBasicMaterial({ color: b.outline.color, side: THREE.BackSide });
  outline.onBeforeCompile = (shader) => {
    shader.uniforms.uScale = outlineScale;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 aSmooth;\nuniform float uScale;',
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = vec3(position);
float dd = length((modelViewMatrix * vec4(position, 1.0)).xyz);
// Constant-ish screen width: a base width plus a share of the distance.
transformed += normalize(aSmooth) * (${width.toFixed(3)} + dd * 0.0014) * uScale;`,
      );
  };
  outline.customProgramCacheKey = () => `yorku-outline-v1-${width}`;

  return {
    material,
    outline,
    uniforms,
    setOutlineScale: (k) => {
      outlineScale.value = k;
    },
    setHighlight: (index) => {
      uniforms.uHighlight.value = index;
    },
    setTime: (t) => {
      uniforms.uTime.value = t;
    },
    setNight: (n) => {
      uniforms.uNight.value = n;
    },
    dispose: () => {
      material.dispose();
      outline.dispose();
    },
  };
}
