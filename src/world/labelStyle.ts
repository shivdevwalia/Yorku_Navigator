/** Label colours/sizes shared by the DOM labels (world.css mirrors these) and tests. */
export const LABEL_FONT_PX = 12;
export const LABEL_FONT_PX_LARGE = 15;

/** Normal: near-opaque white pill, dark red text. High contrast: opaque white, black. */
export const LABEL_COLORS = {
  normal: { fg: '#8a0f26', bg: '#ffffff', bgAlpha: 0.94 },
  high: { fg: '#000000', bg: '#ffffff', bgAlpha: 1 },
} as const;

function lin(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function parse(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function luminance(hex: string): number {
  const [r, g, b] = parse(hex);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** Blends a colour over a backdrop at `alpha` (what the pill really looks like over the scene). */
export function over(fg: string, bg: string, alpha: number): string {
  const f = parse(fg);
  const b = parse(bg);
  return (
    '#' +
    f
      .map((c, i) =>
        Math.round(c * alpha + b[i]! * (1 - alpha))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
