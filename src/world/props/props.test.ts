import { describe, expect, it } from 'vitest';
import { RealWorld } from '../RealWorld';
import { Terrain } from '../terrain';
import { emptyPropSet } from './placement';
import type { PropInstance } from './placement';
import { PROP_CAPACITY, PROP_QUALITY, PropField, writeMatrix } from './propCulling';
import { LAMP_HALF, propColliders } from './propColliders';
import { buildPropGeometries } from './propGeometry';
import { patchLampFragment, patchLampVertex } from './propMaterial';
import { parseProps } from './propsData';

const flat = new Terrain(
  { x0: -200, z0: -200, spacing: 400, width: 2, height: 2 },
  new Float32Array(4).fill(0),
);

const inst = (x: number, z: number, rank = 0, yaw = 0): PropInstance => ({
  x,
  z,
  y: 0,
  yaw,
  scale: 1,
  rank,
  mapped: false,
});

describe('parseProps', () => {
  it('reads valid records and drops malformed ones', () => {
    const p = parseProps({
      benches: [{ x: 1, z: 2, axis: 0.5 }, { x: 'a', z: 2 }, null],
      lamps: [{ x: 3, z: 4 }],
      busStops: [{ x: 5, z: 6, shelter: true, bench: false }],
      shelters: [{ x: 7, z: 8, axis: 0.1, length: 3, width: 1.4 }],
    });
    expect(p.benches).toEqual([{ x: 1, z: 2, axis: 0.5 }]);
    expect(p.lamps).toHaveLength(1);
    expect(p.busStops[0]).toMatchObject({ x: 5, shelter: true, covered: false, bench: false });
    expect(p.shelters).toHaveLength(1);
    expect(p.bins).toEqual([]);
  });

  it('gives empty lists for a missing or broken file', () => {
    expect(parseProps(null).lamps).toEqual([]);
    expect(parseProps('nope').benches).toEqual([]);
  });
});

describe('PropField', () => {
  const field = new PropField([inst(0, 0), inst(50, 0), inst(500, 0), inst(10, 0, 0.8)]);

  it('copies only instances within the radius', () => {
    const out = new Float32Array(16 * 10);
    expect(field.fill(0, 0, 60, 1, out, 10)).toBe(3);
    expect(field.fill(0, 0, 5, 1, out, 10)).toBe(1);
    expect(field.fill(500, 0, 5, 1, out, 10)).toBe(1);
  });

  it('thins by rank on lower density', () => {
    const out = new Float32Array(16 * 10);
    expect(field.fill(0, 0, 60, 0.5, out, 10)).toBe(2);
  });

  it('respects the buffer capacity', () => {
    const out = new Float32Array(16 * 10);
    expect(field.fill(0, 0, 60, 1, out, 2)).toBe(2);
  });

  it('writes a yaw/translation matrix', () => {
    const out = new Float32Array(16);
    writeMatrix(out, 0, { ...inst(3, 4), y: 1, yaw: Math.PI / 2, scale: 2 });
    // Local +z maps to world +x for yaw = π/2; translation sits at the end.
    expect(out[8]).toBeCloseTo(2);
    expect(out[10]).toBeCloseTo(0);
    expect([out[12], out[13] ?? 0, out[14]]).toEqual([3, expect.closeTo(0.96, 2), 4]);
  });

  it('draws fewer props on Low than on High', () => {
    for (const kind of Object.keys(PROP_QUALITY.high) as (keyof typeof PROP_QUALITY.high)[]) {
      expect(PROP_QUALITY.low[kind].radius).toBeLessThanOrEqual(PROP_QUALITY.high[kind].radius);
      expect(PROP_QUALITY.low[kind].density).toBeLessThanOrEqual(PROP_QUALITY.high[kind].density);
    }
    expect(PROP_QUALITY.low.bench.radius).toBeLessThan(PROP_QUALITY.high.bench.radius);
    expect(Object.values(PROP_CAPACITY).every((c) => c > 0)).toBe(true);
  });
});

describe('prop colliders', () => {
  const set = emptyPropSet();
  set.lamp.push(inst(10, 0));
  set.shelter.push(inst(30, 0));
  const world = new RealWorld(flat, propColliders(set));

  it('stops the player at a lamp post', () => {
    const end = world.resolveCollision({ x: 8, z: 0 }, { x: 12, z: 0 }, 0.4);
    expect(end.x).toBeLessThan(10 - LAMP_HALF);
  });

  it('never blocks the camera', () => {
    expect(world.cameraObstruction({ x: 0, y: 2, z: 0 }, { x: 20, y: 2, z: 0 })).toBeNull();
    expect(world.cameraObstruction({ x: 20, y: 1, z: 0 }, { x: 40, y: 1, z: 0 })).toBeNull();
  });

  it('lets the player step into a shelter from the front but not through its back wall', () => {
    // Shelter at x=30 facing +z: front is z > 0, back wall at z ≈ −0.75.
    const front = world.resolveCollision({ x: 30, z: 3 }, { x: 30, z: 0 }, 0.4);
    expect(front.z).toBeCloseTo(0, 1);
    const through = world.resolveCollision({ x: 30, z: 0 }, { x: 30, z: -3 }, 0.4);
    expect(through.z).toBeGreaterThan(-0.75);
  });
});

describe('prop geometry and lamp shader', () => {
  it('builds six low-poly geometries with glow data', () => {
    const geos = buildPropGeometries();
    let tris = 0;
    for (const g of Object.values(geos)) {
      expect(g.getAttribute('aGlow')).toBeDefined();
      expect(g.getAttribute('color')).toBeDefined();
      expect(g.getAttribute('position').count).toBe(g.getAttribute('aGlow').count);
      tris += g.getAttribute('position').count / 3;
    }
    expect(Object.keys(geos)).toHaveLength(6);
    // Each prop stays cheap (instanced hundreds of times).
    for (const g of Object.values(geos))
      expect(g.getAttribute('position').count / 3).toBeLessThan(200);
    expect(tris).toBeLessThan(600);
  });

  it('patches the toon shader without losing its includes', () => {
    const vs = patchLampVertex('#include <common>\n#include <begin_vertex>\n');
    expect(vs).toContain('attribute vec2 aGlow');
    expect(vs).toContain('vGlow = aGlow');
    const fs = patchLampFragment(
      '#include <common>\n#include <emissivemap_fragment>\n#include <opaque_fragment>\n',
    );
    expect(fs).toContain('uniform float uNight');
    expect(fs).toContain('totalEmissiveRadiance');
    expect(fs).toContain('gl_FragColor');
  });
});
