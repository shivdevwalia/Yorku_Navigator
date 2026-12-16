/**
 * Quality setting (High / Low). High is the full look; Low trades the finest ink outlines and
 * shadow detail for frame rate on weak GPUs. `?quality=low|high` pins the choice; otherwise it
 * starts at Low on machines with few CPU cores, and drops to Low if the first seconds run < 40 fps.
 */
import { create } from 'zustand';

export type Quality = 'high' | 'low';

export interface QualitySettings {
  /** Maximum device pixel ratio of the canvas. */
  maxDpr: number;
  /** Shadow map resolution (square). */
  shadowMapSize: number;
  /** Trees cast shadows (the shadow pass redraws every tree each frame). */
  treeShadows: boolean;
  /** Ink outlines only on buildings with at least this footprint (m²); 0 = all buildings. */
  outlineMinArea: number;
  /** Multiplies the outline width. */
  outlineWidthScale: number;
  /** Half-width (m) of the shadow frustum around the player: smaller = sharper and cheaper. */
  shadowExtent: number;
  /** The shadow map is redrawn every Nth frame (1 = every frame). */
  shadowEvery: number;
  /** Post-processing (bloom + vignette) enabled. */
  postFx: boolean;
  /** Falling-snow particle count at full snowfall. */
  snowParticles: number;
}

export const QUALITY_SETTINGS: Record<Quality, QualitySettings> = {
  high: {
    maxDpr: 1.5,
    shadowMapSize: 2048,
    treeShadows: true,
    outlineMinArea: 0,
    outlineWidthScale: 1,
    shadowExtent: 70,
    shadowEvery: 1,
    postFx: true,
    snowParticles: 1400,
  },
  low: {
    maxDpr: 1,
    shadowMapSize: 1024,
    treeShadows: false,
    outlineMinArea: 120,
    outlineWidthScale: 0.75,
    shadowExtent: 52,
    shadowEvery: 2,
    postFx: false,
    snowParticles: 500,
  },
};

/** At or below this many logical cores, start at Low. */
export const LOW_CORE_COUNT = 4;
/** Median frame rate below this in the first seconds switches High to Low. */
export const LOW_FPS = 40;

export function parseQuality(v: unknown): Quality | null {
  return v === 'low' || v === 'high' ? v : null;
}

export interface InitialQuality {
  quality: Quality;
  /** `?quality=` was given: never switch automatically. */
  pinned: boolean;
}

export function initialQuality(search: string, cores: number | undefined): InitialQuality {
  const q = parseQuality(new URLSearchParams(search).get('quality'));
  if (q) return { quality: q, pinned: true };
  const weak = cores !== undefined && cores > 0 && cores <= LOW_CORE_COUNT;
  return { quality: weak ? 'low' : 'high', pinned: false };
}

/** True if these frame durations (seconds) say the machine is too slow for High. */
export function shouldDowngrade(frameSeconds: readonly number[]): boolean {
  if (frameSeconds.length < 20) return false;
  const sorted = [...frameSeconds].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  return median > 1 / LOW_FPS;
}

function readInitial(): InitialQuality {
  try {
    return initialQuality(window.location.search, navigator.hardwareConcurrency);
  } catch {
    return { quality: 'high', pinned: false };
  }
}

interface QualityState extends InitialQuality {
  setQuality: (q: Quality, pinned?: boolean) => void;
}

export const useQualityStore = create<QualityState>((set) => ({
  ...readInitial(),
  setQuality: (quality, pinned = true) => set({ quality, pinned }),
}));

export function useQualitySettings(): QualitySettings {
  return QUALITY_SETTINGS[useQualityStore((s) => s.quality)];
}
