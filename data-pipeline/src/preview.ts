// 2D debug preview of the generated data: PNG crops (for eyeballing) and a full SVG.
import fs from 'node:fs';
import path from 'node:path';
import { OUT_DIR, PUBLIC_DATA_DIR } from './lib/config.js';
import { Canvas, type RGB } from './lib/raster.js';
import type { XZ } from './lib/geo.js';

const readJson = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(PUBLIC_DATA_DIR, f), 'utf8')) as T;

const LAND: Record<string, RGB> = {
  grass: [190, 222, 160], scrub: [160, 200, 130], wood: [110, 170, 100], garden: [170, 215, 150], plaza: [225, 220, 205],
  road: [200, 200, 200], parking: [215, 215, 225], island: [180, 210, 160], pitch: [140, 200, 140], playground: [230, 200, 160],
  sand: [240, 230, 170], water: [130, 180, 230],
};
const EDGE: Record<string, RGB> = {
  footway: [200, 40, 40], sidewalk: [230, 120, 40], crossing: [150, 40, 160], steps: [20, 20, 200], path: [200, 40, 40],
  pedestrian: [200, 40, 100], cycleway: [20, 140, 140], service: [120, 120, 120], road: [80, 80, 80], connector: [0, 160, 0], plaza: [255, 0, 255],
};

interface B { id: string; name: string | null; code: string | null; outline: XZ[]; holes?: XZ[][]; entrances: { x: number; z: number; synthetic: boolean }[]; centroid: XZ; buildingType: string; height: number }

export function renderPreview(): string[] {
  const buildings = readJson<{ buildings: B[] }>('buildings.json').buildings;
  const nav = readJson<{ nodes: { id: number; x: number; z: number }[]; edges: { a: number; b: number; kind: string; pts?: number[] }[] }>('navgraph.json');
  const landuse = readJson<{ polygons: { kind: string; outline: XZ[]; holes?: XZ[][] }[] }>('landuse.json').polygons;
  const trees = readJson<{ points: { x: number; z: number }[] }>('trees.json').points;
  const files: string[] = [];
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const render = (name: string, x0: number, z0: number, x1: number, z1: number, scale: number, labels: boolean): void => {
    const W = Math.round((x1 - x0) * scale),
      H = Math.round((z1 - z0) * scale);
    const c = new Canvas(W, H, [245, 243, 238]);
    const P = ([x, z]: XZ): [number, number] => [(x - x0) * scale, (z - z0) * scale];
    for (const p of landuse) c.fill([p.outline.map(P), ...(p.holes ?? []).map((h) => h.map(P))], LAND[p.kind] ?? [220, 220, 220]);
    for (const t of trees) {
      const [px, py] = P([t.x, t.z]);
      c.disc(px, py, Math.max(1, scale * 1.2), [60, 130, 70]);
    }
    for (const b of buildings) {
      const col: RGB = b.name ? [214, 180, 150] : [200, 200, 205];
      c.fill([b.outline.map(P), ...(b.holes ?? []).map((h) => h.map(P))], col);
      c.ring(b.outline.map(P), [110, 80, 60], 1);
    }
    const node = (i: number): XZ => [nav.nodes[i].x, nav.nodes[i].z];
    for (const e of nav.edges) {
      const pts: XZ[] = [node(e.a)];
      for (let i = 0; e.pts && i < e.pts.length; i += 2) pts.push([e.pts[i], e.pts[i + 1]]);
      pts.push(node(e.b));
      const col = EDGE[e.kind] ?? [0, 0, 0];
      for (let i = 0; i < pts.length - 1; i++) {
        const p = P(pts[i]),
          q = P(pts[i + 1]);
        c.line(p[0], p[1], q[0], q[1], col, scale >= 2 ? 2 : 1);
      }
    }
    for (const b of buildings)
      for (const e of b.entrances) {
        const [px, py] = P([e.x, e.z]);
        c.disc(px, py, scale >= 2 ? 3 : 2, e.synthetic ? [255, 140, 0] : [0, 150, 0]);
      }
    if (labels)
      for (const b of buildings) {
        if (!b.name) continue;
        const label = b.code ?? b.name.replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w.slice(0, 5)).join(' ');
        const [px, py] = P(b.centroid);
        if (px < 0 || py < 0 || px > W || py > H) continue;
        c.text(label, px - (label.length * 4 * 2) / 2, py - 5, [30, 30, 30], 2);
      }
    const file = path.join(OUT_DIR, name);
    fs.writeFileSync(file, c.encode());
    files.push(file);
  };

  // full campus at 1 px/m, plus detailed crops (x east, z south)
  render('preview-full.png', -1060, -900, 1000, 850, 1, false);
  render('preview-core.png', -500, -450, 450, 350, 2, true);
  render('preview-nw.png', -1000, -900, 0, -100, 1.6, true);
  render('preview-ne.png', 0, -900, 1000, -100, 1.6, true);
  render('preview-sw.png', -1000, -100, 0, 850, 1.6, true);
  render('preview-se.png', 0, -100, 1000, 850, 1.6, true);

  // SVG (full extent, vector; hover on buildings for names)
  const f = (n: number): string => n.toFixed(1);
  const ring = (r: XZ[]): string => 'M' + r.map(([x, z]) => `${f(x)},${f(z)}`).join('L') + 'Z';
  const hex = (c: RGB): string => `rgb(${c.join(',')})`;
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1060 -900 2060 1750" width="2060" height="1750" style="background:#f5f3ee">`;
  for (const p of landuse) svg += `<path d="${ring(p.outline)}${(p.holes ?? []).map(ring).join('')}" fill="${hex(LAND[p.kind] ?? [220, 220, 220])}" fill-rule="evenodd"/>`;
  for (const b of buildings)
    svg += `<path d="${ring(b.outline)}${(b.holes ?? []).map(ring).join('')}" fill="${b.name ? '#d6b496' : '#c8c8cd'}" stroke="#6e503c" stroke-width="0.6" fill-rule="evenodd"><title>${(b.name ?? b.buildingType).replace(/&/g, '&amp;').replace(/</g, '&lt;')}${b.code ? ' (' + b.code + ')' : ''} — ${b.height} m</title></path>`;
  for (const e of nav.edges) {
    const pts: XZ[] = [[nav.nodes[e.a].x, nav.nodes[e.a].z]];
    for (let i = 0; e.pts && i < e.pts.length; i += 2) pts.push([e.pts[i], e.pts[i + 1]]);
    pts.push([nav.nodes[e.b].x, nav.nodes[e.b].z]);
    svg += `<polyline points="${pts.map(([x, z]) => `${f(x)},${f(z)}`).join(' ')}" fill="none" stroke="${hex(EDGE[e.kind] ?? [0, 0, 0])}" stroke-width="1"/>`;
  }
  for (const b of buildings) for (const e of b.entrances) svg += `<circle cx="${f(e.x)}" cy="${f(e.z)}" r="1.6" fill="${e.synthetic ? '#ff8c00' : '#009600'}"/>`;
  svg += '</svg>';
  const svgFile = path.join(OUT_DIR, 'preview.svg');
  fs.writeFileSync(svgFile, svg);
  files.push(svgFile);
  return files;
}

if (process.argv[1]?.endsWith('preview.ts')) console.log(renderPreview().join('\n'));
