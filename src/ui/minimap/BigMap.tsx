import { useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../../game/gameStore';
import { usePlayerStore } from '../../player/playerStore';
import { createBuildingIndex, findBuildingAt } from './buildingIndex';
import type { IndexedBuilding } from './buildingIndex';
import { drawMapView } from './drawView';
import { panBy, screenToWorld, zoomAbout } from './mapMath';
import type { MapView, Pt, Vec2 } from './mapMath';
import type { MinimapData, StaticMapSet } from './staticMap';

interface Props {
  statics: StaticMapSet | null;
  data: MinimapData;
  route?: readonly Pt[];
  destination?: Vec2;
  onClose: () => void;
  onSelectBuilding?: (id: string) => void;
}

const TAP_SLOP_PX = 6;
const TAP_MS = 500;
/** Extra reach (metres) for tapping close to an outline. */
const TAP_TOLERANCE_M = 3;

/** Full-screen map: drag to pan, wheel / pinch to zoom, tap a building for its name, Esc or × to close. */
export function BigMap({ statics, data, route, destination, onClose, onSelectBuilding }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [selected, setSelected] = useState<IndexedBuilding | null>(null);
  const index = useMemo(() => createBuildingIndex(data.buildings), [data]);

  const view = useRef<MapView>(
    (() => {
      const p = usePlayerStore.getState().position;
      return { cx: p.x, cz: p.z, rotation: 0, mPerPx: 1.2 };
    })(),
  );
  const dirty = useRef(true);
  const live = useRef({ route, destination, selected });
  useEffect(() => {
    live.current = { route, destination, selected };
    dirty.current = true;
  }, [route, destination, selected]);

  const size = useRef({ w: 0, h: 0, dpr: 1 });

  // Esc closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  // Render loop (up to display rate while dragging; idle frames are skipped).
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let raf = 0;
    let last = { x: NaN, z: NaN, h: NaN, v: -2 };
    let lastCollected: readonly string[] | null = null;

    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size.current = { w: canvas.clientWidth, h: canvas.clientHeight, dpr };
      canvas.width = Math.max(1, Math.round(size.current.w * dpr));
      canvas.height = Math.max(1, Math.round(size.current.h * dpr));
      dirty.current = true;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);
    const offChange = statics?.onChange(() => (dirty.current = true));

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const { position, heading } = usePlayerStore.getState();
      const game = useGameStore.getState();
      const collected = game.enabled ? game.save.collected : null;
      const v = statics?.version ?? -1;
      if (collected !== lastCollected) {
        lastCollected = collected;
        dirty.current = true;
      }
      if (position.x !== last.x || position.z !== last.z || heading !== last.h || v !== last.v) {
        last = { x: position.x, z: position.z, h: heading, v };
        dirty.current = true;
      }
      const { w, h, dpr } = size.current;
      if (!dirty.current || w === 0) return;
      dirty.current = false;
      const { route: r, destination: d, selected: sel } = live.current;
      drawMapView({
        ctx,
        width: w,
        height: h,
        dpr,
        shape: 'rect',
        view: view.current,
        statics,
        route: r,
        destination: d,
        player: { x: position.x, z: position.z, heading },
        highlight: sel,
        dots: collected ? { tokens: game.collectibles, collected } : null,
      });
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      offChange?.();
    };
  }, [statics]);

  // Wheel zoom (needs a non-passive native listener to prevent page scroll).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      view.current = zoomAbout(
        view.current,
        Math.exp(e.deltaY * 0.0015),
        e.clientX - rect.left,
        e.clientY - rect.top,
        rect.width,
        rect.height,
      );
      dirty.current = true;
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  // Pointer gestures: drag = pan, two fingers = pinch zoom + pan, short still press = tap.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const tap = useRef<{ x: number; y: number; t: number; ok: boolean } | null>(null);

  const local = (e: React.PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = local(e);
    pointers.current.set(e.pointerId, { x: p.x, y: p.y });
    if (pointers.current.size === 1)
      tap.current = { x: p.x, y: p.y, t: performance.now(), ok: true };
    else if (tap.current) tap.current.ok = false;
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    const others = [...pointers.current.entries()].filter(([id]) => id !== e.pointerId);
    if (tap.current?.ok && Math.hypot(p.x - tap.current.x, p.y - tap.current.y) > TAP_SLOP_PX) {
      tap.current.ok = false;
    }
    if (others.length === 0) {
      view.current = panBy(view.current, p.x - prev.x, p.y - prev.y);
    } else {
      const o = others[0]![1];
      const d0 = Math.hypot(prev.x - o.x, prev.y - o.y);
      const d1 = Math.hypot(p.x - o.x, p.y - o.y);
      const m0 = { x: (prev.x + o.x) / 2, y: (prev.y + o.y) / 2 };
      const m1 = { x: (p.x + o.x) / 2, y: (p.y + o.y) / 2 };
      view.current = panBy(view.current, m1.x - m0.x, m1.y - m0.y);
      if (d0 > 0 && d1 > 0) view.current = zoomAbout(view.current, d0 / d1, m1.x, m1.y, p.w, p.h);
    }
    pointers.current.set(e.pointerId, { x: p.x, y: p.y });
    dirty.current = true;
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = local(e);
    const t = tap.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0 && t?.ok && performance.now() - t.t < TAP_MS) {
      const w = screenToWorld(view.current, p.x, p.y, p.w, p.h);
      const hit = findBuildingAt(index, w.x, w.z, TAP_TOLERANCE_M);
      setSelected(hit && hit.named ? hit : null);
    }
    if (pointers.current.size === 0) tap.current = null;
  };

  const zoomButton = (factor: number) => {
    const { w, h } = size.current;
    view.current = zoomAbout(view.current, factor, w / 2, h / 2, w, h);
    dirty.current = true;
  };

  const recenter = () => {
    const p = usePlayerStore.getState().position;
    view.current = { ...view.current, cx: p.x, cz: p.z };
    dirty.current = true;
  };

  return (
    <div className="bigmap" role="dialog" aria-modal="true" aria-label="Campus map">
      <canvas
        ref={canvasRef}
        className="bigmap-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      <button type="button" className="bigmap-close" aria-label="Close map" onClick={onClose}>
        ×
      </button>
      <div className="bigmap-tools">
        <button
          type="button"
          className="mm-btn"
          aria-label="Zoom in"
          onClick={() => zoomButton(0.6)}
        >
          +
        </button>
        <button
          type="button"
          className="mm-btn"
          aria-label="Zoom out"
          onClick={() => zoomButton(1 / 0.6)}
        >
          −
        </button>
        <button
          type="button"
          className="mm-btn"
          aria-label="Centre on me"
          title="Centre on me"
          onClick={recenter}
        >
          ◎
        </button>
      </div>
      {selected && (
        <div className="bigmap-card" role="status">
          <span className="bigmap-card-name">{selected.name}</span>
          {onSelectBuilding && (
            <button
              type="button"
              className="bigmap-card-go"
              onClick={() => {
                onSelectBuilding(selected.id);
                onClose();
              }}
            >
              Directions
            </button>
          )}
        </div>
      )}
      <div className="bigmap-hint">
        Drag to pan · scroll or pinch to zoom · tap a building · Esc to close
      </div>
    </div>
  );
}
