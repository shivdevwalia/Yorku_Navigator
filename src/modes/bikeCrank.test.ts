import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { crankAngle, riderPose } from '../player/riderPose';
import { bikeCrankAngle, CRANK, crankArmAngle, pedalOffset } from './bikeCrank';
import { buildFrameGeometry, poseCranks } from './bikeGeometry';
import type { CrankVertices } from './bikeGeometry';

/** Foot fore-aft offset (z) of a leg at pitch x: a negative pitch swings the foot forward. */
const footZ = (pitch: number) => -Math.sin(pitch);

describe('bike crank phase', () => {
  it('uses the same phase as the rider legs, reversing with the wheel and still when stopped', () => {
    for (const w of [-7, -1.3, 0, 0.4, 5.2]) expect(bikeCrankAngle(w)).toBe(crankAngle(w));
    expect(bikeCrankAngle(-2)).toBe(-bikeCrankAngle(2));
  });

  it('keeps the two arms opposite each other', () => {
    for (const c of [-3, 0, 0.7, 4]) {
      const l = pedalOffset(crankArmAngle(1, c));
      const r = pedalOffset(crankArmAngle(-1, c));
      expect(l.y).toBeCloseTo(-r.y, 12);
      expect(l.z).toBeCloseTo(-r.z, 12);
      expect(Math.hypot(l.y, l.z)).toBeCloseTo(CRANK.length, 12);
    }
  });

  it('moves each pedal fore and aft in step with its foot', () => {
    // Over a full turn the pedal z and the foot z are perfectly correlated, per side.
    for (const side of [1, -1] as const) {
      let dot = 0;
      let pp = 0;
      let ff = 0;
      for (let i = 0; i < 64; i++) {
        const c = (i / 64) * Math.PI * 2;
        const pose = riderPose(c, 1);
        const leg = side === 1 ? pose.legLeft : pose.legRight;
        const f = footZ(leg.x) - footZ(-0.5);
        const p = pedalOffset(crankArmAngle(side, c)).z;
        dot += f * p;
        pp += p * p;
        ff += f * f;
      }
      expect(dot / Math.sqrt(pp * ff)).toBeGreaterThan(0.99);
    }
  });

  it('turns the arm forward over the top as the crank angle grows (same sense as the wheels)', () => {
    // Right arm at the top at crank 0; a small increase moves its end forward (+z).
    expect(pedalOffset(crankArmAngle(-1, 0)).y).toBeCloseTo(CRANK.length, 12);
    expect(pedalOffset(crankArmAngle(-1, 0.1)).z).toBeGreaterThan(0);
    // Left arm at the bottom moves backwards then.
    expect(pedalOffset(crankArmAngle(1, 0.1)).z).toBeLessThan(0);
  });
});

describe('poseCranks', () => {
  const geo = buildFrameGeometry();
  const c = geo.userData.cranks as CrankVertices;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;

  const centre = (side: 1 | -1, pedal: 0 | 1) => {
    const m = new THREE.Vector3();
    let n = 0;
    for (let i = 0; i < c.count; i++) {
      if (c.side[i] !== side || c.pedal[i] !== pedal) continue;
      m.add(new THREE.Vector3().fromBufferAttribute(pos, c.start + i));
      n++;
    }
    return m.divideScalar(n);
  };

  it('keeps the moving vertices as the last contiguous range', () => {
    expect(c.start + c.count).toBe(pos.count);
    expect(c.count).toBeGreaterThan(0);
  });

  it('puts each pedal at its arm end and keeps it level, at any angle', () => {
    for (const crank of [0, 0.9, 2.5, -1.7]) {
      poseCranks(geo, crank);
      for (const side of [1, -1] as const) {
        const e = pedalOffset(crankArmAngle(side, crank));
        const p = centre(side, 1);
        expect(p.x).toBeCloseTo(side * CRANK.pedalX, 5);
        expect(p.y).toBeCloseTo(CRANK.bbY + e.y, 5);
        expect(p.z).toBeCloseTo(CRANK.bbZ + e.z, 5);
        // Arm midpoint halfway along the arm.
        const a = centre(side, 0);
        expect(a.y).toBeCloseTo(CRANK.bbY + e.y / 2, 5);
        expect(a.z).toBeCloseTo(CRANK.bbZ + e.z / 2, 5);
      }
      // Level pedals: every pedal normal stays axis-aligned (top faces point straight up).
      for (let i = 0; i < c.count; i++) {
        if (!c.pedal[i]) continue;
        const n = new THREE.Vector3().fromBufferAttribute(nor, c.start + i);
        const big = Math.max(Math.abs(n.x), Math.abs(n.y), Math.abs(n.z));
        expect(big).toBeCloseTo(1, 5);
      }
    }
  });

  it('does not move the static frame', () => {
    poseCranks(geo, 0);
    const before = Array.from(pos.array.slice(0, c.start * 3));
    poseCranks(geo, 1.234);
    expect(Array.from(pos.array.slice(0, c.start * 3))).toEqual(before);
  });
});
