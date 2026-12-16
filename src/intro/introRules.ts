import { parseDeepLink } from '../route/deeplink';
import { reducedMotionNow } from '../ui/settings/settingsStore';

export const INTRO_SEEN_KEY = 'yorku-navigator:intro-seen';

export interface IntroDecision {
  play: boolean;
  reason: 'param-off' | 'reduced-motion' | 'deep-link' | 'seen' | 'first-visit' | 'param-on';
}

export interface IntroEnv {
  /** `window.location.search`. */
  search: string;
  /** localStorage says the intro was already shown. */
  seen: boolean;
  /** `prefers-reduced-motion: reduce`. */
  reducedMotion: boolean;
}

/**
 * Whether to play the intro. Order matters:
 * `?intro=0` always skips; reduced motion skips (even with `?intro=1`, for accessibility);
 * `?intro=1` forces it (even with a deep link or after it was seen); otherwise a deep link
 * (`?to=` / `?from=`) skips so the user can navigate immediately; otherwise once per visit.
 */
export function decideIntro(env: IntroEnv): IntroDecision {
  const param = new URLSearchParams(env.search).get('intro');
  if (param === '0') return { play: false, reason: 'param-off' };
  if (env.reducedMotion) return { play: false, reason: 'reduced-motion' };
  if (param === '1') return { play: true, reason: 'param-on' };
  const link = parseDeepLink(env.search);
  if (link.to || link.from) return { play: false, reason: 'deep-link' };
  if (env.seen) return { play: false, reason: 'seen' };
  return { play: true, reason: 'first-visit' };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readIntroSeen(storage: StorageLike | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(INTRO_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markIntroSeen(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // storage blocked: the intro may play again next visit, which is harmless
  }
}

/** Reduced motion in effect: the settings choice, else the OS `prefers-reduced-motion`. */
export function prefersReducedMotion(): boolean {
  return reducedMotionNow();
}

/** Decision for the current page (reads URL, localStorage and the media query). */
export function decideIntroForPage(): IntroDecision {
  if (typeof window === 'undefined') return { play: false, reason: 'param-off' };
  return decideIntro({
    search: window.location.search,
    seen: readIntroSeen(),
    reducedMotion: prefersReducedMotion(),
  });
}
