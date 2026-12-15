/**
 * Distance culling for instanced props: the instances of one kind are bucketed in a coarse grid and,
 * as the camera moves, the matrices of those within a radius (and below a density on Low quality)
 * are copied into the InstancedMesh buffer. Draw cost then depends on what is near, not on the whole
 * campus. Pure logic (no Three.js) so it is easy to test.
 */
import type { Quality } from '../quality';
import type { PropInstance, PropKind } from './placement';

export interface KindQuality {
  /** Draw distance from the camera (m). */
  radius: number;
  /** Share of instances drawn (0..1), chosen by each instance's stable `rank`. */
  density: number;
}

/** Draw distance and density per kind and quality. Lamps and shelters read from far away. */
export const PROP_QUALITY: Record<Quality, Record<PropKind, KindQuality>> = {
  high: {
    bench: { radius: 95, density: 1 },
    lamp: { radius: 150, density: 1 },
    bikeRack: { radius: 85, density: 1 },
    bin: { radius: 75, density: 1 },
    shelter: { radius: 170, density: 1 },
    sign: { radius: 120, density: 1 },
  },
  low: {
    bench: { radius: 60, density: 0.6 },
    lamp: { radius: 95, density: 0.5 },
    bikeRack: { radius: 55, density: 0.6 },
    bin: { radius: 45, density: 0.5 },
    shelter: { radius: 110, density: 1 },
    sign: { radius: 75, density: 1 },
  },
};

/** Upper bound on drawn instances per kind (buffer capacity). */
export const PROP_CAPACITY: Record<PropKind, number> = {
  bench: 260,
  lamp: 420,
  bikeRack: 220,
  bin: 220,
  shelter: 60,
  sign: 120,
};

/** How far the camera may move before the visible set is recomputed (m). */
export const REFILL_DISTANCE = 6;

/** Sink into the ground a little so props never float on slopes (m). */
const SINK = 0.04;

export class PropField {
  private readonly cells = new Map<number, number[]>();

  constructor(
    readonly instances: readonly PropInstance[],
    private readonly cell = 64,
  ) {
    instances.forEach((p, i) => {
      const k = this.key(Math.floor(p.x / cell), Math.floor(p.z / cell));
      const l = this.cells.get(k);
      if (l) l.push(i);
      else this.cells.set(k, [i]);
    });
  }

  private key(cx: number, cz: number): number {
    return (cx + 8192) * 16384 + (cz + 8192);
  }

  /**
   * Writes the column-major matrices (16 floats each) of the instances within `radius` of (cx, cz)
   * and with `rank < density` into `out`, at most `capacity` of them. Returns how many were written.
   */
  fill(
    cx: number,
    cz: number,
    radius: number,
    density: number,
    out: Float32Array,
    capacity: number,
  ): number {
    const c = this.cell;
    const r2 = radius * radius;
    let n = 0;
    const x0 = Math.floor((cx - radius) / c);
    const x1 = Math.floor((cx + radius) / c);
    const z0 = Math.floor((cz - radius) / c);
    const z1 = Math.floor((cz + radius) / c);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gz = z0; gz <= z1; gz++) {
        const list = this.cells.get(this.key(gx, gz));
        if (!list) continue;
        for (const i of list) {
          const p = this.instances[i]!;
          if (p.rank >= density) continue;
          const dx = p.x - cx;
          const dz = p.z - cz;
          if (dx * dx + dz * dz > r2) continue;
          if (n >= capacity) return n;
          writeMatrix(out, n * 16, p);
          n++;
        }
      }
    }
    return n;
  }
}

/** Matrix of a prop: yaw about +y, uniform scale, position (column-major). */
export function writeMatrix(out: Float32Array, o: number, p: PropInstance): void {
  const c = Math.cos(p.yaw) * p.scale;
  const s = Math.sin(p.yaw) * p.scale;
  out[o] = c;
  out[o + 1] = 0;
  out[o + 2] = -s;
  out[o + 3] = 0;
  out[o + 4] = 0;
  out[o + 5] = p.scale;
  out[o + 6] = 0;
  out[o + 7] = 0;
  out[o + 8] = s;
  out[o + 9] = 0;
  out[o + 10] = c;
  out[o + 11] = 0;
  out[o + 12] = p.x;
  out[o + 13] = p.y - SINK;
  out[o + 14] = p.z;
  out[o + 15] = 1;
}
