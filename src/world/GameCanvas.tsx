import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { getConsoleFunction, setConsoleFunction } from 'three';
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
import { QUALITY_SETTINGS, useQualitySettings, useQualityStore } from './quality';
import { canvasDpr } from './autoQuality';
import { postFxSettled } from './lightingState';
import { GraphicsGuard, GraphicsNotice } from './GraphicsGuard';
import { Life } from './life/Life';
import { Collectibles } from '../ui/game/Collectibles';
import { Trees, WorldMeshes } from './WorldMeshes';
import type { WorldData } from './worldData';
import { useWorldStore } from './worldStore';
import type { Spawn } from './spawn';

// R3F 9 creates a `THREE.Clock` for its frame loop, which three r183+ reports as deprecated on every load
// (QA WORLD-11). The app itself never uses Clock (`state.clock` is R3F's); drop only that one message.
const previousConsole = getConsoleFunction();
setConsoleFunction((type, message, ...params) => {
  if (type === 'warn' && message.startsWith('THREE.Clock: This module has been deprecated')) return;
  if (previousConsole) previousConsole(type, message, ...params);
  else console[type](message, ...params);
});

/** Give up waiting for shader prewarm after this long (ms) and show the world anyway. */
const PREWARM_TIMEOUT_MS = 10000;

/**
 * Tells the loading screen that the real world has been drawn, after prewarming: every material in the
 * scene is compiled first (`compileAsync`, non-blocking where the browser supports parallel shader
 * compile), and at dusk/night on High the post-fx composer is mounted and has drawn. So the multi-second
 * shader-compile freezes happen behind the loading screen, not in the first seconds of play (QA PERF-05).
 */
function ReadySignal() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const st = useRef({ compiled: false, frames: 0, done: false, t0: 0 });
  useEffect(() => {
    let alive = true;
    st.current.t0 = performance.now();
    gl.compileAsync(scene, camera)
      .catch(() => undefined)
      .finally(() => {
        if (alive) st.current.compiled = true;
      });
    return () => {
      alive = false;
    };
  }, [gl, scene, camera]);
  useFrame(() => {
    const s = st.current;
    if (s.done) return;
    const timedOut = performance.now() - s.t0 > PREWARM_TIMEOUT_MS;
    const { postFx } = QUALITY_FOR_READY();
    if (!timedOut && (!s.compiled || !postFxSettled(postFx))) return;
    if (++s.frames >= 3) {
      s.done = true;
      useWorldStore.getState().markRendered();
    }
  });
  return null;
}
const QUALITY_FOR_READY = () => QUALITY_SETTINGS[useQualityStore.getState().quality];

interface Props {
  data: WorldData;
  world: RealWorld;
  spawn: Spawn;
}

/** The whole 3D scene. Lazy-loaded so the loading screen appears before three.js is parsed. */
export default function GameCanvas({ data, world, spawn }: Props) {
  const { maxDpr, maxPixels } = useQualitySettings();
  // Starting ratio; `QualityWatch` keeps it up to date with the canvas size and the Auto watcher.
  const [dpr] = useState(() =>
    canvasDpr(window.innerWidth, window.innerHeight, window.devicePixelRatio, maxDpr, maxPixels),
  );
  return (
    <>
      <Canvas
        flat // toon look: no tone mapping
        shadows="percentage"
        dpr={dpr}
        gl={{ powerPreference: 'high-performance' }}
        camera={{
          position: [spawn.x, 8, spawn.z + 12],
          fov: 55,
          near: PLAYER_NEAR,
          far: PLAYER_FAR,
        }}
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
        <GraphicsGuard />
        <ReadySignal />
      </Canvas>
      <GraphicsNotice />
    </>
  );
}
