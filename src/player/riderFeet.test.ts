import { describe, expect, it } from 'vitest';
import { CRANK, crankArmAngle, pedalOffset } from '../modes/bikeCrank';
import { BIKE_MODEL_SCALE } from '../modes/bikeView';
import { CHARACTER_SCALE } from './characters';
import { crankAngle } from './riderPose';
import {
  LEG,
  PEDAL_HALF_THICKNESS,
  footContact,
  legReach,
  pedalTarget,
  riderLegs,
} from './riderFeet';

const SIDES = [1, -1] as const;
const TURN = 128;

/** Foot-to-pedal distance in metres (world scale), for a leg posed by `legReach`. */
function gapMetres(side: 1 | -1, crank: number): number {
  const p = pedalTarget(side, crank);
  const f = footContact(legReach(side, crank));
  return Math.hypot(p.y - f.y, p.z - f.z) * CHARACTER_SCALE;
}

describe('feet on the pedals', () => {
  it('keeps each sole on its pedal over a full crank turn, forward and in reverse', () => {
    for (const dir of [1, -1]) {
      for (const side of SIDES) {
        let worst = 0;
        // Drive it like the game does: from the (signed) wheel angle.
        for (let i = 0; i <= TURN; i++) {
          const wheel = (dir * (i / TURN) * Math.PI * 2) / 0.55;
          worst = Math.max(worst, gapMetres(side, crankAngle(wheel)));
        }
        expect(worst).toBeLessThan(0.02);
      }
    }
  });

  it('puts the target on top of the pedal the bike draws', () => {
    for (const side of SIDES) {
      for (const c of [-2, 0, 1, 3.5]) {
        const p = pedalTarget(side, c);
        const e = pedalOffset(crankArmAngle(side, c));
        // Back to the bike-model frame: the rider root is at the seat height, seatBack behind.
        const by = (p.y * CHARACTER_SCALE + 0.5 + 0.94 * (BIKE_MODEL_SCALE - 1)) / BIKE_MODEL_SCALE;
        const bz = (p.z * CHARACTER_SCALE - 0.3) / BIKE_MODEL_SCALE;
        expect(by).toBeCloseTo(CRANK.bbY + e.y + PEDAL_HALF_THICKNESS, 9);
        expect(bz).toBeCloseTo(CRANK.bbZ + e.z, 9);
      }
    }
  });

  it('stays natural: modest stretch, legs angled forward, no flips', () => {
    for (const side of SIDES) {
      let prev = legReach(side, 0).pitch;
      for (let i = 1; i <= TURN; i++) {
        const r = legReach(side, (i / TURN) * Math.PI * 2);
        expect(r.stretch).toBeGreaterThan(0.8);
        expect(r.stretch).toBeLessThan(1.3);
        // Negative pitch = foot forward of the hip, as when pedalling.
        expect(r.pitch).toBeLessThan(0.02);
        expect(r.pitch).toBeGreaterThan(-0.6);
        // Smooth from step to step (no wrap-around jumps).
        expect(Math.abs(r.pitch - prev)).toBeLessThan(0.05);
        prev = r.pitch;
      }
    }
  });

  it('moves the legs in opposite phase: one is half a turn behind the other', () => {
    for (const c of [0, 0.8, 2.4]) {
      const l = legReach(1, c);
      const r = legReach(-1, c + Math.PI);
      expect(l.pitch).toBeCloseTo(r.pitch, 12);
      expect(l.stretch).toBeCloseTo(r.stretch, 12);
    }
  });

  it('blends with the riding weight and holds still when the crank does', () => {
    const off = riderLegs(1.3, 0);
    for (const leg of [off.left, off.right]) {
      expect(leg.pitch).toBeCloseTo(0, 12);
      expect(leg.stretch).toBe(1);
    }
    const on = riderLegs(1.3, 1);
    expect(on.left).toEqual(legReach(1, 1.3));
    const half = riderLegs(1.3, 0.5);
    expect(half.left.pitch).toBeCloseTo(on.left.pitch / 2, 12);
    expect(half.left.stretch).toBeCloseTo((1 + on.left.stretch) / 2, 12);
    // Pure function of the crank angle: the same input gives the same pose (nothing accumulates).
    expect(riderLegs(1.3, 1)).toEqual(on);
  });

  it('reaches the sole at rest: pitch 0 and stretch 1 put the contact on the ground plane', () => {
    const f = footContact({ pitch: 0, stretch: 1 });
    expect(f.y).toBeCloseTo(LEG.soleY, 12);
    expect(f.z).toBeCloseTo(LEG.contactZ, 12);
  });
});
