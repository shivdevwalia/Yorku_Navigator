import { useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useEffect, useRef } from 'react';
import { UnsignedByteType } from 'three';
import { lightingState } from '../lightingState';

/**
 * MSAA samples on the composer's render target. The composer renders into its own buffer, so without
 * it the night scene loses the canvas's native antialiasing. 2 samples keep the building edges and ink
 * outlines clean at about half the resolve cost of 4 (measured on Iris Xe, see PR #42).
 */
export const MSAA_SAMPLES = 2;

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
