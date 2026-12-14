/**
 * Art direction as data. A `StylePreset` holds every colour and look setting of the 3D world; the
 * world code (building shader, ground layers, trees, sky, lights) reads it and is otherwise shared.
 * Only the `material` model switches code paths (standard / flat-shaded / toon).
 */
import type { SkyTuning } from '../../core/sun';

export type StyleId = 'a' | 'b' | 'c';
export const STYLE_IDS: readonly StyleId[] = ['a', 'b', 'c'];

export type MaterialModel = 'standard' | 'flat' | 'toon';

export interface BuildingStyle {
  /** Wall colour variants per facade style. Each building picks one by hashing its id. */
  concrete: string[];
  brick: string[];
  glass: string[];
  /** Roof = wall colour mixed with this tint by `roofMix`. */
  roof: string;
  roofMix: number;
  /** Colour of the parapet lip (top of the walls). */
  lip: string;
  /** Darkening at the foot of the walls (0 none … 1 black) and its height in metres. */
  baseDark: number;
  baseHeight: number;
  /** Floor band lines (0 none … 0.3 strong). */
  floorBand: number;
  /** Window glass colours (top and bottom of each pane) and how much panes vary. */
  glassTop: string;
  glassBottom: string;
  glassVariation: number;
  /** Mix of the glass colour over the wall inside the window openings. */
  glassStrength: number;
  /** Ground-floor storefront glass tint. */
  storefront: string;
  /** Warm colour of lit windows at dusk and night. */
  litWindow: string;
  /** Share of windows that are lit at night (0..1), and emissive strength. */
  litShare: number;
  litStrength: number;
  /** Vertical sky-light gradient on walls (cheap “ambient occlusion” feel): 0 none … 0.5 strong. */
  wallGradient: number;
  /** Ink outline (inverted hull) around buildings, or null. */
  outline: { color: string; width: number } | null;
}

export interface GroundStyle {
  /** Colour per land use kind (see `LANDUSE_STYLE` kinds). */
  landuse: Record<string, string>;
  athletics: string;
  /** Terrain mesh grass colours (two tones blended by noise) and bare earth on slopes. */
  grassA: string;
  grassB: string;
  dirt: string;
  /** Plane under and beyond the data area. */
  far: string;
  /** Walkway / road colour per path kind. */
  path: Record<string, string>;
  /** Zebra crossing stripes and step bars. */
  mark: string;
  stepBar: string;
  /** In-shader grass noise strength (0 none … 0.3 strong) and path edge darkening (0 … 0.5). */
  grassNoise: number;
  pathEdge: number;
}

export interface TreeStyle {
  trunk: string;
  round: [string, string];
  conifer: [string, string, string];
  oval: [string, string];
  /** Radial (soft, puffy) canopy normals instead of flat facets. */
  soft: boolean;
  /** Darkening at the bottom of canopies (0 none … 0.4). */
  canopyShade: number;
}

export interface SkyStyle {
  /** Posterise the sky gradient into this many bands (0 = smooth). */
  bands: number;
  /** Cloud cover (0 none … 1) and edge hardness (0 soft … 1 comic outline). */
  clouds: number;
  cloudHard: number;
  /** Strength of the glow around the sun. */
  sunGlow: number;
}

export interface StylePreset {
  id: StyleId;
  name: string;
  tagline: string;
  material: MaterialModel;
  /** Toon only: light intensity of each band, dark to bright. */
  toonBands: number[];
  toneMapping: 'neutral' | 'aces' | 'none';
  exposure: number;
  /** Shadow softness (PCF radius) and darkness of shadowed areas is set by the hemisphere light. */
  shadowRadius: number;
  /** Normal bias of the shadow map: higher hides shadow acne on curved walls. */
  shadowNormalBias: number;
  building: BuildingStyle;
  ground: GroundStyle;
  trees: TreeStyle;
  sky: SkyStyle;
  lighting: SkyTuning;
}

const rgb = (hex: number): [number, number, number] => [
  (hex >> 16) / 255,
  ((hex >> 8) & 255) / 255,
  (hex & 255) / 255,
];
const pal = (
  light: number,
  hemiSky: number,
  hemiGround: number,
  zenith: number,
  horizon: number,
) => ({
  light: rgb(light),
  hemiSky: rgb(hemiSky),
  hemiGround: rgb(hemiGround),
  zenith: rgb(zenith),
  horizon: rgb(horizon),
});

