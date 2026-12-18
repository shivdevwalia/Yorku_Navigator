import { useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useEffect, useRef } from 'react';
import { UnsignedByteType } from 'three';
import { lightingState } from '../lightingState';

/**
 * MSAA samples on the composer's render target: none. Measured on Iris Xe at 2000×1000, High, night
 * (PR #42): no post-fx ≈ 10.7 ms/frame, composer without MSAA ≈ 12.3 ms, with 2× MSAA ≈ 16.7 ms, with
 * 4× ≈ 23 ms. MSAA was most of the night cost; at night the edges are low-contrast and the bloom softens
 * them, so the composer runs without it. (By day there is no composer and the canvas keeps its MSAA.)
 */
export const MSAA_SAMPLES = 0;

/**
 * Bloom runs at half resolution: it is a blur, so the quarter-size luminance and mip chain look the same
 * at a quarter of the fill cost.
 */
export const BLOOM_RESOLUTION = 0.5;

/**
 * Night post-processing: bloom on lit windows and lamps plus a vignette.
 *
 * The frame buffers are 8-bit sRGB (`UnsignedByteType`, which postprocessing stores as SRGB8_ALPHA8 when
 * the output is sRGB), not half float. That is half the memory and bandwidth, has no banding in the darks
 * (sRGB encoding), and above all cannot hold NaN/Inf: with half float, a few NaN pixels from any material
 * were spread by the mipmap blur over the whole screen and the canvas went black (QA WORLD-01). The scene
 * has no HDR range to lose (`flat`, no tone mapping), so the bloom threshold sits below 1.
 */
export default function Effects() {
  const bloom = useRef<{ intensity: number } | null>(null);
  const vignette = useRef<{ uniforms: Map<string, { value: number }> } | null>(null);
  const frames = useRef(0);
  useEffect(
    () => () => {
      lightingState.postFxReady = false;
    },
    [],
  );
  useFrame(() => {
    const k = lightingState.bloom;
    if (bloom.current) bloom.current.intensity = 0.25 + 0.75 * k;
    const dark = vignette.current?.uniforms.get('darkness');
    if (dark) dark.value = lightingState.vignette * Math.min(1, k * 3);
    // Two composed frames = every pass compiled and drawn once (the loading screen waits for this).
    if (frames.current < 2 && ++frames.current === 2) lightingState.postFxReady = true;
  });
  return (
    <EffectComposer multisampling={MSAA_SAMPLES} frameBufferType={UnsignedByteType}>
      <Bloom
        ref={bloom as never}
        mipmapBlur
        resolutionScale={BLOOM_RESOLUTION}
        luminanceThreshold={0.72}
        luminanceSmoothing={0.2}
        intensity={0.6}
        radius={0.6}
      />
      <Vignette ref={vignette as never} offset={0.3} darkness={0.3} />
    </EffectComposer>
  );
}
