import { describe, expect, it } from 'vitest';
import { RealWorld } from '../world/RealWorld';
import { closestPointOnSegment } from '../world/collision';
import { Terrain } from '../world/terrain';
import {
  DRONE_HARD_FLOOR,
  DRONE_MARGIN,
  DRONE_MIN_AGL,
  chooseLaunch,
  droneDelta,
  droneMove,
  droneSpeed,
  droneStep,
  verticalFromKeys,
} from './drone';
import type { DroneCollider, LaunchWorld } from './drone';

const flat = () =>
  new Terrain({ x0: -500, z0: -500, spacing: 250, width: 5, height: 5 }, new Float32Array(25));

/** A square rotated 45° (a "diamond") centred at (cx, cz), half-diagonal r. */
const diamond = (cx: number, cz: number, r: number) => [
  { x: cx, z: cz - r },
  { x: cx + r, z: cz },
  { x: cx, z: cz + r },
  { x: cx - r, z: cz },
];
const rect = (x0: number, z0: number, x1: number, z1: number) => [
  { x: x0, z: z0 },
  { x: x1, z: z0 },
  { x: x1, z: z1 },
  { x: x0, z: z1 },
];

const world = new RealWorld(flat(), [
  { id: 'box', outline: rect(10, -10, 30, 10), top: 20 },
  { id: 'diamond', outline: diamond(-40, 0, 15), top: 30 },
  // An overhang (canopy) 6–8 m up over x 60..80.
  { id: 'over', outline: rect(60, -10, 80, 10), top: 8, bottom: 6 },
  // A courtyard building: solid ring around a 10 × 10 yard.
  {
    id: 'yard',
    outline: rect(100, -20, 140, 20),
    holes: [rect(115, -5, 125, 5)],
    top: 15,
  },
  // A tall tower beside a walkway, for launches.
  { id: 'tower', outline: rect(-10, 60, 10, 100), top: 80 },
]);

const collider: DroneCollider & LaunchWorld = {
  hit: (a, b) => world.cameraHit(a, b),
  inside: (p) => world.insideCameraSolid(p),
  obstruction: (a, b) => world.cameraObstruction(a, b),
  groundHeight: (x, z) => world.groundHeight(x, z),
};

/** Horizontal distance from (x, z) to the diamond's outline (negative inside). */
function diamondGap(x: number, z: number): number {
  const pts = diamond(-40, 0, 15);
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    const q = closestPointOnSegment({ x, z }, pts[i]!, pts[(i + 1) % 4]!);
    best = Math.min(best, Math.hypot(q.x - x, q.z - z));
  }
  return Math.abs(x + 40) + Math.abs(z) < 15 ? -best : best;
}

