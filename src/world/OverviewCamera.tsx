import { OrbitControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { Terrain } from './terrain';
import { useViewStore } from './viewStore';

/** Top-down-ish orbit camera over the whole campus: drag to rotate, right-drag to pan, wheel to zoom. */
export function OverviewCamera({ terrain }: { terrain: Terrain }) {
  const mode = useViewStore((s) => s.mode);
  const camera = useThree((s) => s.camera);
  const controls = useRef<OrbitControlsImpl>(null);

  useEffect(() => {
    if (mode !== 'overview') return;
    const b = terrain.bounds;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    camera.position.set(cx, 900, cz + 750);
    const c = controls.current;
    if (c) {
      c.target.set(cx, 0, cz);
      c.update();
    } else {
      camera.lookAt(cx, 0, cz);
    }
  }, [mode, camera, terrain]);

  if (mode !== 'overview') return null;
  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.12}
      minDistance={40}
      maxDistance={2600}
      maxPolarAngle={Math.PI * 0.47}
    />
  );
}
