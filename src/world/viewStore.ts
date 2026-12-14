import { create } from 'zustand';

export type ViewMode = 'player' | 'overview';

function initialDebug(): boolean {
  try {
    return new URLSearchParams(window.location.search).has('debug');
  } catch {
    return false;
  }
}

interface ViewState {
  /** `player`: follow camera on the character. `overview`: top-down orbit over the whole campus. */
  mode: ViewMode;
  /** FPS / draw-call overlay (F3 or `?debug`). */
  debug: boolean;
  toggleOverview: () => void;
  setMode: (m: ViewMode) => void;
  toggleDebug: () => void;
}

export const useViewStore = create<ViewState>((set) => ({
  mode: 'player',
  debug: initialDebug(),
  toggleOverview: () => set((s) => ({ mode: s.mode === 'player' ? 'overview' : 'player' })),
  setMode: (mode) => set({ mode }),
  toggleDebug: () => set((s) => ({ debug: !s.debug })),
}));
