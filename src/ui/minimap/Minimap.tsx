import { useCallback, useEffect, useRef, useState } from 'react';
import { useGameStore } from '../../game/gameStore';
import { BigMap } from './BigMap';
import { drawMapView } from './drawView';
import {
  DEFAULT_ZOOM_INDEX,
  ZOOM_LEVELS,
  cameraRotation,
  clampZoomIndex,
  needsRedraw,
  northScreenAngle,
} from './mapMath';
import type { DrawState, Pt, RotationMode, Vec2 } from './mapMath';
import { useMinimapRoute } from './useMinimapRoute';
import { useStaticMap } from './useStaticMap';
import { currentViewer } from './viewerState';
import './minimap.css';

export interface MinimapProps {
  /** Route polyline in the shared frame ([x, z] points). Defaults to the navigation store's route. */
  route?: readonly Pt[];
  /** Destination in the shared frame. Defaults to the navigation store's destination. */
  destination?: Vec2;
  /** Called with a building's OSM id when it is picked on the big map ("Directions"). Defaults to routing there. */
  onSelectBuilding?: (id: string) => void;
}

/** Longest gap between minimap frames: 30 fps. */
const FRAME_MS = 1000 / 30;
/** Half the visible size of the rim buttons (px): the destination edge arrow keeps clear of them. */
const RIM_BUTTON_HALF_PX = 14;

/** Game-style round minimap (bottom right). Click it to open the full-screen map. */
export function Minimap(props: MinimapProps) {
  const fromStore = useMinimapRoute();
  const route = props.route ?? fromStore.route;
  const destination = props.destination ?? fromStore.destination;
  const { statics, data } = useStaticMap();

  const [zoomIdx, setZoomIdx] = useState(DEFAULT_ZOOM_INDEX);
  const [mode, setMode] = useState<RotationMode>('rotate');
  const [bigOpen, setBigOpen] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const compassRef = useRef<HTMLDivElement>(null);
  // Latest props for the animation loop, which must not restart on every change.
  const live = useRef({ route, destination, zoomIdx, mode });
  useEffect(() => {
    live.current = { route, destination, zoomIdx, mode };
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let raf = 0;
    let lastFrame = 0;
    let prev: DrawState | null = null;
    let cssW = 0;
    let cssH = 0;
    let dpr = 1;

    const fit = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cssW = canvas.clientWidth;
      cssH = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(cssW * dpr));
      canvas.height = Math.max(1, Math.round(cssH * dpr));
      prev = null;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);
    const offChange = statics?.onChange(() => (prev = null));

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - lastFrame < FRAME_MS - 1 || cssW === 0) return;
      const { route: r, destination: d, zoomIdx: z, mode: m } = live.current;
      // Centre on the drone while flying (MAP-01); "up" is where the 3D camera looks (MAP-09).
      const v = currentViewer();
      const rotation = cameraRotation(m, v.cameraYaw);
      const game = useGameStore.getState();
      const collected = game.enabled ? game.save.collected : null;
      const parkedKey = v.parked ? `${Math.round(v.parked.x)},${Math.round(v.parked.z)}` : null;
      const next: DrawState = {
        x: v.x,
        z: v.z,
        heading: v.heading,
        rotation,
        extraKey: parkedKey,
        mPerPx: ZOOM_LEVELS[z]!,
        mode: m,
        width: cssW,
        height: cssH,
        dpr,
        route: r,
        destX: d?.x ?? null,
        destZ: d?.z ?? null,
        version: statics?.version ?? -1,
        dotsKey: collected,
      };
      if (!needsRedraw(prev, next)) return;
      lastFrame = now;
      prev = next;
      drawMapView({
        ctx,
        width: cssW,
        height: cssH,
        dpr,
        shape: 'circle',
        view: { cx: v.x, cz: v.z, rotation, mPerPx: next.mPerPx },
        statics,
        route: r,
        destination: d,
        player: { x: v.x, z: v.z, heading: v.heading, kind: v.kind },
        parked: v.parked,
        rimButtonPx: RIM_BUTTON_HALF_PX,
        dots: collected ? { tokens: game.collectibles, collected } : null,
      });
      if (compassRef.current) {
        compassRef.current.style.transform = `rotate(${northScreenAngle(rotation)}rad)`;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      offChange?.();
    };
  }, [statics]);

  const toggleBig = useCallback(() => setBigOpen((o) => !o), []);

  // "M" opens / closes the big map.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))
      ) {
        return;
      }
      // While the big map is open it handles its own keys (BigMap).
      if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) toggleBig();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleBig]);

  if (!data) return null;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <>
      <div className="minimap" onPointerDown={stop}>
        <div
          className="minimap-disc"
          role="button"
          tabIndex={0}
          aria-label="Open full map"
          title="Open full map (M)"
          onClick={toggleBig}
          onKeyDown={(e) => {
            // Enter and Space, like a real button (MAP-10).
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              toggleBig();
            }
          }}
        >
          <canvas ref={canvasRef} className="minimap-canvas" />
        </div>
        <button
          type="button"
          className="mm-btn mm-compass"
          aria-label={
            mode === 'rotate'
              ? 'Map turns with the camera: switch to north up'
              : 'North up: switch to turn with the camera'
          }
          title={
            mode === 'rotate'
              ? 'Map turns with the camera (click for north up)'
              : 'North up (click to turn with the camera)'
          }
          onClick={() => setMode((m) => (m === 'rotate' ? 'north' : 'rotate'))}
        >
          <div ref={compassRef} className="mm-needle">
            <svg viewBox="-12 -12 24 24" aria-hidden="true">
              <path d="M0 -9 L4.5 2 L0 0 L-4.5 2 Z" fill="#E31837" />
              <path d="M0 9 L4.5 -2 L0 0 L-4.5 -2 Z" fill="#c9c9c9" />
            </svg>
            <span className="mm-n">N</span>
          </div>
        </button>
        <button
          type="button"
          className="mm-btn mm-zoom-in"
          aria-label="Zoom in"
          disabled={zoomIdx === 0}
          onClick={() => setZoomIdx((i) => clampZoomIndex(i - 1))}
        >
          +
        </button>
        <button
          type="button"
          className="mm-btn mm-zoom-out"
          aria-label="Zoom out"
          disabled={zoomIdx === ZOOM_LEVELS.length - 1}
          onClick={() => setZoomIdx((i) => clampZoomIndex(i + 1))}
        >
          −
        </button>
      </div>
      {bigOpen && (
        <BigMap
          statics={statics}
          data={data}
          route={route}
          destination={destination}
          onClose={() => setBigOpen(false)}
          onSelectBuilding={props.onSelectBuilding ?? fromStore.selectBuilding}
        />
      )}
    </>
  );
}
