/** Pure helpers for the touch joystick. */

/** Pushing the stick at least this far (fraction of its travel) runs; the stick turns gold. */
export const RUN_THRESHOLD = 0.6;
/** Half the joystick base size (px) plus a little: the base is kept this far inside the screen edges. */
export const BASE_HALF = 62;

/** Keep the joystick base fully on screen (a thumb landing at the very edge still gets a whole stick). */
export function clampStickOrigin(
  x: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const cx = Math.min(Math.max(x, BASE_HALF), Math.max(BASE_HALF, width - BASE_HALF));
  const cy = Math.min(Math.max(y, BASE_HALF), Math.max(BASE_HALF, height - BASE_HALF));
  return { x: cx, y: cy };
}
