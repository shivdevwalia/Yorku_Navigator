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

/**
 * The number part of a room: "110" -> "110", "S137" -> "137", "110A" -> "110", "N-203" -> "203";
 * null when the room has no number (e.g. "A").
 */
function roomDigits(room: string): string | null {
  const m = /^[A-Za-z]{0,2}[-\s]?(\d{1,4})[A-Za-z]?$/.exec(room.trim());
  return m ? m[1]! : null;
}

/**
 * Floor guess from a York room number: the first digit of 3- and 4-digit rooms ("110" -> 1,
 * "S137" -> 1, "1002" -> 1, "4001" -> 4, "110A" -> 1). A leading 0 means the lower level
 * ("030", "0016" -> 0); 1- and 2-digit rooms are on the ground floor (1). Null without a number.
 */
export function floorHint(room: string): number | null {
  const d = roomDigits(room);
  if (d === null) return null;
  if (d.length <= 2) return 1;
  return Number(d[0]);
}

/** Highest floor we believe a campus room number can be on (no Keele building is taller). */
export const MAX_PLAUSIBLE_FLOOR = 8;

/**
 * False for room numbers that look wrong ("9999", "12345"): we can't check real rooms, so this
 * only catches the clearly implausible ones; the card says so gently instead of refusing.
 */
export function roomLooksPlausible(room: string): boolean {
  const t = room.trim();
  if (!t) return true;
  if (/\d{5,}/.test(t)) return false;
  const f = floorHint(t);
  return f === null || f <= MAX_PLAUSIBLE_FLOOR;
}

/** "Floor ~1", "Lower level", "Floor ~9? (check the room number)" or ''. */
export function floorLabel(room: string): string {
  if (!roomLooksPlausible(room)) {
    const f = floorHint(room);
    return f === null ? 'Check the room number' : `Floor ~${f}? Check the room number`;
  }
  const f = floorHint(room);
  if (f === null) return '';
  return f === 0 ? 'Lower level' : `Floor ~${f}`;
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

/** Looks like a room after a building code: "110", "S137", "0016", "110A", "A". */
const ROOM_RE = /^([A-Za-z]{0,2}-?\d{1,4}[A-Za-z]?|[A-Za-z])$/;

/**
 * A search-bar query that names a room ("CLH 110", "CLH110", "R S137", "VH A", "DB 0016"), or null.
 * `resolve` maps a code/alias to a building; `codeOf` gives a building's own code, so a bare letter
 * room ("VH A") is only taken after a real code (typing "Vari H" must not become room H).
 */
export function parseRoomQuery<B>(
  text: string,
  resolve: (code: string) => B | null,
  codeOf: (b: B) => string | null,
): ParsedRoom<B> | null {
  if (!/\d|^\S+\s+[A-Za-z]$/.test(text.trim())) return null;
  const p = parseRoom(text, resolve);
  if (!p.building || !p.room) return null;
  const room = p.room.replace(/\s+/g, '');
  if (!ROOM_RE.test(room)) return null;
  if (!/\d/.test(room)) {
    const code = (codeOf(p.building) ?? '').replace(/\s+/g, '').toUpperCase();
    if (code !== p.buildingText.replace(/\s+/g, '').toUpperCase()) return null;
  }
  return { ...p, room: room.toUpperCase(), floor: floorHint(room) };
}
