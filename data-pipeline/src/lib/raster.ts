// Minimal software rasteriser (polygons, lines, discs, tiny text) -> PNG. Used only for the debug preview.
import { PNG } from 'pngjs';

export type RGB = [number, number, number];

// 3x5 pixel font
const FONT: Record<string, string> = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', '0': '111101101101111', '1': '010110010010111', '2': '110001010100111', '3': '110001010001110',
  '4': '101101111001001', '5': '111100110001110', '6': '011100111101111', '7': '111001010010010', '8': '111101111101111',
  '9': '111101111001110', '-': '000000111000000', '.': '000000000000010', ' ': '000000000000000',
};

export class Canvas {
  png: PNG;
  constructor(
    public w: number,
    public h: number,
    bg: RGB,
  ) {
    this.png = new PNG({ width: w, height: h });
    for (let i = 0; i < w * h; i++) {
      this.png.data[i * 4] = bg[0];
      this.png.data[i * 4 + 1] = bg[1];
      this.png.data[i * 4 + 2] = bg[2];
      this.png.data[i * 4 + 3] = 255;
    }
  }
  px(x: number, y: number, c: RGB, a = 1): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    const d = this.png.data;
    d[i] = d[i] * (1 - a) + c[0] * a;
    d[i + 1] = d[i + 1] * (1 - a) + c[1] * a;
    d[i + 2] = d[i + 2] * (1 - a) + c[2] * a;
  }
  /** even-odd fill of one or more rings (holes included as extra rings) */
  fill(rings: [number, number][][], c: RGB, a = 1): void {
    let y0 = Infinity,
      y1 = -Infinity;
    for (const r of rings) for (const p of r) (y0 = Math.min(y0, p[1])), (y1 = Math.max(y1, p[1]));
    y0 = Math.max(0, Math.floor(y0));
    y1 = Math.min(this.h - 1, Math.ceil(y1));
    for (let y = y0; y <= y1; y++) {
      const yy = y + 0.5;
      const xs: number[] = [];
      for (const r of rings)
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [xi, yi] = r[i],
            [xj, yj] = r[j];
          if (yi > yy !== yj > yy) xs.push(xi + ((yy - yi) / (yj - yi)) * (xj - xi));
        }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.round(xs[k])); x < Math.min(this.w, Math.round(xs[k + 1])); x++) this.px(x, y, c, a);
    }
  }
  line(x0: number, y0: number, x1: number, y1: number, c: RGB, width = 1, a = 1): void {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
    const r = (width - 1) / 2;
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n,
        y = y0 + ((y1 - y0) * i) / n;
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) this.px(x + dx, y + dy, c, a);
    }
  }
  ring(r: [number, number][], c: RGB, width = 1): void {
    for (let i = 0; i < r.length; i++) {
      const p = r[i],
        q = r[(i + 1) % r.length];
      this.line(p[0], p[1], q[0], q[1], c, width);
    }
  }
  disc(x: number, y: number, rad: number, c: RGB): void {
    for (let dx = -rad; dx <= rad; dx++) for (let dy = -rad; dy <= rad; dy++) if (dx * dx + dy * dy <= rad * rad) this.px(x + dx, y + dy, c);
  }
  text(s: string, x: number, y: number, c: RGB, scale = 2): void {
    let cx = x;
    for (const ch of s.toUpperCase()) {
      const g = FONT[ch] ?? FONT[' '];
      for (let i = 0; i < 15; i++) if (g[i] === '1') for (let dx = 0; dx < scale; dx++) for (let dy = 0; dy < scale; dy++) this.px(cx + (i % 3) * scale + dx, y + Math.floor(i / 3) * scale + dy, c);
      cx += 4 * scale;
    }
  }
  encode(): Buffer {
    return PNG.sync.write(this.png);
  }
}