describe('RealWorld camera hits with normals', () => {
  it('wall, roof and underside normals point back out of the solid', () => {
    const wall = world.cameraHit({ x: 0, y: 5, z: 0 }, { x: 20, y: 5, z: 0 });
    expect(wall!.distance).toBeCloseTo(10, 6);
    expect(wall!.normal.x).toBeCloseTo(-1, 6);
    expect(wall!.normal.y).toBe(0);
    const roof = world.cameraHit({ x: 20, y: 30, z: 0 }, { x: 20, y: 10, z: 0 });
    expect(roof!.distance).toBeCloseTo(10, 6);
    expect(roof!.normal).toEqual({ x: 0, y: 1, z: 0 });
    const under = world.cameraHit({ x: 70, y: 3, z: 0 }, { x: 70, y: 12, z: 0 });
    expect(under!.distance).toBeCloseTo(3, 6);
    expect(under!.normal).toEqual({ x: 0, y: -1, z: 0 });
    const diag = world.cameraHit({ x: -10, y: 5, z: -10 }, { x: -40, y: 5, z: -10 });
    expect(diag!.normal.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(diag!.normal.z).toBeCloseTo(-Math.SQRT1_2, 6);
    // Same distance as the plain obstruction query.
    expect(world.cameraObstruction({ x: 0, y: 5, z: 0 }, { x: 20, y: 5, z: 0 })).toBeCloseTo(10, 6);
  });

  it('knows when a point is inside a solid (not in a courtyard, not above the roof)', () => {
    expect(world.insideCameraSolid({ x: 20, y: 5, z: 0 })).toBe(true);
    expect(world.insideCameraSolid({ x: 20, y: 25, z: 0 })).toBe(false);
    expect(world.insideCameraSolid({ x: 120, y: 5, z: 0 })).toBe(false); // courtyard
    expect(world.insideCameraSolid({ x: 70, y: 3, z: 0 })).toBe(false); // under the overhang
    expect(world.insideCameraSolid({ x: 70, y: 7, z: 0 })).toBe(true);
  });
});

describe('drone collision: slide, never stuck, never through', () => {
  it('a move square into a wall stops at the margin; moving away is never blocked', () => {
    const p = droneMove(collider, { x: 0, y: 5, z: 0 }, { x: 20, y: 0, z: 0 });
    expect(p.x).toBeCloseTo(10 - DRONE_MARGIN, 6);
    const back = droneMove(collider, p, { x: -3, y: 0, z: 0 });
    expect(back.x).toBeCloseTo(p.x - 3, 6);
    const up = droneMove(collider, p, { x: 0, y: 4, z: 0 });
    expect(up.y).toBeCloseTo(9, 6);
    const side = droneMove(collider, p, { x: 0, y: 0, z: 5 });
    expect(side.z).toBeCloseTo(5, 6);
  });

  it('a move into a wall at an angle slides along it (the old drone stopped dead)', () => {
    const p = droneMove(collider, { x: 9, y: 5, z: 0 }, { x: 3, y: 0, z: 3 });
    expect(p.x).toBeLessThanOrEqual(10 - DRONE_MARGIN + 1e-9);
    expect(p.z).toBeCloseTo(3, 6); // the whole sideways part survives
  });

  it('slides along a diagonal (45°) wall and keeps its clearance', () => {
    // Flying west (forward with yaw = π/2) into the diamond's north-east face.
    let p = { x: -20, y: 5, z: -8 };
    for (let i = 0; i < 200; i++) {
      p = droneMove(collider, p, { x: -0.6, y: 0, z: 0 });
      const gap = diamondGap(p.x, p.z);
      // Along the face the clearance is the full margin; rounding the convex corner (rays cannot
      // see a near miss) it may pass closer, but never touches.
      if (p.z > -15) expect(gap).toBeGreaterThan(DRONE_MARGIN * 0.99);
      else expect(gap).toBeGreaterThan(0.2);
    }
    // It went round the face (north, away from the centre) and on west, instead of stopping.
    expect(p.z).toBeLessThan(-15);
    expect(p.x).toBeLessThan(-100);
  });

  it('stops under an overhang going up, and can still fly out sideways or down', () => {
    const p = droneMove(collider, { x: 70, y: 3, z: 0 }, { x: 0, y: 5, z: 0 });
    expect(p.y).toBeCloseTo(6 - DRONE_MARGIN, 6);
    expect(droneMove(collider, p, { x: 0, y: 0, z: 30 }).z).toBeCloseTo(30, 6);
    expect(droneMove(collider, p, { x: 0, y: -1, z: 0 }).y).toBeCloseTo(p.y - 1, 6);
  });

  it('lands on a roof margin and then flies freely across it', () => {
    const p = droneMove(collider, { x: 20, y: 30, z: 0 }, { x: 0, y: -15, z: 0 });
    expect(p.y).toBeCloseTo(20 + DRONE_MARGIN, 6);
    const q = droneMove(collider, p, { x: 0, y: -1, z: 6 }); // down and forward: slides along the roof
    expect(q.z).toBeCloseTo(6, 6);
    expect(q.y).toBeGreaterThanOrEqual(20 + DRONE_MARGIN - 1e-9);
  });

  it('a drone that is somehow inside a building can always fly out', () => {
    const inside = { x: 20, y: 5, z: 0 };
    for (const d of [
      { x: 0, y: 3, z: 0 },
      { x: -3, y: 0, z: 0 },
      { x: 0, y: 0, z: 3 },
    ]) {
      const p = droneMove(collider, inside, d);
      expect(Math.hypot(p.x - inside.x, p.y - inside.y, p.z - inside.z)).toBeCloseTo(3, 6);
    }
  });

  it('random flying never ends inside a solid from outside (fuzz, up to 2 m per step)', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
    const starts = [
      { x: 0, y: 5, z: 0 },
      { x: 120, y: 5, z: 0 }, // courtyard
      { x: 70, y: 3, z: 0 }, // under the overhang
      { x: -20, y: 10, z: -20 },
    ];
    for (const s of starts) {
      let p = { ...s };
      expect(world.insideCameraSolid(p)).toBe(false);
      for (let i = 0; i < 3000; i++) {
        const d = { x: rnd() * 2, y: rnd() * 0.8, z: rnd() * 2 };
        p = droneMove(collider, p, d);
        p.y = Math.max(3, Math.min(60, p.y)); // the camera's own floor and a ceiling
        expect(world.insideCameraSolid(p)).toBe(false);
      }
    }
  });

  it('cannot tunnel through a thin wall at boosted top speed on slow frames', () => {
    const thin = new RealWorld(flat(), [
      { id: 'fence', outline: rect(-50, -0.1, 50, 0.1), top: 10 },
    ]);
    const c: DroneCollider = {
      hit: (a, b) => thin.cameraHit(a, b),
      inside: (p) => thin.insideCameraSolid(p),
    };
    let p = { x: 0, y: 5, z: 20 };
    const step = droneDelta(
      { ...p, yaw: 0, pitch: 0 },
      { right: 0, forward: 1, up: 0, fast: true },
      2,
      0.25,
    );
    expect(Math.hypot(step.x, step.z)).toBeCloseTo(droneSpeed(2, true) * 0.25, 6);
    for (let i = 0; i < 20; i++) p = droneMove(c, p, step);
    expect(p.z).toBeGreaterThan(0.1);
  });
});

