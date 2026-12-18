import { reducedMotionNow } from '../ui/settings/settingsStore';
import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import type { PerspectiveCamera } from 'three';
import { PLAYER_FAR, PLAYER_NEAR } from '../world/OverviewCamera';
import { useViewStore } from '../world/viewStore';
import type { WorldBuilding } from '../world/worldData';
import { useWorldStore } from '../world/worldStore';
import type { WorldQuery } from '../world/WorldQuery';
import { followPose } from './followPose';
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
 * Every roof the flight must clear: the building outline plus its taller parts (e.g. the Vari Hall
 * rotunda, 18 m against the building's 14 m: UI-07).
 */
function introRoofs(buildings: readonly WorldBuilding[]) {
  return buildings.flatMap((b) => [
    { outline: b.outline, top: b.top },
    ...b.parts
      .filter((p) => b.base + p.height > b.top + 0.5)
      .map((p) => ({ outline: p.outline, top: b.base + p.height })),
  ]);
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
  const skipStart = useRef(0);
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
    const dt = Math.min(delta, 0.25); // real-time down to 4 fps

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
        {
          ground: (x, z) => world.groundHeight(x, z),
          end,
          roofs: introRoofs(buildings),
        },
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
      // Wall-clock time, not the clamped frame dt: on a loaded GPU (a few fps) the 0.6 s glide must not
      // stretch to 1.5–2 s (UI-14).
      const now = performance.now();
      if (!skipFrom.current) {
        skipFrom.current = last.current ?? p.sample(0);
        skipStart.current = now;
      }
      skipT.current = (now - skipStart.current) / 1000;
      if (skipT.current >= SKIP_DURATION || reducedMotionNow()) {
        finish(true);
        return;
      }
      apply(blendPose(skipFrom.current, followPose(world), skipProgress(skipT.current)));
    }
  });

  return null;
}
