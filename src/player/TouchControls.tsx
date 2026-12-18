import { useEffect, useRef, useState } from 'react';
import { LOOK_SENSITIVITY, input, pressJump, releaseJump, setJoystick } from './input';
import { useModeStore } from '../modes/modeStore';
import './player.css';
import { RUN_THRESHOLD, clampStickOrigin } from './touchMath';

const JOY_RADIUS = 56; // px: knob travel from the base centre
const DEADZONE = 0.12;
/** A second finger this soon (ms) after the first is a pinch, never a joystick. */
const PINCH_WINDOW_MS = 350;

/** Virtual joystick (left thumb), drag-to-look + pinch zoom (right side), and a jump button. */
export function TouchControls() {
  const [stick, setStick] = useState<{
    bx: number;
    by: number;
    kx: number;
    ky: number;
    run: boolean;
  } | null>(null);
  const stickId = useRef<number | null>(null);
  const stickStartedAt = useRef(0);
  const lastLookDownAt = useRef(-Infinity);
  const stickOrigin = useRef({ x: 0, y: 0 });
  const stickBase = useRef({ x: 0, y: 0 });
  /** Latest raw position of the joystick finger (to hand it over to a pinch). */
  const lastStickPos = useRef({ x: 0, y: 0 });
  const looks = useRef(new Map<number, { x: number; y: number }>());
  const pinchDist = useRef<number | null>(null);
  const mode = useModeStore((st) => st.mode); // no Jump while flying the drone
  useEffect(() => {
    if (mode === 'fly') releaseJump(); // the button unmounts mid-press
  }, [mode]);

  useEffect(
    () => () => {
      setJoystick(0, 0, false);
    },
    [],
  );

  // --- joystick ---
  const onStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickId.current !== null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (looks.current.size > 0 && performance.now() - lastLookDownAt.current < PINCH_WINDOW_MS) {
      // Second finger of a pinch that straddles the zones: zoom, don't walk.
      looks.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      pinchDist.current = null;
      return;
    }
    stickId.current = e.pointerId;
    stickStartedAt.current = performance.now();
    lastStickPos.current = { x: e.clientX, y: e.clientY };
    // Input is measured from where the thumb landed; only the drawing is pulled on screen.
    stickOrigin.current = { x: e.clientX, y: e.clientY };
    const b = clampStickOrigin(e.clientX, e.clientY, window.innerWidth, window.innerHeight);
    stickBase.current = b;
    setStick({ bx: b.x, by: b.y, kx: b.x, ky: b.y, run: false });
  };
  const onStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (looks.current.has(e.pointerId)) {
      lookMove(e.pointerId, e.clientX, e.clientY);
      return;
    }
    if (e.pointerId !== stickId.current) return;
    lastStickPos.current = { x: e.clientX, y: e.clientY };
    const o = stickOrigin.current;
    let dx = e.clientX - o.x;
    let dy = e.clientY - o.y;
    const len = Math.hypot(dx, dy);
    if (len > JOY_RADIUS) {
      dx = (dx / len) * JOY_RADIUS;
      dy = (dy / len) * JOY_RADIUS;
    }
    const mag = Math.min(1, len / JOY_RADIUS);
    const run = mag >= DEADZONE && mag >= RUN_THRESHOLD;
    if (mag < DEADZONE) {
      setJoystick(0, 0, false);
    } else {
      // Screen up = forward. Rescale so the deadzone edge starts at 0.
      const m = (mag - DEADZONE) / (1 - DEADZONE);
      setJoystick((dx / JOY_RADIUS / mag) * m, (-dy / JOY_RADIUS / mag) * m, run);
    }
    const b = stickBase.current;
    setStick({ bx: b.x, by: b.y, kx: b.x + dx, ky: b.y + dy, run });
  };
  const onStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (looks.current.delete(e.pointerId)) {
      pinchDist.current = null;
      return;
    }
    if (e.pointerId !== stickId.current) return;
    stickId.current = null;
    setJoystick(0, 0, false);
    setStick(null);
  };

  // --- look (one finger) and pinch zoom (two fingers) ---
  const onLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const now = performance.now();
    const sid = stickId.current;
    if (sid !== null && now - stickStartedAt.current < PINCH_WINDOW_MS) {
      // The "joystick" finger was the first half of a pinch: turn it into a zoom finger.
      stickId.current = null;
      setJoystick(0, 0, false);
      looks.current.set(sid, { ...lastStickPos.current });
      setStick(null);
    }
    lastLookDownAt.current = now;
    looks.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinchDist.current = null;
  };
  const onLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    lookMove(e.pointerId, e.clientX, e.clientY);
  };
  const lookMove = (id: number, x: number, y: number) => {
    const prev = looks.current.get(id);
    if (!prev) return;
    const cur = { x, y };
    looks.current.set(id, cur);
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
          <div
            className={stick.run ? 'joy-base joy-running' : 'joy-base'}
            style={{
              left: stick.bx,
              top: stick.by,
              ...(stick.run && { borderColor: '#ffd23f', boxShadow: '0 0 12px #ffd23f' }),
            }}
          />
          <div
            className="joy-knob"
            style={{
              left: stick.kx,
              top: stick.ky,
              ...(stick.run && { background: '#ffd23f' }),
            }}
          />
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
