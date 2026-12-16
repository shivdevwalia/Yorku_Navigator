import { create } from 'zustand';
import { decideIntroForPage } from './introRules';

/**
 * `off`: no intro this visit. `waiting`: the intro owns the camera but the world is still behind the
 * loading screen. `playing`: flyover. `skipping`: gliding to the player camera. `done`: handed off.
 */
export type IntroPhase = 'off' | 'waiting' | 'playing' | 'skipping' | 'done';

interface IntroState {
  phase: IntroPhase;
  skip: () => void;
  setPhase: (p: IntroPhase) => void;
}

export const useIntroStore = create<IntroState>((set, get) => ({
  phase: decideIntroForPage().play ? 'waiting' : 'off',
  skip: () => {
    const { phase } = get();
    if (phase === 'waiting' || phase === 'playing') set({ phase: 'skipping' });
  },
  setPhase: (phase) => set({ phase }),
}));

/** True while the intro owns the camera and player input is locked. Cheap enough to call per frame. */
export function isIntroActive(): boolean {
  const p = useIntroStore.getState().phase;
  return p === 'waiting' || p === 'playing' || p === 'skipping';
}

/** Seconds into the flight (written by the camera, read by the title card). */
export const introClock = { elapsed: 0 };
