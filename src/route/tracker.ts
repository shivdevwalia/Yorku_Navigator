/**
 * Live navigation loop (about 10 Hz): where is the player on the route, what is left, is it time
 * to reroute, have they arrived.
 */
import { usePlayerStore } from '../player/playerStore';
import { indexPolyline, nextStepIndex, projectOnPolyline, remainingPolyline } from './polyline';
import type { PolylineIndex } from './polyline';
import { playerStart, useRouteStore } from './routeStore';
import { routeRuntime } from './runtime';
import { OffRouteDetector, hasArrived } from './tracking';
import { useWorldStore } from '../world/worldStore';

const detector = new OffRouteDetector();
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
  if (hasArrived(pos, { x: end[0], z: end[1] })) {
    s.arrive();
    return;
  }
  if (detector.update(proj.lateral, now)) {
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
