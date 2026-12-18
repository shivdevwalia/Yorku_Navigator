/**
 * Deep links: `?to=VH` (a building code, id or name) opens with that destination routed;
 * `?class=CLH%20110` routes to a class room (building + room);
 * `?from=<code>` starts the player at that building's entrance; `?stepfree=1` avoids steps.
 */

export interface DeepLink {
  to: string | null;
  from: string | null;
  /** `?class=CLH 110`: a room in a building. */
  class: string | null;
  stepFree: boolean;
}

export function parseDeepLink(search: string): DeepLink {
  const p = new URLSearchParams(search);
  const clean = (v: string | null): string | null => {
    const t = v?.trim();
    return t ? t : null;
  };
  const sf = p.get('stepfree');
  return {
    to: clean(p.get('to')),
    from: clean(p.get('from')),
    class: clean(p.get('class')),
    stepFree: sf !== null && sf !== '0' && sf.toLowerCase() !== 'false',
  };
}

/**
 * The query string for a destination (or none), keeping every unrelated parameter such as
 * `debug`. Returns the full search string with a leading `?`, or `''`.
 */
export function buildDeepLinkSearch(
  currentSearch: string,
  destination: { code: string | null; id: string; room?: string } | null,
  stepFree: boolean,
  /** `?from=` value: a string sets it, `null` removes it, `undefined` leaves it alone. */
  from?: string | null,
): string {
  const p = new URLSearchParams(currentSearch);
  p.delete('to');
  p.delete('class');
  p.delete('stepfree');
  if (from === null) p.delete('from');
  else if (from !== undefined) p.set('from', from);
  if (destination) {
    if (destination.room && destination.code)
      p.set('class', `${destination.code} ${destination.room}`);
    else p.set('to', destination.code ?? destination.id);
    if (stepFree) p.set('stepfree', '1');
  }
  const s = p.toString().replace(/%2C/gi, ',').replace(/%3A/gi, ':').replace(/\+/g, '%20');
  return s ? `?${s}` : '';
}

/** The deep-link parameters this module reads. */
const LINK_PARAMS = ['to', 'from', 'class'] as const;
export type LinkParam = (typeof LINK_PARAMS)[number];

/** Link parameters that are present but blank (`?to=`, `?class=%20`). */
export function blankLinkParams(search: string): LinkParam[] {
  const p = new URLSearchParams(search);
  return LINK_PARAMS.filter((k) => p.has(k) && !p.get(k)!.trim());
}

/**
 * The search string without the given parameters (and without `stepfree` when no destination is
 * left), keeping everything else such as `debug`. Returns `''` or a string starting with `?`.
 */
export function removeLinkParams(search: string, names: readonly LinkParam[]): string {
  const p = new URLSearchParams(search);
  for (const n of names) p.delete(n);
  if (!p.get('to')?.trim() && !p.get('class')?.trim()) p.delete('stepfree');
  const s = p.toString().replace(/%2C/gi, ',').replace(/%3A/gi, ':').replace(/\+/g, '%20');
  return s ? `?${s}` : '';
}

/** `Couldn't find "zzzz".` / `Couldn't find "zzzz" or "ZZZ".`; long values are shortened. */
export function notFoundMessage(values: readonly string[]): string {
  const q = values.map((v) => `“${v.length > 40 ? `${v.slice(0, 39)}…` : v}”`);
  return `Couldn't find ${q.join(' or ')}.`;
}

interface Named {
  id: string;
  name: string;
  code: string | null;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Exact match by code, id or name (case-insensitive); null if none. */
export function findBuildingByQuery<T extends Named>(
  buildings: readonly T[],
  query: string,
): T | null {
  const q = norm(query);
  if (!q) return null;
  return (
    buildings.find((b) => b.code !== null && norm(b.code) === q) ??
    buildings.find((b) => norm(b.id) === q) ??
    buildings.find((b) => norm(b.name) === q) ??
    null
  );
}
