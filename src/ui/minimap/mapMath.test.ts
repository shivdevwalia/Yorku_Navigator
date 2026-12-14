import { describe, expect, it } from 'vitest';
import {
  chooseStaticScale,
  clipPolylineToCircle,
  clipPolylineToRect,
  edgeIndicator,
  headingScreenAngle,
  needsRedraw,
  nearestZoomIndex,
  northScreenAngle,
  panBy,
  screenToWorld,
  viewRotation,
  visibleWorldRect,
  worldToScreen,
  wrapAngle,
  zoomAbout,
} from './mapMath';
import type { DrawState, MapView, Pt } from './mapMath';

const view = (over: Partial<MapView> = {}): MapView => ({
  cx: 100,
  cz: 200,
  rotation: 0,
  mPerPx: 2,
  ...over,
});

describe('worldToScreen / screenToWorld', () => {
  it('puts the view centre at the screen centre', () => {
    expect(worldToScreen(view(), 100, 200, 180, 180)).toEqual({ x: 90, y: 90 });
  });

  it('north up: east is right, south is down, scaled by metres per pixel', () => {
    const p = worldToScreen(view(), 120, 240, 180, 180);
    expect(p.x).toBeCloseTo(100);
    expect(p.y).toBeCloseTo(110);
  });

  it.each([0, 0.7, -2.1, Math.PI])('round-trips with rotation %f', (rotation) => {
    const v = view({ rotation });
    const s = worldToScreen(v, 133.3, 177.7, 300, 200);
    const w = screenToWorld(v, s.x, s.y, 300, 200);
    expect(w.x).toBeCloseTo(133.3, 6);
    expect(w.z).toBeCloseTo(177.7, 6);
  });
});

describe('rotation modes', () => {
  // heading: 0 = facing south (+z), π/2 = east, π = north
  it.each([
    ['south', 0],
    ['east', Math.PI / 2],
    ['north', Math.PI],
    ['west', -Math.PI / 2],
  ])('rotate mode puts the player facing %s at the top of the screen', (_n, heading) => {
    const rotation = viewRotation('rotate', heading);
    const v = view({ rotation, cx: 0, cz: 0, mPerPx: 1 });
    // A point 10 m ahead of the player.
    const ahead = worldToScreen(v, Math.sin(heading) * 10, Math.cos(heading) * 10, 100, 100);
    expect(ahead.x).toBeCloseTo(50, 6);
    expect(ahead.y).toBeCloseTo(40, 6);
    expect(headingScreenAngle(heading, rotation)).toBeCloseTo(0, 6);
  });

  it('north-up keeps rotation 0 and turns the player arrow with the heading', () => {
    expect(viewRotation('north', 1.234)).toBe(0);
    expect(headingScreenAngle(Math.PI / 2, 0)).toBeCloseTo(Math.PI / 2); // east -> points right
    expect(headingScreenAngle(0, 0)).toBeCloseTo(Math.PI); // south -> points down
    expect(headingScreenAngle(Math.PI, 0)).toBeCloseTo(0); // north -> points up
  });

  it('the compass needle always points at true north on screen', () => {
    for (const heading of [0, 0.5, 2, -1.3, Math.PI]) {
      const rotation = viewRotation('rotate', heading);
      const v = view({ rotation, cx: 0, cz: 0, mPerPx: 1 });
      const n = worldToScreen(v, 0, -10, 100, 100); // 10 m north of the player
      const angle = Math.atan2(n.x - 50, -(n.y - 50));
      expect(wrapAngle(angle - northScreenAngle(rotation))).toBeCloseTo(0, 6);
    }
  });
});