describe('drone launch spot', () => {
  it('is never inside a building, even with the camera on the building side of the player', () => {
    // Player 1 m south of the tower's north wall... i.e. standing right against its north face.
    const player = { x: 0, y: 0, z: 59 };
    for (let k = 0; k < 16; k++) {
      const yaw = (k / 16) * Math.PI * 2;
      const t = chooseLaunch(collider, player, yaw);
      expect(world.insideCameraSolid(t)).toBe(false);
      // The player can be seen from it.
      expect(world.cameraObstruction({ x: 0, y: 1.2, z: 59 }, t)).toBeNull();
      // And it can fly in every direction right away (not pinned).
      for (const d of [
        { x: 1, y: 0, z: 0 },
        { x: -1, y: 0, z: 0 },
        { x: 0, y: 1, z: 0 },
        { x: 0, y: 0, z: -1 },
      ]) {
        const q = droneMove(collider, t, d);
        const moved = Math.hypot(q.x - t.x, q.y - t.y, q.z - t.z);
        if (d.z === -1 || d.y === 1) expect(moved).toBeGreaterThan(0.5);
      }
    }
  });

  it('under a wide canopy it launches out from under it, low, rather than staying below', () => {
    const t = chooseLaunch(collider, { x: 70, y: 0, z: 0 }, 0);
    expect(world.insideCameraSolid(t)).toBe(false);
    expect(world.cameraObstruction({ x: 70, y: 1.2, z: 0 }, t)).toBeNull();
    expect(t.y).toBeGreaterThanOrEqual(DRONE_MIN_AGL);
    expect(Math.abs(t.z) > 10 || t.x < 60 || t.x > 80).toBe(true); // out from under it
  });
});

describe('fly vertical keys', () => {
  it('Space or E up, Q down, both cancel, any release order', () => {
    const held = new Set<string>();
    expect(verticalFromKeys(held)).toBe(0);
    held.add('KeyE');
    held.add('Space');
    held.delete('KeyE'); // released first: Space still held
    expect(verticalFromKeys(held)).toBe(1);
    held.add('KeyQ');
    expect(verticalFromKeys(held)).toBe(0);
    held.delete('Space');
    expect(verticalFromKeys(held)).toBe(-1);
    held.delete('KeyQ');
    expect(verticalFromKeys(held)).toBe(0);
  });

  it('Ctrl is not a fly key (Ctrl+W closes the tab)', () => {
    expect(verticalFromKeys(new Set(['ControlLeft']))).toBe(0);
    expect(verticalFromKeys(new Set(['ControlRight']))).toBe(0);
  });
});

/** A world plus the collider view of it that the drone uses. */
function colliderOf(w: RealWorld): DroneCollider & LaunchWorld {
  return {
    hit: (a, b) => w.cameraHit(a, b),
    inside: (p) => w.insideCameraSolid(p),
    obstruction: (a, b) => w.cameraObstruction(a, b),
    groundHeight: (x, z) => w.groundHeight(x, z),
  };
}

/** Terrain rising 0.12 m per metre towards +x and +z (60 m over the 500 m grid step). */
const sloped = () => {
  const h = new Float32Array(25);
  for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) h[r * 5 + c] = (r + c) * 30;
  return new Terrain({ x0: -500, z0: -500, spacing: 250, width: 5, height: 5 }, h);
};

