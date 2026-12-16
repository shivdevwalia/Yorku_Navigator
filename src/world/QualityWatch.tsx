import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { isIntroActive } from '../intro/introState';
import { createSampler, stepSampler, useQualityStore } from './quality';

/**
 * Inside the Canvas: switches High to Low once if the first seconds of play run too slowly (unless
 * `?quality=` pinned it). The sampling clock starts after the intro flyover ends or is skipped.
 */
export function QualityWatch() {
  const sampler = useRef(createSampler());
  useFrame((_, delta) => {
    const s = sampler.current;
    if (s.done) return;
    const { quality, pinned } = useQualityStore.getState();
    if (pinned || quality === 'low') {
      s.done = true;
      return;
    }
    if (stepSampler(s, delta, isIntroActive())) useQualityStore.getState().setQuality('low', false);
  });
  return null;
}
