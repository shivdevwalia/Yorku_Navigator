import { useEffect, useState } from 'react';
import { usePlayerStore } from '../player/playerStore';
import { useViewStore } from '../world/viewStore';
import { drone } from './droneRuntime';
import { modeHint, speedLabel } from './modeHints';
import { useModeStore } from './modeStore';

/**
 * Text of the desktop bottom hint strip: mode-aware (walk / bike / fly / overview), with a small
 * speed readout while biking or flying. Rendered inside App's `.help` strip.
 */
export function ModeHint() {
  const mode = useModeStore((s) => s.mode);
  const overview = useViewStore((s) => s.mode === 'overview');
  const [speed, setSpeed] = useState<string | null>(null);

  const showSpeed = mode !== 'walk' && !overview;

  useEffect(() => {
    if (!showSpeed) return;
    // A 4 Hz poll keeps React out of the per-frame path.
    const id = window.setInterval(() => {
      const v = mode === 'fly' ? drone.speed : usePlayerStore.getState().speed;
      setSpeed(speedLabel(mode, v));
    }, 250);
    return () => window.clearInterval(id);
  }, [mode, showSpeed]);

  return (
    <>
      {modeHint(mode, overview)}
      {showSpeed && speed && <span className="mode-speed"> · {speed}</span>}
    </>
  );
}
