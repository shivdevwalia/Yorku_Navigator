/**
 * Pure live-navigation rules: off-route detection, arrival, and the wording of the HUD.
 */

/** More than this far from the route (m) counts as off route. */
export const OFF_ROUTE_DISTANCE = 25;
/** ...for at least this long (ms) before a reroute is requested. */
export const OFF_ROUTE_TIME_MS = 2000;
/** Never reroute more often than this (ms). */
export const REROUTE_COOLDOWN_MS = 3000;
/**
 * Within this many metres of the entrance you have arrived. The same radius counts a building as
 * visited (`VISIT_RADIUS` in src/game/visits.ts), so the arrival banner and the visit/quest step
 * happen together (GAME-09). The spawn point is about 8 m from Vari Hall's door, outside it.
 */
export const ARRIVAL_RADIUS = 6;
/**
 * Choosing a building while standing this close to its door (m) says "You're here" on the card
 * instead of planning a walk (NAV-05): the default spawn, ~8 m from Vari Hall's door, counts.
 * "Go" then arrives; walking more than `HERE_RADIUS + 3` away turns it into a normal route.
 */
export const HERE_RADIUS = 12;
/**
 * ...and only when the walk there is short (m): a door 10 m away on the other side of a wall, or
 * across a fence, is not "here" (the route round may be 100 m).
 */
export const HERE_ROUTE_MAX = 20;
/** No progress along the route for this long (ms) while trying to move means stuck: reroute. */
export const NO_PROGRESS_MS = 4000;
/** Moving less than this (m) along the route or on the ground counts as no progress. */
export const NO_PROGRESS_METRES = 1.5;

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

/**
 * Decides when a player who is trying to move is stuck (pinned on a wall, wedged in a corner): no
 * progress along the route and almost no movement for `timeMs`. Standing still on purpose (no move
 * input) never counts. Returns true when a reroute from the current position is due.
 */
export class NoProgressDetector {
  private since: number | null = null;
  private bestAlong = 0;
  private anchor = { x: 0, z: 0 };
  private lastReroute = -Infinity;

  constructor(
    private readonly timeMs = NO_PROGRESS_MS,
    private readonly metres = NO_PROGRESS_METRES,
    private readonly cooldownMs = REROUTE_COOLDOWN_MS,
  ) {}

  update(along: number, pos: { x: number; z: number }, trying: boolean, nowMs: number): boolean {
    const moved = Math.hypot(pos.x - this.anchor.x, pos.z - this.anchor.z);
    if (
      !trying ||
      this.since === null ||
      along > this.bestAlong + this.metres ||
      moved > this.metres
    ) {
      this.since = trying ? nowMs : null;
      this.bestAlong = Math.max(this.bestAlong, along);
      this.anchor = { x: pos.x, z: pos.z };
      return false;
    }
    if (nowMs - this.since < this.timeMs) return false;
    if (nowMs - this.lastReroute < this.cooldownMs) return false;
    this.lastReroute = nowMs;
    this.since = nowMs;
    return true;
  }

  /** A new route: progress is measured along it from scratch. */
  reset(): void {
    this.since = null;
    this.bestAlong = 0;
  }
}

/**
 * "You're here": choosing a building whose door is within `HERE_RADIUS` in a straight line and at
 * most `HERE_ROUTE_MAX` metres away by the route.
 */
export function isHere(
  pos: { x: number; z: number },
  door: { x: number; z: number },
  routeLength: number,
): boolean {
  return routeLength <= HERE_ROUTE_MAX && hasArrived(pos, door, HERE_RADIUS);
}

/**
 * True when the player is trying to walk or ride (a movement key or the joystick is held). In fly
 * mode the same keys move the drone camera and the character stands still, so they never count:
 * otherwise the no-progress detector would reroute every few seconds while flying.
 */
export function tryingToMove(mode: string, moveX: number, moveY: number): boolean {
  return (mode === 'walk' || mode === 'bike') && (moveX !== 0 || moveY !== 0);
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
