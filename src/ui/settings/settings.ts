/**
 * Accessibility / comfort settings: pure logic (parsing, persistence format, resolution rules).
 * The zustand store, DOM effects and the panel live next to this file.
 */
import { formatDistance, formatDuration } from '../../route/tracking';

export type QualityChoice = 'auto' | 'high' | 'low';
export type MotionChoice = 'auto' | 'on' | 'off';
export type TextSize = 'normal' | 'large';
export type Units = 'm' | 'min';

export interface Settings {
  quality: QualityChoice;
  /** `on` = reduce motion, `off` = full motion, `auto` = follow the OS preference. */
  reducedMotion: MotionChoice;
  textSize: TextSize;
  highContrast: boolean;
  /** Prefer the plain 2D map (no WebGL) next time the app loads. */
  plainMap: boolean;
  /** `m`: distance in metres/km plus time. `min`: walking minutes only. */
  units: Units;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'auto',
  reducedMotion: 'auto',
  textSize: 'normal',
  highContrast: false,
  plainMap: false,
  units: 'm',
};

export const SETTINGS_KEY = 'yorku-navigator.settings';

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** Tolerant parse of whatever is in storage: unknown / invalid fields fall back to defaults. */
export function parseSettings(raw: unknown): Settings {
  let v: unknown = raw;
  if (typeof raw === 'string') {
    try {
      v = JSON.parse(raw);
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }
  if (typeof v !== 'object' || v === null) return { ...DEFAULT_SETTINGS };
  const o = v as Record<string, unknown>;
  return {
    quality: pick(o.quality, ['auto', 'high', 'low'], DEFAULT_SETTINGS.quality),
    reducedMotion: pick(o.reducedMotion, ['auto', 'on', 'off'], DEFAULT_SETTINGS.reducedMotion),
    textSize: pick(o.textSize, ['normal', 'large'], DEFAULT_SETTINGS.textSize),
    highContrast: o.highContrast === true,
    plainMap: o.plainMap === true,
    units: pick(o.units, ['m', 'min'], DEFAULT_SETTINGS.units),
  };
}

export function loadSettings(storage: Pick<Storage, 'getItem'> | null): Settings {
  try {
    const raw = storage?.getItem(SETTINGS_KEY);
    return raw ? parseSettings(raw) : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(storage: Pick<Storage, 'setItem'> | null, s: Settings): void {
  try {
    storage?.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // Remembering settings is a convenience only.
  }
}

/** Reduced motion in effect: the user's explicit choice wins, otherwise the OS preference. */
export function resolveReducedMotion(choice: MotionChoice, systemPrefersReduced: boolean): boolean {
  if (choice === 'on') return true;
  if (choice === 'off') return false;
  return systemPrefersReduced;
}

/** Hint under the reduced-motion setting: only "Auto" mentions the device (UI-10). */
export function motionHint(choice: MotionChoice, reduced: boolean): string {
  if (choice === 'on') return 'Camera moves and animations are kept to a minimum.';
  if (choice === 'off') return 'Full motion, even if your device asks for less.';
  return `Auto follows your device. Currently ${reduced ? 'reduced' : 'full'} motion.`;
}

/** `m`: "420 m · 5 min"; `min`: "5 min". */
export function routeSummary(lengthM: number, seconds: number, units: Units): string {
  const t = formatDuration(seconds);
  return units === 'min' ? t : `${formatDistance(lengthM)} · ${t}`;
}

export type AppMode = '3d' | '2d';

export interface ModeEnv {
  /** `window.location.search`. */
  search: string;
  /** The saved "plain map" preference. */
  plainMap: boolean;
  webgl: boolean;
}

export interface ModeDecision {
  mode: AppMode;
  /** Why 2D was chosen (or why 3D could not be). */
  reason: 'param-2d' | 'param-3d' | 'preference' | 'no-webgl' | 'default';
}

/**
 * Which app to start. `?mode=2d` forces the plain map; `?mode=3d` forces 3D (even when the saved
 * preference says plain, but not without WebGL); a missing WebGL context always falls back to 2D.
 */
export function decideMode(env: ModeEnv): ModeDecision {
  const p = new URLSearchParams(env.search).get('mode');
  if (p === '2d') return { mode: '2d', reason: 'param-2d' };
  if (!env.webgl) return { mode: '2d', reason: 'no-webgl' };
  if (p === '3d') return { mode: '3d', reason: 'param-3d' };
  if (env.plainMap) return { mode: '2d', reason: 'preference' };
  return { mode: '3d', reason: 'default' };
}

/** URL for switching to the other mode, keeping every other query parameter. */
export function modeSwitchUrl(search: string, hash: string, pathname: string, to: AppMode): string {
  const sp = new URLSearchParams(search);
  sp.set('mode', to);
  return `${pathname}?${sp.toString()}${hash}`;
}
