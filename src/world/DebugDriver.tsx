import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { debugStats } from './debugStats';

/**
 * Inside the Canvas: samples FPS and renderer info a few times per second.
 *
 * `renderer.info` normally resets on every `render()` call, so with the post-fx composer (several
 * passes per frame) it would only show the last full-screen pass ("1 draw call"). Instead auto-reset is
 * off and the counters are read and reset once per frame, at the start of the next one, so they cover
 * every pass of the frame (scene, shadow map, bloom, vignette).
 */
export function DebugDriver() {
  const acc = useRef({ frames: 0, time: 0 });
  const get = useThree((s) => s.get);
  useEffect(
    () => () => {
      get().gl.info.autoReset = true;
    },
    [get],
  );
  useFrame((state, delta) => {
    const info = state.gl.info;
    info.autoReset = false;
    const a = acc.current;
    a.frames++;
    a.time += delta;
    if (a.time >= 0.5) {
      debugStats.fps = a.frames / a.time;
      debugStats.frameMs = (a.time / a.frames) * 1000;
      a.frames = 0;
      a.time = 0;
      debugStats.drawCalls = info.render.calls;
      debugStats.triangles = info.render.triangles;
      debugStats.geometries = info.memory.geometries;
      debugStats.textures = info.memory.textures;
      debugStats.dpr = state.gl.getPixelRatio();
      debugStats.canvas = `${state.gl.domElement.width}×${state.gl.domElement.height}`;
    }
    info.reset(); // the counters now hold exactly one whole frame
  }, -1000);
  return null;
}
