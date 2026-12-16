import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Building } from '../core/data';
import { parseBuildings, parseNavGraph } from '../core/data';
import { buildNavGraph } from '../core/navgraph';
import type { NavGraph } from '../core/navgraph';
import { hasLandmarkName, makeLandmarkLookup, planRoute } from '../core/route';
import type { RoutePlan } from '../core/route';
import { createBuildingSearch } from '../core/search';
import type { SearchIndex } from '../core/search';
import { formatDistance } from '../route/tracking';
import { screenToWorld } from '../ui/minimap/mapMath';
import type { MapView } from '../ui/minimap/mapMath';
import { createBuildingIndex, findBuildingAt } from '../ui/minimap/buildingIndex';
import { SettingsPanel } from '../ui/settings/SettingsPanel';
import { routeSummary } from '../ui/settings/settings';
import { useSettingsStore } from '../ui/settings/settingsStore';
import { buildGeometry, drawMap2d } from './drawMap2d';
import type { MapGeometry, Marker } from './drawMap2d';
import {
  applyMapKey,
  boundsOfPoints,
  centerOn,
  fitView,
  geolocateToCampus,
  wheelZoom,
} from './view2d';
import { panBy } from '../ui/minimap/mapMath';
import { LONG_PRESS_MS, TAP_SLOP_PX, resolveMapPick } from './pick';
import type { MapPick } from './pick';
import './map2d.css';

interface Loaded {
  buildings: Building[];
  graph: NavGraph;
  search: SearchIndex<Building>;
  geometry: MapGeometry;
  index: ReturnType<typeof createBuildingIndex>;
  landmark: ReturnType<typeof makeLandmarkLookup>;
  bounds: ReturnType<typeof boundsOfPoints>;
}

async function loadAll(): Promise<Loaded> {
  const base = `${import.meta.env.BASE_URL}data/`;
  const get = async (f: string): Promise<unknown> => {
    const r = await fetch(base + f);
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    return r.json();
  };
  const [bRaw, nRaw] = await Promise.all([get('buildings.json'), get('navgraph.json')]);
  const buildings = parseBuildings(bRaw).data;
  const graph = buildNavGraph(parseNavGraph(nRaw).data);
  const pts: [number, number][] = [];
  for (let i = 0; i < graph.nodeCount; i++) pts.push([graph.xs[i]!, graph.zs[i]!]);
  return {
    buildings,
    graph,
    search: createBuildingSearch(buildings),
    geometry: buildGeometry(buildings, graph),
    index: createBuildingIndex(
      buildings
        .filter((b) => b.outline.length >= 3)
        .map((b) => ({
          id: b.id,
          name: b.name,
          named: hasLandmarkName(b),
          outline: b.outline.map(([x, z]) => ({ x, z })),
          holes: [],
        })),
    ),
    landmark: makeLandmarkLookup(buildings),
    bounds: boundsOfPoints(pts),
  };
}

interface PlaceFieldProps {
  id: string;
  label: string;
  search: SearchIndex<Building>;
  value: string;
  onPick: (b: Building) => void;
  onText: (t: string) => void;
}

