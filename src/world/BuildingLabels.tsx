import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { MAX_LABELS, selectLabels } from './labelSelection';
import type { LabelCandidate } from './labelSelection';
import { useViewStore } from './viewStore';
import type { WorldBuilding } from './worldData';

/** Buildings with a real name, as label candidates (anchored just above the roof). */
export function labelCandidates(buildings: readonly WorldBuilding[]): LabelCandidate[] {
  return buildings
    .filter((b) => b.named && b.area > 250)
    .map((b) => ({
      id: b.id,
      text: b.name,
      x: b.centroid.x,
      z: b.centroid.z,
      y: b.top + 4,
      area: b.area,
    }));
}

/**
 * Distance-fading name labels for the nearest named buildings (max 15 at a time). A fixed pool of DOM
 * elements is repositioned every frame by projecting the anchors; no React re-renders involved.
 */
export function BuildingLabels({ buildings }: { buildings: readonly WorldBuilding[] }) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const candidates = useMemo(() => labelCandidates(buildings), [buildings]);
  const els = useRef<HTMLDivElement[]>([]);
  const timer = useRef(0);
  const chosen = useRef<ReturnType<typeof selectLabels>>([]);
  const v = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    const host = gl.domElement.parentElement ?? document.body;
    const container = document.createElement('div');
    container.className = 'building-labels';
    const list: HTMLDivElement[] = [];
    for (let i = 0; i < MAX_LABELS; i++) {
      const el = document.createElement('div');
      el.className = 'building-label';
      container.appendChild(el);
      list.push(el);
    }
    host.appendChild(container);
    els.current = list;
    return () => {
      container.remove();
      els.current = [];
    };
  }, [gl]);

  useFrame((_, delta) => {
    const mode = useViewStore.getState().mode;
    timer.current -= delta;
    if (timer.current <= 0) {
      timer.current = 0.25;
      const cam = camera.position;
      const pool =
        mode === 'overview'
          ? candidates.filter((c) => {
              v.set(c.x, c.y, c.z).project(camera);
              return Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95 && v.z < 1;
            })
          : candidates;
      chosen.current = selectLabels(pool, { mode, x: cam.x, z: cam.z });
    }
    const w = gl.domElement.clientWidth;
    const h = gl.domElement.clientHeight;
    els.current.forEach((el, i) => {
      const pick = chosen.current[i];
      if (!pick || pick.opacity < 0.03) {
        el.style.display = 'none';
        return;
      }
      const c = pick.candidate;
      v.set(c.x, c.y, c.z).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) {
        el.style.display = 'none';
        return;
      }
      if (el.textContent !== c.text) el.textContent = c.text;
      el.style.display = 'block';
      el.style.opacity = pick.opacity.toFixed(2);
      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;
      el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    });
  });
  return null;
}
