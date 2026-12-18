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
/** Up to this many minutes after the start we say "started N min ago"; later, "in progress". */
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
  /** Minutes from now until it starts (negative while it is in progress). */
  startsInMin: number;
  /** "YYYY-MM-DD" of that occurrence. */
  date: string;
}

/**
 * The next (or current, while in progress) occurrence of each class, soonest first; usually within
 * a week, wrapping over the weekend.
 */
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
      // A class in progress is still the current one until it ends.
      if (k * 1440 + cls.end - t.minutes <= 0) continue;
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

/** Sort order for a class list: first weekday, then start time, then name (GAME-16). */
export function compareByDayAndTime(
  a: Pick<ClassEntry, 'days' | 'start' | 'course'>,
  b: Pick<ClassEntry, 'days' | 'start' | 'course'>,
): number {
  // Monday first: Sunday classes go at the end of the week.
  const first = (days: readonly number[]) => Math.min(...days.map((d) => (d + 6) % 7));
  return first(a.days) - first(b.days) || a.start - b.start || a.course.localeCompare(b.course);
}

/** "10:30" (as from `<input type="time">`) -> minutes, or null. */
export function fromTime(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/** The class form's fields, as typed ("10:30", "2027-01-05"). */
export interface ClassDraft {
  course: string;
  location: string;
  days: number[];
  start: string;
  end: string;
  termStart: string;
  termEnd: string;
}

/** Why the class form can't be saved yet, in words; null when it can (GAME-12). */
export function draftProblem(d: ClassDraft): string | null {
  const start = fromTime(d.start);
  const end = fromTime(d.end);
  if (d.course.trim() === '') return 'Add a course name.';
  if (d.days.length === 0) return 'Pick at least one day.';
  if (start === null || end === null) return 'Set a start and end time.';
  if (end <= start) return 'The end time must be after the start time.';
  if (d.termStart && d.termEnd && d.termEnd < d.termStart) {
    return 'The term must end after it starts.';
  }
  return null;
}

export function formatDays(days: readonly number[]): string {
  return [...days]
    .sort((a, b) => a - b)
    .map((d) => DAY_NAMES[d])
    .join('/');
}

export function formatWhen(n: NextClass): string {
  if (n.startsInMin < 0) {
    return -n.startsInMin <= LATE_GRACE_MIN
      ? `started ${-n.startsInMin} min ago`
      : `in progress until ${formatMinutes(n.cls.end)}`;
  }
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
/** Activity types York prints next to a course ("LECT", "TUTR", "LAB", "SEMR"…), never part of the name. */
const TYPE_WORDS =
  'LECT?|LECTURE|LAB|TUTR?|TUTORIAL|SEMR?|SEMINAR|STDO|STUDIO|PRAC|PRA|ONLN|ONL|BLEN|BLND|REMT|HYBRID|HYFX|IND|CLIN|FDEX|WKSP';
const TYPE_RE = new RegExp(`^(${TYPE_WORDS})$`, 'i');
const AMPM = '(am|pm|a\\.m\\.|p\\.m\\.)';
const TIME_RE = new RegExp(
  `(\\d{1,2})(?::(\\d{2}))?\\s*${AMPM}?\\s*(?:-|–|—|to)\\s*(\\d{1,2})(?::(\\d{2}))?\\s*${AMPM}?`,
  'i',
);
const DAY_NAME = '(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*\\.?';
const DAY_RANGE_RE = new RegExp(`\\b(${DAY_NAME})\\s*(?:-|–|—|to)\\s*(${DAY_NAME})`, 'gi');
/** A token made only of day words: "Mon", "Mon/Wed", "Tuesday,", "Mon,Wed,Fri". */
const DAY_TOKEN_RE = new RegExp(`^(${DAY_NAME}[/,&+]*)+$`, 'i');
/** Compact days: "MW", "TTh", "MWF", "Tu/Th". */
const COMPACT_RE = /^(TH|TU|M|T|W|R|F)([/,]?(TH|TU|M|T|W|R|F))*$/i;
/** A course code: "EECS 2030", "AP/ECON 1000", "MATH1025". */
const COURSE_RE = /^([A-Z]{2,4}\/)?[A-Z]{2,5}\s?\d{4}\b/i;
/** A York room: "CLH 110", "VH A", "R S137", "DB 0016", "HNE030". */
const ROOM_LIKE_RE = /^[A-Z]{1,5}(\s[NS])?\s?([A-Z]?-?\d{1,4}[A-Z]?|[A-Z])$/;

function hourValue(h: number, ap: string | undefined): number {
  const a = (ap ?? '').toLowerCase().replace(/\./g, '');
  if (a === 'pm' && h < 12) return h + 12;
  if (a === 'am' && h === 12) return 0;
  return h;
}

/** Why a line could not be read. */
export type ParseFailure = 'no-time' | 'no-days' | 'end-before-start' | 'bad-time';

/** The reason, in words for the import box. */
export const FAILURE_TEXT: Record<ParseFailure, string> = {
  'no-time': 'no time range like 10:00-11:30',
  'no-days': 'no weekday like Mon/Wed',
  'end-before-start': 'it ends before it starts',
  'bad-time': 'the time is not a real time of day',
};

/**
 * Start and end minutes of a "1:00-2:30pm"-style range, or why not.
 *  - am/pm on one side only applies to both ("1:00-2:30pm" = 13:00-14:30), unless that makes the
 *    start later than the end ("11-12:30pm" = 11:00-12:30).
 *  - No am/pm at all, 12-hour style: 1-7 o'clock is the afternoon ("1-2:30" = 13:00-14:30).
 *  - 24-hour times (an hour above 12, or zero-padded like "08:30") are taken as written.
 * `raw1`/`raw2` are the hours as typed (to see the zero padding).
 */
export function parseTimeRange(
  h1: number,
  m1: number,
  ap1: string | undefined,
  h2: number,
  m2: number,
  ap2: string | undefined,
  raw1 = String(h1),
  raw2 = String(h2),
): { start: number; end: number } | ParseFailure {
  if (m1 >= 60 || m2 >= 60 || h1 > 24 || h2 > 24) return 'bad-time';
  if ((ap1 && (h1 > 12 || h1 === 0)) || (ap2 && (h2 > 12 || h2 === 0))) return 'bad-time';
  let start: number;
  let end: number;
  if (ap1 && ap2) {
    start = hourValue(h1, ap1) * 60 + m1;
    end = hourValue(h2, ap2) * 60 + m2;
  } else if (ap2) {
    // "1:00-2:30pm": the start shares the end's am/pm unless it would start after the end.
    end = hourValue(h2, ap2) * 60 + m2;
    start = hourValue(h1, ap2) * 60 + m1;
    if (start > end) start = hourValue(h1, /p/i.test(ap2) ? 'am' : 'pm') * 60 + m1;
  } else if (ap1) {
    // "11am-1": the end shares the start's am/pm unless it would end before the start.
    start = hourValue(h1, ap1) * 60 + m1;
    end = hourValue(h2, ap1) * 60 + m2;
    if (end <= start && /a/i.test(ap1)) end = hourValue(h2, 'pm') * 60 + m2;
  } else {
    const twentyFour = h1 > 12 || h2 > 12 || /^0/.test(raw1) || /^0/.test(raw2);
    let a = h1;
    let b = h2;
    if (!twentyFour) {
      if (a >= 1 && a <= 7) a += 12; // "1-2:30" is the afternoon
      if (b >= 1 && b <= 7) b += 12;
      if (b * 60 + m2 <= a * 60 + m1 && b < 12) b += 12; // "8-9" morning, "11-1" = 11:00-13:00
    }
    start = a * 60 + m1;
    end = b * 60 + m2;
  }
  if (start >= 1440 || end > 1440) return 'bad-time';
  if (!(end > start)) return 'end-before-start';
  return { start, end };
}

/** "Mon-Fri" -> "Mon/Tue/Wed/Thu/Fri". */
function expandDayRanges(text: string): string {
  return text.replace(DAY_RANGE_RE, (whole, a: string, b: string) => {
    const from = DAY_WORDS.find(([re]) => re.test(a))?.[1];
    const to = DAY_WORDS.find(([re]) => re.test(b))?.[1];
    if (from === undefined || to === undefined) return whole;
    const out: string[] = [];
    for (let d = from; out.length < 7; d = (d + 1) % 7) {
      out.push(DAY_NAMES[d]!);
      if (d === to) break;
    }
    return out.join('/');
  });
}

function daysOfToken(tok: string, compact: boolean): number[] {
  const days = new Set<number>();
  if (DAY_TOKEN_RE.test(tok)) {
    for (const w of tok.match(/[A-Za-z]+/g) ?? []) {
      const hit = DAY_WORDS.find(([re]) => re.test(w));
      if (hit) days.add(hit[1]);
    }
  } else if (compact && COMPACT_RE.test(tok)) {
    for (const m of tok.toUpperCase().matchAll(/TH|TU|M|T|W|R|F/g)) days.add(COMPACT[m[0]]!);
  }
  return [...days];
}

export interface ParsedClass {
  course: string;
  location: string;
  days: number[];
  start: number;
  end: number;
}

export type ParseOutcome = { ok: true; cls: ParsedClass } | { ok: false; reason: ParseFailure };

interface Tok {
  t: string;
  /** 0 = before the time range, 1 = after it. */
  side: 0 | 1;
  skip: boolean;
}

/**
 * Parses one pasted line. The parts may come in any usual order: course, type ("LEC", "TUTR"),
 * days ("Mon/Wed", "MWF", "Mon-Fri"), time range, room. E.g.
 * `EECS 2030 LEC Mon/Wed 10:00-11:30 CLH 110`, `10:00-11:30 Mon/Wed CLH 110`,
 * `CLH 110 Mon/Wed 10:00-11:30`.
 */
export function parseClassLineDetailed(line: string): ParseOutcome {
  const text = expandDayRanges(line.trim().replace(/\s+/g, ' '));
  const tm = TIME_RE.exec(text);
  if (!tm) return { ok: false, reason: 'no-time' };
  const words = (s: string) => s.split(' ').filter((t) => t !== '');
  const before = words(text.slice(0, tm.index));
  const after = words(text.slice(tm.index + tm[0].length));
  const toks: Tok[] = [
    ...before.map((t): Tok => ({ t, side: 0, skip: false })),
    ...after.map((t): Tok => ({ t, side: 1, skip: false })),
  ];

  // Days, activity types and credits ("3.00") are taken out; what is left is course and room.
  const days = new Set<number>();
  for (const tok of toks) {
    const bare = tok.t.replace(/^[@,(]+|[,;)]+$/g, '');
    const d = daysOfToken(bare, false);
    if (d.length) {
      d.forEach((x) => days.add(x));
      tok.skip = true;
    } else if (TYPE_RE.test(bare) || /^\d\.\d\d$/.test(bare) || /^[-–@,]$/.test(bare)) {
      tok.skip = true;
    }
  }
  if (days.size === 0) {
    // Compact days only right next to the time ("EECS 2030 MW 10:00-11:30"), so "R S137" stays a room.
    const near = [toks[before.length - 1], toks[before.length]].filter(
      (t): t is Tok => !!t && !t.skip,
    );
    for (const tok of near) {
      const d = daysOfToken(tok.t.replace(/[,;]+$/, ''), true);
      if (d.length) {
        d.forEach((x) => days.add(x));
        tok.skip = true;
        break;
      }
    }
  }
  const time = parseTimeRange(
    Number(tm[1]),
    Number(tm[2] ?? 0),
    tm[3],
    Number(tm[4]),
    Number(tm[5] ?? 0),
    tm[6],
    tm[1],
    tm[4],
  );
  if (typeof time === 'string') return { ok: false, reason: time };
  if (days.size === 0) return { ok: false, reason: 'no-days' };

  // Segments: runs of kept tokens, never spanning the time range.
  const segs: string[] = [];
  let cur: string[] = [];
  let side: 0 | 1 = 0;
  for (const tok of toks) {
    if (tok.skip || tok.side !== side) {
      if (cur.length) segs.push(cur.join(' '));
      cur = [];
      side = tok.side;
      if (tok.skip) continue;
    }
    cur.push(tok.t);
  }
  if (cur.length) segs.push(cur.join(' '));
  const clean = segs
    .map((x) => x.replace(/^[-–,@\s]+|[-–,@\s]+$/g, '').trim())
    .filter((x) => x !== '');

  let courseIdx = clean.findIndex((x) => COURSE_RE.test(x));
  if (courseIdx < 0 && clean.length >= 2) courseIdx = 0;
  if (courseIdx < 0 && clean.length === 1 && !ROOM_LIKE_RE.test(clean[0]!)) courseIdx = 0;
  const course = courseIdx >= 0 ? clean[courseIdx]! : '';
  const rest = clean.filter((_, i) => i !== courseIdx);
  const location = rest.find((x) => ROOM_LIKE_RE.test(x)) ?? rest[rest.length - 1] ?? '';
  return {
    ok: true,
    cls: {
      course,
      location,
      days: [...days].sort((a, b) => a - b),
      start: time.start,
      end: time.end,
    },
  };
}

/** Parses one line; null when it cannot be read (`parseClassLineDetailed` says why). */
export function parseClassLine(line: string): ParsedClass | null {
  const r = parseClassLineDetailed(line);
  return r.ok ? r.cls : null;
}

export interface FailedLine {
  line: string;
  reason: ParseFailure;
}

/** Parses many lines; returns the classes and the lines that could not be read, with why. */
export function parseSchedule(textBlock: string): {
  classes: ParsedClass[];
  failed: string[];
  errors: FailedLine[];
} {
  const classes: ParsedClass[] = [];
  const errors: FailedLine[] = [];
  for (const raw of textBlock.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const r = parseClassLineDetailed(raw);
    if (r.ok) classes.push(r.cls);
    else errors.push({ line: raw.trim(), reason: r.reason });
  }
  return { classes, failed: errors.map((e) => e.line), errors };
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
