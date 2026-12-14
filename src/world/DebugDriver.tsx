import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { debugStats } from './debugStats';

/** Inside the Canvas: samples FPS and renderer info a few times per second. */
export function DebugDriver() {
  const acc = useRef({ frames: 0, time: 0 });
  useFrame((state, delta) => {
    const a = acc.current;
    a.frames++;
    a.time += delta;
    if (a.time >= 0.5) {
      debugStats.fps = a.frames / a.time;
      debugStats.frameMs = (a.time / a.frames) * 1000;
      a.frames = 0;
      a.time = 0;
      const info = state.gl.info;
      debugStats.drawCalls = info.render.calls;
      debugStats.triangles = info.render.triangles;
      debugStats.geometries = info.memory.geometries;
      debugStats.textures = info.memory.textures;
    }
  });
  return null;
}
