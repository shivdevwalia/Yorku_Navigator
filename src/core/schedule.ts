/**
 * Class schedule model: classes with weekdays + times, "next class" by Toronto local time, and a
 * forgiving parser for pasted lines such as `EECS 2030 LEC Mon/Wed 10:00-11:30 CLH 110`.
 */

export interface ClassEntry {
  id: string;
  /** "EECS 2030" */
  course: string;
  /** "CLH 110" (free text; see room.ts) */
  location: string;
  /** 0 = Sunday … 6 = Saturday */
  days: number[];
  /** Minutes after local midnight. */
  start: number;
  end: number;
  /** Optional term dates, inclusive, "YYYY-MM-DD". */
  termStart?: string;
  termEnd?: string;
}

export const TIME_ZONE = 'America/Toronto';
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
/** A class that started up to this many minutes ago still counts as "next". */
export const LATE_GRACE_MIN = 15;

export interface LocalTime {
  /** "YYYY-MM-DD" in Toronto. */
  date: string;
  day: number;
  minutes: number;
}

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  weekday: 'short',
});

export function torontoTime(now: Date): LocalTime {
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(now)) p[part.type] = part.value;
  const day = DAY_NAMES.findIndex((d) => d === (p.weekday ?? '').slice(0, 3));
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    day: Math.max(0, day),
    minutes: (Number(p.hour) % 24) * 60 + Number(p.minute),
  };
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function dayOfDate(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export interface NextClass {
  cls: ClassEntry;
  /** Days from today (0 = today). */
  inDays: number;
  /** Minutes from now until it starts (negative when it started up to 15 minutes ago). */
  startsInMin: number;
  /** "YYYY-MM-DD" of that occurrence. */
  date: string;
}

/** The next occurrence of each class (within a week, wrapping over the weekend), soonest first. */
export function upcoming(classes: readonly ClassEntry[], now: Date): NextClass[] {
  const t = torontoTime(now);
  const out: NextClass[] = [];
  for (const cls of classes) {
    // Usually found within 7 days (day 7 = same weekday next week); a future term start takes longer.
    for (let k = 0; k <= 400; k++) {
      const date = addDays(t.date, k);
      if (!cls.days.includes((t.day + k) % 7)) continue;
      if (cls.termStart && date < cls.termStart) continue;
      if (cls.termEnd && date > cls.termEnd) continue;
      const startsInMin = k * 1440 + cls.start - t.minutes;
      if (startsInMin < -LATE_GRACE_MIN) continue;
      out.push({ cls, inDays: k, startsInMin, date });
      break;
    }
  }
  return out.sort((a, b) => a.startsInMin - b.startsInMin);
}

export function nextClass(classes: readonly ClassEntry[], now: Date): NextClass | null {
  return upcoming(classes, now)[0] ?? null;
}

// ---------- formatting ----------

export function formatMinutes(m: number): string {
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function formatDays(days: readonly number[]): string {
  return [...days]
    .sort((a, b) => a - b)
    .map((d) => DAY_NAMES[d])
    .join('/');
}

export function formatWhen(n: NextClass): string {
  if (n.startsInMin < 0) return `started ${-n.startsInMin} min ago`;
  if (n.startsInMin < 60) return n.startsInMin <= 1 ? 'starting now' : `in ${n.startsInMin} min`;
  if (n.inDays === 0) return `today ${formatMinutes(n.cls.start)}`;
  if (n.inDays === 1) return `tomorrow ${formatMinutes(n.cls.start)}`;
  return `${DAY_NAMES[dayOfDate(n.date)]} ${formatMinutes(n.cls.start)}`;
}

// ---------- parsing a pasted line ----------

const DAY_WORDS: [RegExp, number][] = [
  [/^sun/i, 0],
  [/^mon/i, 1],
  [/^tue/i, 2],
  [/^wed/i, 3],
  [/^thu/i, 4],
  [/^fri/i, 5],
  [/^sat/i, 6],
];
const COMPACT: Record<string, number> = { M: 1, T: 2, W: 3, R: 4, F: 5, TU: 2, TH: 4 };
const TYPE_RE = /\b(LECT?|LAB|TUT|SEM|STUDIO|ONLN|BLEN|REMT|HYBRID)\b/gi;
const TIME_RE =
  /(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/i;

function toMinutes(h: number, min: number, ap: string | undefined, other?: string): number {
  const a = (ap ?? '').toLowerCase().replace(/\./g, '');
  if (a === 'pm' && h < 12) h += 12;
  else if (a === 'am' && h === 12) h = 0;
  else if (!a && !other && h >= 1 && h <= 7) h += 12; // "1-2:30" is the afternoon
  return h * 60 + min;
}

function parseDays(seg: string): number[] {
  const days = new Set<number>();
  for (const w of seg.match(/[A-Za-z]+/g) ?? []) {
    const hit = w.length >= 3 ? DAY_WORDS.find(([re]) => re.test(w)) : undefined;
    if (hit) {
      days.add(hit[1]);
      continue;
    }
    // Compact: "MW", "TTh", "MWF", "Tu/Th"
    const up = w.toUpperCase();
    if (/^(TH|TU|M|T|W|R|F)+$/.test(up)) {
      for (const m of up.matchAll(/TH|TU|M|T|W|R|F/g)) days.add(COMPACT[m[0]]!);
    }
  }
  return [...days].sort((a, b) => a - b);
}

export interface ParsedClass {
  course: string;
  location: string;
  days: number[];
  start: number;
  end: number;
}

/** Parses one line; null when no time range or no weekday can be found. */
export function parseClassLine(line: string): ParsedClass | null {
  const text = line.trim().replace(/\s+/g, ' ');
  const tm = TIME_RE.exec(text);
  if (!tm) return null;
  const start = toMinutes(Number(tm[1]), Number(tm[2] ?? 0), tm[3], tm[6]);
  let end = toMinutes(Number(tm[4]), Number(tm[5] ?? 0), tm[6], tm[3]);
  if (!tm[3] && !tm[6] && start > end) end += 12 * 60;
  if (!(end > start) || start >= 1440 || end > 1440) return null;
  const before = text.slice(0, tm.index).trim();
  const after = text.slice(tm.index + tm[0].length).trim();

  // The course name ends at the first type tag or weekday word; days sit between there and the time.
  const typeIdx = before.search(new RegExp(TYPE_RE.source, 'i'));
  const dayIdx = before.search(/\b(sun|mon|tue|wed|thu|fri|sat)/i);
  const cuts = [typeIdx, dayIdx].filter((i) => i >= 0);
  let course: string;
  let days: number[];
  if (cuts.length > 0) {
    const cut = Math.min(...cuts);
    course = before.slice(0, cut);
    days = parseDays(before.slice(cut).replace(TYPE_RE, ' '));
  } else {
    // Compact days with no day words: "EECS 2030 MW 10:00-11:30".
    const m = /\s([MTWRF][A-Za-z/,]*)$/.exec(before);
    days = m ? parseDays(m[1]!) : [];
    course = m ? before.slice(0, m.index) : before;
  }
  if (days.length === 0) return null;
  course = course.trim().replace(/\s+\d\.\d\d$/, '');
  const location = after
    .replace(TYPE_RE, '')
    .replace(/^[-–,@\s]+/, '')
    .trim();
  return { course, location, days, start, end };
}

/** Parses many lines; returns the classes and the lines that could not be read. */
export function parseSchedule(textBlock: string): { classes: ParsedClass[]; failed: string[] } {
  const classes: ParsedClass[] = [];
  const failed: string[] = [];
  for (const raw of textBlock.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const c = parseClassLine(raw);
    if (c) classes.push(c);
    else failed.push(raw.trim());
  }
  return { classes, failed };
}

// ---------- storage ----------

export const STORAGE_KEY = 'yorku-navigator-classes-v1';

export function sanitizeClasses(raw: unknown): ClassEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: ClassEntry[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.start !== 'number' || typeof o.end !== 'number')
      continue;
    const days = Array.isArray(o.days)
      ? o.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6)
      : [];
    if (days.length === 0) continue;
    const e: ClassEntry = {
      id: o.id,
      course: typeof o.course === 'string' ? o.course : '',
      location: typeof o.location === 'string' ? o.location : '',
      days,
      start: o.start,
      end: o.end,
    };
    if (typeof o.termStart === 'string' && o.termStart) e.termStart = o.termStart;
    if (typeof o.termEnd === 'string' && o.termEnd) e.termEnd = o.termEnd;
    out.push(e);
  }
  return out;
}

export function loadClasses(storage?: Pick<Storage, 'getItem'>): ClassEntry[] {
  try {
    const v = (storage ?? window.localStorage).getItem(STORAGE_KEY);
    return v ? sanitizeClasses(JSON.parse(v)) : [];
  } catch {
    return [];
  }
}

export function saveClasses(
  classes: readonly ClassEntry[],
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    (storage ?? window.localStorage).setItem(STORAGE_KEY, JSON.stringify(classes));
  } catch {
    // private mode / blocked storage: the schedule just lives for this visit.
  }
}
