import { create } from 'zustand';
import { useQualityStore } from '../../world/quality';
import { useGameStore } from '../../game/gameStore';
import { useClassesStore } from '../classes/classesStore';
import { useHelpStore } from '../help/helpStore';
import { loadSettings, resolveReducedMotion, saveSettings, type Settings } from './settings';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function systemReduced(): boolean {
  try {
    return (
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

interface SettingsState extends Settings {
  /** Reduced motion in effect (choice + OS preference). */
  reduced: boolean;
  open: boolean;
  set: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  setOpen: (open: boolean) => void;
}

const initial = loadSettings(storage());

export const useSettingsStore = create<SettingsState>((set, get) => ({
  ...initial,
  reduced: resolveReducedMotion(initial.reducedMotion, systemReduced()),
  open: false,
  set: (key, value) => {
    set({ [key]: value } as Partial<SettingsState>);
    if (key === 'quality') qualityPicked = true; // an explicit pick beats `?quality=` from now on
    const s = get();
    saveSettings(storage(), pluckSettings(s));
    applySettings(s);
  },
  setOpen: (open) => {
    if (open) {
      // one panel at a time: opening settings closes help / classes / quests / progress
      useHelpStore.getState().close();
      useClassesStore.getState().setOpen(false);
      useGameStore.getState().setPanel('none');
    }
    set({ open });
  },
}));

function pluckSettings(s: Settings): Settings {
  return {
    quality: s.quality,
    reducedMotion: s.reducedMotion,
    textSize: s.textSize,
    highContrast: s.highContrast,
    plainMap: s.plainMap,
    units: s.units,
  };
}

/** True when animation should be minimal (non-React code reads this). */
export function reducedMotionNow(): boolean {
  return useSettingsStore.getState().reduced;
}

export function useReducedMotion(): boolean {
  return useSettingsStore((s) => s.reduced);
}

/** Set once the user picks a quality in the settings panel during this session. */
let qualityPicked = false;

function urlPinsQuality(): boolean {
  if (qualityPicked) return false;
  try {
    return new URLSearchParams(window.location.search).has('quality');
  } catch {
    return false;
  }
}

/** Reflect settings on <html> (CSS hooks) and in the quality store. */
export function applySettings(s: SettingsState): void {
  const reduced = resolveReducedMotion(s.reducedMotion, systemReduced());
  if (reduced !== s.reduced) useSettingsStore.setState({ reduced });
  const el = document.documentElement;
  el.dataset.textSize = s.textSize;
  el.dataset.contrast = s.highContrast ? 'high' : 'normal';
  el.dataset.motion = reduced ? 'reduced' : 'full';
  if (s.quality !== 'auto' && !urlPinsQuality()) {
    useQualityStore.getState().setQuality(s.quality, true);
  } else if (s.quality === 'auto' && !urlPinsQuality()) {
    const q = useQualityStore.getState();
    if (q.pinned) q.setQuality(q.quality, false); // back to auto-detect (keeps the current level)
  }
}

/** Call once at start-up (both 2D and 3D apps). */
export function initSettings(): void {
  applySettings(useSettingsStore.getState());
  try {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    mq.addEventListener('change', () => applySettings(useSettingsStore.getState()));
  } catch {
    // no matchMedia: static
  }
}

/** Opening any other panel closes settings (one panel at a time). */
const closeSettings = () => {
  if (useSettingsStore.getState().open) useSettingsStore.setState({ open: false });
};
useHelpStore.subscribe((h) => h.panel !== 'none' && closeSettings());
useClassesStore.subscribe((c) => c.open && closeSettings());
useGameStore.subscribe((g) => g.panel !== 'none' && closeSettings());
