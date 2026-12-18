/**
 * Quality setting (High / Low). High is the full look; Low trades the finest ink outlines and
 * shadow detail for frame rate on weak GPUs. `?quality=low|high` pins the choice; otherwise it
 * starts at Low on machines with few CPU cores, and the Auto watcher (`autoQuality.ts`) lowers the
 * canvas resolution and then drops to Low whenever play runs slowly.
 */
import { create } from 'zustand';

export type Quality = 'high' | 'low';

export interface QualitySettings {
  /** Maximum device pixel ratio of the canvas. */
  maxDpr: number;
  /** Most canvas pixels (width × height in device pixels): big screens render at a lower ratio. */
  maxPixels: number;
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
    maxPixels: 2.4e6,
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
    maxPixels: 1.4e6,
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

function readInitial(): InitialQuality {
  try {
    return initialQuality(window.location.search, navigator.hardwareConcurrency);
  } catch {
    return { quality: 'high', pinned: false };
  }
}

interface QualityState extends InitialQuality {
  /** Extra resolution step chosen by the Auto watcher (index into `DPR_STEPS`, 0 = full). */
  dprStep: number;
  /** Why the watcher last changed something (shown in the debug overlay). */
  autoNote: string;
  setQuality: (q: Quality, pinned?: boolean) => void;
  setDprStep: (step: number, note?: string) => void;
}

export const useQualityStore = create<QualityState>((set) => ({
  ...readInitial(),
  dprStep: 0,
  autoNote: '',
  // A new level, or an explicit pick, starts again at full resolution for that level (Low has its own,
  // smaller pixel budget).
  setQuality: (quality, pinned = true) =>
    set((s) => (s.quality === quality && !pinned ? { pinned } : { quality, pinned, dprStep: 0 })),
  setDprStep: (dprStep, note) => set((s) => ({ dprStep, autoNote: note ?? s.autoNote })),
}));

export function useQualitySettings(): QualitySettings {
  return QUALITY_SETTINGS[useQualityStore((s) => s.quality)];
}
