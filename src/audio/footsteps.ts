/** Footstep cadence and loudness from movement (pure). */

/** Stride length (m per step) grows from a short walking step to a longer running stride. */
export function strideLength(speed: number): number {
  const t = Math.min(1, Math.max(0, (speed - 1.4) / (4 - 1.4)));
  return 0.75 + 0.6 * t;
}

/** Below this horizontal speed (m/s) the character is standing and makes no steps. */
export const MIN_STEP_SPEED = 0.35;

/** Steps per second at a horizontal speed (≈1.9/s walking at 1.4 m/s, ≈3/s running at 4 m/s). */
export function stepRate(speed: number): number {
  if (speed < MIN_STEP_SPEED) return 0;
  return speed / strideLength(speed);
}

/** Loudness multiplier of a step (0.4 … 1): running is louder than strolling. */
export function stepLoudness(speed: number): number {
  return Math.min(1, 0.4 + (speed / 4) * 0.6);
}

export interface StepClock {
  /** 0..1 progress to the next step. */
  phase: number;
}

/**
 * Advance the step clock by `dt`. Returns true when a step should sound now. Nothing sounds while
 * airborne or idle; the phase is primed so the first step comes shortly after starting to walk.
 */
export function advanceStepClock(
  clock: StepClock,
  dt: number,
  speed: number,
  grounded: boolean,
): boolean {
  const rate = grounded ? stepRate(speed) : 0;
  if (rate === 0) {
    clock.phase = 0.65;
    return false;
  }
  clock.phase += rate * dt;
  if (clock.phase >= 1) {
    clock.phase = clock.phase >= 2 ? 0 : clock.phase - 1; // after a long stall, don't fire a burst
    return true;
  }
  return false;
}

/** Landing thud strength 0.35..1 from time spent airborne (s). */
export function landingStrength(airtime: number): number {
  return Math.min(1, Math.max(0.35, airtime / 0.55));
}
