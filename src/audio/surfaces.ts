/** Ground surface types for footsteps, and their synthesis recipes (pure data, no Web Audio here). */

export type Surface = 'paved' | 'grass' | 'asphalt' | 'gravel' | 'steps' | 'snow';

export const SURFACES: readonly Surface[] = [
  'paved',
  'grass',
  'asphalt',
  'gravel',
  'steps',
  'snow',
];

/** Navgraph / path edge kind → surface. Unknown kinds count as paved. */
export function surfaceForPathKind(kind: string): Surface {
  switch (kind) {
    case 'road':
    case 'service':
    case 'crossing':
    case 'cycleway':
      return 'asphalt';
    case 'path':
      return 'gravel';
    case 'steps':
      return 'steps';
    default:
      return 'paved'; // footway, sidewalk, plaza, connector, pedestrian, …
  }
}

/** Land use polygon kind → surface. Unknown kinds count as grass. */
export function surfaceForLanduse(kind: string): Surface {
  switch (kind) {
    case 'parking':
    case 'road':
      return 'asphalt';
    case 'plaza':
    case 'water':
      return 'paved';
    case 'playground':
    case 'sand':
      return 'gravel';
    default:
      return 'grass'; // grass, scrub, garden, wood, pitch, island
  }
}

/** In winter, open ground and dirt paths are under snow; cleared walkways, roads and steps are not. */
export function applyWinter(surface: Surface, winter: boolean): Surface {
  if (!winter) return surface;
  return surface === 'grass' || surface === 'gravel' ? 'snow' : surface;
}

export type FilterKind = 'bandpass' | 'lowpass' | 'highpass';

/** One filtered noise burst making up part of a footstep. */
export interface Burst {
  /** Start offset after the step moment (s). */
  delay: number;
  /** Decay length (s). */
  dur: number;
  filter: FilterKind;
  freq: number;
  q: number;
  gain: number;
}

export const STEP_BURSTS: Record<Surface, readonly Burst[]> = {
  paved: [
    { delay: 0, dur: 0.06, filter: 'bandpass', freq: 2200, q: 1.2, gain: 0.5 },
    { delay: 0, dur: 0.09, filter: 'lowpass', freq: 220, q: 0.7, gain: 0.55 },
  ],
  grass: [
    { delay: 0, dur: 0.14, filter: 'bandpass', freq: 3200, q: 0.5, gain: 0.26 },
    { delay: 0, dur: 0.1, filter: 'lowpass', freq: 140, q: 0.7, gain: 0.3 },
  ],
  asphalt: [
    { delay: 0, dur: 0.05, filter: 'bandpass', freq: 1400, q: 1, gain: 0.5 },
    { delay: 0, dur: 0.08, filter: 'lowpass', freq: 180, q: 0.7, gain: 0.5 },
  ],
  gravel: [
    { delay: 0, dur: 0.035, filter: 'bandpass', freq: 3800, q: 1.5, gain: 0.3 },
    { delay: 0.022, dur: 0.035, filter: 'bandpass', freq: 3200, q: 1.5, gain: 0.26 },
    { delay: 0.048, dur: 0.035, filter: 'bandpass', freq: 4200, q: 1.5, gain: 0.24 },
    { delay: 0.078, dur: 0.04, filter: 'bandpass', freq: 3500, q: 1.5, gain: 0.2 },
    { delay: 0, dur: 0.08, filter: 'lowpass', freq: 160, q: 0.7, gain: 0.3 },
  ],
  steps: [
    { delay: 0, dur: 0.07, filter: 'bandpass', freq: 900, q: 2.2, gain: 0.6 },
    { delay: 0, dur: 0.1, filter: 'lowpass', freq: 260, q: 0.7, gain: 0.5 },
  ],
  snow: [
    { delay: 0, dur: 0.12, filter: 'bandpass', freq: 1400, q: 0.8, gain: 0.4 },
    { delay: 0.02, dur: 0.02, filter: 'bandpass', freq: 5200, q: 2, gain: 0.18 },
    { delay: 0.045, dur: 0.02, filter: 'bandpass', freq: 5600, q: 2, gain: 0.16 },
    { delay: 0.07, dur: 0.02, filter: 'bandpass', freq: 4800, q: 2, gain: 0.14 },
    { delay: 0, dur: 0.09, filter: 'lowpass', freq: 120, q: 0.7, gain: 0.22 },
  ],
};
