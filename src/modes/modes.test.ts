import { describe, expect, it } from 'vitest';
import { loadNavGraph } from '../core/navgraph';
import { durationForSpeed } from '../core/route';
import { fixtureNavGraphJson } from '../core/test-fixtures';
import {
  BIKE_BOOST,
  BIKE_CRUISE,
  BIKE_PIVOT_RATE,
  BIKE_REVERSE,
  applyCollisionLoss,
  initialBike,
  pivotRate,
  stepBike,
  steerLock,
  turningRadius,
} from './bike';
import {
  DRONE_MAX_Y,
  DRONE_MIN_AGL,
  applyLook,
  clampDroneY,
  droneDelta,
  droneSpeed,
} from './drone';
import { nextMode } from './modeTransitions';
import { nearSteps, stairsAhead } from './stepZones';
import { REAL_BIKE_SPEED, scaleRemaining, travelDuration } from './travelTime';

function run(
  seconds: number,
  input: { steer: number; throttle: number; boost: boolean },
  start = initialBike(0, 0, 0),
) {
  let s = start;
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) s = stepBike(s, input, dt);
  return s;
}

describe('bike kinematics', () => {
  it('accelerates gradually to cruise speed and not beyond', () => {
    const early = run(0.5, { steer: 0, throttle: 1, boost: false });
    expect(early.speed).toBeGreaterThan(0.5);
    expect(early.speed).toBeLessThan(BIKE_CRUISE);
    const late = run(10, { steer: 0, throttle: 1, boost: false });
    expect(late.speed).toBeCloseTo(BIKE_CRUISE, 1);
  });

  it('is generous: 11 m/s cruise reached in about 2 s, 16 m/s with Shift, stops in under a second', () => {
    expect(BIKE_CRUISE).toBeGreaterThanOrEqual(5.5 * 1.6); // at least 1.6× the old cruise
    expect(BIKE_BOOST).toBeGreaterThanOrEqual(8 * 1.6);
    expect(run(1.5, { steer: 0, throttle: 1, boost: false }).speed).toBeLessThan(BIKE_CRUISE);
    expect(run(2.1, { steer: 0, throttle: 1, boost: false }).speed).toBeCloseTo(BIKE_CRUISE, 1);
    const cruising = run(3, { steer: 0, throttle: 1, boost: false });
    const braked = run(0.9, { steer: 0, throttle: -1, boost: false }, cruising);
    expect(braked.speed).toBeLessThanOrEqual(0.05);
  });

  it('keeps tight enough turns for campus paths at the new speeds', () => {
    // Same radii as before the speed-up (the lock is scaled by the boost speed).
    expect(turningRadius(BIKE_CRUISE, 1)).toBeLessThan(5);
    expect(turningRadius(BIKE_BOOST, 1)).toBeLessThan(12);
  });

  it('reaches the boost speed with Shift', () => {
    expect(run(12, { steer: 0, throttle: 1, boost: true }).speed).toBeCloseTo(BIKE_BOOST, 1);
  });

  it('brakes harder than it coasts', () => {
    const fast = run(8, { steer: 0, throttle: 1, boost: false });
    const braked = run(1, { steer: 0, throttle: -1, boost: false }, fast);
    const coasted = run(1, { steer: 0, throttle: 0, boost: false }, fast);
    expect(braked.speed).toBeLessThan(coasted.speed);
    // Holding S after stopping backs up, slowly.
    expect(run(3, { steer: 0, throttle: -1, boost: false }, fast).speed).toBeLessThanOrEqual(0);
  });

  it('turns tightly when moving and has a radius; steering lock shrinks with speed', () => {
    const r = turningRadius(BIKE_CRUISE, 1);
    expect(r).toBeGreaterThan(3);
    expect(turningRadius(BIKE_CRUISE, 0)).toBe(Infinity);
    expect(steerLock(BIKE_BOOST)).toBeLessThan(steerLock(0));
  });

  it('pivots on the spot when stopped (MODE-05) but not once rolling', () => {
    const still = run(1, { steer: 1, throttle: 0, boost: false });
    expect(still.heading).toBeGreaterThan(1); // ~90° a second
    expect(Math.hypot(still.x, still.z)).toBeLessThan(1e-6); // without moving
    expect(pivotRate(0, -1)).toBeCloseTo(-BIKE_PIVOT_RATE);
    expect(pivotRate(BIKE_CRUISE, 1)).toBe(0);
    // Right (negative steer) pivots the other way.
    expect(run(1, { steer: -1, throttle: 0, boost: false }).heading).toBeLessThan(-1);
  });

  it('a bike pinned against a wall can turn away (W + A with collision stopping it each frame)', () => {
    let s = initialBike(0, 0, 0);
    const dt = 1 / 60;
    for (let t = 0; t < 1.5; t += dt) {
      const n = stepBike(s, { steer: 1, throttle: 1, boost: false }, dt);
      // Wall: the bike cannot move at all; collision loss kills the speed.
      s = { ...n, x: s.x, z: s.z, speed: applyCollisionLoss(n.speed, Math.abs(n.speed * dt), 0) };
    }
    expect(s.heading).toBeGreaterThan(1.5); // turned well away (the QA run got 0.13 rad in 3 s)
  });

  it('reverses slowly with S once stopped, and stops when S is released', () => {
    const fast = run(8, { steer: 0, throttle: 1, boost: false });
    // Braking first, then backing up.
    const braking = run(0.3, { steer: 0, throttle: -1, boost: false }, fast);
    expect(braking.speed).toBeGreaterThan(0);
    const back = run(3, { steer: 0, throttle: -1, boost: false });
    expect(back.speed).toBeCloseTo(-BIKE_REVERSE, 5);
    expect(back.z).toBeLessThan(-2); // heading 0 faces +z, so reversing goes to −z
    expect(back.z).toBeGreaterThan(-BIKE_REVERSE * 3);
    const released = run(1.5, { steer: 0, throttle: 0, boost: false }, back);
    expect(released.speed).toBe(0);
    const forwardAgain = run(1, { steer: 0, throttle: 1, boost: false }, back);
    expect(forwardAgain.speed).toBeGreaterThan(0);
    // Steering while reversing turns the bike the other way (like a real bike).
    const revTurn = run(1, { steer: 1, throttle: -1, boost: false }, back);
    expect(revTurn.heading).toBeLessThan(0);
  });

  it('does not roll backwards on a hill without input', () => {
    const s = stepBike(initialBike(0, 0, 0, 0.2), { steer: 0, throttle: 0, boost: false }, 1, 0.3);
    expect(s.speed).toBe(0);
  });

  it('follows a circle of about the predicted radius and leans into the turn', () => {
    const cruising = run(8, { steer: 0, throttle: 1, boost: false });
    let s = cruising;
    let maxLean = 0;
    const dt = 1 / 120;
    const h0 = s.heading;
    for (let t = 0; t < 1; t += dt) {
      s = stepBike(s, { steer: 1, throttle: 1, boost: false }, dt);
      maxLean = Math.max(maxLean, s.lean);
    }
    expect(s.heading).toBeGreaterThan(h0); // turned (positive heading = towards +x from +z)
    expect(maxLean).toBeGreaterThan(0.05);
    expect(maxLean).toBeLessThanOrEqual(0.42);
    const left = stepBike(
      stepBike(cruising, { steer: -1, throttle: 1, boost: false }, 0.2),
      { steer: -1, throttle: 1, boost: false },
      0.2,
    );
    expect(left.lean).toBeLessThan(0);
  });

  it('slows uphill and loses speed when blocked', () => {
    const flat = stepBike(initialBike(0, 0, 0, 5), { steer: 0, throttle: 0, boost: false }, 0.5, 0);
    const up = stepBike(initialBike(0, 0, 0, 5), { steer: 0, throttle: 0, boost: false }, 0.5, 0.1);
    expect(up.speed).toBeLessThan(flat.speed);
    expect(applyCollisionLoss(5, 0.1, 0.1)).toBe(5);
    expect(applyCollisionLoss(5, 0.1, 0.02)).toBeLessThan(2);
    expect(applyCollisionLoss(5, 0.1, 0)).toBe(0);
  });
});

