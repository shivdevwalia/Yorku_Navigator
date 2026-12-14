import { describe, expect, it } from 'vitest';
import {
  densify,
  indexPolyline,
  nextStepIndex,
  pointAtDistance,
  projectOnPolyline,
  remainingPolyline,
} from './polyline';

// An L-shaped route: 100 m east, then 50 m south (z grows to the south).
const L = indexPolyline([
  [0, 0],
  [100, 0],
  [100, 50],
]);

describe('indexPolyline', () => {
  it('accumulates distances', () => {
    expect(L.cum).toEqual([0, 100, 150]);
    expect(L.length).toBe(150);
  });
});

describe('projectOnPolyline', () => {
  it('projects onto the nearest segment', () => {
    const p = projectOnPolyline(L, 40, 7)!;
    expect(p.along).toBeCloseTo(40);
    expect(p.lateral).toBeCloseTo(7);
    expect(p.segment).toBe(0);
  });

  it('clamps before the start and past the end', () => {
    expect(projectOnPolyline(L, -20, 0)!.along).toBe(0);
    const end = projectOnPolyline(L, 100, 80)!;
    expect(end.along).toBeCloseTo(150);
    expect(end.lateral).toBeCloseTo(30);
  });

  it('uses the hint window so a route that doubles back is not skipped ahead', () => {
    const loop = indexPolyline([
      [0, 0],
      [100, 0],
      [100, 10],
      [0, 10],
    ]);
    // (50, 5) is 5 m from both legs; with a hint on the first leg stay on it.
    const near = projectOnPolyline(loop, 50, 4, { hintAlong: 40 })!;
    expect(near.segment).toBe(0);
    const later = projectOnPolyline(loop, 50, 6, { hintAlong: 170 })!;
    expect(later.segment).toBe(2);
  });

  it('falls back to a global search when far from the windowed part', () => {
    const p = projectOnPolyline(L, 100, 40, { hintAlong: 0, ahead: 30 })!;
    expect(p.along).toBeCloseTo(140);
  });

  it('returns null for a degenerate route', () => {
    expect(projectOnPolyline(indexPolyline([[0, 0]]), 1, 1)).toBeNull();
  });
});

describe('remainingPolyline', () => {
  it('starts at the projected point and keeps later vertices', () => {
    const proj = projectOnPolyline(L, 60, 3)!;
    expect(remainingPolyline(L, proj)).toEqual([
      [60, 0],
      [100, 0],
      [100, 50],
    ]);
  });

  it('never returns fewer than two points', () => {
    const proj = projectOnPolyline(L, 100, 50)!;
    expect(remainingPolyline(L, proj).length).toBeGreaterThanOrEqual(2);
  });
});

describe('pointAtDistance', () => {
  it('interpolates and reports the tangent', () => {
    const p = pointAtDistance(L, 125);
    expect(p.x).toBeCloseTo(100);
    expect(p.z).toBeCloseTo(25);
    expect(p.tz).toBeCloseTo(1);
    expect(pointAtDistance(L, 9999).z).toBeCloseTo(50);
  });
});

describe('densify', () => {
  it('splits long segments', () => {
    const d = densify(
      [
        [0, 0],
        [10, 0],
      ],
      3,
    );
    expect(d.length).toBe(5);
    expect(d[d.length - 1]).toEqual([10, 0]);
  });
});

describe('nextStepIndex', () => {
  const steps = [
    { kind: 'depart', text: 'Head out', distanceFromStart: 0 },
    { kind: 'left', text: 'Turn left', distanceFromStart: 100 },
    { kind: 'arrive', text: 'Arrive', distanceFromStart: 150 },
  ];
  it('skips depart and passed steps', () => {
    expect(nextStepIndex(steps, 0)).toBe(1);
    expect(nextStepIndex(steps, 90)).toBe(1);
    expect(nextStepIndex(steps, 98)).toBe(2);
    expect(nextStepIndex(steps, 999)).toBe(2);
  });
  it('returns -1 without steps', () => {
    expect(nextStepIndex([], 0)).toBe(-1);
  });
});
