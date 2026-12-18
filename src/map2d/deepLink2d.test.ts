import { describe, expect, it } from 'vitest';
import { deepLinkSearch2d, resolveDeepLink2d, sameBuilding } from './deepLink2d';

const B = [
  { id: 'w1', name: 'Vari Hall', code: 'VH' },
  { id: 'w2', name: 'Scott Library', code: 'SCL' },
  { id: 'w3', name: 'Curtis Lecture Halls', code: 'CLH' },
  { id: 'w4', name: 'Shed', code: null },
];
const fuzzy = (q: string) => B.find((b) => b.name.toLowerCase().includes(q.toLowerCase())) ?? null;

describe('resolveDeepLink2d (MAP-04)', () => {
  it('reads ?to= and ?from= by code', () => {
    const r = resolveDeepLink2d('?mode=2d&to=VH&from=SCL', B, fuzzy);
    expect(r.to?.id).toBe('w1');
    expect(r.from?.id).toBe('w2');
    expect(r.unknown).toEqual([]);
  });

  it('falls back to fuzzy search, and reports unknown values', () => {
    const r = resolveDeepLink2d('?to=scott&from=zzzz', B, fuzzy);
    expect(r.to?.id).toBe('w2');
    expect(r.from).toBeNull();
    expect(r.unknown).toEqual(['zzzz']);
  });

  it('reads ?class= as building + room', () => {
    const r = resolveDeepLink2d('?class=CLH%20110', B, fuzzy);
    expect(r.to?.id).toBe('w3');
    expect(r.room).toBe('110');
  });

  it('keeps a station ?from= for the caller and reads stepfree', () => {
    const r = resolveDeepLink2d('?to=VH&from=york-university-station&stepfree=1', B, fuzzy);
    expect(r.fromStation).toBe('york-university-station');
    expect(r.from).toBeNull();
    expect(r.stepFree).toBe(true);
  });

  it('empty query → nothing', () => {
    const r = resolveDeepLink2d('', B, fuzzy);
    expect(r.to).toBeNull();
    expect(r.from).toBeNull();
  });
});

describe('deepLinkSearch2d', () => {
  it('writes to/from/stepfree and keeps mode', () => {
    const s = deepLinkSearch2d('?mode=2d', B[0]!, null, B[1]!, true);
    const p = new URLSearchParams(s);
    expect(p.get('mode')).toBe('2d');
    expect(p.get('to')).toBe('VH');
    expect(p.get('from')).toBe('SCL');
    expect(p.get('stepfree')).toBe('1');
  });
  it('writes a class link with a room and falls back to the id without a code', () => {
    expect(
      new URLSearchParams(deepLinkSearch2d('', B[2]!, '110', undefined, false)).get('class'),
    ).toBe('CLH 110');
    expect(new URLSearchParams(deepLinkSearch2d('', B[3]!, null, undefined, false)).get('to')).toBe(
      'w4',
    );
  });
  it('clears to and from', () => {
    expect(deepLinkSearch2d('?mode=2d&to=VH&from=SCL', null, null, null, false)).toBe('?mode=2d');
  });
});

describe('sameBuilding (MAP-12)', () => {
  it('is true only for the same id', () => {
    expect(sameBuilding(B[0]!, B[0]!)).toBe(true);
    expect(sameBuilding(B[0]!, B[1]!)).toBe(false);
    expect(sameBuilding(null, B[1]!)).toBe(false);
  });
});
