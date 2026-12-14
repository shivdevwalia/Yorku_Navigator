/**
 * Routing context built once from the already-loaded world data: the navgraph, the building
 * search index and the landmark lookup. Pure (no stores), so it can be unit-tested.
 */
import type { Building } from '../core/data';
import { loadNavGraph } from '../core/navgraph';
import type { NavGraph } from '../core/navgraph';
import { makeLandmarkLookup, planRoute } from '../core/route';
import type { LandmarkLookup, RoutePlan, RouteResult } from '../core/route';
import { SearchIndex, buildingToSearchItem } from '../core/search';
import type { SearchResult } from '../core/search';
import type { WorldData, WorldBuilding } from '../world/worldData';

export interface NavContext {
  graph: NavGraph;
  search: SearchIndex<WorldBuilding>;
  buildings: WorldBuilding[];
  byId: Map<string, WorldBuilding>;
  landmark: LandmarkLookup;
}

/** The core `Building` shape for a world building (outline as [x, z] pairs). */
function toCoreBuilding(b: WorldBuilding): Building {
  return {
    id: b.id,
    name: b.name,
    code: b.code,
    aliases: b.aliases ?? [],
    outline: b.outline.map((p) => [p.x, p.z] as [number, number]),
    height: b.height,
    levels: null,
    buildingType: b.buildingType,
    entrances: b.entrances,
    centroid: b.centroid,
  };
}

/** Buildings worth searching for: the named ones. */
export function searchableBuildings(buildings: readonly WorldBuilding[]): WorldBuilding[] {
  return buildings.filter((b) => b.named);
}

export function buildNavContext(
  buildings: readonly WorldBuilding[],
  navRaw: unknown,
): NavContext | null {
  let graph: NavGraph;
  try {
    graph = loadNavGraph(navRaw).data;
  } catch {
    return null;
  }
  const searchable = searchableBuildings(buildings);
  const search = new SearchIndex<WorldBuilding>(
    searchable.map((b) => ({
      ...buildingToSearchItem(toCoreBuilding(b)),
      data: b,
    })),
  );
  return {
    graph,
    search,
    buildings: [...buildings],
    byId: new Map(buildings.map((b) => [b.id, b])),
    landmark: makeLandmarkLookup(buildings.map(toCoreBuilding)),
  };
}

export function buildNavContextFromWorld(data: WorldData): NavContext | null {
  return data.navRaw === undefined ? null : buildNavContext(data.buildings, data.navRaw);
}

export interface PlanOptions {
  stepFree: boolean;
}

export function planToBuilding(
  ctx: NavContext,
  from: { x: number; z: number },
  dest: WorldBuilding,
  options: PlanOptions,
): RouteResult {
  return planRoute(ctx.graph, from, dest, {
    avoidSteps: options.stepFree,
    landmark: ctx.landmark,
  });
}

export interface StoreRoute {
  polyline: [number, number][];
  length: number;
  duration: number;
  steps: {
    kind: string;
    text: string;
    distance: number;
    distanceFromStart: number;
    point: [number, number];
  }[];
}

export function toStoreRoute(plan: RoutePlan): StoreRoute {
  return {
    polyline: plan.polyline.map((p) => [p[0], p[1]] as [number, number]),
    length: plan.length,
    duration: plan.duration,
    steps: plan.steps.map((s) => ({
      kind: s.kind,
      text: s.text,
      distance: s.distance,
      distanceFromStart: s.distanceFromStart,
      point: [s.point[0], s.point[1]] as [number, number],
    })),
  };
}

export type { SearchResult };

/** Friendly wording for a planning failure. */
export function failureMessage(reason: string, destName: string): string {
  switch (reason) {
    case 'start-not-near-network':
      return 'Walk closer to a path, then try again. You are too far from the walkways to plan a route.';
    case 'destination-not-near-network':
      return `${destName} has no entrance near a walkway, so I can't plan a route there.`;
    default:
      return `I couldn't find a walking route to ${destName}.`;
  }
}
