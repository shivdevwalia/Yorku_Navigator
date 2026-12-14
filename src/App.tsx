import { Canvas } from '@react-three/fiber';
import { useEffect } from 'react';
import { CameraRig } from './player/CameraRig';
import { CharacterPicker } from './player/CharacterPicker';
import { PlayerController } from './player/PlayerController';
import { TouchControls } from './player/TouchControls';
import { useIsTouch } from './player/useIsTouch';
import { useKeyboard } from './player/useKeyboard';
import { BuildingLabels } from './world/BuildingLabels';
import { DebugOverlay } from './world/DebugOverlay';
import { Environment } from './world/Environment';
import { LoadingScreen } from './world/LoadingScreen';
import { OverviewCamera } from './world/OverviewCamera';
import { PerfProbe } from './world/PerfProbe';
import { RealWorldView } from './world/RealWorldView';
import { useViewHotkeys } from './world/useViewHotkeys';
import { useWorldStore } from './world/worldStore';
import './player/player.css';
import './world/world.css';

const SKY_COLOR = '#9fd3f0';

export function App() {
  const status = useWorldStore((s) => s.status);
  const data = useWorldStore((s) => s.data);
  const world = useWorldStore((s) => s.world);
  const spawn = useWorldStore((s) => s.spawn);
  const load = useWorldStore((s) => s.load);
  const isTouch = useIsTouch();
  useKeyboard();
  useViewHotkeys();

  useEffect(() => {
    void load();
  }, [load]);

  const ready = status === 'ready' && data !== null && world !== null;

  return (
    <>
      <Canvas
        shadows="percentage"
        dpr={[1, 1.5]}
        gl={{ powerPreference: 'high-performance' }}
        camera={{ position: [0, 6, 10], fov: 55, near: 0.3, far: 4000 }}
      >
        <color attach="background" args={[SKY_COLOR]} />
        <PerfProbe />
        {ready && (
          <>
            <Environment />
            <RealWorldView data={data} />
            <PlayerController world={world} spawn={spawn} />
            <CameraRig world={world} />
            <OverviewCamera terrain={data.terrain} />
            <BuildingLabels buildings={data.buildings} />
          </>
        )}
      </Canvas>
      <div className="overlay">YorkU Navigator — work in progress</div>
      <DebugOverlay />
      <LoadingScreen />
      {ready && <CharacterPicker />}
      {isTouch ? (
        <TouchControls />
      ) : (
        <div className="help">
          WASD / arrows move · Shift run · Space jump · drag to look · wheel zoom · O overview · F3
          stats
        </div>
      )}
    </>
  );
}
