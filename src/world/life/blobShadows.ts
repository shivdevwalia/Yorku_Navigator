/**
 * Blob shadows: soft round contact shadows under pedestrians, buses and cars, drawn as ONE
 * instanced quad mesh. This file is the pure part (sizes, fade, matrix writing, gradient texture
 * data); `BlobShadowMesh.tsx` owns the Three.js objects.
 *
 * Slots are fixed per agent (pedestrian i, bus i, car i) so every producer writes its own range and
 * unused slots are collapsed to a zero-size quad (`hide`), keeping the instance count constant.
 */

/** Shadow footprint (metres, across x length) of each kind of agent. */
export const SHADOW_SIZE = {
  pedestrian: { width: 0.95, length: 0.95 },
  bus: { width: 3.3, length: 11 },
  car: { width: 2.5, length: 5.4 },
} as const;

/** Shadow lift above the terrain mesh: clears the highest ground layer (crossing, 0.155 m). */
export const SHADOW_LIFT = 0.17;

/** Peak darkness of a blob at full daylight. */
export const SHADOW_MAX_OPACITY = 0.38;

/**
 * Overall shadow strength. `windowGlow` is 0 by day and 1 at night (`lightingState`), and rises
 * through dusk, so shadows fade out with the sun.
 */
export function shadowOpacity(windowGlow: number): number {
  const day = 1 - Math.min(1, Math.max(0, windowGlow));
  return SHADOW_MAX_OPACITY * day * day;
}

/** Alpha of the radial gradient at normalised radius `r` (0 centre, 1 edge): smooth, 0 at the edge. */
export function blobAlpha(r: number): number {
  if (r >= 1) return 0;
  const t = 1 - Math.max(0, r);
  return t * t * (3 - 2 * t); // smoothstep falloff
}

/** RGBA bytes of a `size` x `size` radial gradient (black, alpha = `blobAlpha`). */
export function blobTextureData(size = 32): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2 - 1;
      const v = ((y + 0.5) / size) * 2 - 1;
      data[(y * size + x) * 4 + 3] = Math.round(blobAlpha(Math.hypot(u, v)) * 255);
    }
  }
  return data;
}

/** Fixed-capacity instance-matrix buffer (column-major 4x4 per instance). */
export class ShadowList {
  readonly arr: Float32Array;

  constructor(readonly capacity: number) {
    this.arr = new Float32Array(capacity * 16);
    for (let i = 0; i < capacity; i++) this.hide(i);
  }

  /**
   * Flat quad centred at (x, y, z), turned by `yaw` (0 faces +z, as the agents do), `width` across
   * (local x) and `length` along (local z). The unit quad spans -0.5…0.5 on both axes.
   */
  set(
    i: number,
    x: number,
    y: number,
    z: number,
    yaw: number,
    width: number,
    length: number,
  ): void {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const a = this.arr;
    const o = i * 16;
    a[o] = c * width;
    a[o + 1] = 0;
    a[o + 2] = -s * width;
    a[o + 3] = 0;
    a[o + 4] = 0;
    a[o + 5] = 1;
    a[o + 6] = 0;
    a[o + 7] = 0;
    a[o + 8] = s * length;
    a[o + 9] = 0;
    a[o + 10] = c * length;
    a[o + 11] = 0;
    a[o + 12] = x;
    a[o + 13] = y;
    a[o + 14] = z;
    a[o + 15] = 1;
  }

  /** Collapses slot `i` to nothing (zero size, so it rasterises no pixels). */
  hide(i: number): void {
    const o = i * 16;
    this.arr.fill(0, o, o + 16);
    this.arr[o + 15] = 1;
  }

  /** Hides slots `from` (inclusive) to `to` (exclusive). */
  hideRange(from: number, to: number): void {
    for (let i = from; i < to; i++) this.hide(i);
  }
}

/** Slot ranges: pedestrians first, then buses, then cars. */
export interface ShadowSlots {
  busBase: number;
  carBase: number;
  total: number;
}

export function shadowSlots(pedestrians: number, buses: number, cars: number): ShadowSlots {
  return { busBase: pedestrians, carBase: pedestrians + buses, total: pedestrians + buses + cars };
}
