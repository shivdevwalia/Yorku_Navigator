/**
 * The art direction of the 3D world, as data: Toon / cel-shaded with ink outlines (stepped light,
 * vivid colours, comic sky). The world code (building shader, ground layers, trees, sky, lights)
 * reads `STYLE`; every colour and look setting lives here.
 */
import type { SkyTuning } from '../../core/sun';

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
  /** Ink outline (inverted hull): colour and base width in metres. */
  outline: { color: string; width: number };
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
}

export interface SkyStyle {
  /** Posterise the sky gradient into this many bands. */
  bands: number;
  /** Cloud cover (0 none … 1) and edge hardness (0 soft … 1 comic outline). */
  clouds: number;
  cloudHard: number;
  /** Strength of the glow around the sun. */
  sunGlow: number;
}

export interface Style {
  /** Light intensity of each toon band, dark to bright. */
  toonBands: number[];
  /** Normal bias of the shadow map: higher hides shadow acne on curved walls. */
  shadowNormalBias: number;
  /** Shadow softness (PCF radius); how dark shadowed areas get is set by the hemisphere light. */
  shadowRadius: number;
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

export const STYLE: Style = {
  toonBands: [0.5, 0.78, 1.0],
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
