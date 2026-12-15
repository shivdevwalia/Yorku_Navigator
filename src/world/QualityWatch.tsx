import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { shouldDowngrade, useQualityStore } from './quality';

/** Ignore the first seconds (shader compiles, texture uploads), then judge frame rate over a few more. */
const WARMUP_S = 2;
const SAMPLE_S = 3;

/** Inside the Canvas: switches High to Low once if the first seconds run too slowly (unless `?quality=` pinned it). */
export function QualityWatch() {
  const state = useRef({ t: 0, frames: [] as number[], done: false });
  useFrame((_, delta) => {
    const s = state.current;
    if (s.done) return;
    const { quality, pinned } = useQualityStore.getState();
    if (pinned || quality === 'low') {
      s.done = true;
      return;
    }
    s.t += delta;
    if (s.t < WARMUP_S) return;
    s.frames.push(delta);
    if (s.t >= WARMUP_S + SAMPLE_S) {
      s.done = true;
      if (shouldDowngrade(s.frames)) useQualityStore.getState().setQuality('low', false);
    }
  });
  return null;
}
