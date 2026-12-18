import { decimateTerrain } from '../terrainMesh';
import type { WorldData } from '../worldData';
import { placeProps } from './placement';
import type { PropSet } from './placement';
import { EMPTY_PROPS } from './propsData';

/** The same coarser grid the terrain mesh uses, so props sit on the visible surface. */
const MESH_STEP = 2;

const cache = new WeakMap<WorldData, PropSet>();

/** Props of a loaded world, computed once (the renderer and the collision setup share the result). */
export function getPropSet(data: WorldData): PropSet {
  let set = cache.get(data);
  if (!set) {
    set = placeProps({
      props: data.props ?? EMPTY_PROPS,
      buildings: data.buildings,
      paths: data.paths,
      landuse: data.landuse,
      terrain: decimateTerrain(data.terrain, MESH_STEP),
      keepPoints: data.navNodes,
    });
    cache.set(data, set);
  }
  return set;
}

/** `?props=0` hides all props and their collision (for before/after measurements). */
export function propsDisabled(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('props') === '0';
  } catch {
    return false;
  }
}
