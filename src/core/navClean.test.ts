import { describe, expect, it } from 'vitest';
import { cleanNavGraph } from './navClean';
import type { RawBuildingEntrances, RawNavGraph } from './navClean';
import { loadNavGraph } from './navgraph';
import { planRoute } from './route';
import { SolidIndex, walkBlockingFootprints } from './walkable';

const sq = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z0 === z1 ? z1 : z1 },
  { x: x0, z: z1 },
];

/**
 * A 20 x 20 m hall at x 0..20, z 0..20 with doors on its west (0, 10) and east (20, 10) walls.
 * OSM maps a corridor straight through it (door to door), and an outdoor path loops round the
 * south side. A second building's only door is a connecting door inside the hall.
 */
function fixture(): { nav: RawNavGraph; buildings: RawBuildingEntrances[]; solids: SolidIndex } {
  const nav: RawNavGraph = {
    version: 1,
    nodes: [
      { id: 0, x: -10, z: 10 }, // west, outside
      { id: 1, x: 0, z: 10, b: 'hall' }, // west door
      { id: 2, x: 20, z: 10, b: 'hall' }, // east door
      { id: 3, x: 30, z: 10 }, // east, outside
      { id: 4, x: 10, z: 10, b: 'annex' }, // connecting door, inside the hall
    ],
    edges: [
      { a: 0, b: 1, length: 10, kind: 'footway', stepFree: true },
      { a: 1, b: 4, length: 10, kind: 'footway', stepFree: true }, // indoor corridor
      { a: 4, b: 2, length: 10, kind: 'footway', stepFree: true }, // indoor corridor
      { a: 2, b: 3, length: 10, kind: 'footway', stepFree: true },
      // Outdoor path round the south side, as one curved edge.
      { a: 0, b: 3, length: 60, kind: 'footway', stepFree: true, pts: [-10, 25, 30, 25] },
    ],
  };
  const buildings: RawBuildingEntrances[] = [
    {
      id: 'hall',
      outline: [
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ],
      entrances: [
        { x: 0, z: 10, node: 1 },
        { x: 20, z: 10, node: 2 },
      ],
    },
    { id: 'annex', entrances: [{ x: 10, z: 10, node: 4 }] },
  ];
  const solids = new SolidIndex(
    walkBlockingFootprints([{ id: 'hall', outline: sq(0, 0, 20, 20), height: 10 }]),
  );
  return { nav, buildings, solids };
}

describe('cleanNavGraph', () => {
  it('removes the corridor through the building and keeps the doors on the outside network', () => {
    const { nav, buildings, solids } = fixture();
    const { nav: out, report } = cleanNavGraph(nav, buildings, solids);
    expect(report.removedPieces).toBe(2);
    // Every remaining edge (with its curve) stays outside.
    for (const e of out.edges) {
      const pts = [
        out.nodes[e.a]!.x,
        out.nodes[e.a]!.z,
        ...(e.pts ?? []),
        out.nodes[e.b]!.x,
        out.nodes[e.b]!.z,
      ];
      for (let k = 2; k < pts.length; k += 2)
        expect(solids.insideLength(pts[k - 2]!, pts[k - 1]!, pts[k]!, pts[k + 1]!, 0.5)).toBe(0);
    }
    // The curved outdoor path is kept as one curved edge.
    expect(out.edges.some((e) => e.pts?.length === 4)).toBe(true);
    // Both hall doors keep their nodes; the connecting door has none (it cannot be reached).
    const [hall, annex] = buildings;
    expect(hall!.entrances.every((e) => e.node !== undefined)).toBe(true);
    for (const e of hall!.entrances) expect(out.nodes[e.node!]!.b).toBe('hall');
    expect(annex!.entrances[0]!.node).toBeUndefined();
    expect(report.unreachableEntrances).toBe(1);
  });

  it('routes round the building instead of through it', () => {
    const { nav, buildings, solids } = fixture();
    const before = loadNavGraph(nav).data;
    const after = loadNavGraph(cleanNavGraph(nav, buildings, solids).nav).data;
    const dest = { name: 'East', centroid: { x: 30, z: 10 }, entrances: [{ x: 30, z: 10 }] };
    const r0 = planRoute(before, { x: -10, z: 10 }, dest);
    const r1 = planRoute(after, { x: -10, z: 10 }, dest);
    expect(r0.ok && r1.ok).toBe(true);
    if (!r0.ok || !r1.ok) return;
    expect(r0.length).toBeCloseTo(40, 0); // straight through the hall
    expect(r1.length).toBeGreaterThan(55); // round the south side, along the curve
    for (let i = 1; i < r1.polyline.length; i++) {
      const a = r1.polyline[i - 1]!;
      const b = r1.polyline[i]!;
      expect(solids.insideLength(a[0], a[1], b[0], b[1], 0.5)).toBe(0);
    }
  });

  it('gives a building that lost all its doors a synthetic door outside', () => {
    const { nav, solids } = fixture();
    // A building whose only door was the connecting door: it gets a door on its own outline.
    const shop: RawBuildingEntrances = {
      id: 'shop',
      outline: [
        [-8, 0],
        [-5, 0],
        [-5, -3],
        [-8, -3],
      ],
      entrances: [{ x: 10, z: 10, node: 4 }],
    };
    const { nav: out, report } = cleanNavGraph(nav, [shop], solids);
    expect(report.syntheticDoors).toBe(1);
    const door = shop.entrances.find((e) => e.synthetic)!;
    expect(door.node).toBeDefined();
    expect(out.nodes[door.node!]!.b).toBe('shop');
    // On the shop's south wall, facing the west path at z = 10.
    expect(door.z).toBeCloseTo(0, 6);
    expect(door.x).toBeGreaterThan(-8);
    expect(door.x).toBeLessThan(-5);
  });

  it('is idempotent', () => {
    const { nav, buildings, solids } = fixture();
    const once = cleanNavGraph(nav, buildings, solids).nav;
    const again = cleanNavGraph(JSON.parse(JSON.stringify(once)), buildings, solids);
    expect(again.nav).toEqual(once);
    expect(again.report.removedPieces).toBe(0);
  });
});

