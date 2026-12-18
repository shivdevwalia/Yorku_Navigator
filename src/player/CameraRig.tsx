import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { Vector3 } from 'three';
import type { WorldQuery } from '../world/WorldQuery';
import {
  CAMERA_GROUND_CLEARANCE,
  CAMERA_MAX_DISTANCE,
  CAMERA_MAX_LIFT_PITCH,
  CAMERA_MAX_PITCH,
  CAMERA_MIN_DISTANCE,
  CAMERA_MIN_PITCH,
  CAMERA_PIVOT_HEIGHT,
  characterOpacity,
  chooseCameraLift,
  clamp,
  limitDistance,
  orbitOffset,
} from './cameraMath';
import { cameraState } from './cameraState';
import { LOOK_SENSITIVITY, consumeLook, input } from './input';
import { dampFactor, wrapAngle } from './movement';
import { usePlayerStore } from './playerStore';
import { useViewStore } from '../world/viewStore';
import { flight, takeCameraSnap } from '../route/runtime';
import { isIntroActive } from '../intro/introState';
import { drone } from '../modes/droneRuntime';
import { useModeStore } from '../modes/modeStore';

/** The second occlusion ray starts this far below the pivot (around the player's knees). */
const FEET_BELOW_PIVOT = 1.2;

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
  const effective = useRef({ distance: cameraState.distance, lift: 0, initialised: false });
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
    // Right-drag orbits too: don't let the browser menu pop up on release.
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      input.zoom += clamp(e.deltaY, -200, 200) * 0.0015;
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('contextmenu', onContextMenu);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('contextmenu', onContextMenu);
    };
  }, [gl]);

  useFrame((state, delta) => {
    if (useViewStore.getState().mode === 'overview') {
      consumeLook(); // the overview camera has its own controls; drop drag/zoom meant for this rig
      cameraState.characterOpacity = 1;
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
      cameraState.characterOpacity = 1;
      return; // the fly-over / intro camera owns the camera
    }
    const snap = takeCameraSnap(cameraState.yaw);
    if (snap) {
      effective.current.initialised = false; // jump to the new spot instead of gliding there
      if (snap.yaw !== null) {
        // Turned behind the player, facing the way to go (or the door), with no swing.
        target.current.yaw = snap.yaw;
        cameraState.yaw = snap.yaw;
      }
    }
    const dt = Math.min(delta, 0.25); // damping is frame-rate independent: stay real-time at low fps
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

    // Desired camera position. When a wall, roof, awning or tree canopy hides the player (checked
    // from the head and from the feet), the camera first rises over it and only pulls in when
    // rising does not help.
    const piv = pivot.current;
    const wanted = cameraState.distance;
    const head = { x: piv.x, y: piv.y, z: piv.z };
    const feet = { x: piv.x, y: piv.y - FEET_BELOW_PIVOT, z: piv.z };
    const allowedAt = (pitch: number): number => {
      const o = orbitOffset(cameraState.yaw, pitch, wanted);
      const far = { x: piv.x + o.x, y: piv.y + o.y, z: piv.z + o.z };
      let d = limitDistance(wanted, world.cameraObstruction(head, far));
      const feetHit = world.cameraObstruction(feet, far);
      if (feetHit !== null) {
        // Fraction along the feet ray, mapped onto the camera's distance from the pivot.
        const len = Math.hypot(far.x - feet.x, far.y - feet.y, far.z - feet.z);
        d = Math.min(d, limitDistance(wanted, (feetHit / len) * wanted));
      }
      const leaves = world.canopyObstruction?.(head, far) ?? null;
      if (leaves !== null) d = Math.min(d, limitDistance(wanted, leaves));
      return d;
    };
    const eff = effective.current;
    const choice = chooseCameraLift(cameraState.pitch, wanted, allowedAt);
    // Rise quickly, settle back down slowly.
    if (first) eff.lift = choice.lift;
    eff.lift += (choice.lift - eff.lift) * dampFactor(choice.lift > eff.lift ? 6 : 1.5, dt);
    const pitch = Math.min(
      CAMERA_MAX_LIFT_PITCH,
      Math.max(cameraState.pitch, cameraState.pitch + eff.lift),
    );
    const off = orbitOffset(cameraState.yaw, pitch, 1);
    const allowed =
      Math.abs(pitch - cameraState.pitch - choice.lift) < 1e-3 ? choice.distance : allowedAt(pitch);
    if (first) eff.distance = allowed;
    // Pull in fast (never clip), ease back out slowly.
    eff.distance += (allowed - eff.distance) * dampFactor(allowed < eff.distance ? 30 : 4, dt);
    eff.initialised = true;

    const cx = piv.x + off.x * eff.distance;
    let cy = piv.y + off.y * eff.distance;
    const cz = piv.z + off.z * eff.distance;
    const minY = world.groundHeight(cx, cz) + CAMERA_GROUND_CLEARANCE;
    if (cy < minY) cy = minY;
    // Fade the character out when the camera is forced right up against it.
    cameraState.characterOpacity = characterOpacity(eff.distance);

    state.camera.position.set(cx, cy, cz);
    state.camera.lookAt(piv);
  });

  return null;
}
