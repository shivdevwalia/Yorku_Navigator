import { describe, expect, it } from 'vitest';
import { blendPose, buildIntroPath, dist3 } from './introPath';
import type { Waypoint } from './introPath';
import { INTRO_SEEN_KEY, decideIntro, markIntroSeen, readIntroSeen } from './introRules';
import { INTRO_STOPS, buildIntroWaypoints } from './introStops';
import type { StopBuilding } from './introStops';
import {
  INTRO_DURATION,
  flightProgress,
  nearForAltitude,
  skipProgress,
  titleOpacity,
} from './introTimeline';

const wp = (x: number, y: number, z: number): Waypoint => ({
  pos: { x, y, z },
  look: { x: x + 10, y: 0, z },
});

describe('introPath', () => {
  const path = buildIntroPath([wp(0, 100, 0), wp(100, 80, 50), wp(200, 90, -40), wp(250, 10, 0)]);

  it('starts and ends exactly on the first and last waypoints', () => {
    const a = path.sample(0);
    const b = path.sample(1);
    expect(a.pos).toEqual({ x: 0, y: 100, z: 0 });
    expect(b.pos.x).toBeCloseTo(250, 6);
    expect(b.pos.y).toBeCloseTo(10, 6);
    expect(b.look.x).toBeCloseTo(260, 6);
  });

  it('passes through every waypoint at the reported progress', () => {
    const input = [wp(0, 100, 0), wp(100, 80, 50), wp(200, 90, -40), wp(250, 10, 0)];
    path.waypointU.forEach((u, i) => {
      expect(dist3(path.sample(u).pos, input[i]!.pos)).toBeLessThan(0.5);
    });
    expect(path.waypointU[0]).toBe(0);
    expect(path.waypointU[3]).toBeCloseTo(1, 6);
  });

  it('is continuous: equal progress steps move a similar distance', () => {
    const n = 400;
    let prev = path.sample(0).pos;
    const steps: number[] = [];
    for (let i = 1; i <= n; i++) {
      const p = path.sample(i / n).pos;
      steps.push(dist3(prev, p));
      prev = p;
    }
    const mean = path.length / n;
    for (const s of steps) expect(Math.abs(s - mean)).toBeLessThan(mean * 0.25);
  });

  it('handles a single waypoint', () => {
    const p = buildIntroPath([wp(1, 2, 3)]);
    expect(p.sample(0.5).pos).toEqual({ x: 1, y: 2, z: 3 });
  });

  it('blends poses linearly', () => {
    const m = blendPose(wp(0, 0, 0), wp(10, 20, 30), 0.5);
    expect(m.pos).toEqual({ x: 5, y: 10, z: 15 });
  });
});

describe('introTimeline', () => {
  it('flight progress eases from 0 to 1 and is at rest at both ends', () => {
    expect(flightProgress(0)).toBe(0);
    expect(flightProgress(INTRO_DURATION)).toBe(1);
    expect(flightProgress(INTRO_DURATION * 2)).toBe(1);
    expect(flightProgress(0.1)).toBeLessThan(0.001);
    expect(1 - flightProgress(INTRO_DURATION - 0.1)).toBeLessThan(0.001);
    expect(flightProgress(INTRO_DURATION / 2)).toBeCloseTo(0.5, 6);
  });

  it('title is hidden at the start and the end, visible in the middle', () => {
    expect(titleOpacity(0)).toBe(0);
    expect(titleOpacity(3)).toBe(1);
    expect(titleOpacity(INTRO_DURATION)).toBe(0);
    expect(titleOpacity(INTRO_DURATION - 3.75)).toBeGreaterThan(0);
    expect(titleOpacity(INTRO_DURATION - 3.75)).toBeLessThan(1);
  });

  it('skip glide takes 0.6 s', () => {
    expect(skipProgress(0)).toBe(0);
    expect(skipProgress(0.3)).toBeCloseTo(0.5, 6);
    expect(skipProgress(0.6)).toBe(1);
  });

  it('near plane grows with altitude and stays tight at street level', () => {
    expect(nearForAltitude(5)).toBe(0.5);
    expect(nearForAltitude(1000)).toBe(6);
    expect(nearForAltitude(170)).toBeGreaterThan(nearForAltitude(100));
  });
});

