import { create } from 'zustand';
import { nextMode } from './modeTransitions';
import type { GroundMode, Mode, ModeAction } from './modeTransitions';

interface ModeState {
  mode: Mode;
  /** What `fly` returns to (walk or bike). */
  ground: GroundMode;
  /** Transient message ("Dismounted: stairs ahead"), cleared by the UI. */
  notice: string | null;
  dispatch: (action: ModeAction) => void;
  setNotice: (n: string | null) => void;
}

export const useModeStore = create<ModeState>((set, get) => ({
  mode: 'walk',
  ground: 'walk',
  notice: null,
  dispatch: (action) => {
    const { mode, ground } = get();
    const next = nextMode({ mode, ground }, action);
    if (next.mode !== mode || next.ground !== ground) set(next);
  },
  setNotice: (notice) => set({ notice }),
}));

export function currentMode(): Mode {
  return useModeStore.getState().mode;
}
