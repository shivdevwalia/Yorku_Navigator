/**
 * Deep links for the plain 2D map (QA MAP-04): `?to=`, `?from=`, `?class=` and `?stepfree=` mean the
 * same as in 3D (`src/route/deeplink.ts`), so the 3D → 2D switch (which keeps the query string)
 * keeps the route. Also the reverse: the query string for what the 2D map shows. Pure.
 */
import { parseRoom } from '../core/room';
import { buildDeepLinkSearch, findBuildingByQuery, parseDeepLink } from '../route/deeplink';

export interface Linkable {
  id: string;
  name: string;
  code: string | null;
}

export interface ResolvedLink<B> {
  to: B | null;
  /** Room from `?class=` (e.g. "110"), or null. */
  room: string | null;
  from: B | null;
  /** `?from=` named a subway station slug (resolved by the caller once stations are loaded). */
  fromStation: string | null;
  stepFree: boolean;
  /** Parameters that matched nothing, for a friendly message. */
  unknown: string[];
}

/**
 * Resolves the query string against the buildings. `fuzzy` is the search fallback for `?to=` /
 * `?from=` values that are not an exact code, id or name.
 */
export function resolveDeepLink2d<B extends Linkable>(
  search: string,
  buildings: readonly B[],
  fuzzy: (q: string) => B | null,
): ResolvedLink<B> {
  const link = parseDeepLink(search);
  const find = (q: string) => findBuildingByQuery(buildings, q) ?? fuzzy(q);
  const out: ResolvedLink<B> = {
    to: null,
    room: null,
    from: null,
    fromStation: null,
    stepFree: link.stepFree,
    unknown: [],
  };
  if (link.to) {
    out.to = find(link.to);
    if (!out.to) out.unknown.push(link.to);
  } else if (link.class) {
    const p = parseRoom(link.class, (code) => findBuildingByQuery(buildings, code));
    out.to = p.building;
    out.room = p.building && p.room ? p.room : null;
    if (!out.to) out.unknown.push(link.class);
  }
  if (link.from) {
    if (/-station$/i.test(link.from)) out.fromStation = link.from.toLowerCase();
    else {
      out.from = find(link.from);
      if (!out.from) out.unknown.push(link.from);
    }
  }
  return out;
}

/**
 * The query string for the 2D map's current route (keeps unrelated parameters such as `mode`), so
 * switching to 3D or sharing the URL keeps the destination. `from` is written only for a building.
 */
export function deepLinkSearch2d(
  currentSearch: string,
  to: Linkable | null,
  room: string | null,
  from: Linkable | null | undefined,
  stepFree: boolean,
): string {
  const dest = to ? { code: to.code, id: to.id, ...(room ? { room } : {}) } : null;
  const fromRef = from === undefined ? undefined : from ? (from.code ?? from.id) : null;
  return buildDeepLinkSearch(currentSearch, dest, stepFree, fromRef);
}

/** True when the start and the destination are the same building (MAP-12). */
export function sameBuilding(from: { id: string } | null, to: { id: string } | null): boolean {
  return !!from && !!to && from.id === to.id;
}
