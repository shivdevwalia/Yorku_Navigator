import { describe, expect, it } from 'vitest';
import { MODE_HINTS, OVERVIEW_HINT, modeHint, modeKeysAllowed, speedLabel } from './modeHints';

describe('mode-aware hint strip (MODE-10)', () => {
  it('names the controls of the current mode', () => {
    expect(modeHint('walk', false)).toContain('Space jump');
    expect(modeHint('bike', false)).toContain('reverse');
    expect(modeHint('bike', false)).not.toContain('jump');
    expect(modeHint('fly', false)).toContain('up');
    expect(modeHint('fly', false)).not.toContain('jump');
    expect(modeHint('fly', false)).toContain('Esc land');
    expect(modeHint('fly', true)).toBe(OVERVIEW_HINT);
    for (const m of Object.values(MODE_HINTS)) expect(m).toContain('drag to look');
  });

  it('shows a speed only on the bike or drone, in km/h', () => {
    expect(speedLabel('walk', 3)).toBeNull();
    expect(speedLabel('bike', 5.5)).toBe('20 km/h');
    expect(speedLabel('bike', -1.5)).toBe('5 km/h');
    expect(speedLabel('fly', 0.1)).toBeNull();
  });

  it('mode keys are ignored in the overview and with a panel open (MODE-09/11)', () => {
    expect(modeKeysAllowed(false, false)).toBe(true);
    expect(modeKeysAllowed(true, false)).toBe(false);
    expect(modeKeysAllowed(false, true)).toBe(false);
  });
});
