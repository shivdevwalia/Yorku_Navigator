import { describe, expect, it } from 'vitest';
import { buildNavGraph } from '../core/navgraph';
import type { NavGraph } from '../core/navgraph';
import { onStairs, stairsAhead } from './stepZones';

type Pt = [number, number];

/** A graph from polylines: `steps` are stair flights (one edge per piece), `paths` footways. */
function graph(steps: Pt[][], paths: Pt[][] = []): NavGraph {
  const nodes = new Map<string, { id: string; x: number; z: number }>();
  const id = ([x, z]: Pt) => {
    const key = `${x},${z}`;
    nodes.set(key, { id: key, x, z });
    return key;
  };
  const edges = [
    ...steps.map((l) => ['steps', l] as const),
    ...paths.map((l) => ['footway', l] as const),
  ].flatMap(([kind, line]) =>
    line.slice(1).map((p, i) => ({
      a: id(line[i]!),
      b: id(p),
      length: Math.hypot(p[0] - line[i]![0], p[1] - line[i]![1]),
      kind,
      stepFree: kind !== 'steps',
    })),
  );
  return buildNavGraph({ nodes: [...nodes.values()], edges });
}

const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;
const SOUTH = 0;

/** Ride in a straight line in frame-sized moves; the x, z where the bike is told to get off. */
function ride(g: NavGraph, from: Pt, to: Pt, speed: number, dt = 1 / 30): Pt | null {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ux = (to[0] - from[0]) / length;
  const uz = (to[1] - from[1]) / length;
  const travel = Math.atan2(ux, uz);
  const heading = speed < 0 ? travel + Math.PI : travel;
  let px = from[0];
  let pz = from[1];
  for (let d = 0; d <= length; d += Math.abs(speed) * dt) {
    const x = from[0] + ux * d;
    const z = from[1] + uz * d;
    if (stairsAhead(g, x, z, heading, speed, px, pz)) return [x, z];
    px = x;
    pz = z;
  }
  return null;
}

/** A 6 m flight going east from x=0, with paths at its bottom and top. */
const flight = graph(
  [
    [
      [0, 0],
      [6, 0],
    ],
  ],
  [
    [
      [-10, 0],
      [0, 0],
    ],
    [
      [6, 0],
      [16, 0],
    ],
    [
      [0, -10],
      [0, 0],
      [0, 10],
    ],
  ],
);

const SPEEDS = [1, 2, 5.5, 11, 16, -2.2];

describe('riding onto stairs dismounts', () => {
  it('from either end, at any speed, before or just as the bike enters', () => {
    for (const speed of SPEEDS) {
      const up = ride(flight, [-5, 0], [6, 0], speed);
      expect(up, `up at ${speed}`).not.toBeNull();
      expect(up![0]).toBeLessThan(0.8);
      expect(up![0]).toBeGreaterThan(-0.5);
      const down = ride(flight, [11, 0], [0, 0], speed);
      expect(down, `down at ${speed}`).not.toBeNull();
      expect(down![0]).toBeGreaterThan(5.2);
    }
  });

  it('at an angle', () => {
    for (const a of [-0.6, -0.3, 0.3, 0.6]) {
      const hit = ride(flight, [2 - 4 * Math.cos(a), -4 * Math.sin(a)], [4, 2 * Math.tan(a)], 5.5);
      expect(hit, `angle ${a}`).not.toBeNull();
    }
  });

  it('in the middle of a long flight, even from the side', () => {
    expect(ride(flight, [3, -4], [3, 4], 5.5)).not.toBeNull();
  });

  it('when a slow frame covers several metres', () => {
    expect(stairsAhead(flight, 9, 0, EAST, 16, -2, 0)).toBe(true);
  });

  it('on a flight split into short pieces, and on a curved one', () => {
    const pieces = graph([
      [
        [0, 0],
        [0.6, 0],
        [1.2, 0],
        [1.8, 0],
      ],
    ]);
    const curved = graph([
      [
        [0, 0],
        [2, 0],
        [3.4, 1.4],
        [3.4, 3.4],
      ],
    ]);
    for (const speed of SPEEDS) {
      expect(ride(pieces, [-3, 0], [1.8, 0], speed), `pieces ${speed}`).not.toBeNull();
      expect(ride(curved, [-3, 0], [2, 0], speed), `curved ${speed}`).not.toBeNull();
    }
    expect(onStairs(pieces, 0.9, 0)).toBe(true);
  });

  it('on a very short flight', () => {
    const short = graph(
      [
        [
          [0, 0],
          [0.6, 0],
        ],
      ],
      [
        [
          [-9, 0],
          [0, 0],
        ],
        [
          [0.6, 0],
          [9, 0],
        ],
      ],
    );
    for (const speed of SPEEDS) {
      expect(ride(short, [-4, 0], [4, 0], speed), `${speed}`).not.toBeNull();
    }
  });
});

