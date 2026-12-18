import { describe, expect, it } from 'vitest';
import type { XZ } from './data';
import {
  clipToConvex,
  passageClear,
  passageStrips,
  PASSAGE_CLEAR,
  PASSAGE_WIDTH,
  readPassages,
  ringAreaAbs,
  segmentInConvex,
  segmentInCuts,
  solidWalls,
} from './passage';
import type { Passage } from './passage';
import { buildingVolumes, MIN_SOLID_HEIGHT, SolidIndex, walkBlockingFootprints } from './walkable';

const sq = (x0: number, z0: number, x1: number, z1: number): XZ[] => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];
const hall = sq(0, 0, 20, 10);
/** North–south archway through the middle of `hall`, 4 m wide. */
const arch: Passage = {
  points: [
    { x: 10, z: 0 },
    { x: 10, z: 10 },
  ],
  width: 4,
  clear: 3,
};
const bbox = (ring: XZ[]) => ({
  minX: Math.min(...ring.map((p) => p.x)),
  maxX: Math.max(...ring.map((p) => p.x)),
  minZ: Math.min(...ring.map((p) => p.z)),
  maxZ: Math.max(...ring.map((p) => p.z)),
});

describe('passage strips', () => {
  it('one quad per segment, ends through the wall run on past it', () => {
    const [s, ...rest] = passageStrips(arch, hall);
    expect(rest).toEqual([]);
    // Half width 2; both ends are on the outline, so they run on by 2 + 1 m.
    const b = bbox(s!);
    expect(b.minX).toBeCloseTo(8);
    expect(b.maxX).toBeCloseTo(12);
    expect(b.minZ).toBeCloseTo(-3);
    expect(b.maxZ).toBeCloseTo(13);
  });

  it('an end deep inside that meets another passage (a junction) runs on by half the width', () => {
    const p = { ...arch, points: [arch.points[0]!, { x: 10, z: 5 }] };
    const branch: Passage = {
      ...arch,
      points: [
        { x: 10, z: 5 },
        { x: 20, z: 5 },
      ],
    };
    const b = bbox(passageStrips(p, sq(0, 0, 20, 20), [p, branch])[0]!);
    expect(b.minZ).toBeCloseTo(-3);
    expect(b.maxZ).toBeCloseTo(7);
  });

  it('an end deep inside that meets nothing (an inner door) stops there: no floor past the door', () => {
    const p = { ...arch, points: [arch.points[0]!, { x: 10, z: 5 }] };
    const strip = passageStrips(p, sq(0, 0, 20, 20), [p])[0]!;
    expect(bbox(strip).maxZ).toBeCloseTo(5);
    // The strip's end edge is a wall through the door point, facing into the passage.
    const end = solidWalls(sq(0, 0, 20, 20), [], [strip]).filter(
      (w) => w.cut === 0 && Math.abs(w.az - 5) < 1e-6 && Math.abs(w.bz - 5) < 1e-6,
    );
    expect(end).toHaveLength(1);
    expect(Math.hypot(end[0]!.bx - end[0]!.ax, end[0]!.bz - end[0]!.az)).toBeCloseTo(4);
    expect(end[0]!.nz).toBeCloseTo(-1);
  });

  it('a bent centre line gives overlapping strips round the bend', () => {
    const p: Passage = {
      points: [
        { x: 0, z: 0 },
        { x: 10, z: 0 },
        { x: 10, z: 10 },
      ],
      width: 2,
      clear: 3,
    };
    const strips = passageStrips(p);
    expect(strips).toHaveLength(2);
    // The outer corner of the bend (10.9, −0.9) is covered.
    expect(segmentInCuts({ x: 10.9, z: -0.9 }, { x: 10.9, z: -0.8 }, strips)).not.toEqual([]);
  });

  it('clips a footprint to a strip and finds the strip on a segment', () => {
    const [s] = passageStrips(arch, hall);
    expect(ringAreaAbs(clipToConvex(hall, s!))).toBeCloseTo(40); // 4 m × 10 m
    const iv = segmentInConvex({ x: 0, z: 5 }, { x: 20, z: 5 }, s!)!;
    expect(iv[0]).toBeCloseTo(0.4);
    expect(iv[1]).toBeCloseTo(0.6);
    expect(segmentInConvex({ x: 0, z: 5 }, { x: 5, z: 5 }, s!)).toBeNull();
  });

  it('walls of a footprint with a passage cut through it', () => {
    const [s] = passageStrips(arch, hall);
    const walls = solidWalls(hall, [], [s!]);
    const len = (w: (typeof walls)[number]) => Math.hypot(w.bx - w.ax, w.bz - w.az);
    const outline = walls.filter((w) => w.cut === undefined);
    const sides = walls.filter((w) => w.cut === 0);
    expect(outline.reduce((t, w) => t + len(w), 0)).toBeCloseTo(60 - 2 * 4);
    expect(sides).toHaveLength(2);
    expect(sides.reduce((t, w) => t + len(w), 0)).toBeCloseTo(20);
    // Each side wall faces into the passage.
    for (const w of sides) {
      expect(Math.sign(w.nx)).toBe(w.ax < 10 ? 1 : -1);
      expect(w.nz).toBeCloseTo(0);
    }
  });
});

