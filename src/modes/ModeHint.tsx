import { useEffect, useState } from 'react';
import { usePlayerStore } from '../player/playerStore';
import { useViewStore } from '../world/viewStore';
import { drone } from './droneRuntime';
import { FLY_KEY_GUIDE, modeHint, speedLabel } from './modeHints';
import { useModeStore } from './modeStore';

/**
 * Text of the desktop bottom hint strip: mode-aware (walk / bike / fly / overview), with a small
 * speed readout while biking or flying. Rendered inside App's `.help` strip. While flying the strip
 * becomes a small key guide (keycaps and plain words) instead of one dense line.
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

  if (mode === 'fly' && !overview) {
    return (
      <div className="fly-keys" data-hud-exclude="" role="group" aria-label="Flying controls">
        <div className="fly-keys-title">
          Flying{speed && <span className="mode-speed"> · {speed}</span>}
        </div>
        <ul className="fly-keys-list">
          {FLY_KEY_GUIDE.map((row) => (
            <li key={row.label}>
              <span className="fly-keys-caps">
                {row.keys.map((k) => (
                  <kbd key={k} className={k.length > 1 ? 'wide' : ''}>
                    {k}
                  </kbd>
                ))}
              </span>
              <span className="fly-keys-label">{row.label}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <>
      {modeHint(mode, overview)}
      {showSpeed && speed && <span className="mode-speed"> · {speed}</span>}
    </>
  );
}
