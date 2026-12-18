import { useFrame } from '@react-three/fiber';
import { Suspense, lazy, useState } from 'react';
import { lightingState, POSTFX_OFF, POSTFX_ON } from '../lightingState';
import { useQualitySettings } from '../quality';

// The post-processing library (~100 kB gzip) is only downloaded the first time bloom is needed.
const Effects = lazy(() => import('./PostFxEffects'));

/**
 * Post-processing, High quality only, and only from dusk through night when it is needed: soft bloom on
 * lit windows and lamps plus a vignette. By day the composer is not mounted, so the plain renderer
 * (with its native MSAA and the ink outlines) runs at zero extra cost.
 */
export function PostFx() {
  const { postFx } = useQualitySettings();
  const [on, setOn] = useState(false);
  useFrame(() => {
    const want =
      postFx && (on ? lightingState.bloom > POSTFX_OFF : lightingState.bloom > POSTFX_ON);
    if (want !== on) setOn(want);
  });
  return on ? (
    <Suspense fallback={null}>
      <Effects />
    </Suspense>
  ) : null;
}