describe('decideIntro', () => {
  const base = { search: '', seen: false, reducedMotion: false };
  it('plays on the first visit', () => {
    expect(decideIntro(base)).toEqual({ play: true, reason: 'first-visit' });
  });
  it('skips once seen, unless ?intro=1', () => {
    expect(decideIntro({ ...base, seen: true }).play).toBe(false);
    expect(decideIntro({ ...base, seen: true, search: '?intro=1' }).play).toBe(true);
  });
  it('?intro=0 always skips', () => {
    expect(decideIntro({ ...base, search: '?intro=0' }).play).toBe(false);
  });
  it('skips for deep links (?to / ?from)', () => {
    expect(decideIntro({ ...base, search: '?to=VH' })).toEqual({
      play: false,
      reason: 'deep-link',
    });
    expect(decideIntro({ ...base, search: '?from=Ross' }).play).toBe(false);
    expect(decideIntro({ ...base, search: '?to=' }).play).toBe(true); // empty value is no deep link
    expect(decideIntro({ ...base, search: '?debug&stepfree=1' }).play).toBe(true);
  });
  it('?intro=1 overrides a deep link', () => {
    expect(decideIntro({ ...base, search: '?to=VH&intro=1' }).play).toBe(true);
  });
  it('reduced motion always skips, even with ?intro=1', () => {
    expect(decideIntro({ ...base, reducedMotion: true }).play).toBe(false);
    expect(decideIntro({ ...base, reducedMotion: true, search: '?intro=1' }).play).toBe(false);
  });
});

describe('intro seen storage', () => {
  it('round-trips and tolerates broken storage', () => {
    const data = new Map<string, string>();
    const ok = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    expect(readIntroSeen(ok)).toBe(false);
    markIntroSeen(ok);
    expect(data.get(INTRO_SEEN_KEY)).toBe('1');
    expect(readIntroSeen(ok)).toBe(true);
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readIntroSeen(broken)).toBe(false);
    expect(() => markIntroSeen(broken)).not.toThrow();
    expect(readIntroSeen(null)).toBe(false);
  });
});

describe('buildIntroWaypoints', () => {
  const b = (id: string, x: number, z: number): StopBuilding => ({
    id,
    centroid: { x, z },
    base: 0,
    top: 15,
  });
  const buildings = INTRO_STOPS.map((s, i) => b(s.id, -800 + i * 160, 100 - i * 20));
  const end: Waypoint = { pos: { x: -120, y: 6, z: 100 }, look: { x: -120, y: 1.5, z: 94 } };
  const ground = () => 0;

  it('opens high and wide, frames every stop, and ends on the follow pose', () => {
    const wps = buildIntroWaypoints(buildings, { ground, end });
    expect(wps.length).toBe(INTRO_STOPS.length + 3); // opener + stops + swoop + end
    expect(wps[0]!.pos.y).toBeGreaterThan(150);
    expect(wps[wps.length - 1]).toBe(end);
    // The swoop waypoint sits above and behind the follow camera.
    expect(wps[wps.length - 2]!.pos.y).toBeGreaterThan(end.pos.y);
  });

  it('keeps clear of the ground and puts each camera near its landmark', () => {
    const wps = buildIntroWaypoints(buildings, { ground, end });
    INTRO_STOPS.forEach((s, i) => {
      const w = wps[i + 1]!;
      expect(w.pos.y).toBeGreaterThanOrEqual(22);
      const bld = buildings[i]!;
      expect(Math.hypot(w.pos.x - bld.centroid.x, w.pos.z - bld.centroid.z)).toBeCloseTo(
        s.standoff,
        3,
      );
      expect(w.look.x).toBe(bld.centroid.x);
    });
  });

  it('skips landmarks that are missing from the data', () => {
    const some = buildings.filter((_, i) => i % 2 === 0);
    const wps = buildIntroWaypoints(some, { ground, end });
    expect(wps.length).toBe(some.length + 3);
    expect(buildIntroWaypoints([], { ground, end })).toEqual([end]);
  });

  it('produces a path that ends exactly on the follow pose', () => {
    const path = buildIntroPath(buildIntroWaypoints(buildings, { ground, end }));
    const last = path.sample(1);
    expect(dist3(last.pos, end.pos)).toBeLessThan(1e-6);
    expect(dist3(last.look, end.look)).toBeLessThan(1e-6);
  });
});
