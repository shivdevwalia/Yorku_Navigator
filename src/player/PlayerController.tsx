import { useFrame } from '@react-three/fiber';
import { Suspense, useRef } from 'react';
import type { Group } from 'three';
import type { WorldQuery } from '../world/WorldQuery';
import { cameraState } from './cameraState';
import { CharacterModel } from './CharacterModel';
import type { AnimInput } from './CharacterModel';
import { input } from './input';
import {
  PLAYER_RADIUS,
  TURN_RATE,
  dampAngle,
  stepVelocity,
  stepVertical,
  targetVelocity,
} from './movement';
import { usePlayerStore } from './playerStore';
import { useViewStore } from '../world/viewStore';
import { flight, teleport } from '../route/runtime';
import { isIntroActive } from '../intro/introState';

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

  useFrame((_, delta) => {
    if (useViewStore.getState().mode === 'overview') return; // character stands still while viewing the overview
    const dt = Math.min(delta, 1 / 20); // avoid huge steps after a tab switch
    if (dt <= 0) return;
    const s = sim.current;
    const tp = teleport.request;
    if (tp) {
      // "Teleport" from the route UI: jump to the requested spot.
      teleport.request = null;
      s.x = tp.x;
      s.z = tp.z;
      s.y = world.groundHeight(tp.x, tp.z);
      s.vx = s.vz = s.vy = 0;
      s.grounded = true;
      s.heading = tp.heading;
      teleport.cameraSnap = true;
    }
    if (flight.active) return; // standing still while the fly-over camera is away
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

    // Horizontal velocity: accelerate smoothly towards the camera-relative input direction.
    const target = targetVelocity(
      { moveX: input.moveX, moveY: input.moveY, run: input.run },
      cameraState.yaw,
      speedMultiplier,
    );
    const v = stepVelocity({ x: s.vx, z: s.vz }, target, dt, s.grounded);

    // Move and collide (the world slides us along walls), then use the real displacement as velocity
    // so we don't build up speed against a wall.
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
    const speed = Math.hypot(s.vx, s.vz);
    if (Math.hypot(target.x, target.z) > 0.05 && speed > 0.1) {
      s.heading = dampAngle(s.heading, Math.atan2(target.x, target.z), TURN_RATE, dt);
    }

    const g = group.current;
    if (g) {
      g.position.set(s.x, s.y, s.z);
      g.rotation.y = s.heading;
    }
    anim.current.speed = speed;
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
      <Suspense fallback={null}>
        <CharacterModel key={characterId} characterId={characterId} anim={anim} />
      </Suspense>
    </group>
  );
}
