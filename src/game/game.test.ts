import buildingsRaw from '../../public/data/buildings.json?raw';
import { beforeAll, describe, expect, it } from 'vitest';
import { Terrain } from '../world/terrain';
import { parseWorldBuildings } from '../world/worldData';
import { ACHIEVEMENTS, isNight, newlyUnlocked } from './achievements';
import { MAX_TOASTS, TOAST_MS, pushToast } from './gameStore';
import { byCode, countedBuildings, isStation } from './catalog';
import { blockedByBuilding, collectNear, placeCollectibles } from './collectibles';
import { pointInBuilding } from './geometry';
import { completion } from './progress';
import { QUESTS, applyVisit, startQuest, stepTarget } from './quests';
import { emptySave, parseSave } from './save';
import type { GameBuilding } from './types';
import { VISIT_RADIUS, VisitTracker, isNearBuilding } from './visits';

let buildings: GameBuilding[] = [];

beforeAll(() => {
  const terrain = new Terrain(
    { x0: -5000, z0: -5000, spacing: 5000, width: 3, height: 3 },
    new Float32Array(9),
  );
  buildings = parseWorldBuildings(JSON.parse(buildingsRaw) as unknown, terrain).buildings;
});

const box = (
  id: string,
  x: number,
  z: number,
  extra: Partial<GameBuilding> = {},
): GameBuilding => ({
  id,
  name: id,
  named: true,
  code: null,
  buildingType: 'university',
  outline: [
    { x: x - 10, z: z - 10 },
    { x: x + 10, z: z - 10 },
    { x: x + 10, z: z + 10 },
    { x: x - 10, z: z + 10 },
  ],
  holes: [],
  centroid: { x, z },
  area: 400,
  entrances: [{ x: x + 10, z }],
  ...extra,
});

describe('visits', () => {
  it('needs ~1 s near an entrance and re-arms after leaving', () => {
    const b = box('a', 0, 0);
    const t = new VisitTracker([b]);
    expect(t.update(14, 0, 0.5)).toEqual([]);
    expect(t.update(14, 0, 0.6)).toEqual(['a']);
    expect(t.update(14, 0, 1)).toEqual([]); // still there: no repeat
    t.update(100, 100, 0.1);
    expect(t.update(14, 0, 1.1)).toEqual(['a']);
  });
  it('resets the dwell when the player walks away', () => {
    const t = new VisitTracker([box('a', 0, 0)]);
    t.update(14, 0, 0.8);
    t.update(100, 100, 0.1);
    expect(t.update(14, 0, 0.8)).toEqual([]);
  });
  it('radius is 6 m; courtyards count', () => {
    const b = box('a', 0, 0);
    expect(isNearBuilding(10 + VISIT_RADIUS - 0.1, 0, b)).toBe(true);
    expect(isNearBuilding(10 + VISIT_RADIUS + 0.5, 0, b)).toBe(false);
    const c = box('c', 0, 0, {
      holes: [
        [
          { x: -3, z: -3 },
          { x: 3, z: -3 },
          { x: 3, z: 3 },
          { x: -3, z: 3 },
        ],
      ],
    });
    expect(isNearBuilding(0, 0, c)).toBe(true);
    expect(isNearBuilding(0, 7, c)).toBe(false);
  });
  it('detects a visit to a real building at its first entrance', () => {
    const vh = byCode(buildings, 'VH')!;
    const e = vh.entrances[0]!;
    const t = new VisitTracker(buildings);
    expect(t.update(e.x, e.z, 1.2)).toContain(vh.id);
  });
});

describe('real campus data', () => {
  it('has enough counted buildings and finds the quest targets', () => {
    expect(countedBuildings(buildings).length).toBeGreaterThan(30);
    for (const q of QUESTS) {
      for (const s of q.steps)
        expect(stepTarget(buildings, s), `${q.id}: ${s.text}`).not.toBeNull();
    }
    expect(
      isStation(stepTarget(buildings, QUESTS.find((q) => q.id === 'subway')!.steps[0]!)!),
    ).toBe(true);
  });
  it('places 25–40 collectibles on open ground, never inside buildings', () => {
    const tokens = placeCollectibles(buildings);
    expect(tokens.length).toBeGreaterThanOrEqual(25);
    expect(tokens.length).toBeLessThanOrEqual(40);
    expect(new Set(tokens.map((t) => t.id)).size).toBe(tokens.length);
    for (const t of tokens) {
      expect(blockedByBuilding(t.x, t.z, buildings), t.id).toBe(false);
      expect(
        buildings.some((b) => pointInBuilding(t.x, t.z, b)),
        t.id,
      ).toBe(false);
    }
  });
  it('placement is deterministic', () => {
    expect(placeCollectibles(buildings)).toEqual(placeCollectibles(buildings));
  });
  it('collects only tokens in range that are not yet collected', () => {
    const tokens = [
      { id: 'a', x: 0, z: 0 },
      { id: 'b', x: 1, z: 0 },
      { id: 'c', x: 10, z: 0 },
    ];
    expect(collectNear(tokens, new Set(['b']), 0, 0).map((t) => t.id)).toEqual(['a']);
  });
});

