import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { CAMERA_PIVOT_HEIGHT, orbitOffset } from '../player/cameraMath';
import { cameraState } from '../player/cameraState';
import { usePlayerStore } from '../player/playerStore';
import { reducedMotionNow } from '../ui/settings/settingsStore';
import { useViewStore } from '../world/viewStore';
import type { WorldQuery } from '../world/WorldQuery';
import { indexPolyline, pointAtDistance } from './polyline';
import type { PolylineIndex } from './polyline';
import { useRouteStore } from './routeStore';
import { flight } from './runtime';

const FLY_HEIGHT = 55;
const BEHIND = 30;
const AHEAD = 28;
const MIN_SECONDS = 6;
const MAX_SECONDS = 24;
const SPEED = 38; // m/s

type Phase = 'fly' | 'return';

/**
 * "Fly me there": a drone flies along the route at about 55 m, looking ahead, then glides back
 * to the follow camera behind the player. Escape or the "Skip" button ends it early.
 */
export function FlyCamera({ world }: { world: WorldQuery }) {
  const state = useRef<{
    phase: Phase;
    t: number;
    idx: PolylineIndex;
    duration: number;
    look: THREE.Vector3;
    returnTime: number;
  } | null>(null);
  const desiredPos = useRef(new THREE.Vector3());
  const desiredLook = useRef(new THREE.Vector3());

  useFrame((three, delta) => {
    const flying = useRouteStore.getState().flying;
    let st = state.current;
    if (flying && !st) {
      const route = useRouteStore.getState().route;
      if (!route) {
        useRouteStore.getState().stopFlight();
        return;
      }
      if (reducedMotionNow()) {
        useRouteStore.getState().stopFlight(); // no flyover: the route is on the map and ground
        return;
      }
      const idx = indexPolyline(route.polyline);
      if (useViewStore.getState().mode !== 'player') useViewStore.getState().setMode('player');
      three.camera.getWorldDirection(desiredLook.current);
      st = state.current = {
        phase: 'fly',
        t: 0,
        idx,
        duration: Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, idx.length / SPEED)),
        look: three.camera.position.clone().addScaledVector(desiredLook.current, 20),
        returnTime: 0,
      };
      flight.active = true;
    }
    if (!st) return;
    if (!flight.active) {
      state.current = null; // cancelled from outside: the follow camera has taken over
      return;
    }
    if (!flying && st.phase === 'fly') st.phase = 'return';

    const dt = Math.min(delta, 0.25); // real-time down to 4 fps
    const cam = three.camera;
    const pos = desiredPos.current;
    const look = desiredLook.current;

    if (st.phase === 'fly') {
      st.t += dt;
      const u = Math.min(1, st.t / st.duration);
      const e = u * u * (3 - 2 * u) * 0.5 + u * 0.5; // gentle ease in/out, mostly linear
      const s = e * st.idx.length;
      const back = pointAtDistance(st.idx, Math.max(0, s - BEHIND));
      const ahead = pointAtDistance(st.idx, Math.min(st.idx.length, s + AHEAD));
      pos.set(back.x, world.groundHeight(back.x, back.z) + FLY_HEIGHT, back.z);
      look.set(ahead.x, world.groundHeight(ahead.x, ahead.z) + 2, ahead.z);
      if (u >= 1) {
        st.phase = 'return';
        useRouteStore.getState().stopFlight();
      }
    } else {
      st.returnTime += dt;
      const p = usePlayerStore.getState().position;
      const off = orbitOffset(cameraState.yaw, cameraState.pitch, cameraState.distance);
      pos.set(p.x + off.x, p.y + CAMERA_PIVOT_HEIGHT + off.y, p.z + off.z);
      look.set(p.x, p.y + CAMERA_PIVOT_HEIGHT, p.z);
    }

    const k = reducedMotionNow() ? 1 : 1 - Math.exp(-dt * (st.phase === 'fly' ? 2.2 : 2.6));
    cam.position.lerp(pos, k);
    st.look.lerp(look, 1 - Math.exp(-dt * 3));
    cam.lookAt(st.look);

    if (st.phase === 'return' && (cam.position.distanceTo(pos) < 1.5 || st.returnTime > 3.5)) {
      flight.active = false;
      state.current = null;
    }
  });
  return null;
}