// ---------------------------------------------------------------------------------------------
// A — Soft Stylized: warm, painterly, soft shadows, gentle saturated colours.
// ---------------------------------------------------------------------------------------------
const A: StylePreset = {
  id: 'a',
  name: 'Soft Stylized',
  tagline: 'Warm, painterly, soft shadows',
  material: 'standard',
  toonBands: [],
  toneMapping: 'neutral',
  exposure: 1.2,
  shadowRadius: 4,
  shadowNormalBias: 0.16,
  building: {
    concrete: ['#f1dfc0', '#ecd6b6', '#f5e6cb', '#e6d0b0', '#efdcbd'],
    brick: ['#dd8468', '#d27a60', '#e69a7c', '#c9735f'],
    glass: ['#a6cfdc', '#96c3d3', '#b3d6df'],
    roof: '#c98f6d',
    roofMix: 0.55,
    lip: '#fff3dd',
    baseDark: 0.22,
    baseHeight: 1.4,
    floorBand: 0.1,
    glassTop: '#cbe6f1',
    glassBottom: '#7ea9c6',
    glassVariation: 0.22,
    glassStrength: 0.88,
    storefront: '#7db0cf',
    litWindow: '#ffc56e',
    litShare: 0.5,
    litStrength: 1.1,
    wallGradient: 0.3,
    outline: null,
  },
  ground: {
    landuse: {
      grass: '#9bd16f',
      scrub: '#84bd62',
      garden: '#aedb7c',
      wood: '#73ad5e',
      sand: '#f0dca2',
      playground: '#e8c27e',
      pitch: '#6cc27a',
      island: '#9ac27a',
      parking: '#9fa0aa',
      road: '#7d808c',
      plaza: '#f0e4cd',
      water: '#6cc1e6',
    },
    athletics: '#df7a58',
    grassA: '#a1d673',
    grassB: '#88c466',
    dirt: '#c2b484',
    far: '#8fc270',
    path: {
      road: '#767986',
      service: '#8a8c97',
      cycleway: '#d8917a',
      path: '#e7d3a8',
      sidewalk: '#f1e5cf',
      footway: '#f3e8d2',
      connector: '#f3e8d2',
      steps: '#faf2e0',
      crossing: '#767986',
    },
    mark: '#fffaf0',
    stepBar: '#c9bda4',
    grassNoise: 0.2,
    pathEdge: 0.22,
  },
  trees: {
    trunk: '#8a6446',
    round: ['#5aa656', '#75bd5f'],
    conifer: ['#3e8554', '#4b9a62', '#5aae70'],
    oval: ['#79b858', '#8cca66'],
    soft: true,
    canopyShade: 0.3,
  },
  sky: { bands: 0, clouds: 0.35, cloudHard: 0.0, sunGlow: 1 },
  lighting: {
    sunScale: 0.85,
    hemiScale: 1.3,
    minElevation: (40 * Math.PI) / 180,
    palettes: {
      night: pal(0x9fb2ee, 0x6a7db8, 0x403a5c, 0x1a2558, 0x3b4478),
      blue: pal(0x9aaaff, 0x7088f2, 0x5a4a8c, 0x2a40a6, 0xf2a2a6),
      dawn: pal(0xffb070, 0xf6c6a8, 0x7a6c5c, 0x6f94d0, 0xffb98c),
      day: pal(0xfff0d2, 0xd8ecff, 0xa2b878, 0x5a9be6, 0xfde9d2),
    },
  },
};

// ---------------------------------------------------------------------------------------------
// B — Clean Low-Poly: crisp flat facets, bold pastels, strong sun.
// ---------------------------------------------------------------------------------------------
const B: StylePreset = {
  id: 'b',
  name: 'Clean Low-Poly',
  tagline: 'Crisp facets, bold pastels, strong sun',
  material: 'flat',
  toonBands: [],
  toneMapping: 'neutral',
  exposure: 1.1,
  shadowRadius: 1,
  shadowNormalBias: 0.18,
  building: {
    concrete: ['#f6efe3', '#efe3cf', '#f9e6c8', '#ecdcc4', '#f2e8d8'],
    brick: ['#ff907c', '#f7a278', '#ff9f90', '#f08e8e'],
    glass: ['#8ed6ea', '#7ccbe4', '#9adcee'],
    roof: '#e9edf2',
    roofMix: 0.7,
    lip: '#ffffff',
    baseDark: 0.12,
    baseHeight: 1.0,
    floorBand: 0.06,
    glassTop: '#9fdcf0',
    glassBottom: '#5fb2da',
    glassVariation: 0.08,
    glassStrength: 0.95,
    storefront: '#5ab6e4',
    litWindow: '#ffd27a',
    litShare: 0.55,
    litStrength: 1.2,
    wallGradient: 0.0,
    outline: null,
  },
  ground: {
    landuse: {
      grass: '#a8e07c',
      scrub: '#8fd16d',
      garden: '#b9ea85',
      wood: '#7cc467',
      sand: '#f6e3a4',
      playground: '#f2c97c',
      pitch: '#5fd08a',
      island: '#a2d682',
      parking: '#a9adb8',
      road: '#6f7686',
      plaza: '#f4ebdc',
      water: '#4fc6f0',
    },
    athletics: '#ee7456',
    grassA: '#aee584',
    grassB: '#94d56e',
    dirt: '#d0c08a',
    far: '#9ddc76',
    path: {
      road: '#666d7e',
      service: '#7d8494',
      cycleway: '#f08f86',
      path: '#f1dfb5',
      sidewalk: '#f6efe0',
      footway: '#f8f1e2',
      connector: '#f8f1e2',
      steps: '#ffffff',
      crossing: '#666d7e',
    },
    mark: '#ffffff',
    stepBar: '#cfc5ae',
    grassNoise: 0.1,
    pathEdge: 0.12,
  },
  trees: {
    trunk: '#9a6b47',
    round: ['#52c06a', '#7fd870'],
    conifer: ['#2f9c6a', '#3db57a', '#56cd8c'],
    oval: ['#8fd866', '#a6e878'],
    soft: false,
    canopyShade: 0.0,
  },
  sky: { bands: 0, clouds: 0, cloudHard: 0, sunGlow: 0.6 },
  lighting: {
    sunScale: 1.15,
    hemiScale: 1.1,
    minElevation: (46 * Math.PI) / 180,
    palettes: {
      night: pal(0x9db0f0, 0x6277b2, 0x3a4468, 0x16206a, 0x2f4488),
      blue: pal(0x96b0ff, 0x688cff, 0x56548e, 0x2440b8, 0xffa4a8),
      dawn: pal(0xffb678, 0xf7c9b0, 0x6f7a60, 0x4f8ee0, 0xffb08a),
      day: pal(0xfff4dc, 0xcfeaff, 0x96b878, 0x2f8cf0, 0xcdeeff),
    },
  },
};

