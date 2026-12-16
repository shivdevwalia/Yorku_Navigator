import { create } from 'zustand';
import { useGameStore } from '../../game/gameStore';
import { useClassesStore } from '../classes/classesStore';

export type HelpPanel = 'none' | 'tutorial' | 'help' | 'about';

interface HelpState {
  panel: HelpPanel;
  step: number;
  open: (p: Exclude<HelpPanel, 'none'>) => void;
  close: () => void;
  setStep: (n: number) => void;
}

/** One modal at a time; opening it closes the classes / quests / progress panels. */
export const useHelpStore = create<HelpState>((set) => ({
  panel: 'none',
  step: 0,
  open: (panel) => {
    useClassesStore.getState().setOpen(false);
    useGameStore.getState().setPanel('none');
    set({ panel, step: 0 });
  },
  close: () => set({ panel: 'none' }),
  setStep: (step) => set({ step }),
}));
