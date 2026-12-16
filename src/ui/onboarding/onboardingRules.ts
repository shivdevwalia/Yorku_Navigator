import { parseDeepLink } from '../../route/deeplink';

export const ONBOARDED_KEY = 'yorku-navigator:onboarded';

export interface TutorialDecision {
  show: boolean;
  reason: 'param-off' | 'param-on' | 'deep-link' | 'seen' | 'first-visit';
}

export interface TutorialEnv {
  /** `window.location.search`. */
  search: string;
  /** localStorage says the tutorial was already shown. */
  onboarded: boolean;
}

/**
 * Whether to show the first-visit tutorial. `?tutorial=0` always skips; `?tutorial=1` forces it;
 * a deep link (`?to=` / `?from=` / `?class=`) skips so the user can navigate immediately;
 * otherwise once.
 */
export function decideTutorial(env: TutorialEnv): TutorialDecision {
  const param = new URLSearchParams(env.search).get('tutorial');
  if (param === '0') return { show: false, reason: 'param-off' };
  if (param === '1') return { show: true, reason: 'param-on' };
  const link = parseDeepLink(env.search);
  if (link.to || link.from || link.class) return { show: false, reason: 'deep-link' };
  if (env.onboarded) return { show: false, reason: 'seen' };
  return { show: true, reason: 'first-visit' };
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

export function readOnboarded(storage: StorageLike | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(ONBOARDED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboarded(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(ONBOARDED_KEY, '1');
  } catch {
    // storage blocked: the tutorial may show again next visit, which is harmless
  }
}

export function decideTutorialForPage(): TutorialDecision {
  if (typeof window === 'undefined') return { show: false, reason: 'param-off' };
  return decideTutorial({ search: window.location.search, onboarded: readOnboarded() });
}

export const TUTORIAL_STEP_COUNT = 3;

/** Step index after pressing Next, or `null` when past the last step (finished). */
export function nextStep(step: number): number | null {
  return step >= TUTORIAL_STEP_COUNT - 1 ? null : step + 1;
}
export function prevStep(step: number): number {
  return Math.max(0, step - 1);
}

export interface TutorialScreen {
  icon: string;
  title: string;
  lines: string[];
}

/** Copy for each screen; keyboard vs touch wording. */
export function tutorialScreens(touch: boolean): TutorialScreen[] {
  return [
    {
      icon: '🔍',
      title: 'Find your way',
      lines: [
        'Search for a building or a room (try “CLH 110” or “library”) and press Go.',
        'A glowing path on the ground leads you there, with turn-by-turn directions.',
      ],
    },
    touch
      ? {
          icon: '🕹️',
          title: 'Get moving',
          lines: [
            'Drag the joystick (bottom left) to walk; push it all the way to run. Drag the screen to look around.',
            'Tap the jump button to hop. The bike, fly and map controls are listed under Help (?).',
          ],
        }
      : {
          icon: '⌨️',
          title: 'Get moving',
          lines: [
            'WASD or the arrow keys to walk, Shift to run, Space to jump. Drag to look, scroll to zoom.',
            'B hops on a bike, V flies a drone, M opens the big map. Press ? any time for all controls.',
          ],
        },
    {
      icon: '⭐',
      title: 'Make it yours',
      lines: [
        'Add your timetable under My classes and route to your next lecture in one tap.',
        'Take on quests, collect tokens and unlock achievements; your progress is saved on this device.',
      ],
    },
  ];
}
