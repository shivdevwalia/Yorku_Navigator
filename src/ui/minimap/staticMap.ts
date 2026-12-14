/**
 * The static part of the minimap (land use, paths, buildings), pre-rendered once to offscreen
 * canvases at a fixed scale and then only blitted. Two resolutions are kept: 1 px per metre
 * (always) and up to 2 px per metre for retina and zoomed-in views (built lazily when idle), both
 * bounded in size.
 */
import { chooseStaticScale, padBounds } from './mapMath';
import type { Bounds, Vec2 } from './mapMath';

export interface MinimapBuilding {
  id: string;
  name: string;
  named: boolean;
  outline: readonly Vec2[];
  holes: readonly (readonly Vec2[])[];
}

export interface MinimapLanduse {
  kind: string;
  outline: readonly Vec2[];
  holes: readonly (readonly Vec2[])[];
}

export interface MinimapPath {
  kind: string;
  /** [x0, z0, x1, z1, ...] */
  pts: readonly number[];
  layer: number;
}

/** The slice of the world data the minimap needs (the real `WorldData` satisfies it). */
export interface MinimapData {
  buildings: readonly MinimapBuilding[];
  landuse: readonly MinimapLanduse[];
  paths: readonly MinimapPath[];
}

export const MAP_COLORS = {
  ground: '#eceee2',
  background: '#e4e8da',
  landuse: {
    grass: '#cfe5b6',
    scrub: '#bfdba3',
    wood: '#abd09a',
    garden: '#c9e2b0',
    plaza: '#ebe6da',
    road: '#dcdad4',
    parking: '#dddde3',
    island: '#cfe5b6',
    pitch: '#b9dd9f',
    playground: '#eadfc2',
    sand: '#f0e4b8',
    water: '#a3cfe9',
  } as Record<string, string>,
  roadCasing: '#c3bfb4',
  roadFill: '#ffffff',
  footway: '#f8f4ea',
  footwayCasing: '#d7d0bf',
  building: '#dad2c6',
  buildingStroke: '#bdb2a3',
  buildingNamed: '#d6b9b0',
  buildingNamedStroke: '#a8786c',
} as const;

const ROAD_KINDS = new Set(['road', 'service']);
const SKIP_KINDS = new Set(['connector']);

