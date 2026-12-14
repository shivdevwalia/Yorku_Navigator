/**
 * Pure live-navigation rules: off-route detection, arrival, and the wording of the HUD.
 */

/** More than this far from the route (m) counts as off route. */
export const OFF_ROUTE_DISTANCE = 25;
/** ...for at least this long (ms) before a reroute is requested. */
export const OFF_ROUTE_TIME_MS = 2000;
/** Never reroute more often than this (ms). */
export const REROUTE_COOLDOWN_MS = 3000;
/** Within this many metres of the entrance you have arrived. */
export const ARRIVAL_RADIUS = 12;

/**
 * Decides when to reroute. Feed it the lateral distance from the route every tick; it returns
 * true once the player has been off route for `timeMs` and the cooldown since the last reroute
 * has passed. Call `reset()` when a new route is installed.
 */
export class OffRouteDetector {
  private offSince: number | null = null;
  private lastReroute = -Infinity;

  constructor(
    private readonly distance = OFF_ROUTE_DISTANCE,
    private readonly timeMs = OFF_ROUTE_TIME_MS,
    private readonly cooldownMs = REROUTE_COOLDOWN_MS,
  ) {}

  update(lateral: number, nowMs: number): boolean {
    if (lateral <= this.distance) {
      this.offSince = null;
      return false;
    }
    if (this.offSince === null) this.offSince = nowMs;
    if (nowMs - this.offSince < this.timeMs) return false;
    if (nowMs - this.lastReroute < this.cooldownMs) return false;
    this.lastReroute = nowMs;
    this.offSince = nowMs; // still off route: wait the full time again before another attempt
    return true;
  }

  reset(): void {
    this.offSince = null;
  }
}

export function hasArrived(
  pos: { x: number; z: number },
  entrance: { x: number; z: number },
  radius = ARRIVAL_RADIUS,
): boolean {
  return Math.hypot(pos.x - entrance.x, pos.z - entrance.z) <= radius;
}

/** "45 m" below a kilometre (rounded to 5 m above 20 m), "1.2 km" above. */
export function formatDistance(m: number): string {
  if (!Number.isFinite(m) || m < 0) return '—';
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  if (m >= 20) return `${Math.round(m / 5) * 5} m`;
  return `${Math.max(0, Math.round(m))} m`;
}

/** "3 min" / "1 h 5 min" / "<1 min". */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const min = Math.round(seconds / 60);
  if (min < 1) return '<1 min';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

function lowerFirst(s: string): string {
  return s.length > 0 ? s[0]!.toLowerCase() + s.slice(1) : s;
}

/**
 * HUD wording: "In 40 m, turn left near Vari Hall"; closer than 15 m the distance is dropped
 * ("Turn left near Vari Hall"), as the turn is now.
 */
export function instructionText(stepText: string, distanceToStep: number): string {
  if (distanceToStep < 15) return stepText;
  return `In ${formatDistance(distanceToStep)}, ${lowerFirst(stepText)}`;
}
