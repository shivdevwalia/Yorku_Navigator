import type { GameBuilding } from './types';

/** Named buildings that are not campus destinations (churches, companies, utility sheds…). */
const NOT_A_DESTINATION =
  /church|conservation|fire station|colosseum|tunnel|parking|garage|pumping|plant growth|assiniboine|passy|hoover|observatory|physical resources|central utilities/i;

export function isStation(b: GameBuilding): boolean {
  return b.buildingType === 'train_station' || /^(York University|Pioneer Village)$/i.test(b.name);
}

/**
 * Buildings that count toward completion: named, enterable, a real destination. Stations are
 * excluded (several OSM pieces share one name; they count for the Commuter achievement instead).
 */
export function isCounted(b: GameBuilding): boolean {
  return b.named && b.entrances.length > 0 && !isStation(b) && !NOT_A_DESTINATION.test(b.name);
}

export function countedBuildings(buildings: readonly GameBuilding[]): GameBuilding[] {
  return buildings.filter(isCounted);
}

export function byCode(buildings: readonly GameBuilding[], code: string): GameBuilding | null {
  return buildings.find((b) => b.named && b.code === code) ?? null;
}

export function byName(buildings: readonly GameBuilding[], re: RegExp): GameBuilding | null {
  return buildings.find((b) => b.named && re.test(b.name)) ?? null;
}

/** Matches a building by code (exact) or name (regex source, case-insensitive). */
export interface BuildingMatcher {
  codes?: string[];
  name?: string;
}

export function matches(b: GameBuilding, m: BuildingMatcher): boolean {
  if (!b.named) return false;
  if (m.codes?.includes(b.code ?? '\0')) return true;
  return m.name ? new RegExp(m.name, 'i').test(b.name) : false;
}

export function findAll(buildings: readonly GameBuilding[], m: BuildingMatcher): GameBuilding[] {
  return buildings.filter((b) => matches(b, m));
}
