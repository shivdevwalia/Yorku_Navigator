/** Shared wind state: `uTime` is advanced by the environment each frame; trees sway from it. */
export const windUniforms = {
  uWindTime: { value: 0 },
  /** Sway amplitude (metres at 7 m height, before gusts). */
  uWind: { value: 0.0055 },
};
