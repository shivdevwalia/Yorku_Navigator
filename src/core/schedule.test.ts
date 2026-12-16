import { describe, expect, it } from 'vitest';
import {
  formatWhen,
  loadClasses,
  nextClass,
  parseClassLine,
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

  it('keeps a class that started within 15 minutes', () => {
    // Mon 10:10 local
    const n = nextClass(classes, at('2026-12-14T15:10:00Z'))!;
    expect(n.cls.id).toBe('a');
    expect(n.startsInMin).toBe(-10);
    expect(formatWhen(n)).toBe('started 10 min ago');
    // 10:16 is too late
    expect(nextClass(classes, at('2026-12-14T15:16:00Z'))!.cls.id).toBe('b');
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
