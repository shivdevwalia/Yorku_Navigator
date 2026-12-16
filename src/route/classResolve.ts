/** Resolves a York building code ("CLH", "R S", "HNE", "Ross") to a world building. */
import { normalizeText } from '../core/search';
import type { NavContext } from './navContext';
import type { WorldBuilding } from '../world/worldData';

export function resolveBuildingCode(c: NavContext, text: string): WorldBuilding | null {
  const q = normalizeText(text);
  if (!q) return null;
  const compact = q.replace(/ /g, '');
  // Ross wings are listed as "R N" / "R S" by the registrar.
  const wing = /^r ?[ns]$/.test(q) ? 'r' : null;
  const byCode = (k: string) =>
    c.buildings.find((b) => b.code && normalizeText(b.code).replace(/ /g, '') === k) ?? null;
  const direct = byCode(wing ?? compact);
  if (direct) return direct;
  // Aliases / exact names only (no fuzzy guesses: "unknown building" must stay honest).
  if (compact.length < 2) return null;
  const hit = c.search.search(text, { limit: 1 })[0];
  return hit && (hit.match === 'code' || hit.match === 'exact') ? (hit.item.data ?? null) : null;
}
