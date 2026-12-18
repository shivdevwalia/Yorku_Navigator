/**
 * Game state: persisted progress plus the transient UI state (panels, toasts). All rules live in
 * the pure modules next to this file; the store applies them and saves.
 */
import { create } from 'zustand';
import { newlyUnlocked, ACHIEVEMENTS } from './achievements';
import { isCounted, isStation } from './catalog';
import { placeCollectibles } from './collectibles';
import type { Collectible } from './collectibles';
import { applyVisit, questById, startQuest, stepTarget, stopQuest } from './quests';
import { clearSave, emptySave, gameDisabled, loadSave, writeSave } from './save';
import type { GameSave } from './save';
import type { GameBuilding } from './types';

export interface Toast {
  id: number;
  icon: string;
  title: string;
  text: string;
}

interface GameState {
  enabled: boolean;
  save: GameSave;
  buildings: GameBuilding[];
  collectibles: Collectible[];
  panel: 'none' | 'quests' | 'progress';
  /** At most `MAX_TOASTS`, oldest first; each is removed for good when dismissed. */
  toasts: Toast[];
  /**
   * Things on screen that toasts must not cover (the big map, …), by name. Toasts wait (their
   * timers don't run) while any is set. Panels of this layer are checked by the UI directly.
   */
  toastBlockers: Record<string, true>;
  /** Bumped at each pickup so the 3D layer can show a sparkle. */
  lastPickup: { id: string; x: number; z: number; n: number } | null;

  init: (buildings: GameBuilding[]) => void;
  setPanel: (p: GameState['panel']) => void;
  togglePanel: (p: 'quests' | 'progress') => void;
  dismissToast: (id: number) => void;
  /** Marks something that toasts must not cover as open/closed (e.g. `('bigmap', true)`). */
  setToastBlocker: (name: string, on: boolean) => void;
  visit: (b: GameBuilding) => void;
  collect: (t: Collectible) => void;
  addDistance: (metres: number, winter: boolean, night: boolean) => void;
  setFlag: (flag: string) => void;
  /** Start a quest and route to its first step. */
  beginQuest: (id: string, route: (buildingId: string) => void) => void;
  /** Route to the quest's current step again. */
  routeQuest: (route: (buildingId: string) => void) => void;
  abandonQuest: () => void;
  reset: () => void;
}

let toastId = 1;
/** Toasts visible at once (GAME-06 / WALK-09); a new one pushes the oldest out for good. */
export const MAX_TOASTS = 2;
/** How long each toast stays once it is on screen (ms). */
export const TOAST_MS = 4200;

/** Adds a toast, keeping at most `max` (the newest). Pure. */
export function pushToast(list: readonly Toast[], t: Toast, max = MAX_TOASTS): Toast[] {
  return [...list, t].slice(-max);
}

