import { Canvas } from '@react-three/fiber';
import { useMemo } from 'react';
import { CameraRig } from './player/CameraRig';
import { CharacterPicker } from './player/CharacterPicker';
import { PlayerController } from './player/PlayerController';
import { TouchControls } from './player/TouchControls';
import { useIsTouch } from './player/useIsTouch';
import { useKeyboard } from './player/useKeyboard';
import { StubWorld } from './world/StubWorld';
import { StubWorldView } from './world/StubWorldView';
import './player/player.css';

const SKY_COLOR = '#9fd3f0';

export function App() {
  // Temporary: a stub world with rolling terrain and a few box buildings. The real campus will
  // implement the same WorldQuery interface.
  const world = useMemo(() => new StubWorld(), []);
  const isTouch = useIsTouch();
  useKeyboard();

  return (
    <>
      <Canvas
        shadows="percentage"
        dpr={[1, 1.5]}
        camera={{ position: [0, 6, 10], fov: 55, near: 0.3, far: 3000 }}
      >
        <color attach="background" args={[SKY_COLOR]} />
        <fog attach="fog" args={[SKY_COLOR, 150, 450]} />
        <StubWorldView world={world} />
        <PlayerController world={world} />
        <CameraRig world={world} />
      </Canvas>
      <div className="overlay">YorkU Navigator — work in progress</div>
      <CharacterPicker />
      {isTouch ? (
        <TouchControls />
      ) : (
        <div className="help">
          WASD / arrows move · Shift run · Space jump · drag to look · wheel zoom · T turbo
        </div>
      )}
    </>
  );
}
