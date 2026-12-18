import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Vector3 } from 'three';
import type { WorldQuery } from '../world/WorldQuery';
import {
  CAMERA_GROUND_CLEARANCE,
  CAMERA_MAX_DISTANCE,
  CAMERA_MAX_PITCH,
  CAMERA_MIN_DISTANCE,
  CAMERA_MIN_PITCH,
  CAMERA_PIVOT_HEIGHT,
  clamp,
  limitDistance,
  orbitOffset,
} from './cameraMath';
import { cameraState } from './cameraState';
import { LOOK_SENSITIVITY, consumeLook, input } from './input';
import { dampFactor, wrapAngle } from './movement';
import { usePlayerStore } from './playerStore';
import { useViewStore } from '../world/viewStore';
import { flight, teleport } from '../route/runtime';
import { isIntroActive } from '../intro/introState';
import { drone } from '../modes/droneRuntime';
import { useModeStore } from '../modes/modeStore';

interface Props {
  world: WorldQuery;
}

/**
 * Follow camera: sits high and behind the player, orbits with mouse/touch drag, zooms with the
 * wheel/pinch, smooths everything, and pulls in when buildings get in the way.
 */
export function CameraRig({ world }: Props) {
  const gl = useThree((s) => s.gl);
  const pivot = useRef(new Vector3());
  const target = useRef({
    yaw: cameraState.yaw,
    pitch: cameraState.pitch,
    distance: cameraState.distance,
  });
  const effective = useRef({ distance: cameraState.distance, initialised: false });
  const lastLookAt = useRef(0);

  // Mouse drag to orbit and wheel to zoom on the canvas (touch is handled by TouchControls).
  useEffect(() => {
    const el = gl.domElement;
    let dragging = false;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      dragging = true;
      el.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging || e.pointerType !== 'mouse') return;
      input.lookYaw -= e.movementX * LOOK_SENSITIVITY;
      input.lookPitch += e.movementY * LOOK_SENSITIVITY;
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      dragging = false;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      input.zoom += clamp(e.deltaY, -200, 200) * 0.0015;
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
    };
  }, [gl]);

  useFrame((state, delta) => {
    if (useViewStore.getState().mode === 'overview') {
      consumeLook(); // the overview camera has its own controls; drop drag/zoom meant for this rig
      effective.current.initialised = false; // snap back behind the player when returning
      return;
    }
    if (drone.active) {
      // Fly mode: leave the drag / wheel input for DroneCamera, which reads it after this rig.
      effective.current.initialised = false;
      return;
    }
    if (flight.active || isIntroActive()) {
      consumeLook();
      effective.current.initialised = false;
      return; // the fly-over / intro camera owns the camera
    }
    if (teleport.cameraSnap) {
      teleport.cameraSnap = false;
      effective.current.initialised = false; // jump to the new spot instead of gliding there
    }
    const dt = Math.min(delta, 0.1);
    const { position } = usePlayerStore.getState();
    const t = target.current;

    // Apply look/zoom input to the target orbit.
    const look = consumeLook();
    const nowMs = performance.now();
    if (look.yaw !== 0 || look.pitch !== 0) lastLookAt.current = nowMs;
    // Biking: swing the camera round behind the bike unless the player is looking around.
    const { heading, speed } = usePlayerStore.getState();
    if (useModeStore.getState().mode === 'bike' && speed > 1 && nowMs - lastLookAt.current > 1200) {
      t.yaw += wrapAngle(heading + Math.PI - t.yaw) * dampFactor(2.2, dt);
    }
    t.yaw += look.yaw;
    t.pitch = clamp(t.pitch + look.pitch, CAMERA_MIN_PITCH, CAMERA_MAX_PITCH);
    t.distance = clamp(t.distance * Math.exp(look.zoom), CAMERA_MIN_DISTANCE, CAMERA_MAX_DISTANCE);

    // Smooth the orbit angles and zoom towards their targets.
    const k = dampFactor(14, dt);
    cameraState.yaw += (t.yaw - cameraState.yaw) * k;
    cameraState.pitch += (t.pitch - cameraState.pitch) * k;
    cameraState.distance += (t.distance - cameraState.distance) * k;

    // Pivot follows the player's upper body, lightly smoothed (more on the vertical axis, so
    // jumps and slopes don't make the camera bob).
    const px = position.x;
    const py = position.y + CAMERA_PIVOT_HEIGHT;
    const pz = position.z;
    const first = !effective.current.initialised;
    if (first) pivot.current.set(px, py, pz);
    const pk = dampFactor(first ? 1000 : 18, dt);
    pivot.current.x += (px - pivot.current.x) * pk;
    pivot.current.z += (pz - pivot.current.z) * pk;
    pivot.current.y += (py - pivot.current.y) * dampFactor(8, dt);

    // Desired camera position, shortened if a building is in the way.
    const off = orbitOffset(cameraState.yaw, cameraState.pitch, 1);
    const piv = pivot.current;
    const wanted = cameraState.distance;
    const far = {
      x: piv.x + off.x * wanted,
      y: piv.y + off.y * wanted,
      z: piv.z + off.z * wanted,
    };
    const hit = world.cameraObstruction({ x: piv.x, y: piv.y, z: piv.z }, far);
    const allowed = limitDistance(wanted, hit);
    const eff = effective.current;
    if (first) eff.distance = allowed;
    // Pull in fast (never clip), ease back out slowly.
    eff.distance += (allowed - eff.distance) * dampFactor(allowed < eff.distance ? 30 : 4, dt);
    eff.initialised = true;

    const cx = piv.x + off.x * eff.distance;
    let cy = piv.y + off.y * eff.distance;
    const cz = piv.z + off.z * eff.distance;
    const minY = world.groundHeight(cx, cz) + CAMERA_GROUND_CLEARANCE;
    if (cy < minY) cy = minY;

    state.camera.position.set(cx, cy, cz);
    state.camera.lookAt(piv);
  });

  return null;
}
