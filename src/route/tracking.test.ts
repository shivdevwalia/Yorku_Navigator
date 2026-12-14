import { describe, expect, it } from 'vitest';
import {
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

describe('hasArrived', () => {
  it('uses a 12 m radius by default', () => {
    expect(hasArrived({ x: 0, z: 0 }, { x: 11, z: 0 })).toBe(true);
    expect(hasArrived({ x: 0, z: 0 }, { x: 13, z: 0 })).toBe(false);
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
