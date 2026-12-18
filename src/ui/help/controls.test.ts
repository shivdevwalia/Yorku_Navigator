import { describe, expect, it } from 'vitest';
import { KEYBOARD_CONTROLS, TOUCH_CONTROLS } from './controls';

const keys = KEYBOARD_CONTROLS.flatMap((g) => g.rows.map(([k]) => k));
const text = (groups: typeof TOUCH_CONTROLS) => groups.flatMap((g) => g.rows.flat()).join(' ');

describe('help sheet controls', () => {
  it('lists Settings (,) and Tab (UI-13)', () => {
    expect(keys).toContain(',');
    expect(keys).toContain('Tab');
  });
  it('touch wording has no desktop-only or wrong-position hints (MOB-11)', () => {
    const t = text(TOUCH_CONTROLS);
    expect(t).not.toMatch(/centre|click|Esc|right-click/i);
  });
});
