/** Render statistics, written by `DebugDriver` (inside the Canvas) and read by the DOM overlay. */
export interface DebugStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  /** Canvas pixel ratio and size in device pixels. */
  dpr: number;
  canvas: string;
}

export const debugStats: DebugStats = {
  fps: 0,
  frameMs: 0,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
  dpr: 1,
  canvas: '',
};

declare global {
  interface Window {
    /** Latest render stats (for headless measurements). */
    __debugStats?: DebugStats;
  }
}
if (typeof window !== 'undefined') window.__debugStats = debugStats;