describe('cleanNavGraph gap links and door links', () => {
  /** Two 100 m paths 10 m apart, joined only at their far ends: a gap link would save ~200 m. */
  function gapFixture(yEast: number): RawNavGraph {
    return {
      version: 1,
      nodes: [
        { id: 0, x: 0, z: 0, y: 0 },
        { id: 1, x: 0, z: 100, y: 0 },
        { id: 2, x: 10, z: 100, y: yEast },
        { id: 3, x: 10, z: 0, y: yEast },
      ],
      edges: [
        { a: 0, b: 1, length: 100, kind: 'footway', stepFree: true },
        { a: 1, b: 2, length: 10, kind: 'footway', stepFree: true },
        { a: 2, b: 3, length: 100, kind: 'footway', stepFree: true },
      ],
    };
  }
  const noSolids = () => new SolidIndex(walkBlockingFootprints([]));

  it('adds a gap link across flat open ground', () => {
    const { report } = cleanNavGraph(gapFixture(0.5), [], noSolids());
    expect(report.gapLinks).toBe(1); // 0.5 m over 10 m = 5 %
  });

  it('does not add a gap link up a steep bank (it would be marked step-free)', () => {
    const { nav, report } = cleanNavGraph(gapFixture(2.5), [], noSolids()); // 25 %
    expect(report.gapLinks).toBe(0);
    expect(nav.edges.some((e) => e.kind === 'connector')).toBe(false);
    // The grade limit is an option; nodes without a height use `ground`.
    const flat = gapFixture(2.5);
    for (const n of flat.nodes) delete n.y;
    const g = cleanNavGraph(flat, [], noSolids(), { ground: (x) => (x > 5 ? 2.5 : 0) });
    expect(g.report.gapLinks).toBe(0);
    expect(cleanNavGraph(gapFixture(2.5), [], noSolids(), { gapMaxGrade: 0.3 }).report.gapLinks).toBe(
      1,
    );
  });

  /**
   * A door on the south wall (z = 20) of a 20 x 20 m hall whose own path (inside) is removed. A
   * path hugs the wall 0.1 m outside it (nearest, 2 m away); another runs 10 m south.
   */
  function doorFixture(): {
    nav: RawNavGraph;
    buildings: RawBuildingEntrances[];
    solids: SolidIndex;
  } {
    const nav: RawNavGraph = {
      version: 1,
      nodes: [
        { id: 0, x: 12, z: 20.1 },
        { id: 1, x: 40, z: 20.1 },
        { id: 2, x: 40, z: 30 },
        { id: 3, x: -10, z: 30 },
        { id: 4, x: 10, z: 10, b: 'hall' }, // the door's old node, inside the hall
        { id: 5, x: 10, z: 5 },
      ],
      edges: [
        { a: 0, b: 1, length: 28, kind: 'footway', stepFree: true },
        { a: 1, b: 2, length: 9.9, kind: 'footway', stepFree: true },
        { a: 2, b: 3, length: 50, kind: 'footway', stepFree: true },
        { a: 4, b: 5, length: 5, kind: 'corridor', stepFree: true },
      ],
    };
    const buildings: RawBuildingEntrances[] = [
      { id: 'hall', entrances: [{ x: 10, z: 20, node: 4 }] },
    ];
    const solids = new SolidIndex(
      walkBlockingFootprints([{ id: 'hall', outline: sq(0, 0, 20, 20), height: 10 }]),
    );
    return { nav, buildings, solids };
  }

  /** The other end of the door's link. */
  function doorLinkEnd(opts: { doorClearance?: number }): { x: number; z: number } {
    const { nav, buildings, solids } = doorFixture();
    const { nav: out } = cleanNavGraph(nav, buildings, solids, { gapLink: 0, ...opts });
    const door = buildings[0]!.entrances[0]!.node!;
    const e = out.edges.find((q) => q.a === door || q.b === door)!;
    const o = out.nodes[e.a === door ? e.b : e.a]!;
    return { x: o.x, z: o.z };
  }

  it('links a re-snapped door away from the wall, not along it', () => {
    const end = doorLinkEnd({});
    expect(end.z).toBeCloseTo(30, 6); // straight out to the path 10 m south
    expect(end.x).toBeCloseTo(10, 6);
  });

  it('still takes the wall-hugging link when clearance is turned off', () => {
    const end = doorLinkEnd({ doorClearance: 0 });
    expect(end.z).toBeCloseTo(20.1, 6);
  });
});
