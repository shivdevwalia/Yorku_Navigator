import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { PerspectiveCamera } from 'three';
import { followPose } from '../intro/followPose';
import { blendPose } from '../intro/introPath';
import type { Waypoint } from '../intro/introPath';
import { nearForAltitude, smoothstep } from '../intro/introTimeline';
import { cameraState } from '../player/cameraState';
import { consumeLook, input } from '../player/input';
import { usePlayerStore } from '../player/playerStore';
import { reducedMotionNow } from '../ui/settings/settingsStore';
import { PLAYER_FAR, PLAYER_NEAR } from '../world/OverviewCamera';
import { useViewStore } from '../world/viewStore';
import type { WorldQuery } from '../world/WorldQuery';
import { buildBeaconGeometry } from './beaconGeometry';
import {
  DRONE_MIN_AGL,
  FLY_BOUNDS,
  FLY_SOFT_BAND,
  applyLook,
  beaconOpacity,
  beaconScale,
  chooseLaunch,
  clampDroneY,
  droneDelta,
  droneForward,
  droneInputBlocked,
  droneMove,
  droneSpeed,
  droneSubsteps,
  softBoundAxis,
} from './drone';
import type { DroneCollider, DroneState, LaunchWorld } from './drone';
import { drone, verticalIntent } from './droneRuntime';
import { useModeStore } from './modeStore';

const ENTER_SECONDS = 0.9;
const EXIT_SECONDS = 1.0;
const NO_INPUT = { right: 0, forward: 0, up: 0, fast: false };

type Phase = 'off' | 'enter' | 'free' | 'exit';

function poseOf(s: DroneState): Waypoint {
  const f = droneForward(s);
  return {
    pos: { x: s.x, y: s.y, z: s.z },
    look: { x: s.x + f.x * 10, y: s.y + f.y * 10, z: s.z + f.z * 10 },
  };
}

const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** The world as the drone's collider: exact hit normals when the world has them. */
function colliderFor(world: WorldQuery): DroneCollider & LaunchWorld {
  return {
    hit: (from, to) => {
      if (world.cameraHit) return world.cameraHit(from, to);
      const d = world.cameraObstruction(from, to);
      if (d === null) return null;
      // No normals: treat the surface as square to the move (stops, no sliding).
      const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1;
      const normal = {
        x: -(to.x - from.x) / len,
        y: -(to.y - from.y) / len,
        z: -(to.z - from.z) / len,
      };
      return { distance: d, normal };
    },
    obstruction: (from, to) => world.cameraObstruction(from, to),
    inside: (p) => world.insideCameraSolid?.(p) ?? false,
    groundHeight: (x, z) => world.groundHeight(x, z),
  };
}

/**
 * Drone / fly mode (key V): a free camera above campus. The character waits on the ground, marked
 * by a beacon. Entering glides from the follow camera up and back into a pose that looks down at
 * the character; leaving glides back to the exact pose the follow camera (`CameraRig`) starts
 * from, the same hand-off the intro uses (`followPose`).
 */