describe('quests', () => {
  const lanes = box('yl', 0, 0, { code: 'YL' });
  const scott = box('scl', 50, 0, { code: 'SCL' });
  const steacie = box('stl', 100, 0, { code: 'STL' });
  it('completes a one-step quest on matching visit only', () => {
    let s = startQuest(emptySave(), 'coffee');
    s = applyVisit(s, scott).save;
    expect(s.questsDone).toEqual([]);
    const r = applyVisit(s, lanes);
    expect(r.event?.type).toBe('quest');
    expect(r.save.questsDone).toEqual(['coffee']);
    expect(r.save.activeQuest).toBeNull();
  });
  it('chains steps', () => {
    let s = startQuest(emptySave(), 'library');
    let r = applyVisit(s, scott);
    expect(r.event?.type).toBe('step');
    expect(r.save.activeQuest).toEqual({ id: 'library', step: 1 });
    s = r.save;
    r = applyVisit(s, steacie);
    expect(r.event?.type).toBe('quest');
    expect(r.save.questsDone).toContain('library');
  });
  it('ignores visits with no active quest and unknown ids', () => {
    expect(applyVisit(emptySave(), lanes).event).toBeNull();
    const s = emptySave();
    expect(startQuest(s, 'nope')).toBe(s);
  });
});

describe('achievements', () => {
  const now = new Date();
  const ids = (save = emptySave()) => newlyUnlocked({ save, buildings, now }).map((a) => a.id);
  it('has unique ids', () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
  });
  it('unlocks nothing on a fresh save', () => {
    expect(ids()).toEqual([]);
  });
  it('First Day needs all five essentials', () => {
    const codes = ['VH', 'SCL', 'YL', 'STC', 'R'];
    const visited = codes.map((c) => byCode(buildings, c)!.id);
    expect(ids({ ...emptySave(), visited: visited.slice(0, 4) })).not.toContain('first-day');
    expect(ids({ ...emptySave(), visited })).toContain('first-day');
  });
  it('Explorer tiers count only named buildings', () => {
    const counted = countedBuildings(buildings).map((b) => b.id);
    expect(ids({ ...emptySave(), visited: counted.slice(0, 10) })).toContain('explorer-10');
    expect(ids({ ...emptySave(), visited: counted.slice(0, 9) })).not.toContain('explorer-10');
    const unnamed = buildings.filter((b) => !b.named).map((b) => b.id);
    expect(ids({ ...emptySave(), visited: unnamed.slice(0, 30) })).not.toContain('explorer-10');
    expect(ids({ ...emptySave(), visited: counted })).toContain('explorer-all');
  });
  it('distance, season, night, station, speedrun', () => {
    const s = emptySave();
    expect(ids({ ...s, distance: 5000 })).toContain('marathon');
    expect(ids({ ...s, distance: 4999 })).not.toContain('marathon');
    expect(ids({ ...s, winterDistance: 100 })).toContain('snow-day');
    expect(ids({ ...s, nightDistance: 60 })).toContain('night-owl');
    expect(ids({ ...s, flags: { station: true } })).toContain('commuter');
    expect(ids({ ...s, flags: { speedrun: true } })).toContain('speedrunner');
  });
  it('Bookworm needs Scott and Steacie', () => {
    const scl = byCode(buildings, 'SCL')!.id;
    const stl = byCode(buildings, 'STL')!.id;
    expect(ids({ ...emptySave(), visited: [scl] })).not.toContain('bookworm');
    expect(ids({ ...emptySave(), visited: [scl, stl] })).toContain('bookworm');
  });
  it('does not re-announce unlocked achievements', () => {
    const s = { ...emptySave(), distance: 6000, achievements: { marathon: 1 } };
    expect(ids(s)).not.toContain('marathon');
  });
});

describe('completion and save', () => {
  it('is 0 for a fresh save and 100 when everything is done', () => {
    const counted = countedBuildings(buildings).map((b) => b.id);
    expect(completion(emptySave(), buildings, 30).percent).toBe(0);
    const full = {
      ...emptySave(),
      visited: counted,
      collected: Array.from({ length: 30 }, (_, i) => `t${i}`),
      questsDone: QUESTS.map((q) => q.id),
    };
    expect(completion(full, buildings, 30).percent).toBe(100);
  });
  it('ignores visited ids that do not count', () => {
    const unnamed = buildings.find((b) => !b.named)!.id;
    expect(
      completion({ ...emptySave(), visited: [unnamed] }, buildings, 30).buildings.visited,
    ).toBe(0);
  });
  it('parseSave tolerates garbage', () => {
    expect(parseSave(null)).toEqual(emptySave());
    expect(parseSave({ visited: [1, 'a'], distance: -5, flags: { x: 1, y: true } })).toMatchObject({
      visited: ['a'],
      distance: 0,
      flags: { y: true },
    });
  });
});

describe('Night Owl uses Toronto time (GAME-08)', () => {
  it('ignores the browser time zone', () => {
    const old = process.env.TZ;
    process.env.TZ = 'Asia/Tokyo';
    try {
      // Toronto noon = 02:00 in Tokyo: not night.
      const noon = new Date('2026-12-14T17:00:00Z');
      expect(noon.getHours()).toBe(2);
      expect(isNight(noon)).toBe(false);
      // Toronto 22:00 = noon next day in Tokyo: night.
      expect(isNight(new Date('2026-12-15T03:00:00Z'))).toBe(true);
      // Toronto 04:59 night, 05:00 not (summer time too).
      expect(isNight(new Date('2026-07-01T08:59:00Z'))).toBe(true);
      expect(isNight(new Date('2026-07-01T09:00:00Z'))).toBe(false);
    } finally {
      if (old === undefined) delete process.env.TZ;
      else process.env.TZ = old;
    }
  });
});

describe('toasts (GAME-06)', () => {
  const t = (id: number) => ({ id, icon: '', title: `t${id}`, text: '' });
  it('keeps at most two, newest last, and drops old ones for good', () => {
    let list = pushToast([], t(1));
    list = pushToast(list, t(2));
    list = pushToast(list, t(3));
    expect(list.map((x) => x.id)).toEqual([2, 3]);
    expect(MAX_TOASTS).toBe(2);
    expect(TOAST_MS).toBe(4200);
  });
});
