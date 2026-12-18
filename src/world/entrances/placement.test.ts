import { describe, expect, it } from 'vitest';
import type { WorldBuilding } from '../worldData';
import { DOOR_WIDTH, nearestWalls, planEntrances } from './placement';
import { atlasLayout, buildSignGeometry, wrapName } from './signAtlas';

function building(over: Partial<WorldBuilding> = {}): WorldBuilding {
  // 40 × 20 box, base 2, height 12.
  const outline = [
    { x: 0, z: 0 },
    { x: 40, z: 0 },
    { x: 40, z: 20 },
    { x: 0, z: 20 },
  ];
  return {
    id: 'w1',
    name: 'Test Hall',
    named: true,
    code: 'TH',
    buildingType: 'university',
    outline,
    holes: [],
    height: 12,
    base: 2,
    top: 14,
    centroid: { x: 20, z: 10 },
    area: 800,
    entrances: [],
    parts: [],
    ...over,
  };
}

const flat = { heightAt: () => 2 };

describe('nearestWalls', () => {
  it('snaps to the closest wall with an outward normal', () => {
    // North wall is z = 0 (north is −z): outward is −z.
    const hit = nearestWalls(building(), 12, -1.5)[0]!;
    expect(hit.x).toBeCloseTo(12);
    expect(hit.z).toBeCloseTo(0);
    expect(hit.nx).toBeCloseTo(0);
    expect(hit.nz).toBeCloseTo(-1);
    // East wall x = 40: outward is +x.
    const east = nearestWalls(building(), 41, 8)[0]!;
    expect(east.nx).toBeCloseTo(1);
    expect(east.nz).toBeCloseTo(0);
  });

  it('gives the same outward normal for either ring winding', () => {
    const b = building();
    const rev = building({ outline: [...b.outline].reverse() });
    const hit = nearestWalls(rev, 12, -1.5)[0]!;
    expect(hit.nz).toBeCloseTo(-1);
  });

  it('faces courtyard walls into the courtyard', () => {
    const hole = [
      { x: 10, z: 5 },
      { x: 30, z: 5 },
      { x: 30, z: 15 },
      { x: 10, z: 15 },
    ];
    const hit = nearestWalls(building({ holes: [hole] }), 20, 6)[0]!;
    expect(hit.z).toBeCloseTo(5);
    expect(hit.nz).toBeCloseTo(1); // the solid is north of this wall, so it faces south into the courtyard
  });
});

describe('doors and open passages', () => {
  // A 4 m archway from the north wall (z = 0) to an inner door at (20, 8), 12 m short of the south wall.
  const withPassage = (doorType = 'yes') =>
    building({
      passages: [
        {
          id: 'w9',
          points: [
            { x: 20, z: 0 },
            { x: 20, z: 8 },
          ],
          width: 4,
          clear: 4,
        },
      ],
      entrances: [{ x: 20, z: 8, type: doorType, synthetic: false }],
    });

  it('hangs an inner door at the end of a passage in its end wall, facing into the passage', () => {
    const plan = planEntrances([withPassage()], flat);
    expect(plan.doors).toHaveLength(1);
    const d = plan.doors[0]!;
    expect(d.x).toBeCloseTo(20);
    expect(d.z).toBeCloseTo(8);
    // Faces north (−z), back into the passage it closes.
    expect(Math.sin(d.yaw)).toBeCloseTo(0);
    expect(Math.cos(d.yaw)).toBeCloseTo(-1);
  });

  it('never hangs a door in an archway opening', () => {
    // An entrance mapped just outside the archway mouth snaps beside the opening, not into it.
    const b = {
      ...withPassage(),
      entrances: [{ x: 20.5, z: -0.5, type: 'yes', synthetic: false }],
    };
    const hit = nearestWalls(b, 20.5, -0.5)[0]!;
    expect(hit.z).toBeCloseTo(0);
    expect(Math.abs(hit.x - 20)).toBeGreaterThanOrEqual(2 - 1e-6);
  });

  it('caps the wall height of a passage wall at its clear height', () => {
    const hit = nearestWalls(withPassage(), 20, 8)[0]!;
    expect(hit.wallTop).toBeCloseTo(2 + 4);
  });
});

