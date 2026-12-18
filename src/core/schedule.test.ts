import { describe, expect, it } from 'vitest';
import {
  FAILURE_TEXT,
  compareByDayAndTime,
  draftProblem,
  fromTime,
  formatWhen,
  loadClasses,
  nextClass,
  parseClassLine,
  parseClassLineDetailed,
  parseSchedule,
  sanitizeClasses,
  saveClasses,
  torontoTime,
  upcoming,
} from './schedule';
import type { ClassEntry } from './schedule';

// Toronto is UTC-5 in winter (EST) and UTC-4 in summer (EDT).
// 2026-12-14 is a Monday.
const at = (iso: string) => new Date(iso);
const mk = (o: Partial<ClassEntry>): ClassEntry => ({
  id: 'a',
  course: 'EECS 2030',
  location: 'CLH 110',
  days: [1, 3],
  start: 600,
  end: 690,
  ...o,
});

describe('torontoTime', () => {
  it('uses Toronto local time', () => {
    expect(torontoTime(at('2026-12-14T15:30:00Z'))).toEqual({
      date: '2026-12-14',
      day: 1,
      minutes: 10 * 60 + 30,
    });
    // 03:00Z on Tuesday is still Monday evening in Toronto.
    expect(torontoTime(at('2026-12-15T03:00:00Z'))).toMatchObject({ date: '2026-12-14', day: 1 });
    // Summer time.
    expect(torontoTime(at('2026-07-01T14:00:00Z')).minutes).toBe(10 * 60);
  });
});

describe('nextClass', () => {
  const classes = [
    mk({}),
    mk({ id: 'b', course: 'MATH 1025', days: [2, 4], start: 780, end: 870 }),
  ];

  it('picks the next upcoming class today', () => {
    // Mon 09:00 local
    const n = nextClass(classes, at('2026-12-14T14:00:00Z'))!;
    expect(n.cls.id).toBe('a');
    expect(n.startsInMin).toBe(60);
    expect(n.inDays).toBe(0);
  });

  it('moves to the next day when today is over', () => {
    // Mon 11:30 local -> Tue 13:00
    const n = nextClass(classes, at('2026-12-14T16:30:00Z'))!;
    expect(n.cls.id).toBe('b');
    expect(n.inDays).toBe(1);
    expect(formatWhen(n)).toBe('tomorrow 13:00');
  });

  it('keeps a class in progress until it ends (GAME-16)', () => {
    // Mon 10:10 local
    const n = nextClass(classes, at('2026-12-14T15:10:00Z'))!;
    expect(n.cls.id).toBe('a');
    expect(n.startsInMin).toBe(-10);
    expect(formatWhen(n)).toBe('started 10 min ago');
    // 10:16: still in progress (ends 11:30)
    const later = nextClass(classes, at('2026-12-14T15:16:00Z'))!;
    expect(later.cls.id).toBe('a');
    expect(formatWhen(later)).toBe('in progress until 11:30');
    // 11:30: over
    expect(nextClass(classes, at('2026-12-14T16:30:00Z'))!.cls.id).toBe('b');
  });

  it('wraps over the weekend', () => {
    // Fri 2026-12-18 15:00 local
    const n = nextClass([mk({})], at('2026-12-18T20:00:00Z'))!;
    expect(n.inDays).toBe(3);
    expect(formatWhen(n)).toBe('Mon 10:00');
  });

  it('wraps to the same weekday next week', () => {
    // Mon 12:00 local, only class is Monday 10:00
    const n = nextClass([mk({ days: [1] })], at('2026-12-14T17:00:00Z'))!;
    expect(n.inDays).toBe(7);
  });

  it('respects term dates', () => {
    const c = mk({ days: [1], termStart: '2027-01-04', termEnd: '2027-04-05' });
    const n = nextClass([c], at('2026-12-14T14:00:00Z'))!;
    expect(n.date).toBe('2027-01-04');
    expect(nextClass([mk({ termEnd: '2026-12-01' })], at('2026-12-14T14:00:00Z'))).toBeNull();
  });

  it('is null with no classes and sorted for several', () => {
    expect(nextClass([], new Date())).toBeNull();
    const u = upcoming(classes, at('2026-12-14T14:00:00Z'));
    expect(u.map((x) => x.cls.id)).toEqual(['a', 'b']);
  });
});

