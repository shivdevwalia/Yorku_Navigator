import { describe, expect, it } from 'vitest';
import { otherModeTime, skipLabel } from './cardText';

const route = { length: 600, duration: 450, steps: [] };

describe('otherModeTime', () => {
  it('shows the bike time while walking or flying, and the walk time while biking', () => {
    expect(otherModeTime(route, 'walk')).toMatch(/^\d+ min by bike$/);
    expect(otherModeTime(route, 'fly')).toMatch(/by bike$/);
    expect(otherModeTime(route, 'bike')).toBe('8 min on foot');
  });
});

describe('skipLabel', () => {
  it('hides the Esc hint on touch', () => {
    expect(skipLabel(true)).toBe('Skip flyover');
    expect(skipLabel(false)).toContain('(Esc)');
  });
});
