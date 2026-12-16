import { describe, expect, it } from 'vitest';
import { Terrain } from './terrain';
import {
  buildingVolumes,
  footprintBase,
  loadWorldData,
  parseLanduse,
  parseNavGeometry,
  parseTerrain,
  parseTrees,
  parseWorldBuildings,
} from './worldData';

const flat = (h: number) =>
  new Terrain(
    { x0: -50, z0: -50, spacing: 10, width: 11, height: 11 },
    new Float32Array(121).fill(h),
  );

describe('worldData parsing', () => {
  it('reads buildings with holes, base height and optional parts; drops degenerate outlines', () => {
    const raw = {
      buildings: [
        {
          id: 'w1',
          name: 'Test Hall',
          code: 'TH',
          outline: [
            [0, 0],
            [20, 0],
            [20, 20],
            [0, 20],
          ],
          holes: [
            [
              [5, 5],
              [5, 10],
              [10, 10],
              [10, 5],
            ],
          ],
          height: 12,
          entrances: [],
        },
        {
          id: 'w2',
          outline: [
            [0, 0],
            [5, 5],
          ], // too few points
          height: 5,
          centroid: { x: 0, z: 0 },
        },
        {
          id: 'w3',
          outline: [
            [30, 0],
            [40, 0],
            [40, 10],
            [30, 10],
          ],
          height: 20,
          parts: [
            {
              outline: [
                [30, 0],
                [40, 0],
                [40, 10],
                [30, 10],
              ],
              height: 8,
            },
            {
              outline: [
                [32, 2],
                [38, 2],
                [38, 8],
                [32, 8],
              ],
              height: 20,
              min_height: 3,
            },
            { outline: [[0, 0]], height: 5 }, // malformed: skipped
          ],
          centroid: { x: 35, z: 5 },
        },
      ],
    };
    const { buildings } = parseWorldBuildings(raw, flat(3));
    expect(buildings.map((b) => b.id)).toEqual(['w1', 'w3']);
    const a = buildings[0]!;
    expect(a.named).toBe(true);
    expect(a.holes).toHaveLength(1);
    expect(a.base).toBeCloseTo(3);
    expect(a.top).toBeCloseTo(15);
    expect(a.area).toBeCloseTo(400);
    expect(buildingVolumes(a)).toHaveLength(1);
    expect(buildingVolumes(a)[0]!.holes).toHaveLength(1);
    const c = buildings[1]!;
    expect(c.named).toBe(false);
    expect(c.parts).toHaveLength(2);
    expect(c.parts[1]!.minHeight).toBe(3);
    // The main outline (flagged) comes first, then each part.
    const vols = buildingVolumes(c);
    expect(vols).toHaveLength(3);
    expect(vols[0]).toMatchObject({ main: true, height: 20, minHeight: 0, outline: c.outline });
    expect(vols.slice(1)).toEqual(c.parts);
  });

  it('footprintBase is the lowest ground under the footprint', () => {
    const t = new Terrain(
      { x0: 0, z0: 0, spacing: 10, width: 3, height: 3 },
      new Float32Array([5, 5, 5, 5, 5, 5, 1, 5, 5]),
    );
    expect(
      footprintBase(
        [
          { x: 0, z: 18 },
          { x: 5, z: 18 },
          { x: 5, z: 20 },
        ],
        t,
      ),
    ).toBeLessThan(5);
  });

  it('reads landuse, trees and nav geometry tolerantly', () => {
    const lu = parseLanduse({
      polygons: [
        {
          id: 'a',
          kind: 'parking',
          outline: [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10],
            [0, 0],
          ],
        },
        { id: 'b', kind: 'grass', outline: [[0, 0]] },
        { kind: 5 },
      ],
    });
    expect(lu).toHaveLength(1);
    expect(lu[0]!.outline).toHaveLength(4); // closing point dropped
    const trees = parseTrees({
      points: [{ x: 1, z: 2, species: 'pine' }, { x: 'bad' }],
      woods: [
        {
          id: 'w',
          outline: [
            [0, 0],
            [5, 0],
            [5, 5],
          ],
        },
      ],
    });
    expect(trees.points).toHaveLength(1);
    expect(trees.woods).toHaveLength(1);
    const nav = parseNavGeometry({
      nodes: [
        { id: 0, x: 0, z: 0 },
        { id: 1, x: 10, z: 0 },
      ],
      edges: [
        { a: 0, b: 1, kind: 'footway', pts: [5, 1] },
        { a: 0, b: 9, kind: 'road' },
      ],
    });
    expect(nav.nodes).toHaveLength(2);
    expect(nav.paths).toHaveLength(1);
    expect(nav.paths[0]!.pts).toEqual([0, 0, 5, 1, 10, 0]);
    expect(nav.paths[0]!.layer).toBe(0);
  });

  it('reads int16 centimetre terrain exactly like the float32 form', () => {
    const cm = new Int16Array([0, 125, -3138, 880]);
    const t = parseTerrain(
      { x0: 0, z0: 0, spacing: 4, width: 2, height: 2, format: 'int16-le', scale: 0.01 },
      cm.buffer,
    );
    const f = parseTerrain(
      { x0: 0, z0: 0, spacing: 4, width: 2, height: 2 },
      new Float32Array([0, 1.25, -31.38, 8.8]).buffer,
    );
    for (const [x, z] of [
      [0, 0],
      [4, 0],
      [0, 4],
      [4, 4],
      [2, 2],
    ] as const) {
      expect(t.heightAt(x, z)).toBeCloseTo(f.heightAt(x, z), 4);
    }
    expect(() =>
      parseTerrain(
        { x0: 0, z0: 0, spacing: 4, width: 1, height: 1, format: 'int16-le' },
        new ArrayBuffer(3),
      ),
    ).toThrow();
  });

  it('decodes delta-coded int16 terrain', () => {
    const cm = [0, 125, 130, -3138, 880, 900]; // 3 x 2 grid
    const delta = new Int16Array([0, 125, 5, -3138 - 0, 880 - -3138, 20]);
    const t = parseTerrain(
      { x0: 0, z0: 0, spacing: 1, width: 3, height: 2, format: 'int16-le-delta', scale: 0.01 },
      delta.buffer,
    );
    expect(Array.from(t.heights, (v) => Math.round(v * 100))).toEqual(cm);
  });

  it('rejects a malformed terrain file', () => {
    expect(() => parseTerrain({ x0: 0 }, new ArrayBuffer(8))).toThrow();
  });
});

describe('loadWorldData', () => {
  it('fetches every file, reports progress and parses the result', async () => {
    const files: Record<string, unknown> = {
      'terrain.json': { x0: -10, z0: -10, spacing: 10, width: 3, height: 3 },
      'buildings.json': { buildings: [] },
      'landuse.json': { polygons: [] },
      'trees.json': { points: [], woods: [] },
      'navgraph.json': { nodes: [], edges: [] },
    };
    const original = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      const name = String(url).split('/').pop()!;
      if (name === 'terrain.bin') {
        return new Response(new Float32Array(9).buffer);
      }
      return new Response(JSON.stringify(files[name]));
    }) as typeof fetch;
    try {
      const seen: number[] = [];
      const data = await loadWorldData((f) => seen.push(f), '/data/');
      expect(data.terrain.meta.width).toBe(3);
      expect(seen[seen.length - 1]).toBe(1);
      expect(seen.every((v, i) => i === 0 || v >= seen[i - 1]!)).toBe(true);
    } finally {
      globalThis.fetch = original;
    }
  });
});
