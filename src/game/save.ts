/** Persisted game progress (localStorage, never required). */
export interface GameSave {
  v: 1;
  visited: string[];
  collected: string[];
  /** Achievement id -> unlock time (ms since epoch). */
  achievements: Record<string, number>;
  questsDone: string[];
  activeQuest: { id: string; step: number } | null;
  /** Metres walked. */
  distance: number;
  /** Metres walked while it was winter. */
  winterDistance: number;
  /** Metres walked at night (21:00–05:00). */
  nightDistance: number;
  /** One-off facts: 'speedrun', 'station'. */
  flags: Record<string, true>;
}

export const SAVE_KEY = 'yorku-navigator.game';

export function emptySave(): GameSave {
  return {
    v: 1,
    visited: [],
    collected: [],
    achievements: {},
    questsDone: [],
    activeQuest: null,
    distance: 0,
    winterDistance: 0,
    nightDistance: 0,
    flags: {},
  };
}

const strArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

/** Tolerant parse: anything unusable falls back to defaults. */
export function parseSave(raw: unknown): GameSave {
  const s = emptySave();
  if (typeof raw !== 'object' || raw === null) return s;
  const r = raw as Record<string, unknown>;
  s.visited = strArr(r.visited);
  s.collected = strArr(r.collected);
  s.questsDone = strArr(r.questsDone);
  if (typeof r.achievements === 'object' && r.achievements !== null) {
    for (const [k, v] of Object.entries(r.achievements)) {
      if (typeof v === 'number' && Number.isFinite(v)) s.achievements[k] = v;
    }
  }
  const aq = r.activeQuest as { id?: unknown; step?: unknown } | null | undefined;
  if (aq && typeof aq.id === 'string' && typeof aq.step === 'number' && aq.step >= 0) {
    s.activeQuest = { id: aq.id, step: Math.floor(aq.step) };
  }
  s.distance = num(r.distance);
  s.winterDistance = num(r.winterDistance);
  s.nightDistance = num(r.nightDistance);
  if (typeof r.flags === 'object' && r.flags !== null) {
    for (const [k, v] of Object.entries(r.flags)) if (v === true) s.flags[k] = true;
  }
  return s;
}

export function loadSave(): GameSave {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? parseSave(JSON.parse(raw)) : emptySave();
  } catch {
    return emptySave();
  }
}

export function writeSave(s: GameSave): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(s));
  } catch {
    // Progress just won't persist.
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    // ignore
  }
}

/** `?game=0` turns the whole game layer off. */
export function gameDisabled(
  search: string = typeof window === 'undefined' ? '' : window.location.search,
): boolean {
  try {
    return new URLSearchParams(search).get('game') === '0';
  } catch {
    return false;
  }
}
