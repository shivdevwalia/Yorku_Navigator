import { useModeStore } from '../../modes/modeStore';
import { scaleRemaining } from '../../modes/travelTime';
import { useRouteStore } from '../../route/routeStore';
import { formatDistance, formatDuration, instructionText } from '../../route/tracking';

const ARROWS: Record<string, string> = {
  depart: '↑',
  'slight-left': '↖',
  'slight-right': '↗',
  left: '←',
  right: '→',
  'sharp-left': '↩',
  'sharp-right': '↪',
  steps: '▤',
  crossing: '⇢',
  arrive: '⚑',
};

/** Compact guidance while walking: next turn, remaining distance and time. */
export function NavHud() {
  const destination = useRouteStore((s) => s.destination);
  const route = useRouteStore((s) => s.route);
  const status = useRouteStore((s) => s.status);
  const started = useRouteStore((s) => s.started);
  const progress = useRouteStore((s) => s.progress);
  const flying = useRouteStore((s) => s.flying);
  const mode = useModeStore((s) => s.mode);
  const store = useRouteStore.getState();

  if (!destination || !route || !started || status !== 'navigating' || flying) return null;
  const idx = progress?.nextStepIndex ?? -1;
  const step = idx >= 0 ? route.steps[idx] : route.steps[route.steps.length - 1];
  const toStep = progress?.distanceToNextStep ?? step?.distanceFromStart ?? 0;
  const remainingLength = progress?.remainingLength ?? route.length;
  const remainingDuration = scaleRemaining(
    progress?.remainingDuration ?? route.duration,
    route,
    mode,
  );
  const off = (progress?.lateral ?? 0) > 25;

  return (
    <section className="nav-hud" aria-live="polite">
      <div className="nav-hud-arrow" aria-hidden="true">
        {ARROWS[step?.kind ?? 'depart'] ?? '↑'}
      </div>
      <div className="nav-hud-body">
        <div className="nav-hud-instruction">
          {off
            ? 'Off route — finding a new way…'
            : step
              ? instructionText(step.text, toStep)
              : 'Head out'}
        </div>
        <div className="nav-hud-sub">
          {destination.name} · {formatDistance(remainingLength)} ·{' '}
          {formatDuration(remainingDuration)}
        </div>
      </div>
      <button className="nav-hud-end" onClick={() => store.cancel()} aria-label="End navigation">
        ✕
      </button>
    </section>
  );
}
