import { cameraState } from '../player/cameraState';
import { input } from '../player/input';
import { useWorldStore } from './worldStore';

/** Render statistics, written by `DebugDriver` (inside the Canvas) and read by the DOM overlay. */
export interface DebugStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

export const debugStats: DebugStats = {
  fps: 0,
  frameMs: 0,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
};

declare global {
  interface Window {
    /** Camera/input singletons for headless screenshots (see docs/screenshots). */
    __debug?: {
      input: typeof input;
      cameraState: typeof cameraState;
      world: typeof useWorldStore;
    };
    /** Latest render stats (for headless measurements). */
    __debugStats?: DebugStats;
  }
}
if (typeof window !== 'undefined') window.__debugStats = debugStats;
if (typeof window !== 'undefined') window.__debug = { input, cameraState, world: useWorldStore };
