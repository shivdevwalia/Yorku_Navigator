import { useEffect } from 'react';
import { useIsTouch } from '../../player/useIsTouch';
import { applyDeepLink, useRouteStore } from '../../route/routeStore';
import { useNavTracker } from '../../route/useNavTracker';
import { useWorldStore } from '../../world/worldStore';
import { ArrivalCelebration } from './ArrivalCelebration';
import { DestinationCard } from './DestinationCard';
import { NavHud } from './NavHud';
import { SearchBar } from './SearchBar';
import { skipLabel } from './cardText';
import './nav.css';

/** All navigation UI: search, destination card, live HUD, arrival banner, fly-over skip. */
export function NavigationUI() {
  const rendered = useWorldStore((s) => s.rendered);
  const flying = useRouteStore((s) => s.flying);
  const touch = useIsTouch();
  useNavTracker();

  // Open with ?to=… already routed, once the world is on screen.
  useEffect(() => {
    if (rendered) applyDeepLink();
  }, [rendered]);

  // Esc ends the fly-over.
  useEffect(() => {
    if (!flying) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') useRouteStore.getState().stopFlight();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flying]);

  return (
    <>
      <SearchBar />
      <DestinationCard />
      <NavHud />
      <ArrivalCelebration />
      {flying && (
        <button className="nav-skip" onClick={() => useRouteStore.getState().stopFlight()}>
          {skipLabel(touch)}
        </button>
      )}
    </>
  );
}
