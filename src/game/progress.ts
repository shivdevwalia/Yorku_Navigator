import { countedBuildings } from './catalog';
import { QUESTS } from './quests';
import type { GameSave } from './save';
import type { GameBuilding } from './types';

export interface Completion {
  percent: number;
  buildings: { visited: number; total: number };
  collectibles: { collected: number; total: number };
  quests: { done: number; total: number };
}

export const WEIGHTS = { buildings: 0.6, collectibles: 0.25, quests: 0.15 };

const ratio = (a: number, b: number) => (b > 0 ? Math.min(1, a / b) : 0);

export function completion(
  save: GameSave,
  buildings: readonly GameBuilding[],
  collectibleTotal: number,
  questTotal: number = QUESTS.length,
): Completion {
  const counted = new Set(countedBuildings(buildings).map((b) => b.id));
  const visited = save.visited.filter((id) => counted.has(id)).length;
  const collected = Math.min(save.collected.length, collectibleTotal);
  const done = Math.min(save.questsDone.length, questTotal);
  const parts = [
    [ratio(visited, counted.size), WEIGHTS.buildings, counted.size],
    [ratio(collected, collectibleTotal), WEIGHTS.collectibles, collectibleTotal],
    [ratio(done, questTotal), WEIGHTS.quests, questTotal],
  ] as const;
  // A category with nothing to do (e.g. no data yet) doesn't drag the total down.
  const weight = parts.reduce((s, [, w, n]) => s + (n > 0 ? w : 0), 0);
  const sum = parts.reduce((s, [r, w, n]) => s + (n > 0 ? r * w : 0), 0);
  return {
    percent: weight > 0 ? Math.round((sum / weight) * 100) : 0,
    buildings: { visited, total: counted.size },
    collectibles: { collected, total: collectibleTotal },
    quests: { done, total: questTotal },
  };
}
