import { create } from 'zustand';
import { DEFAULT_CHARACTER_ID, isCharacterId } from './characters';

const STORAGE_KEY = 'yorku-navigator.character';

function loadCharacterId(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isCharacterId(saved)) return saved;
  } catch {
    // localStorage unavailable (private mode, blocked): fall through to the default.
  }
  return DEFAULT_CHARACTER_ID;
}

function saveCharacterId(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Ignore: remembering the choice is a convenience only.
  }
}

export interface PlayerState {
  /** World position in the shared local frame (metres; x east, y up, z south). */
  position: { x: number; y: number; z: number };
  /** Facing direction: yaw in radians, 0 = facing +z (south), π/2 = facing +x (east). */
  heading: number;
  /** Horizontal speed in m/s. */
  speed: number;
  grounded: boolean;
  /** Debug/testing multiplier on walk and run speed (1 = realistic). */
  speedMultiplier: number;
  characterId: string;
  setKinematics: (k: {
    position: { x: number; y: number; z: number };
    heading: number;
    speed: number;
    grounded: boolean;
  }) => void;
  setCharacter: (id: string) => void;
  setSpeedMultiplier: (m: number) => void;
}

export const usePlayerStore = create<PlayerState>((set) => ({
  position: { x: 0, y: 0, z: 0 },
  heading: Math.PI, // facing north (−z)
  speed: 0,
  grounded: true,
  speedMultiplier: 1,
  characterId: loadCharacterId(),
  setKinematics: (k) => set(k),
  setCharacter: (id) => {
    if (!isCharacterId(id)) return;
    saveCharacterId(id);
    set({ characterId: id });
  },
  setSpeedMultiplier: (m) => set({ speedMultiplier: m }),
}));
