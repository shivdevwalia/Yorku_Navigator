/** Canvas drawing of the plain 2D map (buildings, walkways, route, markers, labels). */
import type { Building } from '../core/data';
import type { NavGraph } from '../core/navgraph';
import { hasLandmarkName } from '../core/route';
import { worldToScreen } from '../ui/minimap/mapMath';
import type { MapView } from '../ui/minimap/mapMath';
import { labelMinArea } from './view2d';

export interface MapGeometry {
  buildings: readonly Building[];
  /** Per-building footprint area (m²), same order as `buildings`. */
  areas: readonly number[];
  buildingPath: Path2D;
  namedPath: Path2D;
  walkPath: Path2D;
  stepsPath: Path2D;
  roadPath: Path2D;
}

export function ringArea(ring: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  }
  return Math.abs(a) / 2;
}

export function buildGeometry(buildings: readonly Building[], graph: NavGraph): MapGeometry {
  const buildingPath = new Path2D();
  const namedPath = new Path2D();
  const areas: number[] = [];
  for (const b of buildings) {
    areas.push(b.outline.length >= 3 ? ringArea(b.outline) : 0);
    if (b.outline.length < 3) continue;
    const target = b.code ? namedPath : buildingPath;
    target.moveTo(b.outline[0]![0], b.outline[0]![1]);
    for (let i = 1; i < b.outline.length; i++) target.lineTo(b.outline[i]![0], b.outline[i]![1]);
    target.closePath();
  }
  const walkPath = new Path2D();
  const stepsPath = new Path2D();
  const roadPath = new Path2D();
  for (let e = 0; e < graph.edgeCount; e++) {
    const kind = graph.kindNames[graph.edgeKind[e]!];
    const a = graph.edgeA[e]!;
    const b = graph.edgeB[e]!;
    const p =
      kind === 'road' || kind === 'service' ? roadPath : kind === 'steps' ? stepsPath : walkPath;
    p.moveTo(graph.xs[a]!, graph.zs[a]!);
    p.lineTo(graph.xs[b]!, graph.zs[b]!);
  }
  return { buildings, areas, buildingPath, namedPath, walkPath, stepsPath, roadPath };
}

export interface Marker {
  x: number;
  z: number;
  label: string;
  color: string;
}

export interface DrawParams2d {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  view: MapView;
  geometry: MapGeometry;
  route: readonly (readonly [number, number])[] | null;
  markers: readonly Marker[];
  me: { x: number; z: number } | null;
  highContrast: boolean;
}

const PALETTE = {
  normal: {
    bg: '#e8ecdc',
    building: '#d6cdbf',
    buildingStroke: '#a99e8d',
    named: '#d9bfb5',
    namedStroke: '#8c5d51',
    road: '#ffffff',
    roadCasing: '#bdb8aa',
    walk: '#8a7f6a',
    steps: '#6b5d8a',
    label: '#2b2b2f',
  },
  high: {
    bg: '#ffffff',
    building: '#e0e0e0',
    buildingStroke: '#000000',
    named: '#ffe9a8',
    namedStroke: '#000000',
    road: '#ffffff',
    roadCasing: '#000000',
    walk: '#000000',
    steps: '#5b00a0',
    label: '#000000',
  },
} as const;

export function drawMap2d(p: DrawParams2d): void {
  const { ctx, width, height, dpr, view, geometry: g } = p;
  const pal = p.highContrast ? PALETTE.high : PALETTE.normal;
  const m = view.mPerPx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.scale(1 / m, 1 / m);
  ctx.translate(-view.cx, -view.cz);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const px = (n: number) => n * m; // pixels → world metres

  ctx.strokeStyle = pal.roadCasing;
  ctx.lineWidth = px(p.highContrast ? 5 : 6);
  ctx.stroke(g.roadPath);
  ctx.strokeStyle = pal.road;
  ctx.lineWidth = px(p.highContrast ? 3 : 4);
  ctx.stroke(g.roadPath);

  ctx.strokeStyle = pal.walk;
  ctx.lineWidth = px(p.highContrast ? 2 : 1.4);
  ctx.setLineDash(
    [px(p.highContrast ? 1 : 4), px(p.highContrast ? 0 : 3)].filter((n, i) => i === 0 || n > 0),
  );
  ctx.stroke(g.walkPath);
  ctx.strokeStyle = pal.steps;
  ctx.setLineDash([px(2), px(2)]);
  ctx.stroke(g.stepsPath);
  ctx.setLineDash([]);

  ctx.lineWidth = px(1);
  ctx.fillStyle = pal.building;
  ctx.strokeStyle = pal.buildingStroke;
  ctx.fill(g.buildingPath);
  ctx.stroke(g.buildingPath);
  ctx.fillStyle = pal.named;
  ctx.strokeStyle = pal.namedStroke;
  ctx.fill(g.namedPath);
  ctx.stroke(g.namedPath);

  if (p.route && p.route.length > 1) {
    const rp = new Path2D();
    rp.moveTo(p.route[0]![0], p.route[0]![1]);
    for (let i = 1; i < p.route.length; i++) rp.lineTo(p.route[i]![0], p.route[i]![1]);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = px(9);
    ctx.stroke(rp);
    ctx.strokeStyle = p.highContrast ? '#8a0014' : '#e31837';
    ctx.lineWidth = px(5);
    ctx.stroke(rp);
  }
  ctx.restore();

  // Labels and markers in screen space (crisp text).
  const minArea = labelMinArea(m);
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const placed: { x: number; y: number; w: number }[] = [];
  const order = g.buildings
    .map((_, i) => i)
    .filter(
      (i) => (g.buildings[i]!.code || hasLandmarkName(g.buildings[i]!)) && g.areas[i]! >= minArea,
    )
    .sort((a, b) => g.areas[b]! - g.areas[a]!);
  for (const i of order) {
    const b = g.buildings[i]!;
    const s = worldToScreen(view, b.centroid.x, b.centroid.z, width, height);
    if (s.x < -40 || s.y < -20 || s.x > width + 40 || s.y > height + 20) continue;
    const text = b.code && !(m < 1.2 && b.name.length < 28) ? b.code : b.name;
    const w = ctx.measureText(text).width;
    if (placed.some((q) => Math.abs(q.x - s.x) < (q.w + w) / 2 + 4 && Math.abs(q.y - s.y) < 16))
      continue;
    placed.push({ x: s.x, y: s.y, w });
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.strokeText(text, s.x, s.y);
    ctx.fillStyle = pal.label;
    ctx.fillText(text, s.x, s.y);
  }

  for (const mk of p.markers) {
    const s = worldToScreen(view, mk.x, mk.z, width, height);
    ctx.beginPath();
    ctx.arc(s.x, s.y, 8, 0, Math.PI * 2);
    ctx.fillStyle = mk.color;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.strokeText(mk.label, s.x, s.y - 18);
    ctx.fillStyle = '#000';
    ctx.fillText(mk.label, s.x, s.y - 18);
  }
  if (p.me) {
    const s = worldToScreen(view, p.me.x, p.me.z, width, height);
    ctx.beginPath();
    ctx.arc(s.x, s.y, 14, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(11,87,208,0.25)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(s.x, s.y, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#0b57d0';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  }
}
