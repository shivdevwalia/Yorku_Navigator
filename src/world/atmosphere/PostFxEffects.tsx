import { useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useRef } from 'react';
import { lightingState } from '../lightingState';

export default function Effects() {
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
