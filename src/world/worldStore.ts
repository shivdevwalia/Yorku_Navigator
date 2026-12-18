import { PLAYER_RADIUS } from '../player/movement';
import { create } from 'zustand';
import { isShelterBox } from './props/shelterBoxes';
import { RealWorld } from './RealWorld';
import type { SolidBuilding } from './RealWorld';
import { findSpawn } from './spawn';
import { buildingVolumes, loadWorldData } from './worldData';
import type { WorldBuilding, WorldData } from './worldData';
import { parseDeepLink } from '../route/deeplink';
import { loadStations, resolveStartQuery } from '../route/startPoint';
import type { StartPlace } from '../route/startPoint';
import { cameraState } from '../player/cameraState';
import { preloadChosenCharacter } from '../player/characters';
import { usePlayerStore } from '../player/playerStore';
import type { Spawn } from './spawn';

const FROM_CODE = '__from';

/** A start place dressed as a building so `findSpawn` can stand the player at its entrance. */
function startAsBuilding(place: StartPlace): WorldBuilding {
  const c = place.points[0]!;
  return {
    id: place.id,
    name: place.name,
    named: true,
    code: FROM_CODE,
    buildingType: 'start',
    outline: [],
    holes: [],
    height: 0,
    base: 0,
    top: 0,
    centroid: { x: c.x, z: c.z },
    area: 0,
    entrances: place.points.map((p) => ({ x: p.x, z: p.z, type: 'yes', synthetic: false })),
    parts: [],
  };
}

async function resolveFrom(
  query: string,
  buildings: readonly WorldBuilding[],
): Promise<StartPlace | null> {
  // Stations come from pois.json; skip fetching it when the query cannot be a station.
  const stations = /york|pioneer|subway|station|ttc/i.test(query) ? await loadStations() : [];
  return resolveStartQuery(query, buildings, stations);
}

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
  /** A `?from=` value that matched no place (the player starts at the default spawn). */
  fromMissing: string | null;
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
  fromMissing: null,
  highlightedId: null,
  async load() {
    if (get().status === 'loading' || get().status === 'ready') return;
    preloadChosenCharacter(usePlayerStore.getState().characterId);
    set({ status: 'loading', progress: 0, label: 'Loading campus data…', error: null });
    try {
      const data = await loadWorldData((progress, label) => set({ progress, label }));
      // Prop placement pulls in three.js helpers: import it lazily so it lands in the 3D chunks
      // (downloaded in parallel with the data) instead of the first-paint bundle.
      const [
        { awningColliders, dropBlocking, propColliders, treeCanopies, treeColliders },
        { getPropSet, propsDisabled },
        { placeTrees },
        { planEntrances },
      ] = await Promise.all([
        import('./props/propColliders'),
        import('./props/propSet'),
        import('./treePlacement'),
        import('./entrances/placement'),
      ]);
      const propsOn = !propsDisabled();
      // With props on, shelter props (and their back-wall colliders) replace the OSM shelter boxes.
      const solids: SolidBuilding[] = data.buildings.flatMap((b) =>
        (propsOn && isShelterBox(b) ? [] : buildingVolumes(b)).map((p) => ({
          id: b.id,
          outline: p.outline,
          holes: p.holes,
          top: b.base + p.height,
          bottom: p.minHeight > 0 ? b.base + p.minHeight : undefined,
        })),
      );
      const propSolids = propsOn ? propColliders(getPropSet(data)) : []; // lamps, shelters, benches, racks, bins, signs
      // Same deterministic placement as the tree meshes: trunks collide, canopies steer the camera.
      const trees = placeTrees({
        points: data.trees.points,
        woods: data.trees.woods,
        buildings: data.buildings,
        paths: data.paths,
        terrain: data.terrain,
      });
      // Props and trunks never block a walkway centreline, a navgraph node or a door.
      const keepClear = {
        paths: data.paths,
        points: [...data.navNodes, ...data.buildings.flatMap((b) => b.entrances)],
      };
      solids.push(
        ...dropBlocking([...propSolids, ...treeColliders(trees)], keepClear, PLAYER_RADIUS),
      );
      // Door awnings (same plan as the drawn doors) stop the camera, not the player.
      const doors = planEntrances(data.buildings, {
        heightAt: (x, z) => data.terrain.heightAt(x, z),
      });
      solids.push(...awningColliders(doors.doors));
      const world = new RealWorld(data.terrain, solids);
      world.setCanopies(treeCanopies(trees));
      // `?from=` (a code, name, nickname or station) starts the player at that place (default: Vari Hall).
      const fromQuery = parseDeepLink(window.location.search).from;
      const fromPlace = fromQuery ? await resolveFrom(fromQuery, data.buildings) : null;
      // An unknown `?from=` is reported (and removed from the URL) by the route deep-link handler.
      if (fromQuery && !fromPlace) set({ fromMissing: fromQuery });
      const spawn = fromPlace
        ? findSpawn(
            [startAsBuilding(fromPlace)],
            data.navNodes,
            world,
            FROM_CODE,
            undefined,
            data.paths,
          )
        : findSpawn(data.buildings, data.navNodes, world, 'VH', undefined, data.paths);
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
