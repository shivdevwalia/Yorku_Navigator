import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  decideMode,
  loadSettings,
  modeSwitchUrl,
  motionHint,
  parseSettings,
  resolveReducedMotion,
  routeSummary,
  saveSettings,
} from './settings';

function memStorage(initial?: string) {
  const m = new Map<string, string>();
  if (initial !== undefined) m.set(SETTINGS_KEY, initial);
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
}

describe('settings persistence', () => {
  it('defaults when storage is empty, corrupt or missing', () => {
    expect(loadSettings(memStorage())).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memStorage('{nope'))).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(42)).toEqual(DEFAULT_SETTINGS);
  });
  it('round-trips and rejects invalid fields individually', () => {
    const s = {
      ...DEFAULT_SETTINGS,
      quality: 'low',
      textSize: 'large',
      highContrast: true,
      units: 'min',
    } as const;
    const st = memStorage();
    saveSettings(st, s);
    expect(loadSettings(st)).toEqual(s);
    expect(parseSettings({ quality: 'ultra', textSize: 'large', highContrast: 'yes' })).toEqual({
      ...DEFAULT_SETTINGS,
      textSize: 'large',
    });
  });
  it('never throws when storage throws', () => {
    const bad = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadSettings(bad)).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(bad, DEFAULT_SETTINGS)).not.toThrow();
  });
});

describe('reduced motion resolution', () => {
  it('explicit choices beat the OS preference; auto follows it', () => {
    expect(resolveReducedMotion('on', false)).toBe(true);
    expect(resolveReducedMotion('off', true)).toBe(false);
    expect(resolveReducedMotion('auto', true)).toBe(true);
    expect(resolveReducedMotion('auto', false)).toBe(false);
  });
});

describe('route summary units', () => {
  it('shows metres plus time, or minutes only', () => {
    expect(routeSummary(420, 300, 'm')).toBe('420 m · 5 min');
    expect(routeSummary(420, 300, 'min')).toBe('5 min');
  });
});

describe('app mode decision (WebGL fallback rule)', () => {
  const base = { search: '', plainMap: false, webgl: true };
  it('defaults to 3D', () => expect(decideMode(base).mode).toBe('3d'));
  it('?mode=2d forces the plain map', () =>
    expect(decideMode({ ...base, search: '?mode=2d' })).toEqual({
      mode: '2d',
      reason: 'param-2d',
    }));
  it('falls back to 2D without WebGL, even when 3D is requested', () => {
    expect(decideMode({ ...base, webgl: false })).toEqual({ mode: '2d', reason: 'no-webgl' });
    expect(decideMode({ ...base, webgl: false, search: '?mode=3d' }).mode).toBe('2d');
  });
  it('the saved preference selects 2D but ?mode=3d overrides it', () => {
    expect(decideMode({ ...base, plainMap: true }).reason).toBe('preference');
    expect(decideMode({ ...base, plainMap: true, search: '?mode=3d' }).mode).toBe('3d');
  });
  it('mode switch keeps other params', () => {
    expect(modeSwitchUrl('?to=VH&mode=3d', '#x', '/', '2d')).toBe('/?to=VH&mode=2d#x');
  });
});

describe('motionHint', () => {
  it('mentions the device only for Auto', () => {
    expect(motionHint('auto', true)).toMatch(/device.*reduced/);
    expect(motionHint('auto', false)).toMatch(/device.*full/);
    expect(motionHint('on', true)).not.toMatch(/device/i);
    expect(motionHint('on', true)).toMatch(/minimum/);
    expect(motionHint('off', false)).toMatch(/Full motion/);
  });
});
