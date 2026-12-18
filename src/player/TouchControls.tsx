import { useEffect, useRef, useState } from 'react';
import { LOOK_SENSITIVITY, input, joystick, mergeMoveInput, pressJump, releaseJump } from './input';
import { useModeStore } from '../modes/modeStore';
import './player.css';

const JOY_RADIUS = 56; // px: knob travel from the base centre
const DEADZONE = 0.12;
const RUN_THRESHOLD = 0.8;

/** Virtual joystick (left thumb), drag-to-look + pinch zoom (right side), and a jump button. */
export function TouchControls() {
  const [stick, setStick] = useState<{ bx: number; by: number; kx: number; ky: number } | null>(
    null,
  );
  const stickId = useRef<number | null>(null);
  const stickOrigin = useRef({ x: 0, y: 0 });
  const looks = useRef(new Map<number, { x: number; y: number }>());
  const pinchDist = useRef<number | null>(null);
  const mode = useModeStore((st) => st.mode); // no Jump while flying the drone
  useEffect(() => {
    if (mode === 'fly') releaseJump(); // the button unmounts mid-press
  }, [mode]);

  useEffect(
    () => () => {
      joystick.x = 0;
      joystick.y = 0;
      joystick.run = false;
      mergeMoveInput();
    },
    [],
  );

  // --- joystick ---
  const onStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickId.current !== null) return;
    stickId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    stickOrigin.current = { x: e.clientX, y: e.clientY };
    setStick({ bx: e.clientX, by: e.clientY, kx: e.clientX, ky: e.clientY });
  };
  const onStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickId.current) return;
    const o = stickOrigin.current;
    let dx = e.clientX - o.x;
    let dy = e.clientY - o.y;
    const len = Math.hypot(dx, dy);
    if (len > JOY_RADIUS) {
      dx = (dx / len) * JOY_RADIUS;
      dy = (dy / len) * JOY_RADIUS;
    }
    const mag = Math.min(1, len / JOY_RADIUS);
    if (mag < DEADZONE) {
      joystick.x = 0;
      joystick.y = 0;
      joystick.run = false;
    } else {
      // Screen up = forward. Rescale so the deadzone edge starts at 0.
      const m = (mag - DEADZONE) / (1 - DEADZONE);
      joystick.x = (dx / JOY_RADIUS / mag) * m;
      joystick.y = (-dy / JOY_RADIUS / mag) * m;
      joystick.run = mag >= RUN_THRESHOLD;
    }
    mergeMoveInput();
    setStick({ bx: o.x, by: o.y, kx: o.x + dx, ky: o.y + dy });
  };
  const onStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== stickId.current) return;
    stickId.current = null;
    joystick.x = 0;
    joystick.y = 0;
    joystick.run = false;
    mergeMoveInput();
    setStick(null);
  };

  // --- look (one finger) and pinch zoom (two fingers) ---
  const onLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    looks.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinchDist.current = null;
  };
  const onLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prev = looks.current.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    looks.current.set(e.pointerId, cur);
    if (looks.current.size === 1) {
      input.lookYaw -= (cur.x - prev.x) * LOOK_SENSITIVITY;
      input.lookPitch += (cur.y - prev.y) * LOOK_SENSITIVITY;
    } else if (looks.current.size === 2) {
      const [a, b] = [...looks.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist.current !== null && d > 0) {
        input.zoom += Math.log(pinchDist.current / d); // fingers apart => zoom in
      }
      pinchDist.current = d;
    }
  };
  const onLookUp = (e: React.PointerEvent<HTMLDivElement>) => {
    looks.current.delete(e.pointerId);
    pinchDist.current = null;
  };

  return (
    <div className="touch-controls" onContextMenu={(e) => e.preventDefault()}>
      <div
        className="touch-zone touch-zone-move"
        onPointerDown={onStickDown}
        onPointerMove={onStickMove}
        onPointerUp={onStickUp}
        onPointerCancel={onStickUp}
      />
      <div
        className="touch-zone touch-zone-look"
        onPointerDown={onLookDown}
        onPointerMove={onLookMove}
        onPointerUp={onLookUp}
        onPointerCancel={onLookUp}
      />
      {!stick && <div className="joy-ghost" aria-hidden="true" />}
      {stick && (
        <>
          <div className="joy-base" style={{ left: stick.bx, top: stick.by }} />
          <div className="joy-knob" style={{ left: stick.kx, top: stick.ky }} />
        </>
      )}
      {mode !== 'fly' && (
        <button
          type="button"
          className="jump-button"
          aria-label="Jump"
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            pressJump();
          }}
          onPointerUp={releaseJump}
          onPointerCancel={releaseJump}
        >
          Jump
        </button>
      )}
    </div>
  );
}
