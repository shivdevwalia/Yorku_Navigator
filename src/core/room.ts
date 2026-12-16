/**
 * Parsing of York-style class locations: "CLH 110", "CLH110", "VH A", "DB 0016", "R S137".
 * Pure: the caller supplies `resolve`, which maps a building code/alias to a building (or null).
 */

export interface ParsedRoom<B> {
  /** The resolved building, or null ("unknown building"). */
  building: B | null;
  /** The text taken as the building code ("CLH", "R"). */
  buildingText: string;
  /** The room ("110", "A", "S137", "0016"); '' when none was given. */
  room: string;
  /** Floor hint, e.g. 1 for room 110; null when it does not make sense. */
  floor: number | null;
}

/** First digit of a 3-digit room number ("110" -> 1, "S137" -> 1, "305" -> 3); else null. */
export function floorHint(room: string): number | null {
  const m = /^[A-Za-z]?(\d{3})$/.exec(room.trim());
  if (!m) return null;
  const d = Number(m[1]![0]);
  return d >= 1 ? d : null;
}

/** "Floor ~1" or ''. */
export function floorLabel(room: string): string {
  const f = floorHint(room);
  return f === null ? '' : `Floor ~${f}`;
}

/** Candidate [code, room] splits, best (longest code) first. */
function candidates(text: string): [string, string][] {
  const t = text
    .trim()
    .replace(/[,.]+$/, '')
    .replace(/\s+/g, ' ');
  if (!t) return [];
  const out: [string, string][] = [];
  const tokens = t.split(' ');
  if (tokens.length >= 2) out.push([tokens.slice(0, 2).join(' '), tokens.slice(2).join(' ')]);
  const first = tokens[0]!;
  const rest = tokens.slice(1).join(' ');
  // A glued first token: "CLH110", "HNE030".
  const glued = /^([A-Za-z]{1,6}?)(\d.*)$/.exec(first);
  if (glued) out.push([glued[1]!, [glued[2]!, rest].filter(Boolean).join(' ')]);
  // "R S137" / "VH A": one-token code, the rest is the room.
  out.push([first, rest]);
  return out;
}

export function parseRoom<B>(text: string, resolve: (code: string) => B | null): ParsedRoom<B> {
  const cands = candidates(text);
  for (const [code, room] of cands) {
    const b = resolve(code);
    if (b) return { building: b, buildingText: code, room, floor: floorHint(room) };
  }
  // Unknown building: report the most plausible split (letters, then digits).
  const pick = cands.find(([c]) => /^[A-Za-z]+$/.test(c)) ?? cands[cands.length - 1] ?? ['', ''];
  return { building: null, buildingText: pick[0], room: pick[1], floor: floorHint(pick[1]) };
}

/** Human label: "CLH 110". */
export function formatLocation(p: { buildingText: string; room: string }): string {
  return [p.buildingText.toUpperCase(), p.room].filter(Boolean).join(' ');
}
