import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type { PerspectiveCamera } from 'three';
import { Vector3 } from 'three';
import { followPose } from '../intro/followPose';
import { blendPose } from '../intro/introPath';
import type { Waypoint } from '../intro/introPath';
import { nearForAltitude, smoothstep } from '../intro/introTimeline';
import { consumeLook, input } from '../player/input';
import { reducedMotionNow } from '../ui/settings/settingsStore';
import { PLAYER_FAR, PLAYER_NEAR } from '../world/OverviewCamera';
import { useViewStore } from '../world/viewStore';
import type { WorldQuery } from '../world/WorldQuery';
import { DRONE_MIN_AGL, applyLook, clampDroneY, droneDelta, droneForward } from './drone';
import type { DroneState } from './drone';
import { drone, verticalIntent } from './droneRuntime';
import { useModeStore } from './modeStore';

const ENTER_SECONDS = 0.7;
const EXIT_SECONDS = 1.0;
const START_AGL = 18; // the camera rises to at least this above the ground when the drone launches
const BOUNDS = 1900; // m from the origin
const OBSTRUCTION_MARGIN = 0.8;

type Phase = 'off' | 'enter' | 'free' | 'exit';

function poseOf(s: DroneState): Waypoint {
  const f = droneForward(s);
  return {
    pos: { x: s.x, y: s.y, z: s.z },
    look: { x: s.x + f.x * 10, y: s.y + f.y * 10, z: s.z + f.z * 10 },
  };
}

/**
 * Drone / fly mode (key V): a free camera above campus. The character waits on the ground. Entering
 * glides from the follow camera up into the drone pose; leaving glides back to the exact pose the
 * follow camera (`CameraRig`) starts from, the same hand-off the intro uses (`followPose`).
 */
export function DroneCamera({ world }: { world: WorldQuery }) {
  const phase = useRef<Phase>('off');
  const t = useRef(0);
  const s = useRef<DroneState>({ x: 0, y: 30, z: 0, yaw: 0, pitch: -0.3 });
  const from = useRef<Waypoint | null>(null);
  const last = useRef<Waypoint | null>(null);
  const dir = useRef(new Vector3());

  useFrame((three, delta) => {
    const camera = three.camera as PerspectiveCamera;
    const dt = Math.min(delta, 0.1);
    const wantFly = useModeStore.getState().mode === 'fly';
    const overview = useViewStore.getState().mode === 'overview';
    let ph = phase.current;

    const setCam = (pose: Waypoint) => {
      last.current = pose;
      drone.x = pose.pos.x;
      drone.z = pose.pos.z;
      drone.yaw = Math.atan2(pose.pos.x - pose.look.x, pose.pos.z - pose.look.z);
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
      drone.keyUp = drone.touchUp = 0;
      camera.near = PLAYER_NEAR;
      camera.far = PLAYER_FAR;
      camera.updateProjectionMatrix();
    };

    if (overview) {
      // The overview camera wins: leave fly mode quietly.
      if (ph !== 'off') {
        phase.current = 'off';
        drone.active = false;
        useModeStore.getState().dispatch('exitFly');
      }
      return;
    }

    if (wantFly && (ph === 'off' || ph === 'exit')) {
      // Launch from wherever the camera is now (mid-glide back if V is pressed twice quickly).
      camera.getWorldDirection(dir.current);
      const g = world.groundHeight(camera.position.x, camera.position.z);
      s.current = {
        x: camera.position.x,
        y: Math.max(camera.position.y + START_AGL * 0.6, g + START_AGL),
        z: camera.position.z,
        yaw: Math.atan2(-dir.current.x, -dir.current.z),
        pitch: Math.max(-0.5, Math.min(0.2, Math.asin(dir.current.y) - 0.1)),
      };
      from.current = {
        pos: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
        look: {
          x: camera.position.x + dir.current.x * 10,
          y: camera.position.y + dir.current.y * 10,
          z: camera.position.z + dir.current.z * 10,
        },
      };
      t.current = 0;
      phase.current = ph = 'enter';
      drone.active = true;
    } else if (!wantFly && (ph === 'enter' || ph === 'free')) {
      from.current = last.current ?? poseOf(s.current);
      t.current = 0;
      phase.current = ph = 'exit';
    }
    if (ph === 'off') return;

    // Look: mouse / touch drag. Wheel zoom is unused in fly mode.
    const look = consumeLook();
    s.current = applyLook(s.current, look.yaw, -look.pitch);

    if (ph === 'exit') {
      t.current += dt;
      if (t.current >= EXIT_SECONDS || reducedMotionNow()) {
        finishExit();
        return;
      }
      setCam(blendPose(from.current!, followPose(world), smoothstep(t.current / EXIT_SECONDS)));
      return;
    }

    // Fly: move relative to the view, never into a building, never below the minimum height.
    const cur = s.current;
    const agl = cur.y - world.groundHeight(cur.x, cur.z);
    const d = droneDelta(
      cur,
      { right: input.moveX, forward: input.moveY, up: verticalIntent(), fast: input.run },
      agl,
      dt,
    );
    let nx = Math.max(-BOUNDS, Math.min(BOUNDS, cur.x + d.x));
    let nz = Math.max(-BOUNDS, Math.min(BOUNDS, cur.z + d.z));
    let ny = cur.y + d.y;
    const hit = world.cameraObstruction({ x: cur.x, y: cur.y, z: cur.z }, { x: nx, y: ny, z: nz });
    if (hit !== null) {
      const len = Math.hypot(nx - cur.x, ny - cur.y, nz - cur.z) || 1;
      const k = Math.max(0, hit - OBSTRUCTION_MARGIN) / len;
      nx = cur.x + (nx - cur.x) * k;
      ny = cur.y + (ny - cur.y) * k;
      nz = cur.z + (nz - cur.z) * k;
    }
    // Rising terrain pushes the drone up instead of letting it clip through.
    ny = clampDroneY(ny, world.groundHeight(nx, nz));
    s.current = {
      ...cur,
      x: nx,
      y: Math.max(ny, world.groundHeight(nx, nz) + DRONE_MIN_AGL),
      z: nz,
    };

    const pose = poseOf(s.current);
    if (ph === 'enter') {
      t.current += dt;
      if (t.current >= ENTER_SECONDS || reducedMotionNow()) phase.current = 'free';
      setCam(
        reducedMotionNow()
          ? pose
          : blendPose(from.current!, pose, smoothstep(t.current / ENTER_SECONDS)),
      );
    } else {
      setCam(pose);
    }
  });

  return null;
}
