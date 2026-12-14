import { describe, expect, it } from 'vitest';
import { loadNavGraph } from './navgraph';
import { fixtureNavGraphJson } from './test-fixtures';

function fixtureGraph(cellSize?: number) {
  return loadNavGraph(fixtureNavGraphJson, cellSize ? { cellSize } : undefined).data;
}

describe('NavGraph build', () => {
  it('builds adjacency, kinds and components', () => {
    const g = fixtureGraph();
    expect(g.nodeCount).toBe(8);
    expect(g.edgeCount).toBe(9);
    const a = g.indexOf('A')!;
    expect(g.degree(a)).toBe(3); // B, D, E
    const nbrs = [...g.adjNode.subarray(g.adjStart[a]!, g.adjStart[a + 1]!)].map((i) => g.ids[i]);
    expect(nbrs.sort()).toEqual(['B', 'D', 'E']);
    expect([...g.kindNames].sort()).toEqual(['crossing', 'footway', 'road', 'steps']);
    expect(g.component[g.indexOf('G')!]).not.toBe(g.component[a]);
    expect(g.largestComponent).toBe(g.component[a]);
    expect(g.ys).not.toBeNull();
    expect(g.indexOf('nope')).toBeUndefined();
  });

  it('has no heights when any node lacks y', () => {
    const { data } = loadNavGraph({
      nodes: [
        { id: 'a', x: 0, z: 0, y: 1 },
        { id: 'b', x: 1, z: 0 },
      ],
      edges: [{ a: 'a', b: 'b' }],
    });
    expect(data.ys).toBeNull();
  });

  it('handles an empty graph', () => {
    const { data: g } = loadNavGraph({ nodes: [], edges: [] });
    expect(g.nearestNode(0, 0)).toBeNull();
    expect(g.nearestPointOnEdge(0, 0)).toBeNull();
  });
});

describe('nearestNode', () => {
  it('finds the closest node, including from far outside the grid', () => {
    const g = fixtureGraph();
    expect(g.ids[g.nearestNode(10, 10)!.node]).toBe('A');
    expect(g.ids[g.nearestNode(190, 95)!.node]).toBe('F');
    const far = g.nearestNode(-3000, -3000)!;
    expect(g.ids[far.node]).toBe('A');
    expect(far.distance).toBeCloseTo(Math.hypot(3000, 3000));
    expect(g.ids[g.nearestNode(520, 520)!.node]).toBe('G');
  });

  it('respects maxDistance and accept', () => {
    const g = fixtureGraph();
    expect(g.nearestNode(300, 300, { maxDistance: 50 })).toBeNull();
    const snap = g.nearestNode(1, 1, { accept: (n) => g.ids[n] !== 'A' })!;
    expect(g.ids[snap.node]).not.toBe('A');
  });

  it('agrees with brute force on random points (small cells)', () => {
    const g = fixtureGraph(10);
    let seed = 7;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let i = 0; i < 200; i++) {
      const x = rnd() * 800 - 100;
      const z = rnd() * 700 - 100;
      let best = Infinity;
      for (let n = 0; n < g.nodeCount; n++)
        best = Math.min(best, Math.hypot(g.xs[n]! - x, g.zs[n]! - z));
      expect(g.nearestNode(x, z)!.distance).toBeCloseTo(best, 9);
    }
  });
});

describe('nearestPointOnEdge', () => {
  it('projects onto the closest edge, mid-path', () => {
    const g = fixtureGraph();
    const s = g.nearestPointOnEdge(40, 8)!; // just below A-B
    expect(s.x).toBeCloseTo(40);
    expect(s.z).toBeCloseTo(0);
    expect(s.distance).toBeCloseTo(8);
    expect(s.t).toBeCloseTo(0.4);
    expect([g.ids[s.a], g.ids[s.b]].sort()).toEqual(['A', 'B']);
    expect(s.y).toBeCloseTo(10);
  });

  it('clamps to edge endpoints and interpolates height', () => {
    const g = fixtureGraph();
    const s = g.nearestPointOnEdge(-50, -50)!;
    expect(s.x).toBeCloseTo(0);
    expect(s.z).toBeCloseTo(0);
    const mid = g.nearestPointOnEdge(0, 50)!; // A-D, y 10 -> 12
    expect(mid.y).toBeCloseTo(11);
  });

  it('finds long diagonal edges through cells they cross (small cells)', () => {
    const g = fixtureGraph(5);
    const s = g.nearestPointOnEdge(40, 60, {
      accept: (e) => g.kindNames[g.edgeKind[e]!] === 'steps',
    })!;
    expect(s.x).toBeCloseTo(50);
    expect(s.z).toBeCloseTo(50);
  });

  it('honours accept and maxDistance', () => {
    const g = fixtureGraph();
    const noSteps = g.nearestPointOnEdge(50, 50, { accept: (e) => g.edgeStepFree[e] === 1 })!;
    expect(g.kindNames[g.edgeKind[noSteps.edge]!]).not.toBe('steps');
    expect(g.nearestPointOnEdge(300, 300, { maxDistance: 20 })).toBeNull();
  });

  it('agrees with brute force on random points', () => {
    const g = fixtureGraph(10);
    let seed = 99;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
    for (let i = 0; i < 200; i++) {
      const x = rnd() * 800 - 100;
      const z = rnd() * 700 - 100;
      let best = Infinity;
      for (let e = 0; e < g.edgeCount; e++) {
        const ax = g.xs[g.edgeA[e]!]!;
        const az = g.zs[g.edgeA[e]!]!;
        const dx = g.xs[g.edgeB[e]!]! - ax;
        const dz = g.zs[g.edgeB[e]!]! - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        best = Math.min(best, Math.hypot(ax + t * dx - x, az + t * dz - z));
      }
      expect(g.nearestPointOnEdge(x, z)!.distance).toBeCloseTo(best, 9);
    }
  });
});
