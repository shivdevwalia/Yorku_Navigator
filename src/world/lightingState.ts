/**
 * Lighting values shared between the environment (which computes them from the sun) and materials
 * (which read them every frame). Mutable singleton, like `cameraState`.
 */
export const lightingState = {
  /** 0 by day … 1 at night: how strongly lit windows glow. */
  windowGlow: 0,
  /** Post-fx strengths from the atmosphere curves (0 … 1). */
  bloom: 0,
  vignette: 0.2,
  /** The post-fx composer is mounted and has drawn its first frames (all its shaders are compiled). */
  postFxReady: false,
};

/** The post-fx composer is mounted while `bloom` is above `POSTFX_ON`, unmounted below `POSTFX_OFF`. */
export const POSTFX_ON = 0.14;
export const POSTFX_OFF = 0.08;

/**
 * True once the post-fx state is final for start-up: either no composer is wanted, or it is mounted and
 * has drawn (so its shader compile happens behind the loading screen, not just after it).
 */
export function postFxSettled(postFx: boolean): boolean {
  return !postFx || lightingState.bloom <= POSTFX_ON || lightingState.postFxReady;
}