describe('parseClassLine', () => {
  it('parses the canonical line', () => {
    expect(parseClassLine('EECS 2030 LEC Mon/Wed 10:00-11:30 CLH 110')).toEqual({
      course: 'EECS 2030',
      location: 'CLH 110',
      days: [1, 3],
      start: 600,
      end: 690,
    });
  });
  it('handles full day names, am/pm and commas', () => {
    expect(parseClassLine('MATH 1025 3.00 Tuesday, Thursday 1:00pm - 2:30pm @ LAS C')).toEqual({
      course: 'MATH 1025',
      location: 'LAS C',
      days: [2, 4],
      start: 780,
      end: 870,
    });
  });
  it('handles compact days and afternoon guess', () => {
    const c = parseClassLine('ENG 1000 MWF 1-2:30 VH A')!;
    expect(c.days).toEqual([1, 3, 5]);
    expect(c.start).toBe(13 * 60);
    expect(c.end).toBe(14 * 60 + 30);
    expect(c.location).toBe('VH A');
    expect(parseClassLine('PHYS 1010 TTh 8:30-10:00 CB 115')!.days).toEqual([2, 4]);
  });
  it('rejects junk', () => {
    expect(parseClassLine('hello world')).toBeNull();
    expect(parseClassLine('EECS 2030 10:00-11:30 CLH 110')).toBeNull();
  });
  it('parses blocks and reports failures', () => {
    const r = parseSchedule(
      'EECS 2030 LEC Mon/Wed 10:00-11:30 CLH 110\n\nnonsense\nMATH 1025 Fri 9:00-10:00 ACW 109',
    );
    expect(r.classes).toHaveLength(2);
    expect(r.failed).toEqual(['nonsense']);
  });
});

describe('storage', () => {
  it('round-trips and survives bad data', () => {
    const mem = new Map<string, string>();
    const s = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    saveClasses([mk({})], s);
    expect(loadClasses(s)).toEqual([mk({})]);
    mem.set([...mem.keys()][0]!, '{not json');
    expect(loadClasses(s)).toEqual([]);
    expect(sanitizeClasses([{ id: 1 }, null, { id: 'x', start: 1, end: 2, days: [9] }])).toEqual(
      [],
    );
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadClasses(broken)).toEqual([]);
    expect(() => saveClasses([mk({})], broken)).not.toThrow();
  });
});

describe('am/pm on one side only (GAME-01)', () => {
  it.each([
    ['MATH 1025 Tue/Thu 1:00-2:30pm LAS C', 13 * 60, 14 * 60 + 30],
    ['MATH 1026 Tue/Thu 1-2pm LAS C', 13 * 60, 14 * 60],
    ['PHYS 1410 Mon 7-8:30pm CLH 110', 19 * 60, 20 * 60 + 30],
    ['ADMS 1010 Wed 9-10pm SLH 101', 21 * 60, 22 * 60],
    ['EECS 1001 Fri 11-12:30pm LAS B', 11 * 60, 12 * 60 + 30],
    ['EECS 1002 Fri 9-10am LAS B', 9 * 60, 10 * 60],
    ['EECS 1003 Fri 11am-1 LAS B', 11 * 60, 13 * 60],
    ['EECS 1004 Fri 08:30-10:00 LAS B', 8 * 60 + 30, 10 * 60],
    ['EECS 1005 Fri 11-1 LAS B', 11 * 60, 13 * 60],
    ['EECS 1006 Fri 8-9 LAS B', 8 * 60, 9 * 60],
  ])('%s', (line, start, end) => {
    const c = parseClassLine(line)!;
    expect(c).not.toBeNull();
    expect([c.start, c.end]).toEqual([start, end]);
  });
});

describe('impossible ranges (GAME-02)', () => {
  it('rejects an end before the start and says why', () => {
    expect(parseClassLine('EECS 2030 Mon 13:00-12:00 CLH 110')).toBeNull();
    expect(parseClassLineDetailed('EECS 2030 Mon 13:00-12:00 CLH 110')).toEqual({
      ok: false,
      reason: 'end-before-start',
    });
    expect(parseClassLine('EECS 2030 Mon 3pm-2pm CLH 110')).toBeNull();
    expect(parseClassLineDetailed('EECS 2030 Mon 13:75-14:00 CLH 110')).toMatchObject({
      reason: 'bad-time',
    });
  });
  it('explains every failure', () => {
    const r = parseSchedule('nonsense\nEECS 2030 10:00-11:30 CLH 110\nEECS 2030 Mon 13:00-12:00');
    expect(r.errors.map((e) => e.reason)).toEqual(['no-time', 'no-days', 'end-before-start']);
    for (const e of r.errors) expect(FAILURE_TEXT[e.reason]).toBeTruthy();
  });
});

