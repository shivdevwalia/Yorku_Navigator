/**
 * Moving props and tree trunks off the walking lines. Mapped props (OSM benches, bike racks, lamps)
 * and trees sometimes stand on a line the router uses: a plaza crossing, a tunnel sidewalk drawn at
 * ground level, a navgraph node. Rather than letting the player walk through them, they are shifted
 * the smallest distance that clears every line, deterministically. Pure logic: no Three.js.
 */
import type { Vec2 } from '../WorldQuery';
import type { LineIndex } from './propColliders';

/** Search for a free spot: rings `step` apart up to `maxShift` metres, `directions` per ring. */
export const NUDGE = { step: 0.2, maxShift: 3, directions: 16 } as const;

/**
 * The nearest spot to (x, z) where `footprintAt` blocks no line and `ok` accepts it: (x, z) itself
 * when nothing is blocked, otherwise a shift of at most `maxShift`, or null when there is none.
 */
export function clearOfLines(
  x: number,
  z: number,
  footprintAt: (x: number, z: number) => readonly Vec2[],
  lines: LineIndex,
  ok: (x: number, z: number) => boolean,
  opts: { step: number; maxShift: number; directions: number } = NUDGE,
): Vec2 | null {
  if (!lines.blocks(footprintAt(x, z))) return { x, z };
  const rings = Math.round(opts.maxShift / opts.step);
  for (let r = 1; r <= rings; r++) {
    const d = r * opts.step;
    for (let k = 0; k < opts.directions; k++) {
      const a = (k / opts.directions) * Math.PI * 2;
      const nx = x + Math.cos(a) * d;
      const nz = z + Math.sin(a) * d;
      if (lines.blocks(footprintAt(nx, nz))) continue;
      if (!ok(nx, nz)) continue;
      return { x: nx, z: nz };
    }
  }
  return null;
}
