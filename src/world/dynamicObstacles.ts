/**
 * Small list of moving circular obstacles (buses, cars) checked by `RealWorld.resolveCollision`
 * after the static building grid. A vehicle is a few circles along its body. Pure logic.
 */
import type { Vec2 } from './WorldQuery';

export class DynamicObstacles {
  private xs: number[] = [];
  private zs: number[] = [];
  private rs: number[] = [];
  /** Number of circles in use. */
  count = 0;

  clear(): void {
    this.count = 0;
  }

  add(x: number, z: number, r: number): void {
    const i = this.count++;
    this.xs[i] = x;
    this.zs[i] = z;
    this.rs[i] = r;
  }

  /** Adds a vehicle as circles of radius `r` spaced along its heading (0 faces +z, +x is east). */
  addVehicle(x: number, z: number, heading: number, halfLength: number, r: number): void {
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const n = Math.max(1, Math.ceil(halfLength / r));
    for (let k = 0; k < n; k++) {
      const o = n === 1 ? 0 : -halfLength + r + (k * (2 * halfLength - 2 * r)) / (n - 1);
      this.add(x + fx * o, z + fz * o, r);
    }
  }

  /** True if a circle (centre `p`, radius `radius`) overlaps any obstacle. */
  overlaps(p: Vec2, radius: number): boolean {
    for (let i = 0; i < this.count; i++) {
      const min = this.rs[i]! + radius;
      const dx = p.x - this.xs[i]!;
      const dz = p.z - this.zs[i]!;
      if (dx * dx + dz * dz < min * min) return true;
    }
    return false;
  }

  /** Pushes a circle (centre `p`, radius `radius`) out of every overlapping obstacle. */
  pushOut(p: Vec2, radius: number): Vec2 {
    let x = p.x;
    let z = p.z;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.count; i++) {
        const min = this.rs[i]! + radius;
        const dx = x - this.xs[i]!;
        const dz = z - this.zs[i]!;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2);
        if (d < 1e-6) {
          x = this.xs[i]! + min;
        } else {
          x = this.xs[i]! + (dx / d) * min;
          z = this.zs[i]! + (dz / d) * min;
        }
      }
    }
    return { x, z };
  }
}
