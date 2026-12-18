import { Suspense, lazy, useEffect } from 'react';
import { IntroOverlay } from './intro/IntroOverlay';
import { useIntroStore } from './intro/introState';
import { ModeControls } from './modes/ModeControls';
import { CharacterPicker } from './player/CharacterPicker';
import { TouchControls } from './player/TouchControls';
import { useIsTouch } from './player/useIsTouch';
import { useKeyboard } from './player/useKeyboard';
import { SoundSystem } from './audio/SoundSystem';
import { soundDisabled } from './audio/soundStore';
import { ClassesPanel } from './ui/classes/ClassesPanel';
import { GameUI } from './ui/game/GameUI';
import { SettingsPanel } from './ui/settings/SettingsPanel';
import { HelpUI } from './ui/help/HelpUI';
import { useCloseSheetsOnOutsideTap } from './ui/help/outsideTap';
import { NavigationUI } from './ui/search/NavigationUI';
import { DebugOverlay } from './world/DebugOverlay';
import { LabelLayer } from './world/LabelLayer';
import { LoadingScreen } from './world/LoadingScreen';
import { Minimap } from './ui/minimap';
import { useViewStore } from './world/viewStore';
import { useWorldKeys } from './world/useWorldKeys';
import { useWorldStore } from './world/worldStore';
import './player/player.css';

// The 3D scene (three.js, R3F, drei) is a separate chunk: the loading screen shows while it downloads.
const loadGameCanvas = () => import('./world/GameCanvas');
const GameCanvas = lazy(loadGameCanvas);
// Start downloading the 3D chunk right away, in parallel with the campus data.
void loadGameCanvas();

export function App() {
  const isTouch = useIsTouch();
  const status = useWorldStore((s) => s.status);
  const data = useWorldStore((s) => s.data);
  const world = useWorldStore((s) => s.world);
  const spawn = useWorldStore((s) => s.spawn);
  const overview = useViewStore((s) => s.mode === 'overview');
  const introActive = useIntroStore(
    (s) => s.phase === 'waiting' || s.phase === 'playing' || s.phase === 'skipping',
  );
  useKeyboard();
  useWorldKeys();
  useCloseSheetsOnOutsideTap();

  useEffect(() => {
    void useWorldStore.getState().load();
  }, []);

  return (
    <>
      {status === 'ready' && data && world && (
        <Suspense fallback={null}>
          <GameCanvas data={data} world={world} spawn={spawn} />
        </Suspense>
      )}
      <LabelLayer />
      <div className="overlay">
        YorkU Navigator<span className="wip"> — work in progress</span>
      </div>
      {/* The HUD stays hidden during the intro flyover and fades in at the hand-off. */}
      <div className={`hud-fade${introActive ? ' hidden' : ''}`}>
        {/* DOM order = Tab order, following the layout (UI-09): search and card, the top-right icons
            (sound, settings, help, character), the left column, then the bottom controls. */}
        <NavigationUI />
        <SoundSystem />
        <SettingsPanel appMode="3d" soundAvailable={!soundDisabled()} />
        <HelpUI />
        <CharacterPicker />
        <ClassesPanel />
        <GameUI />
        <ModeControls />
        {isTouch ? (
          <TouchControls />
        ) : (
          <div className="help">
            {overview
              ? 'Overview: drag to orbit · wheel zoom · O back to character'
              : 'WASD / arrows move · Shift run · Space jump · B bike · V fly · drag to look · wheel zoom · O overview · F3 stats'}
          </div>
        )}
        <Minimap />
      </div>
      <DebugOverlay />
      <IntroOverlay />
      <LoadingScreen />
    </>
  );
}
