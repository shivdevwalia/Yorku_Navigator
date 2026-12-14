import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { MAX_LABELS, pool } from './labelPool';
import type { WorldBuilding } from './worldData';
import { useViewStore } from './viewStore';

const FADE_START = 110;
const FADE_END = 230;

/** Picks the nearest named buildings and positions their labels over the canvas each frame. */
export function LabelDriver({ buildings }: { buildings: readonly WorldBuilding[] }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const named = useMemo(() => buildings.filter((b) => b.named), [buildings]);
  const bigNamed = useMemo(
    () => [...named].sort((a, b) => b.area - a.area).slice(0, MAX_LABELS),
    [named],
  );
  const chosen = useRef<WorldBuilding[]>([]);
  const lastPick = useRef(-1);
  const v = useMemo(() => new THREE.Vector3(), []);

  useFrame((state) => {
    const overview = useViewStore.getState().mode === 'overview';
    const t = state.clock.elapsedTime;
    const cp = camera.position;
    if (t - lastPick.current > 0.25) {
      lastPick.current = t;
      if (overview) {
        chosen.current = bigNamed;
      } else {
        chosen.current = named
          .map((b) => ({ b, d: Math.hypot(b.centroid.x - cp.x, b.centroid.z - cp.z) }))
          .filter((e) => e.d < FADE_END)
          .sort((a, c) => a.d - c.d)
          .slice(0, MAX_LABELS)
          .map((e) => e.b);
      }
    }
    for (let i = 0; i < pool.length; i++) {
      const el = pool[i]!;
      const b = chosen.current[i];
      if (!b) {
        if (el.style.display !== 'none') el.style.display = 'none';
        continue;
      }
      v.set(b.centroid.x, b.top + 2.5, b.centroid.z).project(camera);
      const visible = v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
      if (!visible) {
        if (el.style.display !== 'none') el.style.display = 'none';
        continue;
      }
      const dist = Math.hypot(b.centroid.x - cp.x, b.top - cp.y, b.centroid.z - cp.z);
      const opacity = overview
        ? 0.95
        : 1 - Math.min(1, Math.max(0, (dist - FADE_START) / (FADE_END - FADE_START)));
      if (opacity < 0.03) {
        if (el.style.display !== 'none') el.style.display = 'none';
        continue;
      }
      if (el.textContent !== b.name) el.textContent = b.name;
      el.style.display = 'block';
      el.style.opacity = opacity.toFixed(2);
      el.style.transform = `translate(-50%, -100%) translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px)`;
    }
  });
  return null;
}
