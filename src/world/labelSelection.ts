/** Which building labels to show: nearest named buildings in player view, biggest in overview. */

export interface LabelCandidate {
  id: string;
  text: string;
  x: number;
  z: number;
  /** Height (absolute) the label floats at. */
  y: number;
  area: number;
}

export interface LabelChoice {
  candidate: LabelCandidate;
  /** 0..1 */
  opacity: number;
}

export const MAX_LABELS = 15;
export const LABEL_FADE_START = 110;
export const LABEL_FADE_END = 220;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function selectLabels(
  candidates: readonly LabelCandidate[],
  view: { mode: 'player' | 'overview'; x: number; z: number },
  max = MAX_LABELS,
): LabelChoice[] {
  if (view.mode === 'overview') {
    return [...candidates]
      .sort((a, b) => b.area - a.area)
      .slice(0, max)
      .map((candidate) => ({ candidate, opacity: 0.95 }));
  }
  const out: { candidate: LabelCandidate; d: number }[] = [];
  for (const candidate of candidates) {
    const d = Math.hypot(candidate.x - view.x, candidate.z - view.z);
    if (d < LABEL_FADE_END) out.push({ candidate, d });
  }
  out.sort((a, b) => a.d - b.d);
  return out.slice(0, max).map(({ candidate, d }) => ({
    candidate,
    opacity: 1 - smoothstep(LABEL_FADE_START, LABEL_FADE_END, d),
  }));
}
