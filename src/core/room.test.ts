import { describe, expect, it } from 'vitest';
import {
  floorHint,
  floorLabel,
  formatLocation,
  parseRoom,
  parseRoomQuery,
  roomLooksPlausible,
} from './room';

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
  it('reads 4-digit, lower-level, short and lettered rooms (NAV-11)', () => {
    expect(floorHint('1002')).toBe(1);
    expect(floorHint('4001')).toBe(4);
    expect(floorHint('1152')).toBe(1);
    expect(floorHint('110A')).toBe(1);
    expect(floorHint('1')).toBe(1);
    expect(floorHint('030')).toBe(0);
    expect(floorHint('0016')).toBe(0);
    expect(floorLabel('1002')).toBe('Floor ~1');
    expect(floorLabel('4001')).toBe('Floor ~4');
    expect(floorLabel('030')).toBe('Lower level');
    expect(floorLabel('1')).toBe('Floor ~1');
    expect(floorLabel('110A')).toBe('Floor ~1');
  });
  it('gives none without a number', () => {
    expect(floorHint('A')).toBeNull();
    expect(floorLabel('A')).toBe('');
    expect(floorLabel('')).toBe('');
  });
  it('flags implausible rooms gently', () => {
    expect(roomLooksPlausible('110')).toBe(true);
    expect(roomLooksPlausible('A')).toBe(true);
    expect(roomLooksPlausible('9999')).toBe(false);
    expect(roomLooksPlausible('12345')).toBe(false);
    expect(floorLabel('9999')).toMatch(/check the room number/i);
  });
});

describe('parseRoomQuery', () => {
  const codeOf = (b: string) => b;
  it('takes code + room', () => {
    expect(parseRoomQuery('CLH 110', resolve, codeOf)?.room).toBe('110');
    expect(parseRoomQuery('clh110a', resolve, codeOf)?.room).toBe('110A');
    expect(parseRoomQuery('VH A', resolve, codeOf)?.room).toBe('A');
  });
  it('ignores plain names and bare numbers', () => {
    expect(parseRoomQuery('CLH', resolve, codeOf)).toBeNull();
    expect(parseRoomQuery('110', resolve, codeOf)).toBeNull();
    expect(parseRoomQuery('ZZZ 101', resolve, codeOf)).toBeNull();
    expect(parseRoomQuery('CLH hello', resolve, codeOf)).toBeNull();
  });
  it('takes a letter room only after the real code', () => {
    const alias = (c: string) => (c.toUpperCase() === 'VARI' ? 'VH' : resolve(c));
    expect(parseRoomQuery('Vari H', alias, codeOf)).toBeNull();
    expect(parseRoomQuery('Vari 101', alias, codeOf)?.room).toBe('101');
  });
});

describe('formatLocation', () => {
  it('formats a location', () => {
    expect(formatLocation({ buildingText: 'clh', room: '110' })).toBe('CLH 110');
  });
});
