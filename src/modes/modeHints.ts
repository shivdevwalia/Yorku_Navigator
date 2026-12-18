/** Pure text for the desktop bottom hint strip, per movement mode (MODE-10). */
import type { Mode } from './modeTransitions';

export const OVERVIEW_HINT = 'Overview: drag to orbit · wheel zoom · O back to character';

export const MODE_HINTS: Record<Mode, string> = {
  walk: 'WASD / arrows move · Shift run · Space jump · B bike · V fly · drag to look · wheel zoom · O overview · F3 stats',
  bike: 'W pedal · S brake / reverse · A D steer · Shift boost · B get off · V fly · drag to look · O overview',
  fly: 'WASD fly · E / Space up · Q / Ctrl down · Shift fast · drag to look · wheel forward/back · V or Esc land',
};

export function modeHint(mode: Mode, overview: boolean): string {
  return overview ? OVERVIEW_HINT : MODE_HINTS[mode];
}

/** Speed readout for bike / fly ("12 km/h"); null when walking or nearly still. */
export function speedLabel(mode: Mode, metresPerSecond: number): string | null {
  if (mode === 'walk') return null;
  const kmh = Math.round(Math.abs(metresPerSecond) * 3.6);
  return kmh < 1 ? null : `${kmh} km/h`;
}

/** Whether a mode key (B / V) may act: not during overview or with a modal panel open (MODE-09/11). */
export function modeKeysAllowed(overview: boolean, panelOpen: boolean): boolean {
  return !overview && !panelOpen;
}
