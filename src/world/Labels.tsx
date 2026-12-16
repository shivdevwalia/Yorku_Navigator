import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { labelRank, tryPlace } from './labelPlacement';
import type { LabelRect } from './labelPlacement';
import { pool } from './labelPool';
import type { WorldBuilding } from './worldData';
import { useViewStore } from './viewStore';
import { useSettingsStore } from '../ui/settings/settingsStore';
import { LABEL_FONT_PX, LABEL_FONT_PX_LARGE } from './labelStyle';

const FADE_START = 110;
const FADE_END = 230;
const LABEL_HEIGHT = 22;
const LABEL_PAD_X = 16;

let measuredLarge = false;
let measureCtx: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
function labelWidth(text: string, large: boolean): number {
  if (large !== measuredLarge) {
    widths.clear();
    measuredLarge = large;
    if (measureCtx)
      measureCtx.font = `700 ${large ? LABEL_FONT_PX_LARGE : LABEL_FONT_PX}px system-ui, sans-serif`;
  }
  let w = widths.get(text);
  if (w === undefined) {
    if (measureCtx === undefined) {
      try {
        measureCtx = document.createElement('canvas').getContext('2d');
        if (measureCtx)
          measureCtx.font = `700 ${measuredLarge ? LABEL_FONT_PX_LARGE : LABEL_FONT_PX}px system-ui, sans-serif`;
      } catch {
        measureCtx = null;
      }
    }
    w =
      (measureCtx ? measureCtx.measureText(text).width : text.length * (large ? 9 : 7)) +
      LABEL_PAD_X;
    widths.set(text, w);
  }
  return w;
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

  useFrame(() => {
    const large = useSettingsStore.getState().textSize === 'large';
    const lh = large ? LABEL_HEIGHT + 5 : LABEL_HEIGHT;
    const overview = useViewStore.getState().mode === 'overview';
    const cp = camera.position;
    const rects = placed.current;
    rects.length = 0;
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
      const sx = ((v.x + 1) / 2) * size.width;
      const sy = ((1 - v.y) / 2) * size.height;
      const w = labelWidth(b.name, large);
      // The label is anchored at its bottom centre (translate(-50%, -100%)).
      if (!tryPlace(rects, { x0: sx - w / 2, x1: sx + w / 2, y0: sy - lh, y1: sy })) continue;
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
