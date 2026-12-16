import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRoom } from '../core/room';
import { SearchIndex, buildingToSearchItem } from '../core/search';
import { resolveBuildingCode } from './classResolve';
import type { NavContext } from './navContext';

const raw = JSON.parse(readFileSync('public/data/buildings.json', 'utf8')) as {
  buildings: { id: string; name: string | null; code: string | null; aliases?: string[] }[];
};
const named = raw.buildings.filter((b) => b.name);
const ctx = {
  buildings: named,
  search: new SearchIndex(
    named.map((b) => ({
      ...buildingToSearchItem({ ...b, aliases: b.aliases ?? [] } as never),
      data: b,
    })),
  ),
} as unknown as NavContext;
const name = (loc: string) =>
  (parseRoom(loc, (c) => resolveBuildingCode(ctx, c)).building as { name: string } | null)?.name;

describe('York class locations on the real data', () => {
  it.each([
    ['CLH 110', 'Curtis Lecture Halls'],
    ['CLH110', 'Curtis Lecture Halls'],
    ['VH A', 'Vari Hall'],
    ['ACW 109', 'Accolade West'],
    ['LAS C', 'Lassonde Building'],
    ['DB 0016', 'Victor Phillip Dahdaleh Building'],
    ['R S137', 'Ross Building'],
    ['R N 203', 'Ross Building'],
    ['CB 115', 'Chemistry Building'],
    ['HNE 030', 'Health, Nursing and Environmental Studies'],
    ['SC 101', 'Stong College'],
    ['STL 100', 'Steacie Science & Engineering Library'],
    ['LSB 106', 'Life Sciences Building'],
  ])('%s', (loc, expected) => {
    expect(name(loc)).toBe(expected);
  });
  it('unknown stays unknown', () => {
    expect(name('ZZZ 101')).toBeUndefined();
    expect(name('Hello world')).toBeUndefined();
  });
});
