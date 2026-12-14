import { create } from 'zustand';
import { isStyleId, STYLE_PRESETS } from './stylePreset';
import type { StyleId, StylePreset } from './stylePreset';

const STORAGE_KEY = 'yorku-navigator.style';
export const DEFAULT_STYLE: StyleId = 'a';

/** `?style=a|b|c` wins, then the remembered choice, then the default. */
export function initialStyle(): StyleId {
  try {
    const q = new URLSearchParams(window.location.search).get('style');
    if (isStyleId(q)) return q;
  } catch {
    // no window / URL: fall through
  }
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isStyleId(saved)) return saved;
  } catch {
    // localStorage unavailable (private mode, blocked): fall through
  }
  return DEFAULT_STYLE;
}

interface StyleState {
  styleId: StyleId;
  setStyle: (id: StyleId) => void;
}

export const useStyleStore = create<StyleState>((set) => ({
  styleId: initialStyle(),
  setStyle: (styleId) => {
    try {
      localStorage.setItem(STORAGE_KEY, styleId);
    } catch {
      // Ignore: remembering the choice is a convenience only.
    }
    set({ styleId });
  },
}));

export function usePreset(): StylePreset {
  const id = useStyleStore((s) => s.styleId);
  return STYLE_PRESETS[id];
}

/**
 * Lighting values shared between the environment (which computes them from the sun) and materials
 * (which read them every frame). Mutable singleton, like `cameraState`.
 */
export const lightingState = {
  /** 0 by day … 1 at night: how strongly lit windows glow. */
  windowGlow: 0,
};
