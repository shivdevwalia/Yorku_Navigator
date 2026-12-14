import { describe, expect, it } from 'vitest';
import { astar, edgeCostTable, findPath } from './astar';
import { loadNavGraph } from './navgraph';
import { fixtureNavGraphJson } from './test-fixtures';

const g = loadNavGraph(fixtureNavGraphJson).data;

describe('findPath', () => {
  it('finds the shortest route and reports polyline, length and kinds', () => {
    const r = findPath(g, 'A', 'C');
    expect(r.found).toBe(true);
    expect(r.polyline).toEqual([
      [0, 0, 10],
      [100, 0, 10],
      [200, 0, 10],
    ]);
    expect(r.length).toBe(200);
    expect(r.edgeKinds).toEqual(['footway', 'footway']);
  });

  it('takes the steps shortcut by default and avoids it with avoidSteps', () => {
    const fast = findPath(g, 'A', 'E');
    expect(fast.length).toBeCloseTo(141.42);
    expect(fast.edgeKinds).toEqual(['steps']);
    const free = findPath(g, 'A', 'E', { avoidSteps: true });
    expect(free.length).toBe(200);
    expect(free.edgeKinds).not.toContain('steps');
  });

  it('applies per-kind cost multipliers (prefers footways over roads)', () => {
    // B -> E: road is 100 m direct; footway detour B-A-D-E is 300 m. Default road x1.4 still wins...
    expect(findPath(g, 'B', 'E').edgeKinds).toEqual(['road']);
    // ...but a heavy road penalty flips it.
    const r = findPath(g, 'B', 'E', { kindCost: { road: 4 } });
    expect(r.edgeKinds).not.toContain('road');
    expect(r.length).toBeGreaterThan(100);
    // cost differs from length when multipliers apply
    expect(findPath(g, 'B', 'E').cost).toBeCloseTo(140);
  });

  it('returns found:false for disconnected or unknown nodes, never throws', () => {
    const none = findPath(g, 'A', 'G');
    expect(none).toMatchObject({ found: false, polyline: [], length: 0, cost: Infinity });
    expect(findPath(g, 'A', 'nope').found).toBe(false);
    expect(findPath(g, 99, 0).found).toBe(false);
  });

  it('returns found:false when avoidSteps cuts the only link', () => {
    const { data } = loadNavGraph({
      nodes: [
        { id: 'a', x: 0, z: 0 },
        { id: 'b', x: 10, z: 0 },
      ],
      edges: [{ a: 'a', b: 'b', kind: 'steps' }],
    });
    expect(findPath(data, 'a', 'b').found).toBe(true);
    expect(findPath(data, 'a', 'b', { avoidSteps: true }).found).toBe(false);
  });

  it('handles start === goal', () => {
    const r = findPath(g, 'A', 'A');
    expect(r.found).toBe(true);
    expect(r.length).toBe(0);
    expect(r.polyline).toHaveLength(1);
  });

  it('omits y when the graph has no heights', () => {
    const { data } = loadNavGraph({
      nodes: [
        { id: 'a', x: 0, z: 0 },
        { id: 'b', x: 10, z: 0 },
      ],
      edges: [{ a: 'a', b: 'b' }],
    });
    expect(findPath(data, 'a', 'b').polyline).toEqual([
      [0, 0],
      [10, 0],
    ]);
  });
});

describe('astar (anchors)', () => {
  it('picks the cheapest start/goal combination including anchor costs', () => {
    const [a, c, d] = [g.indexOf('A')!, g.indexOf('C')!, g.indexOf('D')!];
    const r = astar(
      g,
      [
        { node: a, cost: 0 },
        { node: d, cost: 500 },
      ],
      [
        { node: c, cost: 5 },
        { node: d, cost: 0 },
      ],
    )!;
    expect(r.startIndex).toBe(0);
    expect(r.goalIndex).toBe(1); // A -> D = 100 beats A -> C + 5 = 205
    expect(r.cost).toBe(100);
  });

  it('returns null without anchors or when unreachable', () => {
    expect(astar(g, [], [{ node: 0, cost: 0 }])).toBeNull();
    expect(
      astar(g, [{ node: g.indexOf('A')!, cost: 0 }], [{ node: g.indexOf('H')!, cost: 0 }]),
    ).toBeNull();
  });

  it('edgeCostTable marks forbidden edges as Infinity', () => {
    const t = edgeCostTable(g, { avoidSteps: true });
    const stepEdge = [...Array(g.edgeCount).keys()].find(
      (e) => g.kindNames[g.edgeKind[e]!] === 'steps',
    )!;
    expect(t[stepEdge]).toBe(Infinity);
  });
});
