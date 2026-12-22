import { useFrame } from '@react-three/fiber';
import { Suspense, useRef } from 'react';
import type { Group } from 'three';
import type { WorldQuery } from '../world/WorldQuery';
import { cameraState } from './cameraState';
import { CharacterModel } from './CharacterModel';
import type { AnimInput } from './CharacterModel';
import { RIDE } from './riderPose';
import { input } from './input';
import {
  PLAYER_RADIUS,
  TURN_RATE,
  WALK_SPEED,
  dampAngle,
  stepVelocity,
  stepVertical,
  subSteps,
  targetVelocity,
} from './movement';
import { usePlayerStore } from './playerStore';
import { useViewStore } from '../world/viewStore';
import { flight, requestCameraSnap, teleport } from '../route/runtime';
import { isIntroActive } from '../intro/introState';
import { BIKE_RADIUS, applyCollisionLoss, initialBike, stepBike } from '../modes/bike';
import type { BikeState } from '../modes/bike';
import { BikeModel } from '../modes/BikeModel';
import { RIDER_SEAT_HEIGHT, bikeView } from '../modes/bikeView';
import { useModeStore } from '../modes/modeStore';
import { onStairs, stairsAhead } from '../modes/stepZones';
import { loadNavGraph } from '../core/navgraph';
import type { NavGraph } from '../core/navgraph';
import { useWorldStore } from '../world/worldStore';

/** How long (ms) a jump press stays queued waiting for the player to be on the ground. */
const JUMP_BUFFER_MS = 120;

interface Props {
  world: WorldQuery;
  /** Where the player starts (x, z); height comes from the world. */
  spawn?: { x: number; z: number };
}

