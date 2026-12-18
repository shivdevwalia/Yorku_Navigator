import { useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../../game/gameStore';
import { useModeStore } from '../../modes/modeStore';
import { useSettingsStore } from '../settings/settingsStore';
import { createBuildingIndex, findBuildingAt } from './buildingIndex';
import type { IndexedBuilding } from './buildingIndex';
import { drawMapView } from './drawView';
import type { MapLabel } from './drawView';
import { bigMapLabelMinArea, ringCentroid } from './labels';
import {
  BIG_MIN_M_PER_PX,
  clampViewCenter,
  dotRadius,
  fitMaxMPerPx,
  panBy,
  screenToWorld,
  zoomAbout,
} from './mapMath';
import type { Bounds, MapView, Pt, Vec2 } from './mapMath';
import type { MinimapData, StaticMapSet } from './staticMap';
import { currentViewer } from './viewerState';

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
const NOTE_MS = 2500;
const KEY_PAN_PX = 120;
const FOCUSABLE = 'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** Panel hotkeys: pressing one closes the map and lets the panel open on top (MAP-03). */
function isPanelKey(e: KeyboardEvent): boolean {
  if (e.code === 'KeyC' || e.code === 'KeyP' || e.code === 'KeyH') return true;
  if (e.key === '?' || e.key === '/' || e.key === ',') return true;
  // Q is "descend" in fly mode, not the quest panel.
  return e.code === 'KeyQ' && useModeStore.getState().mode !== 'fly';
}

interface LabelEntry extends MapLabel {
  area: number;
}

/** Full-screen map: drag to pan, wheel / pinch to zoom, tap a building for its name, Esc or × to close. */
export function BigMap({ statics, data, route, destination, onClose, onSelectBuilding }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [selected, setSelected] = useState<IndexedBuilding | null>(null);
  const [note, setNote] = useState('');
  const [flying, setFlying] = useState(() => currentViewer().kind === 'drone');
  const index = useMemo(() => createBuildingIndex(data.buildings), [data]);
  const coarse = useMemo(
    () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches,
    [],
  );

  // Named buildings, biggest first: the label candidates (MAP-06).
  const labels = useMemo<LabelEntry[]>(() => {
    const out: LabelEntry[] = [];
    index.items.forEach((b, i) => {
      if (!b.named || b.outline.length < 3) return;
      const c = ringCentroid(b.outline);
      out.push({ text: b.name, x: c.x, z: c.z, area: index.areas[i]! });
    });
    return out.sort((a, b) => b.area - a.area);
  }, [index]);

  // The campus extent: panning keeps the centre inside it (MAP-07).
  const bounds = useMemo<Bounds>(() => {
    if (statics) return statics.bounds;
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < index.items.length; i++) {
      minX = Math.min(minX, index.boxes[i * 4]!);
      minZ = Math.min(minZ, index.boxes[i * 4 + 1]!);
      maxX = Math.max(maxX, index.boxes[i * 4 + 2]!);
      maxZ = Math.max(maxZ, index.boxes[i * 4 + 3]!);
    }
    return Number.isFinite(minX)
      ? { minX, minZ, maxX, maxZ }
      : { minX: -1000, minZ: -1000, maxX: 1000, maxZ: 1000 };
  }, [statics, index]);

  const view = useRef<MapView>(
    (() => {
      const v = currentViewer();
      return { cx: v.x, cz: v.z, rotation: 0, mPerPx: 1.2 };
    })(),
  );
  const dirty = useRef(true);
  const live = useRef({ route, destination, selected, labels, bounds });
  useEffect(() => {
    live.current = { route, destination, selected, labels, bounds };
    dirty.current = true;
  }, [route, destination, selected, labels, bounds]);

  const size = useRef({ w: 0, h: 0, dpr: 1 });

  /** Applies the zoom and pan limits to a candidate view. */
  const limit = (v: MapView): MapView => {
    const { w, h } = size.current;
    const maxM = fitMaxMPerPx(live.current.bounds, w, h);
    const m = Math.max(BIG_MIN_M_PER_PX, Math.min(maxM, v.mPerPx));
    return clampViewCenter(m === v.mPerPx ? v : { ...v, mPerPx: m }, live.current.bounds);
  };
  const setView = (v: MapView) => {
    view.current = limit(v);
    dirty.current = true;
  };
  const zoomAt = (factor: number, sx: number, sy: number, w: number, h: number) => {
    const maxM = fitMaxMPerPx(live.current.bounds, w, h);
    setView(zoomAbout(view.current, factor, sx, sy, w, h, BIG_MIN_M_PER_PX, maxM));
  };

  // Transient note (tapping unnamed ground / buildings).
  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(''), NOTE_MS);
    return () => window.clearTimeout(t);
  }, [note]);

  // Toasts wait while the map is open (MAP-08); the z-index keeps any that slip through underneath.
  useEffect(() => {
    useGameStore.getState().setToastBlocker('bigmap', true);
    return () => useGameStore.getState().setToastBlocker('bigmap', false);
  }, []);

  // Focus moves into the dialog and back out when it closes (MAP-10).
  useEffect(() => {
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    return () => prev?.focus?.();
  }, []);

  // Keys (capture phase, so the game never sees them while the map is open):
  // Esc / M close the map only (MAP-02); Tab stays inside (focus trap); panel hotkeys close the map
  // and open their panel on top (MAP-03); +/− and arrows zoom and pan; everything else is swallowed.
  const keyHandler = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyHandler.current = (e: KeyboardEvent) => {
      if (useSettingsStore.getState().open) return; // settings is on top and handles its own keys
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' || e.code === 'KeyM') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) onClose();
        return;
      }
      if (e.key === 'Tab') {
        const items = Array.from(rootRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
        if (items.length === 0) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        const active = document.activeElement;
        if (!rootRef.current?.contains(active)) {
          e.preventDefault();
          first.focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
        e.stopImmediatePropagation();
        return;
      }
      if (isPanelKey(e)) {
        onClose();
        return; // let the panel's own handler open it
      }
      const { w, h } = size.current;
      const pans: Record<string, [number, number]> = {
        ArrowLeft: [KEY_PAN_PX, 0],
        ArrowRight: [-KEY_PAN_PX, 0],
        ArrowUp: [0, KEY_PAN_PX],
        ArrowDown: [0, -KEY_PAN_PX],
      };
      if (e.key === '+' || e.key === '=') zoomAt(0.75, w / 2, h / 2, w, h);
      else if (e.key === '-' || e.key === '_') zoomAt(1 / 0.75, w / 2, h / 2, w, h);
      else if (pans[e.key]) setView(panBy(view.current, ...pans[e.key]!));
      // Space / Enter keep activating the focused button.
      if (e.key === ' ' || e.key === 'Enter') {
        e.stopImmediatePropagation();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandler.current(e);
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // Render loop (up to display rate while dragging; idle frames are skipped).
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let raf = 0;
    let last = { x: NaN, z: NaN, h: NaN, v: -2, px: NaN, pz: NaN };
    let lastCollected: readonly string[] | null = null;
    let wasFlying: boolean | null = null;

    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size.current = { w: canvas.clientWidth, h: canvas.clientHeight, dpr };
      canvas.width = Math.max(1, Math.round(size.current.w * dpr));
      canvas.height = Math.max(1, Math.round(size.current.h * dpr));
      view.current = limit(view.current);
      dirty.current = true;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);
    const offChange = statics?.onChange(() => (dirty.current = true));

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const me = currentViewer();
      const isFlying = me.kind === 'drone';
      if (isFlying !== wasFlying) {
        wasFlying = isFlying;
        setFlying(isFlying);
      }
      const game = useGameStore.getState();
      const collected = game.enabled ? game.save.collected : null;
      const v = statics?.version ?? -1;
      if (collected !== lastCollected) {
        lastCollected = collected;
        dirty.current = true;
      }
      const px = me.parked?.x ?? NaN;
      const pz = me.parked?.z ?? NaN;
      if (
        me.x !== last.x ||
        me.z !== last.z ||
        me.heading !== last.h ||
        v !== last.v ||
        !Object.is(px, last.px) ||
        !Object.is(pz, last.pz)
      ) {
        last = { x: me.x, z: me.z, h: me.heading, v, px, pz };
        dirty.current = true;
      }
      const { w, h, dpr } = size.current;
      if (!dirty.current || w === 0) return;
      dirty.current = false;
      const { route: r, destination: d, selected: sel, labels: all } = live.current;
      const m = view.current.mPerPx;
      const minArea = bigMapLabelMinArea(m);
      const shown: MapLabel[] = [];
      for (const l of all) {
        if (l.area < minArea) break; // sorted by area
        shown.push(l);
      }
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
        player: { x: me.x, z: me.z, heading: me.heading, kind: me.kind },
        parked: me.parked,
        highlight: sel,
        dots: collected ? { tokens: game.collectibles, collected } : null,
        dotRadius: dotRadius(m),
        labels: shown,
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
      zoomAt(
        Math.exp(e.deltaY * 0.0015),
        e.clientX - rect.left,
        e.clientY - rect.top,
        rect.width,
        rect.height,
      );
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
    // `zoomAt` only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      setView(panBy(view.current, p.x - prev.x, p.y - prev.y));
    } else {
      const o = others[0]![1];
      const d0 = Math.hypot(prev.x - o.x, prev.y - o.y);
      const d1 = Math.hypot(p.x - o.x, p.y - o.y);
      const m0 = { x: (prev.x + o.x) / 2, y: (prev.y + o.y) / 2 };
      const m1 = { x: (p.x + o.x) / 2, y: (p.y + o.y) / 2 };
      setView(panBy(view.current, m1.x - m0.x, m1.y - m0.y));
      if (d0 > 0 && d1 > 0) zoomAt(d0 / d1, m1.x, m1.y, p.w, p.h);
    }
    pointers.current.set(e.pointerId, { x: p.x, y: p.y });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = local(e);
    const t = tap.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0 && t?.ok && performance.now() - t.t < TAP_MS) {
      const w = screenToWorld(view.current, p.x, p.y, p.w, p.h);
      const hit = findBuildingAt(index, w.x, w.z, TAP_TOLERANCE_M);
      if (hit?.named) {
        setSelected(hit);
        setNote('');
      } else {
        // Say why nothing is selected instead of clearing silently (MAP-06).
        setSelected(null);
        setNote(hit ? 'This building has no name on the map.' : 'Tap a building to see its name.');
      }
    }
    if (pointers.current.size === 0) tap.current = null;
  };

  const zoomButton = (factor: number) => {
    const { w, h } = size.current;
    zoomAt(factor, w / 2, h / 2, w, h);
  };

  const recenter = () => {
    const me = currentViewer();
    setView({ ...view.current, cx: me.x, cz: me.z });
  };

  const hint = coarse
    ? 'Drag to pan · pinch to zoom · tap a building'
    : 'Drag to pan · scroll to zoom · click a building · Esc to close';

  return (
    <div ref={rootRef} className="bigmap" role="dialog" aria-modal="true" aria-label="Campus map">
      <canvas
        ref={canvasRef}
        className="bigmap-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      <button
        ref={closeRef}
        type="button"
        className="bigmap-close"
        aria-label="Close map"
        onClick={onClose}
      >
        ×
      </button>
      <div className="bigmap-hint">
        {hint}
        {flying && (
          <span className="bigmap-flying"> · Flying: the red badge is your character</span>
        )}
      </div>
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
          aria-label={flying ? 'Centre on the drone' : 'Centre on me'}
          title={flying ? 'Centre on the drone' : 'Centre on me'}
          onClick={recenter}
        >
          ◎
        </button>
      </div>
      {selected ? (
        <div className="bigmap-card" role="status">
          <span className="bigmap-card-name" title={selected.name}>
            {selected.name}
          </span>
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
      ) : (
        note && (
          <div className="bigmap-card bigmap-note" role="status">
            {note}
          </div>
        )
      )}
      <div className="bigmap-credit">
        ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </a>{' '}
        · City of Toronto (Open Government Licence)
      </div>
    </div>
  );
}
