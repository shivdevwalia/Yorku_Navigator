import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  characterRect,
  hudExclusions,
  labelRank,
  labelRect,
  onScreen,
  seedPlacement,
  tryPlace,
} from './labelPlacement';
import type { LabelRect } from './labelPlacement';
import { pool } from './labelPool';
import type { WorldBuilding } from './worldData';
import { useViewStore } from './viewStore';
import { usePlayerStore } from '../player/playerStore';

const FADE_START = 110;
const FADE_END = 230;
const HUD_REFRESH_MS = 500;
/** Head-top height of the character above its feet (m), for the "not over the player" rect. */
const CHARACTER_HEIGHT = 1.9;

/**
 * HUD elements labels must not cover (UI-L1). Existing classes of the HUD, plus an opt-in
 * `data-hud-exclude` attribute for new elements. Queried every ~500 ms, not every frame.
 */
export const HUD_SELECTOR = [
  '[data-hud-exclude]',
  '.overlay',
  '.nav-search',
  '.nav-results',
  '.nav-card',
  '.nav-hud',
  '.nav-skip',
  '.nav-arrived',
  '.picker',
  '.help',
  '.cls-fab',
  '.cls-panel',
  '.game-fabs',
  '.game-chip',
  '.game-panel',
  '.game-toasts > *',
  '.hlp-fab',
  '.minimap',
  '.set-gear',
  '.mode-btns',
  '.drone-vert',
  '.mode-notice',
  '.touch-controls > *',
  '.sound-ctl',
  '.debug-overlay',
  '.attribution',
].join(',');

function readHudRects(): LabelRect[] {
  const out: LabelRect[] = [];
  document.querySelectorAll(HUD_SELECTOR).forEach((el) => {
    const r = el.getBoundingClientRect();
    out.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
  });
  return out;
}

/**
 * Real DOM pill sizes (CSS padding, border, max-width truncation included), measured once per name
 * with a hidden pill and cached; the cache resets when text size or contrast changes.
 */
let measureEl: HTMLDivElement | null = null;
let measureKey = '';
const sizes = new Map<string, { w: number; h: number }>();
function pillSize(text: string, parent: HTMLElement | null): { w: number; h: number } {
  const root = document.documentElement;
  const key = `${root.dataset.textSize ?? ''}|${root.dataset.contrast ?? ''}`;
  if (key !== measureKey) {
    sizes.clear();
    measureKey = key;
  }
  let s = sizes.get(text);
  if (s) return s;
  if (parent && (!measureEl || measureEl.parentElement !== parent)) {
    measureEl = document.createElement('div');
    measureEl.className = 'bld-label';
    measureEl.style.visibility = 'hidden';
    measureEl.style.transform = 'translate(-10000px, 0)';
    parent.appendChild(measureEl);
  }
  if (measureEl) {
    measureEl.textContent = text;
    s = { w: measureEl.offsetWidth, h: measureEl.offsetHeight };
  }
  if (!s || s.w === 0) s = { w: text.length * 7 + 18, h: 22 }; // not laid out (tests, hidden)
  sizes.set(text, s);
  return s;
}

/**
 * Positions the building labels over the canvas each frame. Candidates are visited in priority order
 * (coded buildings, then larger footprints); a label is dropped when it would overlap a higher
 * priority one on screen, so dense areas stay readable.
 */
export function LabelDriver({ buildings }: { buildings: readonly WorldBuilding[] }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const ranked = useMemo(
    () => buildings.filter((b) => b.named).sort((a, b) => labelRank(b) - labelRank(a)),
    [buildings],
  );
  const v = useMemo(() => new THREE.Vector3(), []);
  const placed = useRef<LabelRect[]>([]);

  const hud = useRef<{ at: number; w: number; h: number; rects: LabelRect[] }>({
    at: -Infinity,
    w: 0,
    h: 0,
    rects: [],
  });

  useFrame(() => {
    const vp = { width: size.width, height: size.height };
    const now = performance.now();
    const h = hud.current;
    if (now - h.at > HUD_REFRESH_MS || h.w !== vp.width || h.h !== vp.height) {
      h.rects = hudExclusions(readHudRects(), vp);
      h.at = now;
      h.w = vp.width;
      h.h = vp.height;
    }
    const overview = useViewStore.getState().mode === 'overview';
    let character: LabelRect | null = null;
    if (!overview) {
      const p = usePlayerStore.getState().position;
      v.set(p.x, p.y, p.z).project(camera);
      if (v.z > -1 && v.z < 1) {
        const feet = { x: ((v.x + 1) / 2) * vp.width, y: ((1 - v.y) / 2) * vp.height };
        v.set(p.x, p.y + CHARACTER_HEIGHT, p.z).project(camera);
        const head = { x: ((v.x + 1) / 2) * vp.width, y: ((1 - v.y) / 2) * vp.height };
        character = characterRect(feet, head);
      }
    }
    const rects = seedPlacement(h.rects, vp, character);
    placed.current = rects;
    const parent = pool[0]?.parentElement ?? null;
    const cp = camera.position;
    let used = 0;
    for (const b of ranked) {
      if (used >= pool.length) break;
      v.set(b.centroid.x, b.top + 2.5, b.centroid.z).project(camera);
      if (!(v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05)) continue;
      let opacity = 0.95;
      if (!overview) {
        const dist = Math.hypot(b.centroid.x - cp.x, b.top - cp.y, b.centroid.z - cp.z);
        opacity = 1 - Math.min(1, Math.max(0, (dist - FADE_START) / (FADE_END - FADE_START)));
        if (opacity < 0.03) continue;
      }
      const sx = ((v.x + 1) / 2) * vp.width;
      const sy = ((1 - v.y) / 2) * vp.height;
      const pill = pillSize(b.name, parent);
      // The label is anchored at its bottom centre (translate(-50%, -100%)).
      const r = labelRect(sx, sy, pill.w, pill.h);
      if (!onScreen(r, vp) || !tryPlace(rects, r)) continue;
      const el = pool[used++]!;
      if (el.textContent !== b.name) el.textContent = b.name;
      el.style.display = 'block';
      el.style.opacity = opacity.toFixed(2);
      el.style.transform = `translate(-50%, -100%) translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    }
    for (let i = used; i < pool.length; i++) {
      const el = pool[i]!;
      if (el.style.display !== 'none') el.style.display = 'none';
    }
  });
  return null;
}
