/**
 * Shared, mutable input state. Keyboard, mouse, touch joystick and buttons all write here; the
 * controller and camera rig read (and consume) it once per frame. A plain module singleton is
 * deliberate: it avoids React re-renders at 60 Hz.
 */
export const input = {
  /** Move intent relative to the camera: x right (+), y forward (+), each −1..1. */
  moveX: 0,
  moveY: 0,
  run: false,
  /** Time (ms, performance.now) of the latest jump press; the controller buffers it briefly. */
  jumpPressedAt: -Infinity,
  jumpHeld: false,
  /** Accumulated look deltas in radians since last consumed. */
  lookYaw: 0,
  lookPitch: 0,
  /** Accumulated zoom factor change (positive = zoom out) since last consumed. */
  zoom: 0,
};

/** Keyboard intent is kept separate so it can be merged with the joystick. */
export const keyboard = { x: 0, y: 0, run: false };
export const joystick = { x: 0, y: 0, run: false };

export function mergeMoveInput(): void {
  const kx = keyboard.x;
  const ky = keyboard.y;
  const useKeys = kx !== 0 || ky !== 0;
  input.moveX = useKeys ? kx : joystick.x;
  input.moveY = useKeys ? ky : joystick.y;
  input.run = keyboard.run || joystick.run;
}

export function pressJump(): void {
  input.jumpPressedAt = performance.now();
  input.jumpHeld = true;
}

export function releaseJump(): void {
  input.jumpHeld = false;
}

/** Take (and zero) the accumulated look deltas. */
export function consumeLook(): { yaw: number; pitch: number; zoom: number } {
  const out = { yaw: input.lookYaw, pitch: input.lookPitch, zoom: input.zoom };
  input.lookYaw = 0;
  input.lookPitch = 0;
  input.zoom = 0;
  return out;
}

export const LOOK_SENSITIVITY = 0.0055; // radians per pixel

const clearListeners = new Set<() => void>();

/** Register a callback run by `clearMovementInput` (the keyboard hook forgets its held keys). */
export function onInputClear(fn: () => void): () => void {
  clearListeners.add(fn);
  return () => clearListeners.delete(fn);
}

/**
 * Stop all movement: forget held keys, the joystick, run and jump. Call it when a modal, menu or
 * text field takes over the keyboard (the keyboard hook also does this itself when focus moves
 * into a dialog or a text field), so the character doesn't keep walking behind it.
 */
export function clearMovementInput(): void {
  keyboard.x = 0;
  keyboard.y = 0;
  keyboard.run = false;
  joystick.x = 0;
  joystick.y = 0;
  joystick.run = false;
  input.jumpHeld = false;
  input.jumpPressedAt = -Infinity;
  mergeMoveInput();
  for (const fn of clearListeners) fn();
}

/** Set the touch joystick intent (x right, y forward, each −1..1) and merge it into `input`. */
export function setJoystick(x: number, y: number, run: boolean): void {
  joystick.x = x;
  joystick.y = y;
  joystick.run = run;
  mergeMoveInput();
}
