import { describe, expect, it } from 'vitest';
import { buildNavGraph } from '../core/navgraph';
import { SNAP_MAX_M, isLongPress, resolveMapPick } from './pick';

const graph = buildNavGraph({
  nodes: [
    { id: 'a', x: 0, z: 0 },
    { id: 'b', x: 50, z: 0 },
  ],
  edges: [{ a: 'a', b: 'b', length: 50, kind: 'footway', stepFree: true }],
});

const deps = (hit: string | null) => ({
  buildingAt: () => (hit ? { id: hit } : null),
  nearestNode: (x: number, z: number, max: number) => {
    const n = graph.nearestNode(x, z, { maxDistance: max });
    return n ? { x: n.x, z: n.z } : null;
  },
});

describe('resolveMapPick', () => {
  it('picks the building under the click', () => {
    expect(resolveMapPick(10, 10, deps('w1'))).toEqual({ kind: 'building', id: 'w1' });
  });
  it('snaps open ground to the nearest walkway node', () => {
    expect(resolveMapPick(46, 12, deps(null))).toEqual({
      kind: 'point',
      x: 50,
      z: 0,
      name: 'Dropped pin',
    });
  });
  it('picks nothing when no walkway is close', () => {
    expect(resolveMapPick(0, SNAP_MAX_M + 30, deps(null))).toEqual({ kind: 'none' });
  });
});

describe('isLongPress', () => {
  it('needs time and little movement', () => {
    expect(isLongPress(600, 1)).toBe(true);
    expect(isLongPress(200, 0)).toBe(false);
    expect(isLongPress(700, 12)).toBe(false);
  });
});