describe('drone limits', () => {
  it('speed scales with height', () => {
    expect(droneSpeed(0)).toBeLessThan(droneSpeed(150));
    expect(droneSpeed(150)).toBeLessThan(droneSpeed(300));
    expect(droneSpeed(50, true)).toBe(droneSpeed(50) * 2);
  });

  it('keeps the drone between the minimum height above ground and the ceiling', () => {
    expect(clampDroneY(-5, 20)).toBe(20 + DRONE_MIN_AGL);
    expect(clampDroneY(1000, 20)).toBe(DRONE_MAX_Y);
    expect(clampDroneY(100, 20)).toBe(100);
  });

  it('moves relative to its yaw and normalises diagonals', () => {
    const s = { x: 0, y: 50, z: 0, yaw: 0, pitch: 0 };
    const fwd = droneDelta(s, { right: 0, forward: 1, up: 0, fast: false }, 50, 1);
    expect(fwd.z).toBeLessThan(0); // yaw 0 looks north (−z)
    expect(Math.abs(fwd.x)).toBeLessThan(1e-9);
    const diag = droneDelta(s, { right: 1, forward: 1, up: 0, fast: false }, 50, 1);
    expect(Math.hypot(diag.x, diag.z)).toBeCloseTo(droneSpeed(50), 5);
    expect(diag.x).toBeGreaterThan(0);
    expect(droneDelta(s, { right: 0, forward: 0, up: 1, fast: false }, 50, 1).y).toBeGreaterThan(0);
  });

  it('clamps pitch', () => {
    const s = applyLook({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, 0.3, 99);
    expect(s.pitch).toBeLessThanOrEqual(1.5);
    expect(s.yaw).toBeCloseTo(0.3);
  });
});

describe('mode transitions', () => {
  it('toggles bike and fly, returning to the ground mode', () => {
    let s = { mode: 'walk', ground: 'walk' } as ReturnType<typeof nextMode>;
    s = nextMode(s, 'toggleBike');
    expect(s.mode).toBe('bike');
    s = nextMode(s, 'toggleFly');
    expect(s).toEqual({ mode: 'fly', ground: 'bike' });
    s = nextMode(s, 'toggleFly');
    expect(s.mode).toBe('bike');
    s = nextMode(s, 'toggleBike');
    expect(s.mode).toBe('walk');
  });

  it('B from fly lands on the bike; dismount only affects the bike', () => {
    const fly = { mode: 'fly', ground: 'walk' } as const;
    expect(nextMode(fly, 'toggleBike').mode).toBe('bike');
    expect(nextMode(fly, 'dismount')).toEqual(fly);
    expect(nextMode({ mode: 'bike', ground: 'bike' }, 'dismount').mode).toBe('walk');
    expect(nextMode(fly, 'exitFly').mode).toBe('walk');
  });
});

describe('biking time', () => {
  const route = { length: 540, stepsLength: 0, duration: 400 };
  it('is faster than walking on flat routes, at a real riding pace (not the game bike)', () => {
    expect(REAL_BIKE_SPEED).toBe(5.5); // ~20 km/h: realistic displayed times (user decision)
    expect(BIKE_CRUISE).toBeGreaterThan(REAL_BIKE_SPEED); // the game bike is faster than life
    expect(travelDuration(route, 'bike')).toBeCloseTo(540 / 5.5, 5);
    expect(travelDuration(route, 'bike')).toBeLessThan(route.duration);
    expect(travelDuration(route, 'walk')).toBe(400);
  });
  it('walks the steps', () => {
    const t = travelDuration({ length: 540, stepsLength: 40, duration: 450 }, 'bike');
    expect(t).toBeCloseTo(500 / 5.5 + (40 / 1.35) * 1.2, 5);
    expect(durationForSpeed({ length: 540, stepsLength: 40 }, REAL_BIKE_SPEED)).toBeCloseTo(t, 9);
  });
  it('scales remaining time with the same ratio', () => {
    expect(scaleRemaining(200, route, 'walk')).toBe(200);
    expect(scaleRemaining(200, route, 'bike')).toBeCloseTo(
      (200 * travelDuration(route, 'bike')) / 400,
      5,
    );
  });
});

describe('step zones', () => {
  const graph = loadNavGraph(fixtureNavGraphJson).data;
  it('detects stairs near the A–E steps edge', () => {
    expect(nearSteps(graph, 50, 50)).toBe(true);
    expect(nearSteps(graph, 150, 0)).toBe(false);
  });
  it('looks ahead along the heading', () => {
    // 1.2 m before the edge, heading +x/+z diagonal
    expect(stairsAhead(graph, 49, 49, Math.PI / 4)).toBe(true);
    expect(stairsAhead(graph, 150, 0, 0)).toBe(false);
  });
});