describe('planEntrances', () => {
  it('puts a door on the wall facing outward, at ground height', () => {
    const b = building({ entrances: [{ x: 12, z: -0.5, type: 'yes' }] });
    const { doors } = planEntrances([b], { heightAt: () => 2.5 });
    expect(doors).toHaveLength(1);
    const d = doors[0]!;
    expect(d.z).toBeCloseTo(0);
    expect(d.x).toBeCloseTo(12);
    expect(d.y).toBeCloseTo(2.5 - 0.08);
    // yaw turns local +z onto the outward normal (0, −1): sin(yaw)=0, cos(yaw)=−1
    expect(Math.sin(d.yaw)).toBeCloseTo(0);
    expect(Math.cos(d.yaw)).toBeCloseTo(-1);
  });

  it('gives main entrances and the primary door of big named buildings an awning', () => {
    const b = building({
      entrances: [
        { x: 12, z: 0, type: 'yes' },
        { x: 30, z: 0, type: 'service' },
      ],
    });
    const { doors } = planEntrances([b], flat);
    expect(doors.find((d) => d.x < 20)!.awning).toBe(true);
    expect(doors.find((d) => d.x > 20)!.awning).toBe(false);
    const house = building({
      id: 'h',
      named: false,
      name: 'h',
      code: null,
      area: 80,
      buildingType: 'detached',
      entrances: [{ x: 12, z: 0, type: 'yes' }],
    });
    expect(planEntrances([house], flat).doors[0]!.awning).toBe(false);
  });

  it('marks accessible entrances', () => {
    const b = building({
      entrances: [
        { x: 12, z: 0, type: 'yes' },
        { x: 30, z: 0, type: 'yes' },
      ],
      accessibleEntrances: [{ x: 30, z: 0 }],
    });
    const { doors } = planEntrances([b], flat);
    expect(doors.map((d) => d.accessible)).toEqual([false, true]);
  });

  it('keeps doors inside short walls, drops duplicates and tiny walls', () => {
    const b = building({
      entrances: [
        { x: 0.2, z: 0, type: 'yes' },
        { x: 0.6, z: 0, type: 'yes' }, // within 1.4 m of the first: skipped
      ],
    });
    const { doors } = planEntrances([b], flat);
    expect(doors).toHaveLength(1);
    expect(doors[0]!.x).toBeGreaterThanOrEqual(DOOR_WIDTH / 2);
  });

  it('skips excluded buildings and subway entrances', () => {
    const b = building({ entrances: [{ x: 12, z: 0, type: 'yes' }] });
    expect(planEntrances([b], { ...flat, exclude: new Set(['w1']) }).doors).toHaveLength(0);
    const sub = building({ entrances: [{ x: 12, z: 0, type: 'subway' }] });
    expect(planEntrances([sub], flat).doors).toHaveLength(0);
  });

  it('puts one plaque next to the primary door of a named building, on the wall', () => {
    const b = building({ entrances: [{ x: 12, z: 0, type: 'main' }] });
    const { signs, doors } = planEntrances([b], flat);
    expect(signs).toHaveLength(1);
    const s = signs[0]!;
    expect(s.code).toBe('TH');
    expect(s.name).toBe('Test Hall');
    expect(Math.abs(s.z)).toBeLessThan(0.2); // on the north wall
    expect(Math.abs(s.x - doors[0]!.x)).toBeGreaterThan(DOOR_WIDTH / 2);
    expect(s.y).toBeGreaterThan(doors[0]!.y);
    const unnamed = building({ named: false, entrances: [{ x: 12, z: 0, type: 'main' }] });
    expect(planEntrances([unnamed], flat).signs).toHaveLength(0);
  });
});

describe('sign atlas', () => {
  it('wraps long names into at most two lines', () => {
    expect(wrapName('Vari Hall', 22)).toEqual(['Vari Hall']);
    const lines = wrapName('Ignat Kaneff Building - Osgoode Hall Law School', 22);
    expect(lines).toHaveLength(2);
    expect(lines.every((l) => l.length <= 22)).toBe(true);
    expect(wrapName('Pneumonoultramicroscopicsilicovolcano', 10)[0]!.length).toBeLessThanOrEqual(
      10,
    );
  });

  it('lays signs out in an atlas and gives each quad its own UV cell', () => {
    expect(atlasLayout(20)).toEqual({ cols: 8, rows: 3 });
    const signs = Array.from({ length: 10 }, (_, i) => ({
      buildingId: `w${i}`,
      code: null,
      name: `B${i}`,
      x: i * 10,
      y: 3,
      z: 0,
      yaw: 0,
      area: 100,
    }));
    const geo = buildSignGeometry(signs);
    expect(geo.getAttribute('position').count).toBe(40);
    const uv = geo.getAttribute('uv');
    const cells = new Set<string>();
    for (let i = 0; i < 10; i++)
      cells.add(`${uv.getX(i * 4).toFixed(3)},${uv.getY(i * 4).toFixed(3)}`);
    expect(cells.size).toBe(10);
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getX(i)).toBeLessThanOrEqual(1);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getY(i)).toBeLessThanOrEqual(1);
    }
  });
});
