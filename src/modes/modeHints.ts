/** Pure text for the desktop bottom hint strip, per movement mode (MODE-10). */
import type { Mode } from './modeTransitions';

export const OVERVIEW_HINT = 'Overview: drag to orbit · wheel zoom · O back to character';

export const MODE_HINTS: Record<Mode, string> = {
  walk: 'WASD / arrows move · Shift run · Space jump · B bike · V fly · drag to look · wheel zoom · O overview · F3 stats',
  bike: 'W pedal · S brake/reverse · A/D steer · Shift boost · B get off · V fly · drag to look · O overview',
  fly: 'WASD / arrows fly · Space/E up · Q down · Shift faster · drag to look · wheel fwd/back · V/Esc land',
};

/** One row of the on-screen fly key guide: keycaps, then what they do in plain words. */
export interface KeyGuideRow {
  keys: readonly string[];
  label: string;
}

/**
 * The desktop key guide shown while flying (it replaces the one-line hint strip). Keep in sync with
 * the key handlers (`useKeyboard`, `ModeControls`) and the help panel (`ui/help/controls.ts`).
 */
export const FLY_KEY_GUIDE: readonly KeyGuideRow[] = [
  { keys: ['W', '↑'], label: 'Forward' },
  { keys: ['S', '↓'], label: 'Back' },
  { keys: ['A', 'D', '←', '→'], label: 'Left / right' },
  { keys: ['Space', 'E'], label: 'Up' },
  { keys: ['Q'], label: 'Down' },
  { keys: ['Shift'], label: 'Faster' },
  { keys: ['Drag mouse'], label: 'Look around' },
  { keys: ['Wheel'], label: 'Fly along the view' },
  { keys: ['V', 'Esc'], label: 'Land' },
];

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
