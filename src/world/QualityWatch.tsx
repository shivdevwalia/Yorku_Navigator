import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { isIntroActive } from '../intro/introState';
import { canvasDpr, createAutoSampler, stepAuto } from './autoQuality';
import { useQualitySettings, useQualityStore } from './quality';

/**
 * Inside the Canvas: keeps the canvas resolution within the quality's pixel budget (and the Auto
 * watcher's extra step), and runs the Auto watcher for the whole session: when play is slow it first
 * lowers the resolution, then switches High to Low (never when `?quality=` or the settings pinned it).
 * The watcher ignores the intro flyover, hidden tabs and shader-compile hitches.
 */
export function QualityWatch() {
  const sampler = useRef(createAutoSampler());
  const setDpr = useThree((s) => s.setDpr);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const { maxDpr, maxPixels } = useQualitySettings();
  const dprStep = useQualityStore((s) => s.dprStep);

  useEffect(() => {
    setDpr(canvasDpr(width, height, window.devicePixelRatio, maxDpr, maxPixels, dprStep));
  }, [setDpr, width, height, maxDpr, maxPixels, dprStep]);

  useFrame((state, delta) => {
    const q = useQualityStore.getState();
    if (q.pinned) return;
    const px = state.gl.getPixelRatio();
    const pixels = state.size.width * px * state.size.height * px;
    const paused = isIntroActive() || document.visibilityState !== 'visible';
    const action = stepAuto(sampler.current, delta, paused, {
      quality: q.quality,
      dprStep: q.dprStep,
      pixels,
    });
    if (action === 'lowerDpr')
      q.setDprStep(q.dprStep + 1, `auto: resolution step ${q.dprStep + 1}`);
    else if (action === 'low') {
      q.setQuality('low', false);
      useQualityStore.setState({ autoNote: 'auto: switched to Low' });
    }
  });
  return null;
}
