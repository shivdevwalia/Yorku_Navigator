import { create } from 'zustand';
import { RealWorld } from './RealWorld';
import type { SolidBuilding } from './RealWorld';
import { findSpawn } from './spawn';
import { buildingVolumes, loadWorldData } from './worldData';
import type { WorldData } from './worldData';
import { findBuildingByQuery, parseDeepLink } from '../route/deeplink';
import { cameraState } from '../player/cameraState';
import { usePlayerStore } from '../player/playerStore';
import type { Spawn } from './spawn';

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface WorldState {
  status: LoadStatus;
  /** 0..1 */
  progress: number;
  label: string;
  error: string | null;
  data: WorldData | null;
  world: RealWorld | null;
  spawn: Spawn;
  /** Set once the first frame of the real world has been drawn (hides the loading screen). */
  rendered: boolean;
  /** OSM id of the building to glow (e.g. the route destination), or null. */
  highlightedId: string | null;
  load: () => Promise<void>;
  markRendered: () => void;
}

export const useWorldStore = create<WorldState>((set, get) => ({
  status: 'idle',
  progress: 0,
  label: '',
  error: null,
  data: null,
  world: null,
  spawn: { x: 0, z: 0, heading: Math.PI },
  rendered: false,
  highlightedId: null,
  async load() {
    if (get().status === 'loading' || get().status === 'ready') return;
    set({ status: 'loading', progress: 0, label: 'Loading campus data…', error: null });
    try {
      const data = await loadWorldData((progress, label) => set({ progress, label }));
      const solids: SolidBuilding[] = data.buildings.flatMap((b) =>
        buildingVolumes(b).map((p) => ({ id: b.id, outline: p.outline, top: b.base + p.height })),
      );
      const world = new RealWorld(data.terrain, solids);
      // `?from=<code>` starts the player at that building's entrance (default: Vari Hall).
      const fromQuery = parseDeepLink(window.location.search).from;
      const fromCode = (fromQuery && findBuildingByQuery(data.buildings, fromQuery)?.code) || 'VH';
      const spawn = findSpawn(
        data.buildings,
        data.navNodes,
        world,
        fromCode,
        undefined,
        data.paths,
      );
      // Start facing the building, with the camera behind the player (on the open side).
      usePlayerStore.setState({ heading: spawn.heading });
      cameraState.yaw = spawn.heading + Math.PI;
      set({ status: 'ready', progress: 1, data, world, spawn });
    } catch (e) {
      set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  },
  markRendered: () => set({ rendered: true }),
}));

/** Make a building glow (pass its OSM id), or clear the highlight with `null`. */
export function highlightBuilding(id: string | null): void {
  useWorldStore.setState({ highlightedId: id });
}
