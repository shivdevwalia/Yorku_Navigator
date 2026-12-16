import { describe, expect, it } from 'vitest';
import {
  TUTORIAL_STEP_COUNT,
  decideTutorial,
  markOnboarded,
  nextStep,
  prevStep,
  readOnboarded,
  tutorialScreens,
} from './onboardingRules';

const fresh = { search: '', onboarded: false };

describe('decideTutorial', () => {
  it('shows on first visit, not after', () => {
    expect(decideTutorial(fresh)).toEqual({ show: true, reason: 'first-visit' });
    expect(decideTutorial({ ...fresh, onboarded: true }).show).toBe(false);
  });
  it('?tutorial=0 always skips, ?tutorial=1 always forces', () => {
    expect(decideTutorial({ search: '?tutorial=0', onboarded: false }).show).toBe(false);
    expect(decideTutorial({ search: '?tutorial=1', onboarded: true }).show).toBe(true);
    expect(decideTutorial({ search: '?tutorial=1&to=VH', onboarded: true }).show).toBe(true);
  });
  it('skips for deep links', () => {
    for (const s of ['?to=VH', '?from=CLH', '?class=CLH%20110']) {
      expect(decideTutorial({ search: s, onboarded: false })).toEqual({
        show: false,
        reason: 'deep-link',
      });
    }
  });
  it('ignores unrelated params', () => {
    expect(decideTutorial({ search: '?quality=low&intro=0', onboarded: false }).show).toBe(true);
  });
});

describe('storage', () => {
  it('round-trips and tolerates broken storage', () => {
    const data = new Map<string, string>();
    const ok = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    expect(readOnboarded(ok)).toBe(false);
    markOnboarded(ok);
    expect(readOnboarded(ok)).toBe(true);
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readOnboarded(broken)).toBe(false);
    expect(() => markOnboarded(broken)).not.toThrow();
    expect(readOnboarded(null)).toBe(false);
  });
});

describe('steps', () => {
  it('walks forward to the end and back', () => {
    expect(nextStep(0)).toBe(1);
    expect(nextStep(TUTORIAL_STEP_COUNT - 2)).toBe(TUTORIAL_STEP_COUNT - 1);
    expect(nextStep(TUTORIAL_STEP_COUNT - 1)).toBeNull();
    expect(prevStep(2)).toBe(1);
    expect(prevStep(0)).toBe(0);
  });
  it('has copy for every step, device aware', () => {
    const k = tutorialScreens(false);
    const t = tutorialScreens(true);
    expect(k).toHaveLength(TUTORIAL_STEP_COUNT);
    expect(t).toHaveLength(TUTORIAL_STEP_COUNT);
    expect(k[1]!.lines.join(' ')).toMatch(/WASD/);
    expect(t[1]!.lines.join(' ')).toMatch(/joystick/);
    expect(t[1]!.lines.join(' ')).not.toMatch(/WASD/);
  });
});