// ---------------------------------------------------------------------------------------------
// C — Toon / Cel-Shaded: stepped lighting, ink outlines, vivid colours, comic sky.
// ---------------------------------------------------------------------------------------------
const C: StylePreset = {
  id: 'c',
  name: 'Toon / Cel-Shaded',
  tagline: 'Stepped light, ink outlines, comic sky',
  material: 'toon',
  toonBands: [0.5, 0.78, 1.0],
  toneMapping: 'none',
  exposure: 1.0,
  shadowRadius: 2,
  shadowNormalBias: 0.4,
  building: {
    concrete: ['#fbdca2', '#f8cfa4', '#ffe7b0', '#f4d49a', '#fcd9ac'],
    brick: ['#ee5a42', '#e64a56', '#f26b4a', '#dc4a40'],
    glass: ['#44bde8', '#38b0e0', '#5cc9ee'],
    roof: '#7b62d0',
    roofMix: 0.5,
    lip: '#fff4cf',
    baseDark: 0.2,
    baseHeight: 1.2,
    floorBand: 0.12,
    glassTop: '#7fe0ff',
    glassBottom: '#2d8fdc',
    glassVariation: 0.1,
    glassStrength: 0.95,
    storefront: '#4a98ea',
    litWindow: '#ffd04a',
    litShare: 0.5,
    litStrength: 1.3,
    wallGradient: 0.0,
    outline: { color: '#2a1d3c', width: 0.2 },
  },
  ground: {
    landuse: {
      grass: '#6fd447',
      scrub: '#52bd45',
      garden: '#8ae04a',
      wood: '#3fae48',
      sand: '#ffe08a',
      playground: '#ffc15a',
      pitch: '#38c76a',
      island: '#7fcb55',
      parking: '#8e92a8',
      road: '#5a5f78',
      plaza: '#efdfc2',
      water: '#2aa8ff',
    },
    athletics: '#ff6a3d',
    grassA: '#72d84a',
    grassB: '#58c43f',
    dirt: '#c9a85e',
    far: '#62cc44',
    path: {
      road: '#4f546e',
      service: '#686d86',
      cycleway: '#ff7d6e',
      path: '#ffd98a',
      sidewalk: '#fff0d4',
      footway: '#fff3da',
      connector: '#fff3da',
      steps: '#ffffff',
      crossing: '#4f546e',
    },
    mark: '#ffffff',
    stepBar: '#d6c79e',
    grassNoise: 0.08,
    pathEdge: 0.3,
  },
  trees: {
    trunk: '#8a4f33',
    round: ['#29b04a', '#4cd45a'],
    conifer: ['#1c8a5a', '#25a368', '#37c07a'],
    oval: ['#6bd44a', '#8ceb58'],
    soft: false,
    canopyShade: 0.0,
  },
  sky: { bands: 6, clouds: 0.5, cloudHard: 1, sunGlow: 0.5 },
  lighting: {
    sunScale: 1.0,
    hemiScale: 1.0,
    minElevation: (42 * Math.PI) / 180,
    palettes: {
      night: pal(0x9aa8f2, 0x6a78c0, 0x3a3d6c, 0x1a1f6a, 0x3a3f90),
      blue: pal(0xa4aeff, 0x7c8cff, 0x6a4a94, 0x3a38c0, 0xff8fa0),
      dawn: pal(0xffb070, 0xffc8a8, 0x7a7060, 0x4a86e0, 0xffa070),
      day: pal(0xffffff, 0xdff0ff, 0xa0c870, 0x1f7fff, 0xb8e8ff),
    },
  },
};

export const STYLE_PRESETS: Record<StyleId, StylePreset> = { a: A, b: B, c: C };

export function isStyleId(v: unknown): v is StyleId {
  return v === 'a' || v === 'b' || v === 'c';
}
