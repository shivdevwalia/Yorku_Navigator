import { describe, expect, it } from 'vitest';
import { latLonToLocal } from '../core/geo';
import { screenToWorld, worldToScreen } from '../ui/minimap/mapMath';
import {
  MAX_M_PER_PX,
  MIN_M_PER_PX,
  applyMapKey,
  clampPopup,
  walkwayStyle,
  boundsOfPoints,
  fitView,
  geolocateToCampus,
  labelMinArea,
  wheelZoom,
} from './view2d';

const W = 800;
const H = 600;

describe('fitView', () => {
  it('fits the bounds inside the viewport, centred', () => {
    const b = { minX: -500, maxX: 500, minZ: -300, maxZ: 300 };
    const v = fitView(b, W, H);
    const tl = worldToScreen(v, b.minX, b.minZ, W, H);
    const br = worldToScreen(v, b.maxX, b.maxZ, W, H);
    expect(tl.x).toBeGreaterThanOrEqual(0);
    expect(tl.y).toBeGreaterThanOrEqual(0);
    expect(br.x).toBeLessThanOrEqual(W);
    expect(br.y).toBeLessThanOrEqual(H);
    expect(v.cx).toBe(0);
    expect(v.cz).toBe(0);
  });
  it('boundsOfPoints pads and handles empty input', () => {
    expect(
      boundsOfPoints(
        [
          [0, 0],
          [10, 20],
        ],
        5,
      ),
    ).toEqual({ minX: -5, minZ: -5, maxX: 15, maxZ: 25 });
    expect(boundsOfPoints([]).minX).toBeLessThan(0);
  });
});

describe('keyboard and wheel', () => {
  const home = fitView({ minX: -500, maxX: 500, minZ: -300, maxZ: 300 }, W, H);
  it('arrow keys pan in the pressed direction', () => {
    expect(applyMapKey(home, 'ArrowRight', W, H, home)!.cx).toBeGreaterThan(home.cx);
    expect(applyMapKey(home, 'ArrowLeft', W, H, home)!.cx).toBeLessThan(home.cx);
    expect(applyMapKey(home, 'ArrowUp', W, H, home)!.cz).toBeLessThan(home.cz); // north is -z
    expect(applyMapKey(home, 'ArrowDown', W, H, home)!.cz).toBeGreaterThan(home.cz);
  });
  it('+ / - zoom about the centre; 0 resets; other keys are ignored', () => {
    const zi = applyMapKey(home, '+', W, H, home)!;
    expect(zi.mPerPx).toBeLessThan(home.mPerPx);
    expect(zi.cx).toBeCloseTo(home.cx);
    expect(applyMapKey(home, '-', W, H, home)!.mPerPx).toBeGreaterThan(home.mPerPx);
    expect(applyMapKey(zi, '0', W, H, home)).toBe(home);
    expect(applyMapKey(home, 'a', W, H, home)).toBeNull();
  });
  it('wheel zoom keeps the point under the cursor fixed and clamps', () => {
    const before = screenToWorld(home, 200, 150, W, H);
    const v = wheelZoom(home, -120, 200, 150, W, H);
    const after = screenToWorld(v, 200, 150, W, H);
    expect(after.x).toBeCloseTo(before.x, 5);
    expect(after.z).toBeCloseTo(before.z, 5);
    let z = home;
    for (let i = 0; i < 200; i++) z = wheelZoom(z, -300, 400, 300, W, H);
    expect(z.mPerPx).toBe(MIN_M_PER_PX);
    for (let i = 0; i < 200; i++) z = wheelZoom(z, 300, 400, 300, W, H);
    expect(z.mPerPx).toBe(MAX_M_PER_PX);
  });
});

describe('geolocation → campus', () => {
  it('converts a fix inside the campus box with geo.ts', () => {
    const p = geolocateToCampus(43.7735, -79.5019)!;
    const ref = latLonToLocal(43.7735, -79.5019);
    expect(p.x).toBeCloseTo(ref.x);
    expect(p.z).toBeCloseTo(ref.z);
  });
  it('rejects fixes outside the box or invalid', () => {
    expect(geolocateToCampus(43.65, -79.38)).toBeNull(); // downtown Toronto
    expect(geolocateToCampus(NaN, -79.5)).toBeNull();
  });
});

describe('labels', () => {
  it('show more labels as you zoom in', () => {
    expect(labelMinArea(0.5)).toBeLessThan(labelMinArea(2));
    expect(labelMinArea(6)).toBe(Infinity);
  });
});

describe('clampPopup (MAP-11)', () => {
  it('stays inside the area at the bottom-right corner', () => {
    const p = clampPopup(790, 590, 180, 200, 800, 600);
    expect(p.left + 180).toBeLessThanOrEqual(792);
    expect(p.top + 200).toBeLessThanOrEqual(592);
    expect(p.left).toBeGreaterThanOrEqual(8);
    expect(p.top).toBeGreaterThanOrEqual(8);
  });
  it('opens at the point when there is room', () => {
    expect(clampPopup(100, 100, 180, 200, 800, 600)).toEqual({ left: 100, top: 100 });
  });
  it('a popup bigger than the area is pinned to the margin', () => {
    expect(clampPopup(50, 50, 500, 500, 300, 300)).toEqual({ left: 8, top: 8 });
  });
});

describe('walkwayStyle (MAP-13)', () => {
  it('is calmer when zoomed out', () => {
    expect(walkwayStyle(0.8)).toBe('dashed');
    expect(walkwayStyle(2)).toBe('faint');
    expect(walkwayStyle(6)).toBe('hidden');
  });
});