export interface StaticLevel {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  /** Pixels per metre. */
  scale: number;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function dataBounds(data: MinimapData): Bounds {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  const add = (x: number, z: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  };
  for (const b of data.buildings) for (const p of b.outline) add(p.x, p.z);
  for (const l of data.landuse) for (const p of l.outline) add(p.x, p.z);
  for (const p of data.paths)
    for (let i = 0; i + 1 < p.pts.length; i += 2) add(p.pts[i]!, p.pts[i + 1]!);
  if (!Number.isFinite(minX)) return { minX: -100, minZ: -100, maxX: 100, maxZ: 100 };
  return padBounds({ minX, minZ, maxX, maxZ }, 24);
}

function ringPath(path: Path2D, ring: readonly Vec2[]): void {
  if (ring.length < 2) return;
  path.moveTo(ring[0]!.x, ring[0]!.z);
  for (let i = 1; i < ring.length; i++) path.lineTo(ring[i]!.x, ring[i]!.z);
  path.closePath();
}

function polyPath(path: Path2D, pts: readonly number[]): void {
  if (pts.length < 4) return;
  path.moveTo(pts[0]!, pts[1]!);
  for (let i = 2; i + 1 < pts.length; i += 2) path.lineTo(pts[i]!, pts[i + 1]!);
}

/** Renders the whole static map at `scale` pixels per metre. */
export function renderStaticLevel(data: MinimapData, bounds: Bounds, scale: number): StaticLevel {
  const w = Math.ceil((bounds.maxX - bounds.minX) * scale);
  const h = Math.ceil((bounds.maxZ - bounds.minZ) * scale);
  const canvas = makeCanvas(w, h);
  const ctx = canvas.getContext('2d') as
    CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  // From here on we draw in world metres.
  ctx.setTransform(scale, 0, 0, scale, -bounds.minX * scale, -bounds.minZ * scale);
  ctx.fillStyle = MAP_COLORS.ground;
  ctx.fillRect(bounds.minX, bounds.minZ, bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Land use (already in draw order, grouped by consecutive kind to keep paths few).
  let run: Path2D | null = null;
  let runKind = '';
  const flush = () => {
    if (run) {
      ctx.fillStyle = MAP_COLORS.landuse[runKind] ?? MAP_COLORS.landuse.grass!;
      ctx.fill(run, 'evenodd');
    }
    run = null;
  };
  for (const l of data.landuse) {
    if (l.kind !== runKind) flush();
    runKind = l.kind;
    run ??= new Path2D();
    ringPath(run, l.outline);
    for (const hole of l.holes) ringPath(run, hole);
  }
  flush();

  // Paths: roads first (casing, then fill), footways on top.
  const roads = new Path2D();
  const foot = new Path2D();
  const steps = new Path2D();
  for (const p of data.paths) {
    if (SKIP_KINDS.has(p.kind) || p.layer < 0) continue;
    polyPath(ROAD_KINDS.has(p.kind) ? roads : p.kind === 'steps' ? steps : foot, p.pts);
  }
  ctx.strokeStyle = MAP_COLORS.roadCasing;
  ctx.lineWidth = 8;
  ctx.stroke(roads);
  ctx.strokeStyle = MAP_COLORS.roadFill;
  ctx.lineWidth = 6;
  ctx.stroke(roads);
  ctx.strokeStyle = MAP_COLORS.footwayCasing;
  ctx.lineWidth = 3.2;
  ctx.stroke(foot);
  ctx.stroke(steps);
  ctx.strokeStyle = MAP_COLORS.footway;
  ctx.lineWidth = 2.2;
  ctx.stroke(foot);
  ctx.setLineDash([0.8, 0.8]);
  ctx.stroke(steps);
  ctx.setLineDash([]);

  // Buildings: plain ones first, named ones (slightly stronger) on top.
  const plain = new Path2D();
  const named = new Path2D();
  for (const b of data.buildings) {
    const path = b.named ? named : plain;
    ringPath(path, b.outline);
    for (const hole of b.holes) ringPath(path, hole);
  }
  ctx.lineWidth = 1;
  ctx.fillStyle = MAP_COLORS.building;
  ctx.strokeStyle = MAP_COLORS.buildingStroke;
  ctx.fill(plain, 'evenodd');
  ctx.stroke(plain);
  ctx.fillStyle = MAP_COLORS.buildingNamed;
  ctx.strokeStyle = MAP_COLORS.buildingNamedStroke;
  ctx.lineWidth = 1.2;
  ctx.fill(named, 'evenodd');
  ctx.stroke(named);

  return { canvas, scale };
}

/** The pre-rendered levels of one data set, built lazily; `version` bumps when one is added. */
export class StaticMapSet {
  readonly bounds: Bounds;
  readonly loScale: number;
  readonly hiScale: number;
  version = 0;
  private lo: StaticLevel | null = null;
  private hi: StaticLevel | null = null;
  private hiScheduled = false;
  private listeners = new Set<() => void>();

  constructor(
    private readonly data: MinimapData,
    requestedHi = 2,
  ) {
    this.bounds = dataBounds(data);
    this.loScale = chooseStaticScale(this.bounds, 1);
    this.hiScale = chooseStaticScale(this.bounds, requestedHi);
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * The level to blit for a view needing `devicePxPerMetre` pixels per metre. Returns the 1 px/m
   * level at once; a sharper one is built in an idle callback and swapped in later.
   */
  level(devicePxPerMetre: number): StaticLevel {
    this.lo ??= renderStaticLevel(this.data, this.bounds, this.loScale);
    if (devicePxPerMetre > this.loScale * 1.25 && this.hiScale > this.loScale * 1.25) {
      if (this.hi) return this.hi;
      this.scheduleHi();
    }
    return this.lo;
  }

  private scheduleHi(): void {
    if (this.hiScheduled) return;
    this.hiScheduled = true;
    const run = () => {
      this.hi = renderStaticLevel(this.data, this.bounds, this.hiScale);
      this.version++;
      this.listeners.forEach((fn) => fn());
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1500 });
    else setTimeout(run, 50);
  }
}
