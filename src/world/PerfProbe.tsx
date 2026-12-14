import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { perfStats } from './perfStats';

/** Samples FPS and renderer info each frame (always on, negligible cost) into `perfStats`. */
export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  const acc = useRef({ frames: 0, time: 0, worst: 0 });

  useEffect(() => {
    // Handy for headless benchmarking: `window.__perf`.
    (window as unknown as { __perf?: typeof perfStats }).__perf = perfStats;
  }, []);

  useFrame((_, delta) => {
    const a = acc.current;
    a.frames++;
    a.time += delta;
    a.worst = Math.max(a.worst, delta * 1000);
    if (a.time >= 0.5) {
      perfStats.fps = a.frames / a.time;
      perfStats.worstMs = a.worst;
      a.frames = 0;
      a.time = 0;
      a.worst = 0;
    }
    // `info` still holds the previous frame (it resets at the start of each render).
    perfStats.drawCalls = gl.info.render.calls;
    perfStats.triangles = gl.info.render.triangles;
    perfStats.geometries = gl.info.memory.geometries;
    perfStats.textures = gl.info.memory.textures;
  });
  return null;
}