describe('passing stairs does not dismount', () => {
  it('across the top or the bottom', () => {
    for (const speed of SPEEDS) {
      for (const x of [-1, -0.3, 0, 0.3, 0.6, 5.4, 6, 6.5]) {
        expect(ride(flight, [x, -6], [x, 6], speed), `x ${x} at ${speed}`).toBeNull();
        expect(ride(flight, [x, 6], [x, -6], speed), `back x ${x} at ${speed}`).toBeNull();
      }
    }
  });

  it('beside them, or along a path closer than they are', () => {
    for (const z of [1.2, 1.5, -1.6]) {
      expect(ride(flight, [-5, z], [11, z], 11), `z ${z}`).toBeNull();
    }
    // A footway 1.4 m away, ridden 1 m off towards the stairs' side but still nearer the footway.
    const beside = graph(
      [
        [
          [0, 0],
          [8, 0],
        ],
      ],
      [
        [
          [-5, 1.4],
          [13, 1.4],
        ],
      ],
    );
    expect(ride(beside, [-4, 1.4], [12, 1.4], 11)).toBeNull();
    expect(ride(beside, [-4, 0.9], [12, 0.9], 11)).toBeNull();
    expect(ride(beside, [-4, 0.2], [12, 0.2], 11)).not.toBeNull();
  });

  it('where a path turns at the top of a flight that carries straight on', () => {
    // Riding north up to the node, turning there: the stairs continue south of it.
    const corner = graph(
      [
        [
          [0, 0],
          [0, 6],
        ],
      ],
      [
        [
          [0, -8],
          [0, 0],
          [8, 0],
        ],
      ],
    );
    expect(ride(corner, [0, -8], [0, 0], 11)).toBeNull();
    expect(stairsAhead(corner, 0, 0, EAST, 11)).toBe(false);
    expect(ride(corner, [0, -8], [0, 4], 11)).not.toBeNull();
  });

  it('when backing away from them', () => {
    expect(stairsAhead(flight, -0.6, 0, EAST, -2)).toBe(false);
    expect(stairsAhead(flight, 6.6, 0, WEST, -2)).toBe(false);
  });
});

describe('mounting', () => {
  it('is refused only when standing on the stairs', () => {
    expect(onStairs(flight, 3, 0)).toBe(true);
    expect(onStairs(flight, 3, 0.9)).toBe(true);
    expect(onStairs(flight, 3, 1.3)).toBe(false);
    for (const [x, z] of [
      [0, 0],
      [-0.5, 0],
      [6, 0],
      [0.4, 0.5],
    ] as const) {
      expect(onStairs(flight, x, z), `${x},${z}`).toBe(false);
    }
  });

  it('after getting off, the bike can be remounted and ridden away without another dismount', () => {
    const at = ride(flight, [-6, 0], [6, 0], 11)!;
    expect(onStairs(flight, at[0], at[1])).toBe(false);
    // Standing there facing the stairs is fine; only riding on into them dismounts.
    expect(stairsAhead(flight, at[0], at[1], EAST, 0)).toBe(false);
    expect(stairsAhead(flight, at[0], at[1], SOUTH, 3)).toBe(false);
    expect(ride(flight, at, [at[0], 6], 5.5)).toBeNull();
    expect(ride(flight, at, [-6, 0], 5.5)).toBeNull();
  });
});
