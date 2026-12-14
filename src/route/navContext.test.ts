import buildingsRaw from '../../public/data/buildings.json?raw';
import navgraphRaw from '../../public/data/navgraph.json?raw';
import { Terrain } from '../world/terrain';
import { describe, expect, it } from 'vitest';
import { parseWorldBuildings } from '../world/worldData';
import { buildNavContext, planToBuilding, toStoreRoute } from './navContext';
import { indexPolyline, projectOnPolyline } from './polyline';

const terrain = new Terrain(
  { x0: -3000, z0: -3000, spacing: 100, width: 61, height: 61 },
  new Float32Array(61 * 61),
);
const { buildings } = parseWorldBuildings(JSON.parse(buildingsRaw), terrain);
const ctx = buildNavContext(buildings, JSON.parse(navgraphRaw))!;

describe('navigation context on the real campus data', () => {
  it('builds once with a graph and a search index', () => {
    expect(ctx).not.toBeNull();
    expect(ctx.graph).toBeTruthy();
  });

  it('finds Vari Hall by code and Scott Library by name', () => {
    expect(ctx.search.search('VH', { limit: 1 })[0]?.item.data?.name).toMatch(/Vari/i);
    expect(ctx.search.search('scott lib', { limit: 1 })[0]?.item.data?.name).toMatch(/Scott/i);
  });

  it('plans Vari Hall to Scott Library and the player starts on the route', () => {
    const vh = buildings.find((b) => b.code === 'VH')!;
    const scott = ctx.search.search('Scott Library', { limit: 1 })[0]!.item.data!;
    const start = { x: vh.entrances[0]!.x, z: vh.entrances[0]!.z };
    const r = planToBuilding(ctx, start, scott, { stepFree: false });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const route = toStoreRoute(r);
    expect(route.length).toBeGreaterThan(100);
    expect(route.length).toBeLessThan(1500);
    expect(route.steps[route.steps.length - 1]!.kind).toBe('arrive');
    const proj = projectOnPolyline(indexPolyline(route.polyline), start.x, start.z)!;
    expect(proj.lateral).toBeLessThan(1);
    expect(proj.along).toBeLessThan(2);
  });

  it('reports a failure (not an exception) from far outside the network', () => {
    const scott = ctx.search.search('Scott Library', { limit: 1 })[0]!.item.data!;
    const r = planToBuilding(ctx, { x: 99999, z: 99999 }, scott, { stepFree: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('start-not-near-network');
  });

  it('routes to a building without entrances via its centre or fails gracefully', () => {
    const noEntrance = buildings.find((b) => b.named && b.entrances.length === 0);
    if (!noEntrance) return;
    const vh = buildings.find((b) => b.code === 'VH')!;
    const r = planToBuilding(ctx, vh.entrances[0]!, noEntrance, { stepFree: false });
    expect(typeof r.ok).toBe('boolean');
  });
});
