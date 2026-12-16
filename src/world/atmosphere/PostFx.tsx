import { useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useRef, useState } from 'react';
import { lightingState } from '../lightingState';
import { useQualitySettings } from '../quality';

/** Composer is mounted while the bloom demand is above `ON`, and unmounted below `OFF` (hysteresis). */
const ON = 0.14;
const OFF = 0.08;

/**
 * Post-processing, High quality only, and only from dusk through night when it is needed: soft bloom on
 * lit windows and lamps plus a vignette. By day the composer is not mounted, so the plain renderer
 * (with its native MSAA and the ink outlines) runs at zero extra cost.
 */
export function PostFx() {
  const { postFx } = useQualitySettings();
  const [on, setOn] = useState(false);
  useFrame(() => {
    const want = postFx && (on ? lightingState.bloom > OFF : lightingState.bloom > ON);
    if (want !== on) setOn(want);
  });
  return on ? <Effects /> : null;
}

function Effects() {
  const bloom = useRef<{ intensity: number } | null>(null);
  const vignette = useRef<{ uniforms: Map<string, { value: number }> } | null>(null);
  useFrame(() => {
    const k = lightingState.bloom;
    if (bloom.current) bloom.current.intensity = 0.2 + 0.7 * k;
    const dark = vignette.current?.uniforms.get('darkness');
    if (dark) dark.value = lightingState.vignette * Math.min(1, k * 3);
  });
  return (
    <EffectComposer multisampling={0}>
      <Bloom
        ref={bloom as never}
        mipmapBlur
        luminanceThreshold={0.85}
        luminanceSmoothing={0.15}
        intensity={0.6}
        radius={0.6}
      />
      <Vignette ref={vignette as never} offset={0.3} darkness={0.3} />
    </EffectComposer>
  );
}
