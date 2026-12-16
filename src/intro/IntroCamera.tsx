import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { PerspectiveCamera } from 'three';
import {
  CAMERA_GROUND_CLEARANCE,
  CAMERA_PIVOT_HEIGHT,
  limitDistance,
  orbitOffset,
} from '../player/cameraMath';
import { cameraState } from '../player/cameraState';
import { usePlayerStore } from '../player/playerStore';
import { PLAYER_FAR, PLAYER_NEAR } from '../world/OverviewCamera';
import { useViewStore } from '../world/viewStore';
import type { WorldBuilding } from '../world/worldData';
import { useWorldStore } from '../world/worldStore';
import type { WorldQuery } from '../world/WorldQuery';
import { blendPose, buildIntroPath } from './introPath';
import type { IntroPath, Waypoint } from './introPath';
import { markIntroSeen } from './introRules';
import { introClock, useIntroStore } from './introState';
import { buildIntroWaypoints } from './introStops';
import {
  INTRO_DURATION,
  SKIP_DURATION,
  flightProgress,
  nearForAltitude,
  skipProgress,
} from './introTimeline';

/**
 * Where the follow camera (`CameraRig`) will sit on its first frame: same maths, so handing over
 * is seamless.
 */
function followPose(world: WorldQuery): Waypoint {
  const p = usePlayerStore.getState().position;
  const pivot = { x: p.x, y: p.y + CAMERA_PIVOT_HEIGHT, z: p.z };
  const off = orbitOffset(cameraState.yaw, cameraState.pitch, 1);
  const wanted = cameraState.distance;
  const far = { x: pivot.x + off.x * wanted, y: pivot.y + off.y * wanted, z: pivot.z + off.z * wanted };
  const dist = limitDistance(wanted, world.cameraObstruction(pivot, far));
  const x = pivot.x + off.x * dist;
  const z = pivot.z + off.z * dist;
  const y = Math.max(pivot.y + off.y * dist, world.groundHeight(x, z) + CAMERA_GROUND_CLEARANCE);
  return { pos: { x, y, z }, look: pivot };
}

interface Props {
  world: WorldQuery;
  buildings: readonly WorldBuilding[];
}

/**
 * Cinematic intro: a drone flight past the landmarks that ends exactly on the follow camera's pose.
 * While it runs `CameraRig` and `PlayerController` stand down (they check `isIntroActive`).
 * Any key / click / touch (or the Skip button) glides to the player camera in 0.6 s.
 */
export function IntroCamera({ world, buildings }: Props) {
  const path = useRef<IntroPath | null>(null);
  const t = useRef(0);
  const skipT = useRef(0);
  const skipFrom = useRef<Waypoint | null>(null);
  const last = useRef<Waypoint | null>(null);

  // Any key, click or touch skips (modifier combos such as Ctrl+R are left alone).
  useEffect(() => {
    const skip = () => useIntroStore.getState().skip();
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      skip();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', skip);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', skip);
    };
  }, []);

  useFrame((three, delta) => {
    const camera = three.camera as PerspectiveCamera;
    const store = useIntroStore.getState();
    const phase = store.phase;
    if (phase === 'off' || phase === 'done') return;
    const dt = Math.min(delta, 0.1);

    const finish = (snapToPlayer: boolean) => {
      if (snapToPlayer) apply(followPose(world));
      if (useViewStore.getState().mode === 'player') {
        camera.near = PLAYER_NEAR;
        camera.far = PLAYER_FAR;
        camera.updateProjectionMatrix();
      }
      introClock.elapsed = 0;
      store.setPhase('done');
    };
    const apply = (pose: Waypoint) => {
      last.current = pose;
      camera.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
      camera.lookAt(pose.look.x, pose.look.y, pose.look.z);
      const near = nearForAltitude(pose.pos.y - world.groundHeight(pose.pos.x, pose.pos.z));
      if (Math.abs(near - camera.near) > 0.05 || camera.far !== PLAYER_FAR) {
        camera.near = near;
        camera.far = PLAYER_FAR;
        camera.updateProjectionMatrix();
      }
    };

    if (useViewStore.getState().mode === 'overview') {
      finish(false); // the user asked for the overview: don't fight it
      return;
    }

    if (!path.current) {
      const end = followPose(world);
      const wps = buildIntroWaypoints(
        buildings.map((b) => ({ id: b.id, centroid: b.centroid, base: b.base, top: b.top })),
        { ground: (x, z) => world.groundHeight(x, z), end },
      );
      path.current = buildIntroPath(wps);
    }
    const p = path.current;

    if (phase === 'waiting') {
      apply(p.sample(0)); // hold the opening shot behind the loading screen
      const { rendered, status } = useWorldStore.getState();
      if (rendered && status === 'ready') {
        markIntroSeen();
        store.setPhase('playing');
      }
    } else if (phase === 'playing') {
      t.current += dt;
      introClock.elapsed = t.current;
      if (t.current >= INTRO_DURATION) {
        finish(true);
        return;
      }
      apply(p.sample(flightProgress(t.current)));
    } else {
      if (!skipFrom.current) skipFrom.current = last.current ?? p.sample(0);
      skipT.current += dt;
      if (skipT.current >= SKIP_DURATION) {
        finish(true);
        return;
      }
      apply(blendPose(skipFrom.current, followPose(world), skipProgress(skipT.current)));
    }
  });

  return null;
}