describe('drone floor: never underground, even under a low door awning (PR #52 review)', () => {
  // A building north of a door, and a door awning 2.8–3.2 m up sticking 3 m out over the player.
  const door = new RealWorld(flat(), [
    { id: 'hall', outline: rect(-15, -30, 15, 0), top: 18 },
    { id: 'awning', outline: rect(-2, 0, 2, 3), top: 3.2, bottom: 2.8, blocksCamera: true },
  ]);
  const dc = colliderOf(door);
  const player = { x: 0, y: 0, z: 1.5 };

  it('launches out in front of the awning when the camera is on the building side', () => {
    const t = chooseLaunch(dc, player, Math.PI); // camera at player + (sin π, cos π)·back: north
    expect(door.insideCameraSolid(t)).toBe(false);
    expect(door.cameraObstruction({ x: 0, y: 1.2, z: 1.5 }, t)).toBeNull();
    expect(t.y).toBeGreaterThanOrEqual(DRONE_MIN_AGL);
    expect(t.z).toBeGreaterThan(3); // out in front, clear of the awning
  });

  it('under a long covered walkway (every launch blocked) it stays below, and Q never sinks it', () => {
    const walkway = new RealWorld(flat(), [
      { id: 'roof', outline: rect(-60, -60, 60, 60), top: 3.2, bottom: 2.8 },
    ]);
    const wc = colliderOf(walkway);
    const t = chooseLaunch(wc, { x: 0, y: 0, z: 0 }, 0);
    expect(walkway.insideCameraSolid(t)).toBe(false);
    expect(t.y).toBeLessThan(2.8);
    let p = { x: t.x, y: t.y, z: t.z };
    const start = p.y;
    for (let i = 0; i < 300; i++) {
      p = droneStep(wc, p, { x: 0, y: -0.5, z: 0 }); // Q held for 10 s at 30 steps a second
      expect(p.y).toBeGreaterThanOrEqual(Math.min(start, DRONE_MIN_AGL) - 1e-9);
      expect(p.y).toBeGreaterThanOrEqual(DRONE_HARD_FLOOR);
    }
    // Up stops under the roof; flying out sideways then works and the normal floor applies.
    for (let i = 0; i < 100; i++) p = droneStep(wc, p, { x: 0, y: 0.5, z: 0 });
    expect(p.y).toBeLessThan(2.8);
    for (let i = 0; i < 100; i++) p = droneStep(wc, p, { x: 1, y: 0, z: 0 });
    expect(p.x).toBeGreaterThan(60);
    for (let i = 0; i < 100; i++) p = droneStep(wc, p, { x: 0, y: -0.5, z: 0 });
    expect(p.y).toBeCloseTo(DRONE_MIN_AGL, 9);
  });

  it('holding Q under the door awning never goes below the bound either', () => {
    let p = { x: 0, y: 2.0, z: 1.5 }; // where the old fallback launch put it
    for (let i = 0; i < 300; i++) {
      p = droneStep(dc, p, { x: 0, y: -0.5, z: 0 });
      expect(p.y).toBeGreaterThanOrEqual(2.0 - 1e-9);
    }
  });

  it('random flying on rising terrain, with low covered walkways: never in the ground or a solid (no clamping in the test)', () => {
    const terrain = sloped();
    const g = (x: number, z: number) => terrain.heightAt(x, z);
    const solids = [
      { id: 'block', outline: rect(10, -10, 30, 10), top: g(20, 0) + 20 },
      // Low covered walkways: their underside sits within the 3 m floor.
      {
        id: 'cover1',
        outline: rect(-30, -30, 0, -20),
        top: g(-15, -25) + 3.2,
        bottom: g(-15, -25) + 2.8,
      },
      {
        id: 'cover2',
        outline: rect(40, 20, 80, 26),
        top: g(60, 23) + 3.0,
        bottom: g(60, 23) + 2.5,
      },
    ];
    const w = new RealWorld(terrain, solids);
    const c = colliderOf(w);
    let seed = 777;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
    const starts = [
      { x: 0, y: g(0, 0) + 5, z: 0 },
      { x: -15, y: g(-15, -25) + 2, z: -25 }, // under cover1, below the floor
      { x: 60, y: g(60, 23) + 1.5, z: 23 }, // under cover2
    ];
    for (const s of starts) {
      let p = { ...s };
      for (let i = 0; i < 4000; i++) {
        // Biased downhill-and-down half the time, so it keeps pressing into the ground.
        const d = { x: rnd() * 2, y: i % 2 ? -0.8 : rnd() * 0.8, z: rnd() * 2 };
        p = droneStep(c, p, d);
        const ground = g(p.x, p.z);
        expect(p.y).toBeGreaterThanOrEqual(ground + DRONE_HARD_FLOOR - 1e-9);
        expect(w.insideCameraSolid(p)).toBe(false);
        // Below the normal 3 m floor only while something overhead is in the way up to it.
        if (p.y < ground + DRONE_MIN_AGL - 1e-9) {
          expect(
            w.cameraObstruction(p, { x: p.x, y: ground + DRONE_MIN_AGL, z: p.z }),
          ).not.toBeNull();
        }
      }
    }
  });
});
