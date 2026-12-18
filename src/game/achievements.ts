import { torontoTime } from '../core/schedule';
import { countedBuildings, findAll } from './catalog';
import type { BuildingMatcher } from './catalog';
import type { GameSave } from './save';
import type { GameBuilding } from './types';

export interface AchievementContext {
  save: GameSave;
  buildings: readonly GameBuilding[];
  now: Date;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  icon: string;
  test: (c: AchievementContext) => boolean;
}

const ESSENTIALS: BuildingMatcher[] = [
  { codes: ['VH'] },
  { codes: ['SCL'] },
  { codes: ['YL'] },
  { codes: ['STC'] },
  { codes: ['R'] },
];

/** True when the player has visited a building matching `m` (`optional`: true if the map has none). */
function visitedMatch(c: AchievementContext, m: BuildingMatcher, optional = false): boolean {
  const found = findAll(c.buildings, m);
  if (found.length === 0) return optional;
  const seen = new Set(c.save.visited);
  return found.some((b) => seen.has(b.id));
}

function countVisited(c: AchievementContext): number {
  const seen = new Set(c.save.visited);
  return countedBuildings(c.buildings).filter((b) => seen.has(b.id)).length;
}

/** 9 pm – 5 am on campus, i.e. Toronto time (like the sky and classes), not the browser's clock. */
export function isNight(d: Date): boolean {
  const h = Math.floor(torontoTime(d).minutes / 60);
  return h >= 21 || h < 5;
}

export const MARATHON_METRES = 5000;

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    id: 'first-day',
    title: 'First Day',
    description: 'Visit Vari Hall, Scott Library, York Lanes, the Student Centre and Ross.',
    icon: '🎒',
    test: (c) => ESSENTIALS.every((m) => visitedMatch(c, m)),
  },
  {
    id: 'explorer-10',
    title: 'Explorer',
    description: 'Visit 10 named buildings.',
    icon: '🧭',
    test: (c) => countVisited(c) >= 10,
  },
  {
    id: 'explorer-25',
    title: 'Trailblazer',
    description: 'Visit 25 named buildings.',
    icon: '🥾',
    test: (c) => countVisited(c) >= 25,
  },
  {
    id: 'explorer-all',
    title: 'Cartographer',
    description: 'Visit every named building on campus.',
    icon: '🗺️',
    test: (c) => {
      const total = countedBuildings(c.buildings).length;
      return total > 0 && countVisited(c) >= total;
    },
  },
  {
    id: 'night-owl',
    title: 'Night Owl',
    description: 'Walk around campus at night (9 pm – 5 am).',
    icon: '🦉',
    test: (c) => c.save.nightDistance >= 50,
  },
  {
    id: 'marathon',
    title: 'Marathon',
    description: 'Walk 5 km in total.',
    icon: '🏃',
    test: (c) => c.save.distance >= MARATHON_METRES,
  },
  {
    id: 'commuter',
    title: 'Commuter',
    description: 'Arrive at York University or Pioneer Village station.',
    icon: '🚇',
    test: (c) => c.save.flags.station === true,
  },
  {
    id: 'snow-day',
    title: 'Snow Day',
    description: 'Walk across campus in winter.',
    icon: '❄️',
    test: (c) => c.save.winterDistance >= 100,
  },
  {
    id: 'speedrunner',
    title: 'Speedrunner',
    description: 'Finish a route faster than its estimated time.',
    icon: '⚡',
    test: (c) => c.save.flags.speedrun === true,
  },
  {
    id: 'bookworm',
    title: 'Bookworm',
    description: 'Visit Scott Library, Steacie Library and the Frost / Bronfman libraries.',
    icon: '📚',
    test: (c) =>
      visitedMatch(c, { codes: ['SCL'] }) &&
      visitedMatch(c, { codes: ['STL'] }) &&
      visitedMatch(c, { name: 'frost|bronfman' }, true),
  },
  {
    id: 'collector',
    title: 'Collector',
    description: 'Collect 10 red tokens.',
    icon: '🔴',
    test: (c) => c.save.collected.length >= 10,
  },
];

/** Achievements that the current state unlocks and that weren't unlocked before. */
export function newlyUnlocked(
  c: AchievementContext,
  defs: readonly AchievementDef[] = ACHIEVEMENTS,
): AchievementDef[] {
  return defs.filter((d) => c.save.achievements[d.id] === undefined && d.test(c));
}
