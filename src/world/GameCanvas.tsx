import { Canvas, useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { CameraRig } from '../player/CameraRig';
import { PlayerController } from '../player/PlayerController';
import { DebugDriver } from './DebugDriver';
import { Environment } from './Environment';
import { LabelDriver } from './Labels';
import { OverviewCamera, PLAYER_FAR, PLAYER_NEAR } from './OverviewCamera';
import type { RealWorld } from './RealWorld';
import { Trees, WorldMeshes } from './WorldMeshes';
import type { WorldData } from './worldData';
import { useWorldStore } from './worldStore';
import type { Vec2 } from './WorldQuery';

/** Tells the loading screen that the real world has been drawn. */
function ReadySignal() {
  const frames = useRef(0);
  useFrame(() => {
    if (frames.current < 3 && ++frames.current === 3) useWorldStore.getState().markRendered();
  });
  return null;
}

interface Props {
  data: WorldData;
  world: RealWorld;
  spawn: Vec2;
}

/** The whole 3D scene. Lazy-loaded so the loading screen appears before three.js is parsed. */
export default function GameCanvas({ data, world, spawn }: Props) {
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 1.5]}
      gl={{ powerPreference: 'high-performance' }}
      camera={{ position: [spawn.x, 8, spawn.z + 12], fov: 55, near: PLAYER_NEAR, far: PLAYER_FAR }}
    >
      <Environment />
      <WorldMeshes data={data} />
      <Trees data={data} />
      <PlayerController world={world} spawn={spawn} />
      <CameraRig world={world} />
      <OverviewCamera terrain={data.terrain} />
      <LabelDriver buildings={data.buildings} />
      <DebugDriver />
      <ReadySignal />
    </Canvas>
  );
}
