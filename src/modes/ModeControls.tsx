import { useEffect } from 'react';
import { isIntroActive } from '../intro/introState';
import { useIsTouch } from '../player/useIsTouch';
import { flight } from '../route/runtime';
import { useViewStore } from '../world/viewStore';
import { droneInputBlocked } from './drone';
import { drone } from './droneRuntime';
import { modeKeysAllowed } from './modeHints';
import { useModeStore } from './modeStore';
import './modes.css';

function isTyping(t: EventTarget | null): boolean {
  return (
    t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
  );
}

/** Modes can't change while the intro or the route fly-over owns the camera. */
function locked(): boolean {
  return isIntroActive() || flight.active;
}

function inOverview(): boolean {
  return useViewStore.getState().mode === 'overview';
}

function panelOpen(): boolean {
  return droneInputBlocked(document);
}

/**
 * B = bike, V = fly; in fly mode E/Space up, Q/Ctrl down, Esc leaves. Ignored in the overview
 * (MODE-11) and while a modal panel is open (MODE-09: Esc then only closes the panel). Listens in
 * the capture phase so it sees the panel still open before the panel's own Esc handler closes it.
 */
function useModeKeys(): void {
  useEffect(() => {
    const { dispatch } = useModeStore.getState();
    const onDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.altKey) return;
      const panel = panelOpen();
      const flying = useModeStore.getState().mode === 'fly';
      if (flying && !panel) {
        if (e.code === 'KeyE' || e.code === 'Space') drone.keyUp = 1;
        else if (e.code === 'KeyQ' || e.code === 'ControlLeft' || e.code === 'ControlRight') {
          drone.keyUp = -1;
          e.preventDefault();
        } else if (e.code === 'Escape') dispatch('exitFly');
      }
      if (e.ctrlKey || e.repeat || locked() || !modeKeysAllowed(inOverview(), panel)) return;
      if (e.code === 'KeyB') dispatch('toggleBike');
      else if (e.code === 'KeyV') dispatch('toggleFly');
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyE' || e.code === 'Space') drone.keyUp = drone.keyUp > 0 ? 0 : drone.keyUp;
      else if (e.code === 'KeyQ' || e.code === 'ControlLeft' || e.code === 'ControlRight') {
        drone.keyUp = drone.keyUp < 0 ? 0 : drone.keyUp;
      }
    };
    const reset = () => {
      drone.keyUp = 0;
    };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', reset);
    };
  }, []);
}

/** Bike / fly buttons (usable on touch), up/down buttons for the drone, and the transient notice. */
export function ModeControls() {
  useModeKeys();
  const mode = useModeStore((s) => s.mode);
  const notice = useModeStore((s) => s.notice);
  const touch = useIsTouch();

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => useModeStore.getState().setNotice(null), 4000);
    return () => window.clearTimeout(id);
  }, [notice]);

  const toggle = (a: 'toggleBike' | 'toggleFly') => () => {
    if (locked()) return;
    // From the overview, return to the character first so the change is visible (MODE-11).
    if (inOverview()) useViewStore.getState().setMode('player');
    useModeStore.getState().dispatch(a);
  };
  const hold = (v: number) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      drone.touchUp = v;
    },
    onPointerUp: () => {
      drone.touchUp = 0;
    },
    onPointerCancel: () => {
      drone.touchUp = 0;
    },
  });

  return (
    <>
      <div className="mode-btns" onPointerDown={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="mode-btn"
          aria-pressed={mode === 'bike'}
          aria-label={mode === 'bike' ? 'Get off the bike (B)' : 'Ride a bike (B)'}
          title="Bike (B)"
          onClick={toggle('toggleBike')}
        >
          🚲 {mode === 'bike' ? 'Walk' : 'Bike'}
          {!touch && <kbd>B</kbd>}
        </button>
        <button
          type="button"
          className="mode-btn"
          aria-pressed={mode === 'fly'}
          aria-label={mode === 'fly' ? 'Land the drone (V)' : 'Fly a drone (V)'}
          title="Fly (V)"
          onClick={toggle('toggleFly')}
        >
          🛸 {mode === 'fly' ? 'Land' : 'Fly'}
          {!touch && <kbd>V</kbd>}
        </button>
      </div>
      {mode === 'fly' && touch && (
        <div className="drone-vert">
          <button type="button" className="mode-btn round" aria-label="Up" {...hold(1)}>
            ▲
          </button>
          <button type="button" className="mode-btn round" aria-label="Down" {...hold(-1)}>
            ▼
          </button>
        </div>
      )}
      {notice && (
        <div className="mode-notice" role="status">
          {notice}
        </div>
      )}
    </>
  );
}