export const useGameStore = create<GameState>((set, get) => {
  const toast = (icon: string, title: string, text: string) => {
    const t: Toast = { id: toastId++, icon, title, text };
    set((s) => ({ toasts: pushToast(s.toasts, t) }));
    onToast?.(t);
  };

  /** Applies a changed save: unlock achievements, persist. */
  const commit = (next: GameSave) => {
    const { buildings } = get();
    const ctx = { save: next, buildings, now: new Date() };
    const fresh = newlyUnlocked(ctx);
    let save = next;
    if (fresh.length > 0) {
      const achievements = { ...next.achievements };
      for (const a of fresh) achievements[a.id] = Date.now();
      save = { ...next, achievements };
      for (const a of fresh) toast(a.icon, `Achievement: ${a.title}`, a.description);
    }
    set({ save });
    writeSave(save);
  };

  return {
    enabled: !gameDisabled(),
    save: loadSave(),
    buildings: [],
    collectibles: [],
    panel: 'none',
    toasts: [],
    toastBlockers: {},
    lastPickup: null,

    init(buildings) {
      if (get().buildings === buildings) return;
      // Drop saved ids that no longer exist in the data (renamed/removed buildings).
      const ids = new Set(buildings.map((b) => b.id));
      const collectibles = placeCollectibles(buildings);
      const cids = new Set(collectibles.map((c) => c.id));
      const save = get().save;
      set({
        buildings,
        collectibles,
        save: {
          ...save,
          visited: save.visited.filter((id) => ids.has(id)),
          collected: save.collected.filter((id) => cids.has(id)),
        },
      });
    },

    setPanel: (panel) => set({ panel }),
    togglePanel: (p) => set((s) => ({ panel: s.panel === p ? 'none' : p })),
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    setToastBlocker: (name, on) =>
      set((s) => {
        if (!!s.toastBlockers[name] === on) return s;
        const toastBlockers = { ...s.toastBlockers };
        if (on) toastBlockers[name] = true;
        else delete toastBlockers[name];
        return { toastBlockers };
      }),

    visit(b) {
      let save = get().save;
      const first = !save.visited.includes(b.id);
      if (first && isCounted(b)) {
        save = { ...save, visited: [...save.visited, b.id] };
        toast('📍', 'New place', `You found ${b.name}`);
      }
      if (isStation(b) && !save.flags.station)
        save = { ...save, flags: { ...save.flags, station: true } };
      const r = applyVisit(save, b);
      save = r.save;
      if (r.event) {
        if (r.event.type === 'quest') toast('✅', 'Quest complete', r.event.quest.title);
        else {
          const nextStep = r.event.quest.steps[r.event.step + 1];
          toast('➡️', r.event.quest.title, nextStep?.text ?? 'Next step');
        }
      }
      commit(save);
      if (r.event?.type === 'step') pendingRoute = true;
    },

    collect(t) {
      const save = get().save;
      if (save.collected.includes(t.id)) return;
      const collected = [...save.collected, t.id];
      set((s) => ({ lastPickup: { id: t.id, x: t.x, z: t.z, n: (s.lastPickup?.n ?? 0) + 1 } }));
      toast('🔴', 'Token collected', `${collected.length} / ${get().collectibles.length}`);
      commit({ ...save, collected });
    },

    addDistance(metres, winter, night) {
      const s = get().save;
      commit({
        ...s,
        distance: s.distance + metres,
        winterDistance: s.winterDistance + (winter ? metres : 0),
        nightDistance: s.nightDistance + (night ? metres : 0),
      });
    },

    setFlag(flag) {
      const s = get().save;
      if (s.flags[flag]) return;
      commit({ ...s, flags: { ...s.flags, [flag]: true } });
    },

    beginQuest(id, route) {
      const next = startQuest(get().save, id);
      if (next === get().save) return;
      commit(next);
      set({ panel: 'none' });
      get().routeQuest(route);
    },

    routeQuest(route) {
      const aq = get().save.activeQuest;
      const quest = aq ? questById(aq.id) : undefined;
      const step = quest?.steps[aq!.step];
      if (!step) return;
      const target = stepTarget(get().buildings, step);
      if (target) route(target.id);
      else toast('⚠️', quest!.title, 'This place is not on the map yet.');
    },

    abandonQuest() {
      commit(stopQuest(get().save));
    },

    reset() {
      clearSave();
      set({ save: emptySave(), toasts: [], lastPickup: null });
    },
  };
});

/** Set when a quest advanced to its next step; the driver then routes to it. */
let pendingRoute = false;
export function takePendingRoute(): boolean {
  const p = pendingRoute;
  pendingRoute = false;
  return p;
}

/** Hook for a sound on toasts (set by the driver; kept out of the store's pure logic). */
let onToast: ((t: Toast) => void) | null = null;
export function setToastListener(fn: ((t: Toast) => void) | null): void {
  onToast = fn;
}

export const ACHIEVEMENT_TOTAL = ACHIEVEMENTS.length;
