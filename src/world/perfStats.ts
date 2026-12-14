/** Live render statistics, written by `PerfProbe` (inside the Canvas) and read by `DebugOverlay`. */
export interface PerfStats {
  fps: number;
  /** Worst frame time (ms) in the last sampling window. */
  worstMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export const perfStats: PerfStats = {
  fps: 0,
  worstMs: 0,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
};
