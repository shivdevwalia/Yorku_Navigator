import { Canvas, useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { IntroCamera } from '../intro/IntroCamera';
import { CameraRig } from '../player/CameraRig';
import { PlayerController } from '../player/PlayerController';
import { DroneCamera } from '../modes/DroneCamera';
import { FlyCamera } from '../route/FlyCamera';
import { RouteVisuals } from '../route/RouteVisuals';
import { DebugDriver } from './DebugDriver';
import { Environment } from './Environment';
import { LabelDriver } from './Labels';
import { OverviewCamera, PLAYER_FAR, PLAYER_NEAR } from './OverviewCamera';
import type { RealWorld } from './RealWorld';
import { QualityWatch } from './QualityWatch';
import { useQualitySettings } from './quality';
import { Life } from './life/Life';
import { Collectibles } from '../ui/game/Collectibles';
import { Trees, WorldMeshes } from './WorldMeshes';
import type { WorldData } from './worldData';
import { useWorldStore } from './worldStore';
import type { Spawn } from './spawn';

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
  spawn: Spawn;
}

/** The whole 3D scene. Lazy-loaded so the loading screen appears before three.js is parsed. */
export default function GameCanvas({ data, world, spawn }: Props) {
  const { maxDpr } = useQualitySettings();
  return (
    <Canvas
      flat // toon look: no tone mapping
      shadows="percentage"
      dpr={[1, maxDpr]}
      gl={{ powerPreference: 'high-performance' }}
      camera={{ position: [spawn.x, 8, spawn.z + 12], fov: 55, near: PLAYER_NEAR, far: PLAYER_FAR }}
    >
      <Environment />
      <WorldMeshes data={data} />
      <Trees data={data} />
      <Life data={data} world={world} />
      <Collectibles world={world} />
      <PlayerController world={world} spawn={spawn} />
      <CameraRig world={world} />
      <RouteVisuals world={world} />
      <FlyCamera world={world} />
      <DroneCamera world={world} />
      <IntroCamera world={world} buildings={data.buildings} />
      <OverviewCamera terrain={data.terrain} />
      <LabelDriver buildings={data.buildings} />
      <DebugDriver />
      <QualityWatch />
      <ReadySignal />
    </Canvas>
  );
}
