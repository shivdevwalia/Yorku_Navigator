import { describe, expect, it } from 'vitest';
import { LABEL_FADE_END, LABEL_FADE_START, MAX_LABELS, selectLabels } from './labelSelection';
import type { LabelCandidate } from './labelSelection';

const c = (i: number, x: number, area = 100): LabelCandidate => ({
  id: `w${i}`,
  text: `B${i}`,
  x,
  z: 0,
  y: 10,
  area,
});

describe('selectLabels', () => {
  it('shows only the nearest ones, at most MAX_LABELS, nearest first', () => {
    const cands = Array.from({ length: 40 }, (_, i) => c(i, i * 5));
    const out = selectLabels(cands, { mode: 'player', x: 0, z: 0 });
    expect(out.length).toBe(MAX_LABELS);
    expect(out[0]!.candidate.id).toBe('w0');
    expect(out.every((l) => l.candidate.x < LABEL_FADE_END)).toBe(true);
  });

  it('fades with distance and drops labels beyond the fade range', () => {
    const out = selectLabels(
      [c(1, 50), c(2, (LABEL_FADE_START + LABEL_FADE_END) / 2), c(3, LABEL_FADE_END + 1)],
      { mode: 'player', x: 0, z: 0 },
    );
    expect(out.map((l) => l.candidate.id)).toEqual(['w1', 'w2']);
    expect(out[0]!.opacity).toBe(1);
    expect(out[1]!.opacity).toBeGreaterThan(0.2);
    expect(out[1]!.opacity).toBeLessThan(0.8);
  });

  it('prefers the biggest buildings in overview mode', () => {
    const cands = [c(1, 0, 10), c(2, 1000, 5000), c(3, 2000, 300)];
    const out = selectLabels(cands, { mode: 'overview', x: 0, z: 0 }, 2);
    expect(out.map((l) => l.candidate.id)).toEqual(['w2', 'w3']);
  });
});