describe('passage data', () => {
  it('reads passages tolerantly, with defaults', () => {
    expect(readPassages(undefined)).toEqual([]);
    const ps = readPassages([
      {
        id: 'w1',
        points: [
          [0, 0],
          [5, 0],
        ],
        width: 2.5,
        clear: 4.2,
      },
      {
        points: [
          { x: 0, z: 0 },
          { x: 0, z: 5 },
        ],
        clearance: 3.5,
      },
      { points: [[0, 0]] }, // too short
      'junk',
    ]);
    expect(ps).toHaveLength(2);
    expect(ps[0]).toEqual({
      id: 'w1',
      points: [
        { x: 0, z: 0 },
        { x: 5, z: 0 },
      ],
      width: 2.5,
      clear: 4.2,
    });
    expect(ps[1]!.width).toBe(PASSAGE_WIDTH);
    expect(ps[1]!.clear).toBe(3.5);
    expect(
      readPassages([
        {
          points: [
            [0, 0],
            [1, 1],
          ],
        },
      ])[0]!.clear,
    ).toBe(PASSAGE_CLEAR);
  });

  it('clear height above the base follows the passage floor up a slope', () => {
    const flat = passageClear(arch.points, 3, -1, () => 0);
    expect(flat).toBeCloseTo(4); // floor 1 m above the base + 3 m headroom
    // Ground rising to the south: the highest point of the floor counts.
    const slope = passageClear(arch.points, 3, 0, (_x, z) => z * 0.1);
    expect(slope).toBeCloseTo(4);
  });
});

describe('the solid rule with a passage (routing and collision)', () => {
  const b = { id: 'hall', outline: hall, height: 12, passages: [arch] };

  it('the volume is cut and a lintel volume fills the strip above the clear height', () => {
    const vols = buildingVolumes(b);
    expect(vols[0]!.cuts).toHaveLength(1);
    expect(vols[0]!.cuts![0]!.clear).toBe(3);
    const lintel = vols[vols.length - 1]!;
    expect(lintel.lintel).toBe(true);
    expect(lintel.minHeight).toBe(3);
    expect(lintel.height).toBe(12);
    expect(ringAreaAbs(lintel.outline)).toBeCloseTo(40);
  });

  it('the passage floor is walkable, the rest of the building is not', () => {
    const idx = new SolidIndex(walkBlockingFootprints([b]));
    expect(idx.at(10, 5)).toBeNull();
    expect(idx.at(5, 5)?.id).toBe('hall');
    expect(idx.depth(7, 5)).toBeCloseTo(1); // 1 m from the passage side wall (x = 8)
    expect(idx.insideLength(10, -5, 10, 15)).toBe(0);
    expect(idx.insideLength(5, -5, 5, 15)).toBeCloseTo(9);
    expect(idx.clearance(10, 5)).toBeCloseTo(2);
  });

  it('a passage lower than head height stays blocked', () => {
    const low = { ...b, passages: [{ ...arch, clear: MIN_SOLID_HEIGHT - 0.2 }] };
    expect(new SolidIndex(walkBlockingFootprints([low])).at(10, 5)?.id).toBe('hall');
  });

  it('the clear height stays below the roof', () => {
    const shed = { ...b, height: 3, passages: [{ ...arch, clear: 5 }] };
    const vols = buildingVolumes(shed);
    expect(vols[0]!.cuts![0]!.clear).toBe(2.5);
    expect(vols[vols.length - 1]!.minHeight).toBe(2.5);
  });
});
