import { useModeStore } from '../../modes/modeStore';
import { travelDuration, travelVerb } from '../../modes/travelTime';
import { useRouteStore } from '../../route/routeStore';
import { routeSummary } from '../settings/settings';
import { useSettingsStore } from '../settings/settingsStore';
import { floorLabel } from '../../core/room';
import { otherModeTime } from './cardText';
import { StartPicker } from './StartPicker';

/** Preview card for the chosen destination: distance, time, and the Go / Fly / Teleport actions. */
export function DestinationCard() {
  const destination = useRouteStore((s) => s.destination);
  const route = useRouteStore((s) => s.route);
  const units = useSettingsStore((s) => s.units);
  const status = useRouteStore((s) => s.status);
  const message = useRouteStore((s) => s.message);
  const started = useRouteStore((s) => s.started);
  const stepFree = useRouteStore((s) => s.stepFree);
  const approximate = useRouteStore((s) => s.approximateEntrance);
  const flying = useRouteStore((s) => s.flying);
  const startPlace = useRouteStore((s) => s.startPlace);
  const here = useRouteStore((s) => s.here);
  const mode = useModeStore((s) => s.mode);
  // Bikes always plan step-free: the toggle shows as on and locked while biking.
  const bikeForcesStepFree = useModeStore((s) => s.ground) === 'bike';
  const store = useRouteStore.getState();

  if (!destination || flying || status === 'arrived') return null;
  const noRoute = status === 'no-route';
  if (started && !noRoute) return null; // the live HUD takes over

  return (
    <section className="nav-card" aria-live="polite">
      <header className="nav-card-head">
        <h2>{destination.name}</h2>
        {destination.code && <span className="nav-chip">{destination.code}</span>}
      </header>

      {destination.room && (
        <p className="nav-card-room">
          Room {destination.room}
          {floorLabel(destination.room) && ` · ${floorLabel(destination.room)}`}
        </p>
      )}

      {status === 'routing' && <p className="nav-card-sub">Planning your route…</p>}
      {noRoute && <p className="nav-card-warn">{message ?? 'No route found.'}</p>}
      {here && !noRoute && (
        <p className="nav-card-sub">
          <strong>You're here</strong> — the entrance is right next to you.
        </p>
      )}
      {route && !noRoute && !here && (
        <p className="nav-card-sub">
          <strong>{routeSummary(route.length, travelDuration(route, mode), units)}</strong>{' '}
          {travelVerb(mode)}
          <span className="nav-card-times"> · {otherModeTime(route, mode)}</span>
          {approximate && ' · approximate entrance'}
        </p>
      )}

      <StartPicker />

      <label className="nav-toggle">
        <input
          type="checkbox"
          checked={stepFree || bikeForcesStepFree}
          disabled={bikeForcesStepFree}
          onChange={(e) => store.setStepFree(e.target.checked)}
        />
        <span>
          Step-free route
          {bikeForcesStepFree && <span className="nav-toggle-note"> · always on by bike</span>}
        </span>
      </label>

      <div className="nav-actions">
        {route && !noRoute && (
          <button className="nav-btn primary" onClick={() => store.start()}>
            {startPlace ? 'Go (take me there)' : here ? "I'm here" : 'Go'}
          </button>
        )}
        {route && !noRoute && (
          <button className="nav-btn" onClick={() => store.startFlight()}>
            Fly me there
          </button>
        )}
        <button className="nav-btn" onClick={() => store.teleportToDestination()}>
          Teleport
        </button>
        <button className="nav-btn ghost" onClick={() => store.cancel()}>
          Cancel
        </button>
      </div>
    </section>
  );
}