describe('paste formats (GAME-03)', () => {
  it('drops type codes from the course name', () => {
    for (const t of ['TUTR', 'LAB', 'SEM', 'SEMR', 'LECT', 'TUT']) {
      expect(parseClassLine(`EECS 2030 ${t} Mon/Wed 10:00-11:30 CLH 110`)!.course).toBe(
        'EECS 2030',
      );
    }
    expect(parseClassLine('EECS 2030 A TUTR 01 Fri 14:30-15:30 LAS 1002')!.course).toBe(
      'EECS 2030 A',
    );
  });
  it('reads the time before the days', () => {
    expect(parseClassLine('EECS 2030 10:00-11:30 Mon/Wed CLH 110')).toEqual({
      course: 'EECS 2030',
      location: 'CLH 110',
      days: [1, 3],
      start: 600,
      end: 690,
    });
    expect(parseClassLine('10:00-11:30 Mon/Wed CLH 110')).toMatchObject({
      course: '',
      location: 'CLH 110',
      days: [1, 3],
    });
  });
  it('expands day ranges', () => {
    expect(parseClassLine('KINE 1000 Mon-Fri 9:00-10:00 TM 101')!.days).toEqual([1, 2, 3, 4, 5]);
    expect(parseClassLine('KINE 1000 Mon–Wed 9:00-10:00 TM 101')!.days).toEqual([1, 2, 3]);
  });
  it('reads a room-first line', () => {
    expect(parseClassLine('CLH 110 Mon/Wed 10:00-11:30')).toMatchObject({
      course: '',
      location: 'CLH 110',
      days: [1, 3],
    });
    expect(parseClassLine('CLH 110 Mon/Wed 10:00-11:30 EECS 2030')).toMatchObject({
      course: 'EECS 2030',
      location: 'CLH 110',
    });
  });
  it('keeps a Ross room with compact-day letters', () => {
    expect(parseClassLine('ECON 1000 MW 10:00-11:30 R S137')).toMatchObject({
      days: [1, 3],
      location: 'R S137',
    });
  });
});

describe('class list order (GAME-16)', () => {
  it('sorts by first weekday, then time', () => {
    const list = [
      mk({ id: 'wed', days: [3], start: 540 }),
      mk({ id: 'mon-late', days: [1], start: 900 }),
      mk({ id: 'sun', days: [0], start: 480 }),
      mk({ id: 'mon-early', days: [1, 3], start: 600 }),
    ];
    expect([...list].sort(compareByDayAndTime).map((c) => c.id)).toEqual([
      'mon-early',
      'mon-late',
      'wed',
      'sun',
    ]);
  });
});

describe('class form validation (GAME-12)', () => {
  const ok = {
    course: 'EECS 2030',
    location: 'CLH 110',
    days: [1],
    start: '10:00',
    end: '11:30',
    termStart: '',
    termEnd: '',
  };
  it('accepts a good draft', () => {
    expect(draftProblem(ok)).toBeNull();
    expect(draftProblem({ ...ok, termStart: '2027-01-05', termEnd: '2027-04-05' })).toBeNull();
  });
  it('says what is wrong', () => {
    expect(draftProblem({ ...ok, course: ' ' })).toMatch(/course/);
    expect(draftProblem({ ...ok, days: [] })).toMatch(/day/);
    expect(draftProblem({ ...ok, end: '' })).toMatch(/time/);
    expect(draftProblem({ ...ok, end: '09:00' })).toMatch(/after the start/);
    expect(draftProblem({ ...ok, termStart: '2027-04-05', termEnd: '2027-01-05' })).toMatch(/term/);
  });
  it('reads form times', () => {
    expect(fromTime('10:30')).toBe(630);
    expect(fromTime('24:00')).toBeNull();
    expect(fromTime('')).toBeNull();
  });
});