function PlaceField({ id, label, search, value, onPick, onText }: PlaceFieldProps) {
  const [focused, setFocused] = useState(false);
  const results = useMemo(
    () => (focused && value.trim().length > 0 ? search.search(value, { limit: 6 }) : []),
    [focused, value, search],
  );
  return (
    <div className="m2-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="search"
        autoComplete="off"
        value={value}
        placeholder="Building name or code (e.g. VH)"
        onChange={(e) => onText(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => window.setTimeout(() => setFocused(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results[0]) {
            setFocused(false);
            onPick(results[0].item.data as Building);
          }
        }}
      />
      {results.length > 0 && (
        <ul className="m2-results" aria-label={`${label} suggestions`}>
          {results.map((r) => (
            <li key={r.item.id}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setFocused(false);
                  onPick(r.item.data as Building);
                }}
              >
                {r.item.name}
                {r.item.code ? <span className="m2-code"> {r.item.code}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function nearestBuilding(list: readonly Building[], x: number, z: number): Building | null {
  let best: Building | null = null;
  let bd = Infinity;
  for (const b of list) {
    if (!hasLandmarkName(b)) continue;
    const d = Math.hypot(b.centroid.x - x, b.centroid.z - z);
    if (d < bd) {
      bd = d;
      best = b;
    }
  }
  return best;
}

type Place =
  { kind: 'building'; building: Building } | { kind: 'point'; x: number; z: number; name: string };

export function Map2DApp() {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Building | null>(null);
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const [stepFree, setStepFree] = useState(false);
  const [me, setMe] = useState<{ x: number; z: number } | null>(null);
  const [geoMsg, setGeoMsg] = useState('');
  const [view, setView] = useState<MapView | null>(null);
  const [popup, setPopup] = useState<{
    sx: number;
    sy: number;
    pick: MapPick;
    name: string;
  } | null>(null);
  const [pickMsg, setPickMsg] = useState('');
  const pressTimer = useRef(0);
  const highContrast = useSettingsStore((s) => s.highContrast);
  const units = useSettingsStore((s) => s.units);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const size = useRef({ w: 800, h: 600 });
  const home = useRef<MapView | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const frame = useRef(0);

  useEffect(() => {
    loadAll().then(setData, (e: unknown) => setError(String(e)));
  }, []);

  const fitToViewport = useCallback(() => {
    if (!data || !wrapRef.current) return;
    const r = wrapRef.current.getBoundingClientRect();
    size.current = { w: Math.max(1, r.width), h: Math.max(1, r.height) };
    home.current = fitView(data.bounds, size.current.w, size.current.h);
    setView((v) => v ?? home.current);
  }, [data]);

  useEffect(() => {
    fitToViewport();
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      size.current = { w: Math.max(1, r.width), h: Math.max(1, r.height) };
      if (data) home.current = fitView(data.bounds, size.current.w, size.current.h);
      setView((v) => (v ? { ...v } : v)); // redraw
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitToViewport, data]);

  const result = useMemo<RoutePlan | { error: string } | null>(() => {
    if (!data || !to) return null;
    const start =
      from?.kind === 'building' ? (from.building.entrances[0] ?? from.building.centroid) : from;
    if (!start) return null;
    const r = planRoute(data.graph, start, to, { avoidSteps: stepFree, landmark: data.landmark });
    return r.ok ? r : { error: r.message };
  }, [data, from, to, stepFree]);
  const plan = result && 'ok' in result ? result : null;

  // Frame the route when it changes.
  useEffect(() => {
    if (!plan || !home.current) return;
    const b = boundsOfPoints(
      plan.polyline.map((p) => [p[0], p[1]] as const),
      30,
    );
    const fit = fitView(b, size.current.w, size.current.h, 0.8);
    setView({ ...fit, mPerPx: Math.max(fit.mPerPx, 0.5) });
  }, [plan]);

  const markers = useMemo<Marker[]>(() => {
    const out: Marker[] = [];
    if (plan) {
      const s = plan.polyline[0]!;
      out.push({ x: s[0], z: s[1], label: 'Start', color: '#0b57d0' });
      const e = plan.polyline[plan.polyline.length - 1]!;
      out.push({ x: e[0], z: e[1], label: to?.name ?? 'Destination', color: '#b8102a' });
    } else if (to) {
      out.push({ x: to.centroid.x, z: to.centroid.z, label: to.name, color: '#b8102a' });
    }
    return out;
  }, [plan, to]);

  // Draw (coalesced to one per animation frame).
  useEffect(() => {
    if (!data || !view || !canvasRef.current) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const canvas = canvasRef.current!;
      const { w, h } = size.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      drawMap2d({
        ctx,
        width: w,
        height: h,
        dpr,
        view,
        geometry: data.geometry,
        route: plan ? plan.polyline.map((p) => [p[0], p[1]] as const) : null,
        markers,
        me,
        highContrast,
      });
    });
    return () => cancelAnimationFrame(frame.current);
  }, [data, view, plan, markers, me, highContrast]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!view || !home.current) return;
    const next = applyMapKey(view, e.key, size.current.w, size.current.h, home.current);
    if (next) {
      e.preventDefault();
      setView(next);
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    if (!view) return;
    const r = canvasRef.current!.getBoundingClientRect();
    setView(
      wheelZoom(
        view,
        e.deltaY,
        e.clientX - r.left,
        e.clientY - r.top,
        size.current.w,
        size.current.h,
      ),
    );
  };

  const onPointerDown = (e: React.PointerEvent) => {
    canvasRef.current?.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    setPopup(null);
    window.clearTimeout(pressTimer.current);
    if (e.pointerType !== 'mouse' && pointers.current.size === 1) {
      const sx = e.clientX;
      const sy = e.clientY;
      pressTimer.current = window.setTimeout(() => {
        const d = drag.current;
        if (!d || d.moved) return;
        d.moved = true; // swallow the tap that follows the long-press
        openPopup(sx, sy);
      }, LONG_PRESS_MS);
    }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!view || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      const r = canvasRef.current!.getBoundingClientRect();
      const cx = (a!.x + b!.x) / 2 - r.left;
      const cy = (a!.y + b!.y) / 2 - r.top;
      setView(
        wheelZoom(
          view,
          -Math.log(d / pinch.current) / 0.0015,
          cx,
          cy,
          size.current.w,
          size.current.h,
        ),
      );
      pinch.current = d;
      if (drag.current) drag.current.moved = true;
      return;
    }
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < TAP_SLOP_PX) return;
    d.moved = true;
    window.clearTimeout(pressTimer.current);
    d.x = e.clientX;
    d.y = e.clientY;
    setView(panBy(view, dx, dy));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    pinch.current = null;
    window.clearTimeout(pressTimer.current);
    const d = drag.current;
    if (d && d.id === e.pointerId && !d.moved && view && data && e.type === 'pointerup') {
      // Plain tap / left click: set "From".
      if (e.button === 0) {
        const r = canvasRef.current!.getBoundingClientRect();
        const pick = pickAt(e.clientX - r.left, e.clientY - r.top);
        if (pick.kind === 'none') {
          setPickMsg('Too far from a walkway. Tap closer to a path or building.');
        } else applyPick(pick, 'from');
      }
    }
    drag.current = null;
  };

  /** Resolves a canvas-relative point to a building / walkway point. */
  const pickAt = (cx: number, cy: number): MapPick => {
    if (!view || !data) return { kind: 'none' };
    const w = screenToWorld(view, cx, cy, size.current.w, size.current.h);
    return resolveMapPick(w.x, w.z, {
      buildingAt: (x, z) => findBuildingAt(data.index, x, z, 4),
      nearestNode: (x, z, max) => data.graph.nearestNode(x, z, { maxDistance: max }),
    });
  };

  const applyPick = (pick: MapPick, role: 'from' | 'to') => {
    if (!data || pick.kind === 'none') return;
    setPopup(null);
    if (pick.kind === 'building') {
      const b = data.buildings.find((x) => x.id === pick.id);
      if (!b) return;
      if (role === 'from') {
        setFrom({ kind: 'building', building: b });
        setFromText(b.name);
        setPickMsg(`Start set to ${b.name}.`);
      } else {
        setTo(b);
        setToText(b.name);
        setPickMsg(`Destination set to ${b.name}.`);
      }
    } else if (role === 'from') {
      setFrom({ kind: 'point', x: pick.x, z: pick.z, name: pick.name });
      setFromText(pick.name);
      setPickMsg('Start set to the dropped pin.');
    } else {
      // A destination must be a building; use the one nearest the pin.
      const b = nearestBuilding(data.buildings, pick.x, pick.z);
      if (!b) return;
      setTo(b);
      setToText(b.name);
      setPickMsg(`Destination set to ${b.name} (nearest building).`);
    }
  };

  const openPopup = (clientX: number, clientY: number) => {
    const r = canvasRef.current?.getBoundingClientRect();
    if (!r) return;
    const sx = clientX - r.left;
    const sy = clientY - r.top;
    const pick = pickAt(sx, sy);
    if (pick.kind === 'none') {
      setPickMsg('Too far from a walkway. Tap closer to a path or building.');
      return;
    }
    const name =
      pick.kind === 'building'
        ? (data?.buildings.find((x) => x.id === pick.id)?.name ?? 'Building')
        : 'Dropped pin';
    setPopup({ sx, sy, pick, name });
  };

  const locate = () => {
    if (!navigator.geolocation) {
      setGeoMsg('Location is not available on this device.');
      return;
    }
    setGeoMsg('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = geolocateToCampus(pos.coords.latitude, pos.coords.longitude);
        if (!p) {
          setMe(null);
          setGeoMsg('You are not on the Keele campus, so no location is shown.');
          return;
        }
        setMe(p);
        setGeoMsg('Showing your location (blue dot).');
        setFrom({ kind: 'point', x: p.x, z: p.z, name: 'My location' });
        setFromText('My location');
        setView((v) => (v ? centerOn(v, p.x, p.z, Math.min(v.mPerPx, 1.2)) : v));
      },
      () => setGeoMsg('Location permission was not granted.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };

  const canvasLabel =
    'Map of York University Keele campus. Use arrow keys to pan, plus and minus to zoom, 0 to reset. The directions list below is a text alternative.';

  return (
    <div className="m2-root">
      <header className="m2-top">
        <h1>
          YorkU Navigator <span className="m2-tag">plain map</span>
        </h1>
        <p className="m2-note">Simple 2D map — no 3D graphics needed.</p>
      </header>
      {error && (
        <p role="alert" className="m2-error">
          Could not load the campus data ({error}). Check your connection and reload.
        </p>
      )}
      <div className="m2-body">
        <aside className="m2-side">
          {data ? (
            <>
              <PlaceField
                id="m2-from"
                label="From"
                search={data.search}
                value={fromText}
                onText={(t) => {
                  setFromText(t);
                  if (!t) setFrom(null);
                }}
                onPick={(b) => {
                  setFrom({ kind: 'building', building: b });
                  setFromText(b.name);
                }}
              />
              <button type="button" className="m2-btn" onClick={locate}>
                Use my location
              </button>
              <p className="m2-geo" role="status">
                {geoMsg}
              </p>
              <p className="m2-geo" role="status">
                {pickMsg ||
                  'Tip: click the map to set the start; right-click or long-press for more.'}
              </p>
              <PlaceField
                id="m2-to"
                label="To"
                search={data.search}
                value={toText}
                onText={(t) => {
                  setToText(t);
                  if (!t) setTo(null);
                }}
                onPick={(b) => {
                  setTo(b);
                  setToText(b.name);
                }}
              />
              <label className="m2-check">
                <input
                  type="checkbox"
                  checked={stepFree}
                  onChange={(e) => setStepFree(e.target.checked)}
                />
                <span>Step-free route</span>
              </label>
            </>
          ) : (
            !error && <p role="status">Loading campus map…</p>
          )}
          <div aria-live="polite" className="m2-live">
            {result && 'error' in result && <p className="m2-error">{result.error}</p>}
            {plan && (
              <>
                <h2>Route to {to?.name}</h2>
                <p className="m2-sum">{routeSummary(plan.length, plan.duration, units)}</p>
              </>
            )}
            {to && !plan && !result && <p>Choose a starting point to see directions.</p>}
          </div>
          {plan && (
            <ol className="m2-steps" aria-label="Turn-by-turn directions">
              {plan.steps.map((s, i) => (
                <li key={i}>
                  {s.text}
                  {s.distance > 0 && s.kind !== 'arrive' ? (
                    <span className="m2-d"> · {formatDistance(s.distance)}</span>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </aside>
        <div className="m2-map" ref={wrapRef}>
          <canvas
            ref={canvasRef}
            tabIndex={0}
            role="img"
            aria-label={canvasLabel}
            onKeyDown={onKeyDown}
            onWheel={onWheel}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onContextMenu={(e) => {
              e.preventDefault();
              openPopup(e.clientX, e.clientY);
            }}
            style={{ width: '100%', height: '100%' }}
          />
          {popup && (
            <div
              className="m2-popup"
              role="dialog"
              aria-label={`Use ${popup.name}`}
              style={{
                left: Math.min(Math.max(popup.sx, 8), Math.max(8, size.current.w - 180)),
                top: Math.min(Math.max(popup.sy, 8), Math.max(8, size.current.h - 150)),
              }}
            >
              <strong>{popup.name}</strong>
              <button type="button" onClick={() => applyPick(popup.pick, 'from')}>
                Start here
              </button>
              <button type="button" onClick={() => applyPick(popup.pick, 'to')}>
                Go here
              </button>
              <button type="button" className="m2-popup-x" onClick={() => setPopup(null)}>
                Cancel
              </button>
            </div>
          )}
          <div className="m2-zoom" role="group" aria-label="Map zoom">
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() =>
                view &&
                home.current &&
                setView(applyMapKey(view, '+', size.current.w, size.current.h, home.current))
              }
            >
              +
            </button>
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() =>
                view &&
                home.current &&
                setView(applyMapKey(view, '-', size.current.w, size.current.h, home.current))
              }
            >
              −
            </button>
            <button
              type="button"
              aria-label="Reset view"
              onClick={() => home.current && setView(home.current)}
            >
              ⌂
            </button>
          </div>
        </div>
      </div>
      <footer className="m2-attr">
        ©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </a>{' '}
        · Contains information licensed under the Open Government Licence – Toronto · Unofficial
        student project.
      </footer>
      <SettingsPanel appMode="2d" soundAvailable={false} />
    </div>
  );
}

export default Map2DApp;
