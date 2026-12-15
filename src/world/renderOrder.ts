/**
 * Draw order of the opaque world meshes: front to back. Everything is depth-tested, so the picture
 * is the same in any order, but drawing what covers the most first (buildings, then the ground
 * layers that overlay each other, then the sky) lets the GPU skip shading hidden pixels. The ink
 * outline hull comes right after the buildings so their depth hides most of it. Trees and the
 * character keep the default 0 and draw first.
 */
export const RENDER_ORDER = {
  buildings: 1,
  outline: 2,
  marks: 3,
  surface: 4,
  landuse: 5,
  terrain: 6,
  far: 7,
  sky: 20,
} as const;
