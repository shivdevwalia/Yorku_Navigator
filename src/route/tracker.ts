/**
 * Live navigation loop (about 10 Hz): where is the player on the route, what is left, is it time
 * to reroute, have they arrived.
 */
import { input } from '../player/input';
import { usePlayerStore } from '../player/playerStore';
import { indexPolyline, nextStepIndex, projectOnPolyline, remainingPolyline } from './polyline';
import type { PolylineIndex } from './polyline';
import { playerStart, useRouteStore } from './routeStore';
import { routeRuntime } from './runtime';
import {
  HERE_RADIUS,
  NoProgressDetector,
  OffRouteDetector,
  hasArrived,
  tryingToMove,
} from './tracking';
import { useModeStore } from '../modes/modeStore';
import { useWorldStore } from '../world/worldStore';

const detector = new OffRouteDetector();
const stuck = new NoProgressDetector();
const indexCache = new WeakMap<object, PolylineIndex>();
let lastRouteVersion = -1;
let lastAlong = 0;
let lastPublish = 0;
let lastRetry = 0;
/** Where the player was when planning failed; we retry once they have moved away from it. */
let retryAnchor: { x: number; z: number } | null = null;

const PUBLISH_MS = 250;
const RETRY_MS = 2000;

/** One tick of the tracker. `now` is a millisecond clock. */
export function tickTracker(now: number): void {
  const s = useRouteStore.getState();
  if (!useWorldStore.getState().rendered) return;
  if (s.flying) return; // the camera is away; the player has not moved

  // Previewing a route from a start place: the player is not on it, so there is nothing to track.
  if (s.startPlace && !s.started) return;

  // No route yet (e.g. "walk closer to a path"): retry now and then once the player has moved.
  if (s.status !== 'no-route') retryAnchor = null;
  if (s.status === 'no-route' && s.destination) {
    const p = playerStart();
    if (!retryAnchor) {
      retryAnchor = p;
    } else if (
      now - lastRetry > RETRY_MS &&
      Math.hypot(p.x - retryAnchor.x, p.z - retryAnchor.z) > 3
    ) {
      lastRetry = now;
      retryAnchor = p;
      s.reroute();
    }
    return;
  }
  if (s.status !== 'navigating' || !s.route || !s.destination) return;

  if (routeRuntime.routeVersion !== lastRouteVersion) {
    lastRouteVersion = routeRuntime.routeVersion;
    lastAlong = 0;
    detector.reset();
    stuck.reset();
    lastPublish = 0; // publish the new route's numbers on this tick, not the old ones (NAV-13)
  }
  let idx = indexCache.get(s.route);
  if (!idx) {
    idx = indexPolyline(s.route.polyline);
    indexCache.set(s.route, idx);
  }
  const pos = usePlayerStore.getState().position;
  const proj = projectOnPolyline(idx, pos.x, pos.z, { hintAlong: lastAlong });
  if (!proj) return;
  lastAlong = proj.along;
  routeRuntime.along = proj.along;

  const end = s.route.polyline[s.route.polyline.length - 1]!;
  const entrance = { x: end[0], z: end[1] };
  if (s.here) {
    // Planned while already at the door: arrive only after Go, or after leaving and coming back.
    if (!hasArrived(pos, entrance, HERE_RADIUS + 3)) useRouteStore.setState({ here: false });
  } else if (hasArrived(pos, entrance)) {
    s.arrive();
    return;
  }
  if (detector.update(proj.lateral, now)) {
    s.reroute();
    return;
  }
  // Pushing against a wall (or wedged) without getting anywhere: plan again from here.
  const trying = tryingToMove(useModeStore.getState().mode, input.moveX, input.moveY);
  if (stuck.update(proj.along, pos, trying, now)) {
    s.reroute();
    return;
  }

  if (now - lastPublish < PUBLISH_MS) return;
  lastPublish = now;
  const remainingLength = Math.max(0, idx.length - proj.along);
  const ni = nextStepIndex(s.route.steps, proj.along);
  const step = ni >= 0 ? s.route.steps[ni]! : null;
  s.setProgress({
    along: proj.along,
    remainingLength,
    remainingDuration: idx.length > 0 ? (s.route.duration * remainingLength) / idx.length : 0,
    remainingPolyline: remainingPolyline(idx, proj),
    nextStepIndex: ni,
    distanceToNextStep: step ? Math.max(0, step.distanceFromStart - proj.along) : 0,
    lateral: proj.lateral,
  });
}
