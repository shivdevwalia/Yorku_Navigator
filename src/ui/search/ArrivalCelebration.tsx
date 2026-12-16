import { useEffect } from 'react';
import { floorLabel } from '../../core/room';
import { useRouteStore } from '../../route/routeStore';

const SHOW_MS = 5000;

/** "You've arrived at …!" banner; the confetti is drawn in the 3D scene. Then back to idle. */
export function ArrivalCelebration() {
  const status = useRouteStore((s) => s.status);
  const name = useRouteStore((s) => s.destination?.name);
  const room = useRouteStore((s) => s.destination?.room);

  useEffect(() => {
    if (status !== 'arrived') return;
    const id = window.setTimeout(() => useRouteStore.getState().finishArrival(), SHOW_MS);
    return () => window.clearTimeout(id);
  }, [status]);

  if (status !== 'arrived') return null;
  return (
    <div
      className="nav-arrived"
      role="status"
      onClick={() => useRouteStore.getState().finishArrival()}
    >
      <div className="nav-arrived-emoji" aria-hidden="true">
        🎉
      </div>
      <div className="nav-arrived-text">You’ve arrived at {name}!</div>
      {room && (
        <div className="nav-arrived-room">
          Room {room}
          {floorLabel(room) && ` · ${floorLabel(room)}`}
        </div>
      )}
    </div>
  );
}