describe('wrapAngle / zoom helpers', () => {
  it('wraps into (-π, π]', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(-3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(0.2)).toBeCloseTo(0.2);
  });
  it('nearestZoomIndex snaps to a level', () => {
    expect(nearestZoomIndex(0.7)).toBe(0);
    expect(nearestZoomIndex(1.7)).toBe(1);
    expect(nearestZoomIndex(10)).toBe(2);
  });
  it('zoomAbout keeps the world point under the cursor fixed and clamps', () => {
    const v = view({ rotation: 0.5 });
    const before = screenToWorld(v, 40, 60, 200, 200);
    const z = zoomAbout(v, 0.5, 40, 60, 200, 200);
    expect(z.mPerPx).toBe(1);
    const after = screenToWorld(z, 40, 60, 200, 200);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.z).toBeCloseTo(before.z, 6);
    expect(zoomAbout(v, 1e-6, 0, 0, 200, 200).mPerPx).toBe(0.25);
    expect(zoomAbout(v, 1e6, 0, 0, 200, 200).mPerPx).toBe(8);
  });
  it('panBy drags the map with the pointer', () => {
    const v = view({ rotation: 0.9 });
    const grabbed = screenToWorld(v, 50, 50, 200, 200);
    const moved = panBy(v, 30, -12);
    const s = worldToScreen(moved, grabbed.x, grabbed.z, 200, 200);
    expect(s.x).toBeCloseTo(80, 6);
    expect(s.y).toBeCloseTo(38, 6);
  });
});

const flat = (segs: Pt[][]) => segs.map((s) => s.map((p) => p.map((n) => +n.toFixed(6))));

describe('clipPolylineToCircle', () => {
  it('keeps a fully inside polyline whole', () => {
    const pts: Pt[] = [
      [0, 0],
      [3, 0],
      [3, 4],
    ];
    expect(clipPolylineToCircle(pts, 0, 0, 10)).toEqual([pts]);
  });

  it('drops a fully outside polyline', () => {
    expect(
      clipPolylineToCircle(
        [
          [20, 0],
          [30, 5],
        ],
        0,
        0,
        10,
      ),
    ).toEqual([]);
  });

  it('cuts a crossing segment at the circle', () => {
    const r = clipPolylineToCircle(
      [
        [-20, 0],
        [20, 0],
      ],
      0,
      0,
      10,
    );
    expect(flat(r)).toEqual([
      [
        [-10, 0],
        [10, 0],
      ],
    ]);
  });

  it('splits into pieces when the route leaves and re-enters', () => {
    const r = clipPolylineToCircle(
      [
        [0, 0],
        [20, 0], // leaves at x = 10
        [20, 5],
        [0, 5], // re-enters ~ x = 8.66
      ],
      0,
      0,
      10,
    );
    expect(r).toHaveLength(2);
    expect(r[0]![0]).toEqual([0, 0]);
    expect(r[0]![r[0]!.length - 1]![0]).toBeCloseTo(10);
    expect(r[1]![0]![0]).toBeCloseTo(Math.sqrt(75), 5);
    expect(r[1]![r[1]!.length - 1]).toEqual([0, 5]);
  });

  it('handles degenerate and short input', () => {
    expect(clipPolylineToCircle([], 0, 0, 5)).toEqual([]);
    expect(clipPolylineToCircle([[1, 1]], 0, 0, 5)).toEqual([]);
    expect(
      clipPolylineToCircle(
        [
          [1, 1],
          [1, 1],
        ],
        0,
        0,
        5,
      ),
    ).toHaveLength(1);
  });
});

describe('clipPolylineToRect', () => {
  const rect = { minX: 0, minZ: 0, maxX: 10, maxZ: 10 };
  it('clips to the rectangle', () => {
    const r = clipPolylineToRect(
      [
        [-5, 5],
        [15, 5],
      ],
      rect,
    );
    expect(flat(r)).toEqual([
      [
        [0, 5],
        [10, 5],
      ],
    ]);
  });
  it('drops segments entirely outside and keeps joined runs', () => {
    const r = clipPolylineToRect(
      [
        [1, 1],
        [5, 5],
        [8, 2],
        [20, 20],
        [30, 30],
      ],
      rect,
    );
    expect(r).toHaveLength(1);
    expect(r[0]!.slice(0, 3)).toEqual([
      [1, 1],
      [5, 5],
      [8, 2],
    ]);
  });
});

