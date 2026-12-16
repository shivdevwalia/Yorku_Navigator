import { create } from 'zustand';

const STORAGE_KEY = 'yorku-navigator.sound';

/** `?sound=0` disables audio entirely (no button, nothing loaded). */
export function soundDisabled(search: string = window.location.search): boolean {
  try {
    return new URLSearchParams(search).get('sound') === '0';
  } catch {
    return false;
  }
}

interface Saved {
  muted: boolean;
  volume: number;
}

function load(): Saved {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<Saved>;
      return {
        muted: v.muted === true,
        volume:
          typeof v.volume === 'number' && Number.isFinite(v.volume)
            ? Math.min(1, Math.max(0, v.volume))
            : 0.7,
      };
    }
  } catch {
    // localStorage unavailable or corrupt: use defaults.
  }
  return { muted: false, volume: 0.7 };
}

function save(s: Saved): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // Remembering the choice is a convenience only.
  }
}

interface SoundState extends Saved {
  /** True once the first user gesture has started the audio engine. */
  started: boolean;
  toggleMute: () => void;
  setVolume: (v: number) => void;
  setStarted: () => void;
}

export const useSoundStore = create<SoundState>((set, get) => ({
  ...load(),
  started: false,
  toggleMute: () => {
    const muted = !get().muted;
    const volume = !muted && get().volume === 0 ? 0.7 : get().volume;
    set({ muted, volume });
    save({ muted, volume });
  },
  setVolume: (v) => {
    const volume = Math.min(1, Math.max(0, v));
    // Dragging the slider up from zero unmutes; sliding to zero is a mute.
    const muted = volume === 0;
    set({ volume, muted });
    save({ muted, volume });
  },
  setStarted: () => set({ started: true }),
}));

/** Master output gain for a volume setting (a gentle curve; 1 is already comfortable). */
export function masterGain(volume: number, muted: boolean): number {
  return muted ? 0 : volume * volume * 0.9;
}