export function DroneCamera({ world }: { world: WorldQuery }) {
  const phase = useRef<Phase>('off');
  const t = useRef(0);
  const s = useRef<DroneState>({ x: 0, y: 30, z: 0, yaw: 0, pitch: -0.3 });
  const from = useRef<Waypoint | null>(null);
  const last = useRef<Waypoint | null>(null);
  const dir = useRef(new THREE.Vector3());
  /** Wheel / pinch dolly still to apply along the view, metres (eased over a few frames). */
  const dolly = useRef(0);
  const beacon = useRef<THREE.Mesh>(null);
  const collider = useMemo(() => colliderFor(world), [world]);

  const { geo, mat } = useMemo(
    () => ({
      geo: buildBeaconGeometry(),
      mat: new THREE.MeshBasicMaterial({
        color: '#e31837',
        transparent: true,
        opacity: 0.9,
        depthTest: false,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    }),
    [],
  );
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
    },
    [geo, mat],
  );

  useFrame((three, delta) => {
    const camera = three.camera as PerspectiveCamera;
    const steps = droneSubsteps(delta);
    const frameDt = steps.n * steps.h;
    const wantFly = useModeStore.getState().mode === 'fly';
    const overview = useViewStore.getState().mode === 'overview';
    let ph = phase.current;

    const setCam = (pose: Waypoint) => {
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
    const finishExit = () => {
      phase.current = 'off';
      drone.active = false;
      drone.vertKeys.clear();
      drone.touchUp = 0;
      drone.speed = 0;
      camera.near = PLAYER_NEAR;
      camera.far = PLAYER_FAR;
      camera.updateProjectionMatrix();
    };
    const showBeacon = (on: boolean) => {
      const b = beacon.current;
      if (!b) return;
      b.visible = on;
      if (!on) return;
      const p = usePlayerStore.getState().position;
      const dist = Math.hypot(
        camera.position.x - p.x,
        camera.position.y - p.y,
        camera.position.z - p.z,
      );
      const k = beaconScale(dist);
      b.scale.setScalar(k);
      b.position.set(p.x, p.y + 2.6 + 0.4 * k, p.z);
      b.rotation.y += frameDt * 1.5;
      (b.material as THREE.MeshBasicMaterial).opacity = beaconOpacity(dist);
    };

    if (overview) {
      // The overview camera wins: leave fly mode quietly.
      if (ph !== 'off') {
        phase.current = 'off';
        drone.active = false;
        drone.speed = 0;
        useModeStore.getState().dispatch('exitFly');
      }
      showBeacon(false);
      return;
    }

    if (wantFly && (ph === 'off' || ph === 'exit')) {
      // Launch from wherever the camera is now (mid-glide back if V is pressed twice quickly),
      // gliding up and back to a spot that looks down at the character.
      // The spot is never inside or against a building (see `chooseLaunch`).
      camera.getWorldDirection(dir.current);
      s.current = chooseLaunch(collider, usePlayerStore.getState().position, cameraState.yaw);
      from.current = {
        pos: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
        look: {
          x: camera.position.x + dir.current.x * 10,
          y: camera.position.y + dir.current.y * 10,
          z: camera.position.z + dir.current.z * 10,
        },
      };
      t.current = 0;
      dolly.current = 0;
      phase.current = ph = 'enter';
      drone.active = true;
    } else if (!wantFly && (ph === 'enter' || ph === 'free')) {
      from.current = last.current ?? poseOf(s.current);
      t.current = 0;
      phase.current = ph = 'exit';
    }
    if (ph === 'off') {
      showBeacon(false);
      return;
    }

    // Look: mouse / touch drag turns the drone; wheel / pinch dollies along the view. A modal
    // panel (classes, settings, help…) blocks all drone input.
    const look = consumeLook();
    const blocked = droneInputBlocked(typeof document === 'undefined' ? undefined : document);
    if (!blocked) {
      s.current = applyLook(s.current, look.yaw, look.pitch);
      const agl0 = s.current.y - world.groundHeight(s.current.x, s.current.z);
      dolly.current += -look.zoom * droneSpeed(agl0) * 1.2;
    }

    if (ph === 'exit') {
      t.current += frameDt;
      showBeacon(false);
      if (t.current >= EXIT_SECONDS || reducedMotionNow()) {
        finishExit();
        return;
      }
      setCam(blendPose(from.current!, followPose(world), smoothstep(t.current / EXIT_SECONDS)));
      return;
    }

    // Fly: move relative to the view (W/S level along the view's heading, Space/E/Q straight up or
    // down), sliding along buildings instead of entering them, never below the minimum height,
    // softly stopped at the edge of the campus. Sub-stepped so it stays real-time at low fps.
    const x0 = s.current.x;
    const z0 = s.current.z;
    const B = FLY_BOUNDS;
    for (let i = 0; i < steps.n; i++) {
      const h = steps.h;
      const cur = s.current;
      const agl = cur.y - world.groundHeight(cur.x, cur.z);
      const d = droneDelta(
        cur,
        blocked
          ? NO_INPUT
          : { right: input.moveX, forward: input.moveY, up: verticalIntent(), fast: input.run },
        agl,
        h,
      );
      const take = dolly.current * damp(10, h);
      dolly.current -= take;
      const f = droneForward(cur);
      d.x += f.x * take;
      d.y += f.y * take;
      d.z += f.z * take;
      if (d.x === 0 && d.y === 0 && d.z === 0) continue;
      const want = {
        x: softBoundAxis(cur.x, d.x, B.minX, B.maxX, FLY_SOFT_BAND) - cur.x,
        y: d.y,
        z: softBoundAxis(cur.z, d.z, B.minZ, B.maxZ, FLY_SOFT_BAND) - cur.z,
      };
      const next = droneMove(collider, cur, want);
      const moved = Math.hypot(next.x - cur.x, next.y - cur.y, next.z - cur.z);
      if (moved < Math.hypot(want.x, want.y, want.z) - 1e-3) dolly.current = 0;
      // Rising terrain pushes the drone up instead of letting it clip through (but not up into an
      // overhang: then it keeps its height).
      const g = world.groundHeight(next.x, next.z);
      let y = Math.max(clampDroneY(next.y, g), g + DRONE_MIN_AGL);
      if (y !== next.y && collider.inside({ ...next, y }) && !collider.inside(next)) y = next.y;
      s.current = { ...cur, x: next.x, y, z: next.z };
    }
    if (Math.abs(dolly.current) < 0.01) dolly.current = 0;

    const cur = s.current;
    drone.x = cur.x;
    drone.y = cur.y;
    drone.z = cur.z;
    drone.yaw = cur.yaw;
    drone.speed = frameDt > 0 ? Math.hypot(cur.x - x0, cur.z - z0) / frameDt : 0;

    const pose = poseOf(cur);
    if (ph === 'enter') {
      t.current += frameDt;
      if (t.current >= ENTER_SECONDS || reducedMotionNow()) phase.current = 'free';
      setCam(
        reducedMotionNow()
          ? pose
          : blendPose(from.current!, pose, smoothstep(Math.min(1, t.current / ENTER_SECONDS))),
      );
    } else {
      setCam(pose);
    }
    showBeacon(true);
  });

  return (
    <mesh
      ref={beacon}
      geometry={geo}
      material={mat}
      visible={false}
      renderOrder={999}
      frustumCulled={false}
    />
  );
}