/** Third-person controller: reads input, moves and collides via the WorldQuery, animates the model. */
export function PlayerController({ world, spawn = { x: 0, z: 0 } }: Props) {
  const group = useRef<Group>(null);
  const rider = useRef<Group>(null);
  const bike = useRef<BikeState | null>(null);
  const graph = useRef<NavGraph | null | undefined>(undefined);
  const characterId = usePlayerStore((s) => s.characterId);
  const anim = useRef<AnimInput>({ speed: 0, grounded: true, vy: 0, jumpCount: 0 });
  const sim = useRef({
    x: spawn.x,
    z: spawn.z,
    y: world.groundHeight(spawn.x, spawn.z),
    vx: 0,
    vz: 0,
    vy: 0,
    grounded: true,
    heading: usePlayerStore.getState().heading,
  });
  /** Check the spawn (and every teleport) for a position inside a solid footprint. */
  const pendingUnstick = useRef(true);

  useFrame((_, delta) => {
    if (useViewStore.getState().mode === 'overview') return; // character stands still while viewing the overview
    // Slow frames are simulated in several short steps so movement stays real-time (and collision
    // stable) down to ~4 fps; only gaps longer than MAX_FRAME_TIME (tab switches) are cut short.
    const { count, dt } = subSteps(delta);
    if (count === 0) return;
    const s = sim.current;
    const tp = teleport.request;
    if (tp) {
      // "Teleport" from the route UI: jump to the requested spot.
      teleport.request = null;
      s.x = tp.x;
      s.z = tp.z;
      s.vx = s.vz = s.vy = 0;
      s.grounded = true;
      s.heading = tp.heading;
      requestCameraSnap(tp);
      pendingUnstick.current = true;
    }
    if (pendingUnstick.current) {
      // Never start inside a solid footprint (bad teleport target, "Start here", spawn): step out
      // to the nearest free spot.
      pendingUnstick.current = false;
      const free = world.nearestFree?.({ x: s.x, z: s.z }, PLAYER_RADIUS);
      if (free) {
        s.x = free.x;
        s.z = free.z;
      }
      s.y = world.groundHeight(s.x, s.z);
    }
    if (flight.active) return; // standing still while the fly-over camera is away
    const modeState = useModeStore.getState();
    let mode = modeState.mode;
    if (isIntroActive()) {
      // Input is locked during the intro: just stand at the spawn point so the camera has a target.
      group.current?.position.set(s.x, s.y, s.z);
      if (group.current) group.current.rotation.y = s.heading;
      usePlayerStore.getState().setKinematics({
        position: { x: s.x, y: s.y, z: s.z },
        heading: s.heading,
        speed: 0,
        grounded: true,
      });
      return;
    }
    const { speedMultiplier } = usePlayerStore.getState();

    // Navgraph (lazy) for the "no bikes on stairs" rule.
    if (graph.current === undefined) {
      const raw = useWorldStore.getState().data?.navRaw;
      try {
        graph.current = raw === undefined ? null : loadNavGraph(raw).data;
      } catch {
        graph.current = null;
      }
    }
    const nav = graph.current ?? null;

    // Mode changes: mounting (refused on stairs) and dismounting keep the momentum.
    if (mode === 'bike' && !bike.current) {
      if (nav && onStairs(nav, s.x, s.z)) {
        useModeStore.getState().dispatch('dismount');
        useModeStore.getState().setNotice("Can't ride on stairs — walk this part.");
        mode = 'walk';
      } else {
        bike.current = initialBike(s.x, s.z, s.heading, Math.min(Math.hypot(s.vx, s.vz), 3));
      }
    } else if (mode !== 'bike' && modeState.ground !== 'bike' && bike.current) {
      const b = bike.current;
      // Getting off keeps up to a jog's momentum (the walk then eases to the walking speed).
      s.vx = Math.sin(b.heading) * Math.min(b.speed, WALK_SPEED);
      s.vz = Math.cos(b.heading) * Math.min(b.speed, WALK_SPEED);
      bike.current = null;
    }
    const onBike = mode === 'bike' || (mode === 'fly' && modeState.ground === 'bike');
    bikeView.visible = onBike;
    if (mode === 'fly') {
      // The drone camera is out: the character waits where it is.
      group.current?.position.set(s.x, s.y, s.z);
      if (group.current) group.current.rotation.y = s.heading;
      anim.current.speed = 0;
      anim.current.riding = onBike;
      if (bike.current) bike.current.speed = 0;
      s.vx = s.vz = 0;
      usePlayerStore.getState().setKinematics({
        position: { x: s.x, y: s.y, z: s.z },
        heading: s.heading,
        speed: 0,
        grounded: true,
      });
      return;
    }
    if (mode === 'bike' && bike.current) {
      let atStairs = false;
      for (let i = 0; i < count; i++) {
        const b0 = bike.current;
        const ahead = world.groundHeight(
          b0.x + Math.sin(b0.heading) * 1.5,
          b0.z + Math.cos(b0.heading) * 1.5,
        );
        const slope = (ahead - world.groundHeight(b0.x, b0.z)) / 1.5;
        const b1 = stepBike(
          b0,
          { steer: -input.moveX, throttle: input.moveY, boost: input.run },
          dt,
          slope,
        );
        const commanded = Math.hypot(b1.x - b0.x, b1.z - b0.z);
        const next = world.resolveCollision(
          { x: b0.x, z: b0.z },
          { x: b1.x, z: b1.z },
          BIKE_RADIUS,
        );
        const actual = Math.hypot(next.x - b0.x, next.z - b0.z);
        b1.speed = applyCollisionLoss(b1.speed, commanded, actual);
        b1.x = next.x;
        b1.z = next.z;
        bike.current = b1;
        s.x = b1.x;
        s.z = b1.z;
        s.heading = b1.heading;
        s.vx = Math.sin(b1.heading) * b1.speed;
        s.vz = Math.cos(b1.heading) * b1.speed;
        const vert = stepVertical(
          { y: s.y, vy: s.vy, grounded: s.grounded },
          world.groundHeight(s.x, s.z),
          false,
          dt,
          0.6,
        );
        s.y = vert.y;
        s.vy = vert.vy;
        s.grounded = vert.grounded;
        // Checked every sub-step, so a short flight can't be skipped over in a slow frame.
        if (nav && stairsAhead(nav, b1.x, b1.z, b1.heading, b1.speed, b0.x, b0.z)) {
          atStairs = true;
          break;
        }
      }
      const b1 = bike.current;
      bikeView.lean = b1.lean;
      bikeView.pedal = b1.pedal;
      bikeView.crank = b1.crank;
      bikeView.steer = b1.steer;
      // Riding pose; the legs pedal with the (signed) crank angle, so reversing pedals backwards.
      anim.current.speed = Math.abs(b1.speed);
      anim.current.riding = true;
      anim.current.crank = b1.crank;
      anim.current.grounded = s.grounded;
      anim.current.vy = s.vy;
      if (rider.current) {
        rider.current.position.y = RIDER_SEAT_HEIGHT;
        rider.current.position.z = -RIDE.seatBack; // on the saddle, behind the bike's centre
        rider.current.rotation.z = -b1.lean;
      }
      group.current?.position.set(s.x, s.y, s.z);
      if (group.current) group.current.rotation.y = s.heading;
      usePlayerStore.getState().setKinematics({
        position: { x: s.x, y: s.y, z: s.z },
        heading: s.heading,
        speed: b1.speed,
        grounded: s.grounded,
      });
      // Stairs ahead: get off (the route's stairs are walked).
      if (atStairs) {
        useModeStore.getState().dispatch('dismount');
        useModeStore
          .getState()
          .setNotice('Stairs ahead — you got off the bike. Press B to ride again.');
      }
      return;
    }
    if (rider.current) {
      rider.current.position.y = 0;
      rider.current.position.z = 0;
      rider.current.rotation.z = 0;
    }

    // Horizontal velocity: accelerate smoothly towards the camera-relative input direction.
    const target = targetVelocity(
      { moveX: input.moveX, moveY: input.moveY, run: input.run },
      cameraState.yaw,
      speedMultiplier,
    );
    const targetSpeed = Math.hypot(target.x, target.z);
    let speed = Math.hypot(s.vx, s.vz);
    for (let i = 0; i < count; i++) {
      const v = stepVelocity({ x: s.vx, z: s.vz }, target, dt, s.grounded);

      // Move and collide (the world slides us along walls), then use the real displacement as
      // velocity so we don't build up speed against a wall.
      const next = world.resolveCollision(
        { x: s.x, z: s.z },
        { x: s.x + v.x * dt, z: s.z + v.z * dt },
        PLAYER_RADIUS,
      );
      s.vx = (next.x - s.x) / dt;
      s.vz = (next.z - s.z) / dt;
      // Never report more than the commanded velocity (collision push-out can add a little).
      const cap = Math.hypot(v.x, v.z);
      const real = Math.hypot(s.vx, s.vz);
      if (real > cap && real > 1e-6) {
        s.vx *= cap / real;
        s.vz *= cap / real;
      }
      s.x = next.x;
      s.z = next.z;

      // Vertical: jump (with a short input buffer) and terrain following.
      const now = performance.now();
      const wantsJump = now - input.jumpPressedAt < JUMP_BUFFER_MS || input.jumpHeld;
      const wasGrounded = s.grounded;
      const vert = stepVertical(
        { y: s.y, vy: s.vy, grounded: s.grounded },
        world.groundHeight(s.x, s.z),
        wantsJump && s.grounded,
        dt,
      );
      if (wasGrounded && !vert.grounded && vert.vy > 0) {
        anim.current.jumpCount++;
        input.jumpPressedAt = -Infinity; // consume the buffered press
      }
      s.y = vert.y;
      s.vy = vert.vy;
      s.grounded = vert.grounded;

      // Face the direction we are trying to move (not the sliding direction), smoothly.
      speed = Math.hypot(s.vx, s.vz);
      if (targetSpeed > 0.05 && speed > 0.1) {
        s.heading = dampAngle(s.heading, Math.atan2(target.x, target.z), TURN_RATE, dt);
      }
    }

    const g = group.current;
    if (g) {
      g.position.set(s.x, s.y, s.z);
      g.rotation.y = s.heading;
    }
    anim.current.speed = speed;
    anim.current.riding = onBike;
    anim.current.grounded = s.grounded;
    anim.current.vy = s.vy;

    usePlayerStore.getState().setKinematics({
      position: { x: s.x, y: s.y, z: s.z },
      heading: s.heading,
      speed,
      grounded: s.grounded,
    });
  });

  return (
    <group ref={group}>
      <group ref={rider}>
        <Suspense fallback={null}>
          <CharacterModel key={characterId} characterId={characterId} anim={anim} />
        </Suspense>
      </group>
      <BikeModel />
    </group>
  );
}
