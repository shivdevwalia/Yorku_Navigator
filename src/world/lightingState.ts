/**
 * Lighting values shared between the environment (which computes them from the sun) and materials
 * (which read them every frame). Mutable singleton, like `cameraState`.
 */
export const lightingState = {
  /** 0 by day … 1 at night: how strongly lit windows glow. */
  windowGlow: 0,
  /** Post-fx strengths from the atmosphere curves (0 � 1). */
  bloom: 0,
  vignette: 0.2,
};
