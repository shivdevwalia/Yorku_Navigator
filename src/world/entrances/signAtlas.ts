/**
 * Wall plaques ("VH / Vari Hall"): one canvas texture atlas holds the text of every sign, and all
 * plaques are quads of a single merged geometry that sample their cell (one draw call, no DOM).
 */
import * as THREE from 'three';
import { SIGN_HEIGHT, SIGN_WIDTH } from './placement';
import type { SignInstance } from './placement';

/** Atlas cell size in pixels at full resolution (aspect matches the plaque). */
export const CELL_W = 256;
export const CELL_H = Math.round((CELL_W * SIGN_HEIGHT) / SIGN_WIDTH);
export const ATLAS_COLS = 8;

export interface AtlasLayout {
  cols: number;
  rows: number;
}

export function atlasLayout(count: number, cols = ATLAS_COLS): AtlasLayout {
  return { cols, rows: Math.max(1, Math.ceil(count / cols)) };
}

/** Splits a name into at most two lines of about `maxChars` characters, breaking at spaces. */
export function wrapName(name: string, maxChars: number): string[] {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(' ');
  let first = '';
  let i = 0;
  while (i < words.length && (first + ' ' + words[i]).trim().length <= maxChars) {
    first = (first + ' ' + words[i]).trim();
    i++;
  }
  if (first === '') {
    first = words[0]!.slice(0, maxChars);
    i = 1;
  }
  let rest = words.slice(i).join(' ');
  if (rest.length > maxChars) rest = rest.slice(0, maxChars - 1).trimEnd() + '…';
  return rest ? [first, rest] : [first];
}

/** Draws every sign into a canvas atlas (`scale` 1 = 256 px cells, 0.5 for Low). */
export function drawSignAtlas(signs: readonly SignInstance[], scale: number): THREE.CanvasTexture {
  const { cols, rows } = atlasLayout(signs.length);
  const cw = Math.round(CELL_W * scale);
  const ch = Math.round(CELL_H * scale);
  const canvas = document.createElement('canvas');
  canvas.width = cols * cw;
  canvas.height = rows * ch;
  const g = canvas.getContext('2d');
  if (g) {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    signs.forEach((s, i) => {
      drawPlaque(g, s, (i % cols) * cw, Math.floor(i / cols) * ch, cw, ch);
    });
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function drawPlaque(
  g: CanvasRenderingContext2D,
  s: SignInstance,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const pad = h * 0.04;
  g.fillStyle = '#1b2547';
  g.fillRect(x, y, w, h);
  g.fillStyle = '#e8344e';
  g.fillRect(x, y, w * 0.045, h); // red accent strip on the left
  g.strokeStyle = 'rgba(255,255,255,0.55)';
  g.lineWidth = Math.max(1, h * 0.025);
  g.strokeRect(x + pad + w * 0.04, y + pad, w - 2 * pad - w * 0.04, h - 2 * pad);
  const cx = x + w * 0.52;
  g.fillStyle = '#ffffff';
  const font = (px: number, weight: string) =>
    `${weight} ${Math.round(px)}px system-ui, "Segoe UI", Arial, sans-serif`;
  if (s.code) {
    const lines = wrapName(s.name, 18);
    const two = lines.length > 1;
    g.font = font(h * (two ? 0.36 : 0.4), '800');
    g.fillText(s.code, cx, y + h * (two ? 0.24 : 0.3), w * 0.82);
    g.font = font(h * (two ? 0.2 : 0.25), '700');
    lines.forEach((l, k) => g.fillText(l, cx, y + h * (two ? 0.56 + k * 0.22 : 0.72), w * 0.82));
  } else {
    const lines = wrapName(s.name, 15);
    const two = lines.length > 1;
    g.font = font(h * (two ? 0.3 : 0.36), '700');
    lines.forEach((l, k) => g.fillText(l, cx, y + h * (two ? 0.32 + k * 0.36 : 0.5), w * 0.82));
  }
}

/** One quad per sign, UVs into its atlas cell; the text reads left to right seen from outside. */
export function buildSignGeometry(signs: readonly SignInstance[]): THREE.BufferGeometry {
  const { cols, rows } = atlasLayout(signs.length);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  signs.forEach((s, i) => {
    const nx = Math.sin(s.yaw);
    const nz = Math.cos(s.yaw);
    const rx = Math.cos(s.yaw);
    const rz = -Math.sin(s.yaw);
    const hw = SIGN_WIDTH / 2;
    const hh = SIGN_HEIGHT / 2;
    const u0 = (i % cols) / cols;
    const u1 = u0 + 1 / cols;
    const row = Math.floor(i / cols);
    const v1 = 1 - row / rows;
    const v0 = v1 - 1 / rows;
    const first = pos.length / 3;
    for (const [dx, dy, u, v] of [
      [-hw, -hh, u0, v0],
      [hw, -hh, u1, v0],
      [hw, hh, u1, v1],
      [-hw, hh, u0, v1],
    ] as const) {
      pos.push(s.x + rx * dx, s.y + dy, s.z + rz * dx);
      nor.push(nx, 0, nz);
      uv.push(u, v);
    }
    idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}
