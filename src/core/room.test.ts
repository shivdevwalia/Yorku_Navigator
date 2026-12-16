import { describe, expect, it } from 'vitest';
import { floorHint, floorLabel, formatLocation, parseRoom } from './room';

const CODES = new Set(['CLH', 'VH', 'ACW', 'LAS', 'DB', 'R', 'CB', 'HNE', 'R S']);
const resolve = (c: string) => {
  const k = c.toUpperCase();
  return CODES.has(k) ? k : null;
};

describe('parseRoom', () => {
  const cases: [string, string, string][] = [
    ['CLH 110', 'CLH', '110'],
    ['CLH110', 'CLH', '110'],
    ['clh 110', 'CLH', '110'],
    ['VH A', 'VH', 'A'],
    ['ACW 109', 'ACW', '109'],
    ['LAS C', 'LAS', 'C'],
    ['DB 0016', 'DB', '0016'],
    ['CB 115', 'CB', '115'],
    ['HNE 030', 'HNE', '030'],
    ['HNE030', 'HNE', '030'],
    ['R S137', 'R', 'S137'],
    ['VH', 'VH', ''],
  ];
  for (const [text, code, room] of cases) {
    it(`parses ${text}`, () => {
      const p = parseRoom(text, resolve);
      expect(p.building).toBe(code);
      expect(p.room).toBe(room);
    });
  }

  it('prefers a two-token code', () => {
    const p = parseRoom('R S 137', resolve);
    expect(p.building).toBe('R S');
    expect(p.room).toBe('137');
  });

  it('reports an unknown building', () => {
    const p = parseRoom('ZZZ 101', resolve);
    expect(p.building).toBeNull();
    expect(p.buildingText).toBe('ZZZ');
    expect(p.room).toBe('101');
    expect(parseRoom('', resolve).building).toBeNull();
  });
});

describe('floor hint', () => {
  it('uses the first digit of 3-digit rooms', () => {
    expect(floorHint('110')).toBe(1);
    expect(floorHint('S137')).toBe(1);
    expect(floorHint('305')).toBe(3);
    expect(floorLabel('206')).toBe('Floor ~2');
  });
  it('gives none when it does not make sense', () => {
    expect(floorHint('030')).toBeNull();
    expect(floorHint('0016')).toBeNull();
    expect(floorHint('A')).toBeNull();
    expect(floorLabel('')).toBe('');
  });
  it('formats a location', () => {
    expect(formatLocation({ buildingText: 'clh', room: '110' })).toBe('CLH 110');
  });
});
