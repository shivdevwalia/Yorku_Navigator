/**
 * The inner door at the end of the Goldfarb passage (real data): OSM way w1227932395 runs from the
 * passage junction to the inner door n8099166934. The door must sit in the passage's end wall, with
 * the passage floor in front of it and solid building behind it (not standing free in the tunnel).
 */
import { describe, expect, it } from 'vitest';
import buildingsRaw from '../../../public/data/buildings.json?raw';
import { SolidIndex, walkBlockingFootprints } from '../../core/walkable';
import { Terrain } from '../terrain';
import { parseWorldBuildings } from '../worldData';
import { planEntrances } from './placement';

const flat = new Terrain(
  { x0: -2000, z0: -2000, spacing: 4000, width: 2, height: 2 },
  new Float32Array(4).fill(0),
);

describe('Goldfarb inner door (w1227932395 → n8099166934)', () => {
  const buildings = parseWorldBuildings(JSON.parse(buildingsRaw), flat).buildings;
  const cfa = buildings.find((b) => b.id === 'w29003162')!;
  const stub = cfa.passages?.find((p) => p.id === 'w1227932395');
  // n8099166934 at (15.42, 146.1).
  const door = cfa.entrances.find((e) => Math.hypot(e.x - 15.42, e.z - 146.1) < 0.05)!;

  it('is in the data: the passage stub ends at the door', () => {
    expect(door).toBeDefined();
    expect(stub).toBeDefined();
    const end = stub!.points[stub!.points.length - 1]!;
    expect(Math.hypot(end.x - door.x, end.z - door.z)).toBeLessThan(0.05);
  });

  it('is drawn on the passage end wall, facing into the passage', () => {
    const plan = planEntrances([cfa], { heightAt: () => 0 });
    const d = plan.doors.find((q) => Math.hypot(q.x - door.x, q.z - door.z) < 1)!;
    expect(d).toBeDefined();
    expect(Math.hypot(d.x - door.x, d.z - door.z)).toBeLessThan(0.1);
    // Facing back along the stub, towards the junction.
    const [a, b] = [stub!.points[0]!, stub!.points[1]!];
    const len = Math.hypot(a.x - b.x, a.z - b.z);
    const facing = (Math.sin(d.yaw) * (a.x - b.x) + Math.cos(d.yaw) * (a.z - b.z)) / len;
    expect(facing).toBeGreaterThan(0.95);
  });

  it('has passage floor in front of it and solid building behind it', () => {
    const solids = new SolidIndex(walkBlockingFootprints([cfa]));
    const [a, b] = [stub!.points[0]!, stub!.points[1]!];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const ux = (b.x - a.x) / len;
    const uz = (b.z - a.z) / len;
    // 0.5 m in front of the door: open floor. 0.5 m behind it: inside the building.
    expect(solids.at(door.x - ux * 0.5, door.z - uz * 0.5)).toBeNull();
    expect(solids.at(door.x + ux * 0.5, door.z + uz * 0.5)).not.toBeNull();
  });
});
