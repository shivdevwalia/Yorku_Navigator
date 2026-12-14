/**
 * Terrain heightmap: a regular grid of heights (metres relative to the origin's ground).
 * Layout is described in docs/DATA_FORMAT.md (`terrain.json` + `terrain.bin`): sample (col, row) is at
 * x = x0 + col * spacing, z = z0 + row * spacing, index = row * width + col, row 0 northernmost.
 */

export interface TerrainMeta {
  x0: number;
  z0: number;
  spacing: number;
  width: number;
  height: number;
}

export class Terrain {
  readonly meta: TerrainMeta;
  readonly heights: Float32Array;
  readonly minHeight: number;
  readonly maxHeight: number;

  constructor(meta: TerrainMeta, heights: Float32Array) {
    if (meta.width < 2 || meta.height < 2) throw new Error('terrain: grid must be at least 2x2');
    if (heights.length !== meta.width * meta.height) {
      throw new Error(
        `terrain: expected ${meta.width * meta.height} samples, got ${heights.length}`,
      );
    }
    this.meta = meta;
    this.heights = heights;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < heights.length; i++) {
      const h = heights[i]!;
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    }
    this.minHeight = lo;
    this.maxHeight = hi;
  }

  /** Grid cell and in-cell fractions for a world position (clamped to the grid). */
  private locate(x: number, z: number): { c: number; r: number; fx: number; fz: number } {
    const { x0, z0, spacing, width, height } = this.meta;
    const gx = Math.min(width - 1, Math.max(0, (x - x0) / spacing));
    const gz = Math.min(height - 1, Math.max(0, (z - z0) / spacing));
    const c = Math.min(width - 2, Math.floor(gx));
    const r = Math.min(height - 2, Math.floor(gz));
    return { c, r, fx: gx - c, fz: gz - r };
  }

  /** Bilinear height at a world position. Positions outside the grid use the nearest edge sample. */
  heightAt(x: number, z: number): number {
    const { c, r, fx, fz } = this.locate(x, z);
    const w = this.meta.width;
    const i = r * w + c;
    const h = this.heights;
    const h00 = h[i]!;
    const h10 = h[i + 1]!;
    const h01 = h[i + w]!;
    const h11 = h[i + w + 1]!;
    return h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;
  }

  /**
   * Height of the rendered terrain *mesh* (two triangles per cell, split along the NE–SW diagonal,
   * see `buildTerrainGeometry`). Used to drape ground layers exactly on the visible surface.
   */
  meshHeightAt(x: number, z: number): number {
    const { c, r, fx, fz } = this.locate(x, z);
    const w = this.meta.width;
    const i = r * w + c;
    const h = this.heights;
    const h00 = h[i]!;
    const h10 = h[i + 1]!;
    const h01 = h[i + w]!;
    const h11 = h[i + w + 1]!;
    if (fx + fz <= 1) return h00 + fx * (h10 - h00) + fz * (h01 - h00);
    return h11 + (1 - fx) * (h01 - h11) + (1 - fz) * (h10 - h11);
  }

  /** World-space extent covered by the grid. */
  get bounds(): { minX: number; maxX: number; minZ: number; maxZ: number } {
    const { x0, z0, spacing, width, height } = this.meta;
    return {
      minX: x0,
      maxX: x0 + (width - 1) * spacing,
      minZ: z0,
      maxZ: z0 + (height - 1) * spacing,
    };
  }
}
