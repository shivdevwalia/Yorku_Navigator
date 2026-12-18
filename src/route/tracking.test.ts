import { describe, expect, it } from 'vitest';
import {
  ARRIVAL_RADIUS,
  NoProgressDetector,
  OffRouteDetector,
  formatDistance,
  formatDuration,
  hasArrived,
  instructionText,
} from './tracking';

describe('OffRouteDetector', () => {
  it('ignores small deviations', () => {
    const d = new OffRouteDetector();
    for (let t = 0; t < 10000; t += 100) expect(d.update(20, t)).toBe(false);
  });

  it('requests a reroute only after 2 s beyond 25 m', () => {
    const d = new OffRouteDetector();
    expect(d.update(30, 0)).toBe(false);
    expect(d.update(30, 1500)).toBe(false);
    expect(d.update(30, 2100)).toBe(true);
  });

  it('resets the timer when the player comes back', () => {
    const d = new OffRouteDetector();
    d.update(30, 0);
    d.update(5, 1000);
    expect(d.update(30, 1500)).toBe(false);
    expect(d.update(30, 3400)).toBe(false);
    expect(d.update(30, 3600)).toBe(true);
  });

  it('throttles repeated reroutes', () => {
    const d = new OffRouteDetector();
    d.update(40, 0);
    expect(d.update(40, 2100)).toBe(true);
    // Still off route: needs another full 2 s (which also exceeds the 3 s cooldown by then).
    expect(d.update(40, 3000)).toBe(false);
    expect(d.update(40, 4000)).toBe(false);
    expect(d.update(40, 5200)).toBe(true);
  });
});

describe('NoProgressDetector', () => {
  const at = (x: number) => ({ x, z: 0 });

  it('reroutes a player pushing against a wall for 4 s (lateral 0, no progress)', () => {
    const d = new NoProgressDetector();
    for (let t = 0; t < 4000; t += 100) expect(d.update(8, at(0), true, t)).toBe(false);
    expect(d.update(8, at(0.2), true, 4000)).toBe(true);
  });

  it('never fires while the player stands still on purpose', () => {
    const d = new NoProgressDetector();
    for (let t = 0; t < 20000; t += 100) expect(d.update(8, at(0), false, t)).toBe(false);
  });

  it('progress along the route or real movement restarts the clock', () => {
    const d = new NoProgressDetector();
    d.update(0, at(0), true, 0);
    expect(d.update(2, at(0), true, 3000)).toBe(false); // 2 m along
    expect(d.update(2, at(0), true, 6500)).toBe(false); // 3.5 s since
    expect(d.update(2, at(3), true, 6900)).toBe(false); // moved 3 m (e.g. sliding round a corner)
    expect(d.update(2, at(3), true, 10800)).toBe(false);
    expect(d.update(2, at(3), true, 11000)).toBe(true);
  });

  it('waits a full period (and the cooldown) before rerouting again, and resets on a new route', () => {
    const d = new NoProgressDetector();
    d.update(5, at(0), true, 0);
    expect(d.update(5, at(0), true, 4000)).toBe(true);
    expect(d.update(5, at(0), true, 5000)).toBe(false);
    expect(d.update(5, at(0), true, 8000)).toBe(true);
    d.reset();
    expect(d.update(0, at(0), true, 8100)).toBe(false); // the new route starts at 0 m
    expect(d.update(0, at(0), true, 11000)).toBe(false);
  });
});

describe('hasArrived', () => {
  it('uses the visit radius (6 m) by default, so spawning 8 m from a door is not arriving', () => {
    expect(ARRIVAL_RADIUS).toBe(6);
    expect(hasArrived({ x: 0, z: 0 }, { x: 5.5, z: 0 })).toBe(true);
    expect(hasArrived({ x: 0, z: 0 }, { x: 8, z: 0 })).toBe(false);
    expect(hasArrived({ x: 0, z: 0 }, { x: 3, z: 4 }, 5)).toBe(true);
  });
});

describe('formatting', () => {
  it('formats distances', () => {
    expect(formatDistance(7.4)).toBe('7 m');
    expect(formatDistance(43)).toBe('45 m');
    expect(formatDistance(1234)).toBe('1.2 km');
  });
  it('formats durations', () => {
    expect(formatDuration(20)).toBe('<1 min');
    expect(formatDuration(200)).toBe('3 min');
    expect(formatDuration(3900)).toBe('1 h 5 min');
  });
  it('words the instruction', () => {
    expect(instructionText('Turn left near Vari Hall', 40)).toBe(
      'In 40 m, turn left near Vari Hall',
    );
    expect(instructionText('Turn left near Vari Hall', 8)).toBe('Turn left near Vari Hall');
  });
});
