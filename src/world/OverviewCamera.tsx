import { OrbitControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import type { PerspectiveCamera } from 'three';
import { usePlayerStore } from '../player/playerStore';
import type { Terrain } from './terrain';
import { useViewStore } from './viewStore';
import type { ViewMode } from './viewStore';

export const PLAYER_NEAR = 0.5;
export const PLAYER_FAR = 2500;
const OVERVIEW_NEAR = 8;
const OVERVIEW_FAR = 7000;

/** Switch the camera between the follow-camera frustum and the (much larger) overview frustum. */
function configureCamera(cam: PerspectiveCamera, mode: ViewMode, cx: number, cz: number): void {
  if (mode === 'overview') {
    cam.near = OVERVIEW_NEAR;
    cam.far = OVERVIEW_FAR;
    cam.position.set(cx, 1700, cz + 1000);
    cam.lookAt(cx, 0, cz);
  } else {
    cam.near = PLAYER_NEAR;
    cam.far = PLAYER_FAR;
  }
  cam.updateProjectionMatrix();
}

/**
 * Overview mode (key O): a top-down-ish orbit camera over the whole campus. The follow camera
 * (`CameraRig`) pauses while this is active; a red pin marks where the player is.
 */
export function OverviewCamera({ terrain }: { terrain: Terrain }) {
  const mode = useViewStore((s) => s.mode);
  const camera = useThree((s) => s.camera);
  const b = terrain.bounds;
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;

  useEffect(() => {
    configureCamera(camera as PerspectiveCamera, mode, cx, cz);
  }, [mode, camera, cx, cz]);

  if (mode !== 'overview') return null;
  const p = usePlayerStore.getState().position;
  return (
    <>
      <OrbitControls
        makeDefault
        target={[cx, 0, cz]}
        enableDamping
        dampingFactor={0.1}
        minDistance={80}
        maxDistance={3600}
        maxPolarAngle={Math.PI * 0.48}
      />
      <mesh position={[p.x, p.y + 30, p.z]} rotation={[Math.PI, 0, 0]}>
        <coneGeometry args={[9, 60, 12]} />
        <meshBasicMaterial color="#e31837" fog={false} />
      </mesh>
    </>
  );
}