describe('edgeIndicator', () => {
  const circle = { kind: 'circle', r: 90 } as const;
  it('pins on the target when inside', () => {
    const i = edgeIndicator(30, 0, circle, 10);
    expect(i.onMap).toBe(true);
    expect(i.x).toBe(30);
  });
  it('pushes an off-map target to the rim, pointing at it', () => {
    const i = edgeIndicator(0, -400, circle, 10);
    expect(i.onMap).toBe(false);
    expect(i.x).toBeCloseTo(0);
    expect(i.y).toBeCloseTo(-80);
    expect(i.angle).toBeCloseTo(0); // straight up
    const e = edgeIndicator(500, 0, circle, 10);
    expect(e.angle).toBeCloseTo(Math.PI / 2);
    expect(Math.hypot(e.x, e.y)).toBeCloseTo(80);
  });
  it('works for a rectangle', () => {
    const i = edgeIndicator(1000, 100, { kind: 'rect', hw: 200, hh: 100 }, 20);
    expect(i.onMap).toBe(false);
    expect(i.x).toBeCloseTo(180);
    expect(i.y).toBeCloseTo(18);
  });
  it('handles a target at the centre', () => {
    expect(edgeIndicator(0, 0, circle, 10).onMap).toBe(true);
  });
});

describe('needsRedraw', () => {
  const base: DrawState = {
    x: 0,
    z: 0,
    heading: 1,
    mPerPx: 1.6,
    mode: 'rotate',
    width: 180,
    height: 180,
    dpr: 2,
    route: undefined,
    destX: null,
    destZ: null,
    version: 0,
  };
  it('always draws the first frame', () => {
    expect(needsRedraw(null, base)).toBe(true);
  });
  it('skips frames when nothing noticeable changed', () => {
    expect(needsRedraw(base, { ...base, x: 0.2, heading: 1.004 })).toBe(false);
  });
  it('redraws on a noticeable move or turn (also across the ±π wrap)', () => {
    expect(needsRedraw(base, { ...base, z: 1 })).toBe(true);
    expect(needsRedraw(base, { ...base, heading: 1.02 })).toBe(true);
    expect(
      needsRedraw({ ...base, heading: Math.PI - 0.001 }, { ...base, heading: -Math.PI + 0.001 }),
    ).toBe(false);
  });
  it('redraws on discrete changes', () => {
    expect(needsRedraw(base, { ...base, mPerPx: 3.2 })).toBe(true);
    expect(needsRedraw(base, { ...base, mode: 'north' })).toBe(true);
    expect(needsRedraw(base, { ...base, route: [] })).toBe(true);
    expect(needsRedraw(base, { ...base, destX: 1, destZ: 2 })).toBe(true);
    expect(needsRedraw(base, { ...base, version: 1 })).toBe(true);
  });
});

describe('static map sizing', () => {
  const b = { minX: -1000, minZ: -900, maxX: 1050, maxZ: 800 }; // 2050 × 1700 m
  it('keeps the requested scale when it fits', () => {
    expect(chooseStaticScale(b, 1)).toBe(1);
  });
  it('shrinks the 2× request to stay within the bounds', () => {
    const s = chooseStaticScale(b, 2);
    expect(s).toBeLessThan(2);
    expect(2050 * s).toBeLessThanOrEqual(4096.0001);
    expect(2050 * s * 1700 * s).toBeLessThanOrEqual(12_000_000.001);
  });
  it('visibleWorldRect clips to the bounds', () => {
    expect(visibleWorldRect(0, 0, 50, b)).toEqual({ minX: -50, minZ: -50, maxX: 50, maxZ: 50 });
    expect(visibleWorldRect(1040, 0, 50, b)?.maxX).toBe(1050);
    expect(visibleWorldRect(5000, 0, 50, b)).toBeNull();
  });
});
