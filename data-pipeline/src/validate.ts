// Prints a validation report for public/data and renders the 2D preview into out/.
import fs from 'node:fs';
import path from 'node:path';
import { OUT_DIR, PUBLIC_DATA_DIR } from './lib/config.js';
import type { Building } from './buildings.js';
import type { LandusePoly, Poi, TreesOut } from './features.js';
import type { GEdge, GNode } from './navgraph.js';
import { renderPreview } from './preview.js';

const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(PUBLIC_DATA_DIR, f), 'utf8')) as T;
const lines: string[] = [];
const out = (s = ''): void => {
  lines.push(s);
  console.log(s);
};
const failures: string[] = [];
const fail = (s: string): void => {
  failures.push(s);
  out(`  !! FAIL: ${s}`);
};
const tally = <T>(xs: T[], key: (x: T) => string): [string, number][] => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};
const fmt = (t: [string, number][]): string => t.map(([k, v]) => `${k}=${v}`).join(', ');
const pct = (n: number, d: number): string => `${n} (${((100 * n) / d).toFixed(0)}%)`;

function main(): void {
  out('# YorkU Navigator data validation report');
  const files = ['buildings.json', 'navgraph.json', 'landuse.json', 'trees.json', 'pois.json', 'terrain.json', 'terrain.bin'];
  let total = 0;
  out('\n## Files');
  for (const f of files) {
    const s = fs.statSync(path.join(PUBLIC_DATA_DIR, f)).size;
    total += s;
    out(`  ${f.padEnd(15)} ${(s / 1024).toFixed(0).padStart(6)} KB`);
  }
  out(`  TOTAL           ${(total / 1024 / 1024).toFixed(2)} MB ${total < 5 * 1024 * 1024 ? '(under 5 MB budget)' : '(OVER 5 MB budget)'}`);
  if (total >= 5 * 1024 * 1024) fail('public/data exceeds 5 MB');

  // ---- buildings ----
  const buildings = read<{ buildings: Building[] }>('buildings.json').buildings;
  const campus = buildings.filter((b) => b.name);
  const major = buildings.filter((b) => b.name && !['garage', 'shed', 'roof', 'house', 'detached', 'semidetached_house', 'terrace'].includes(b.buildingType));
  out('\n## Buildings');
  out(`  total ${buildings.length}; named ${pct(campus.length, buildings.length)}; with code ${buildings.filter((b) => b.code).length}; with aliases ${buildings.filter((b) => b.aliases.length).length}`);
  out(`  by type: ${fmt(tally(buildings, (b) => b.buildingType))}`);
  out(`  height source (all):   ${fmt(tally(buildings, (b) => b.heightSource))}`);
  out(`  height source (named): ${fmt(tally(campus, (b) => b.heightSource))}`);
  out(`  total footprint ${(buildings.reduce((s, b) => s + b.area, 0) / 1e4).toFixed(1)} ha; roof shapes known: ${buildings.filter((b) => b.roofShape).length}`);
  const real = buildings.reduce((s, b) => s + b.entrances.filter((e) => !e.synthetic).length, 0);
  const synth = buildings.reduce((s, b) => s + b.entrances.filter((e) => e.synthetic).length, 0);
  const withReal = buildings.filter((b) => b.entrances.some((e) => !e.synthetic)).length;
  const withSynth = buildings.filter((b) => !b.entrances.some((e) => !e.synthetic) && b.entrances.some((e) => e.synthetic)).length;
  const withNone = buildings.filter((b) => b.entrances.length === 0);
  out(`  entrances: ${real} real (on ${withReal} buildings), ${synth} synthetic (${withSynth} buildings); ${withNone.length} buildings with none (mostly houses/garages/sheds, which are not given synthetic entrances)`);
  const majorNoEnt = major.filter((b) => b.entrances.length === 0);
  out(`  named non-residential buildings with no entrance at all: ${majorNoEnt.length}${majorNoEnt.length ? ' -> ' + majorNoEnt.map((b) => b.name).join('; ') : ''}`);
  const unconnected = buildings.filter((b) => b.entrances.some((e) => e.node === undefined && e.type !== 'emergency' && e.type !== 'exit'));
  out(`  buildings with a non-emergency entrance not linked to the graph: ${unconnected.length}${unconnected.length ? ' -> ' + unconnected.map((b) => b.name ?? b.id).slice(0, 10).join('; ') : ''}`);
  const campusReady = major.filter((b) => b.height > 0 && b.entrances.some((e) => e.node !== undefined));
  out(`  named non-residential buildings with height + a connected entrance: ${campusReady.length}/${major.length}`);

  out('\n  Key buildings:');
  out('  ' + ['code', 'name', 'height', 'source', 'entrances(real/synth)'].map((s, i) => s.padEnd([6, 46, 7, 14, 10][i])).join(' '));
  for (const b of major.filter((b) => b.code || b.area > 2500).sort((a, c) => (a.code ?? 'zzz').localeCompare(c.code ?? 'zzz') || a.name!.localeCompare(c.name!)))
    out(`  ${(b.code ?? '-').padEnd(6)} ${b.name!.slice(0, 45).padEnd(46)} ${String(b.height).padEnd(7)} ${b.heightSource.padEnd(14)} ${b.entrances.filter((e) => !e.synthetic).length}/${b.entrances.filter((e) => e.synthetic).length}`);

  out('\n  Outliers:');
  const hOut = buildings.filter((b) => b.height > 80 || (b.height < 2.5 && !['shed', 'hut', 'roof', 'shelter', 'kiosk', 'carport', 'garage', 'garages', 'storage_tank'].includes(b.buildingType)));
  out(`  - implausible heights (>80 m or <2.5 m for non-sheds): ${hOut.length}${hOut.length ? ' -> ' + hOut.map((b) => `${b.name ?? b.id}=${b.height}`).join('; ') : ''}`);
  const big = buildings.filter((b) => b.area > 20000);
  out(`  - footprint > 2 ha: ${big.length}${big.length ? ' -> ' + big.map((b) => `${b.name ?? b.id}(${(b.area / 1e4).toFixed(1)}ha)`).join('; ') : ''}`);
  const dis = campus.filter((b) => b.heightSource === 'massing' && b.levels && Math.abs(b.height - b.levels * 3.5) / b.height > 0.5);
  out(`  - named, massing height disagrees with OSM levels by >50%: ${dis.length}${dis.length ? ' -> ' + dis.map((b) => `${b.name}: ${b.height} m vs ${b.levels} levels`).join('; ') : ''}`);
  const lowConf = campus.filter((b) => b.heightSource === 'massing-block' || b.heightSource === 'default');
  out(`  - named buildings with low-confidence heights (massing-block/default): ${lowConf.length} -> ${lowConf.map((b) => `${b.name}=${b.height}${b.heightSource === 'default' ? '*' : ''}`).join('; ')}`);
  const dupNames = tally(campus, (b) => b.name!).filter(([, n]) => n > 1);
  out(`  - duplicate names (separate OSM parts, e.g. station entrances): ${dupNames.map(([k, n]) => `${k}x${n}`).join('; ') || 'none'}`);
  const dupCodes = tally(buildings.filter((b) => b.code), (b) => b.code!).filter(([, n]) => n > 1);
  if (dupCodes.length) fail(`duplicate codes: ${dupCodes.map(([k]) => k).join(', ')}`);
  const bad = buildings.filter((b) => b.outline.some(([x, z]) => !Number.isFinite(x) || !Number.isFinite(z)) || b.outline.length < 3 || !Number.isFinite(b.height) || b.height <= 0);
  if (bad.length) fail(`${bad.length} buildings with invalid geometry/height`);

  // ---- navgraph ----
  const nav = read<{ nodes: GNode[]; edges: GEdge[] }>('navgraph.json');
  out('\n## Navigation graph');
  const n = nav.nodes.length;
  out(`  ${n} nodes, ${nav.edges.length} edges; total length ${(nav.edges.reduce((s, e) => s + e.length, 0) / 1000).toFixed(1)} km`);
  out(`  edges by kind: ${fmt(tally(nav.edges, (e) => e.kind))}`);
  out(`  not step-free: ${pct(nav.edges.filter((e) => !e.stepFree).length, nav.edges.length)}; non-ground layer edges: ${nav.edges.filter((e) => e.layer).length}`);
  const adj: number[][] = Array.from({ length: n }, () => []);
  let badRef = 0;
  for (const e of nav.edges) {
    if (!(e.a >= 0 && e.a < n && e.b >= 0 && e.b < n)) badRef++;
    else (adj[e.a].push(e.b), adj[e.b].push(e.a));
  }
  if (badRef) fail(`${badRef} edges reference missing nodes`);
  const seen = new Uint8Array(n);
  const stack = [0];
  seen[0] = 1;
  let reached = 0;
  while (stack.length) {
    const v = stack.pop()!;
    reached++;
    for (const w of adj[v]) if (!seen[w]) ((seen[w] = 1), stack.push(w));
  }
  out(`  connectivity: ${reached}/${n} nodes reachable from node 0 -> ${reached === n ? 'single connected component' : 'NOT connected'}`);
  if (reached !== n) fail('navgraph is not a single connected component');
  const stats = fs.existsSync(path.join(OUT_DIR, 'navgraph-stats.json')) ? (JSON.parse(fs.readFileSync(path.join(OUT_DIR, 'navgraph-stats.json'), 'utf8')) as Record<string, unknown>) : null;
  if (stats) out(`  build stats: dropped ${stats.nodesDroppedDisconnected} disconnected nodes (${stats.edgesDroppedDisconnected} edges) in ${Number(stats.componentsBeforeFilter) - 1} other components [${stats.droppedComponents}]; kept ${stats.largestComponentNodes}; ${stats.edgesDroppedOutsideBbox} way pieces dropped for crossing the bbox; ${stats.plazaEdges} plaza edges over ${stats.pedestrianAreas} pedestrian areas; ${stats.connectorEdges} connector edges; ${stats.entrancesUnsnapped} entrances too far from any path`);
  const degree = adj.map((a) => a.length);
  out(`  dead ends (degree 1): ${degree.filter((d) => d === 1).length}; isolated: ${degree.filter((d) => d === 0).length}`);
  const longE = nav.edges.filter((e) => e.length > 250);
  out(`  edges > 250 m: ${longE.length}${longE.length ? ' -> ' + longE.map((e) => `${e.kind}:${e.length}`).join(', ') : ''}`);
  const steep = nav.edges.filter((e) => Math.abs(nav.nodes[e.a].y - nav.nodes[e.b].y) / Math.max(e.length, 1) > 0.25 && e.length > 5);
  out(`  edges with terrain slope > 25%: ${steep.length}`);
  const badLen = nav.edges.filter((e) => !(e.length > 0));
  if (badLen.length) fail(`${badLen.length} edges with non-positive length`);
  const entranceNodes = new Set(nav.nodes.filter((nd) => nd.b).map((nd) => nd.id));
  out(`  entrance nodes: ${entranceNodes.size}`);
  const badEnt = buildings.filter((b) => b.entrances.some((e) => e.node !== undefined && (e.node < 0 || e.node >= n)));
  if (badEnt.length) fail(`${badEnt.length} buildings with out-of-range entrance node`);
  // can every connected entrance reach every other (trivial given connectivity), spot check one route length
  const dist = new Float64Array(n).fill(Infinity);
  const start = buildings.find((b) => b.code === 'VH')?.entrances.find((e) => e.node !== undefined)?.node;
  const targetB = ['SCL', 'LAS', 'BRG', 'DB', 'ACW', 'CLH'];
  if (start !== undefined) {
    // Dijkstra (small graph, O(n^2) is fine)
    const done = new Uint8Array(n);
    const w = new Map<string, number>();
    for (const e of nav.edges) {
      w.set(`${e.a}-${e.b}`, Math.min(w.get(`${e.a}-${e.b}`) ?? Infinity, e.length));
      w.set(`${e.b}-${e.a}`, Math.min(w.get(`${e.b}-${e.a}`) ?? Infinity, e.length));
    }
    dist[start] = 0;
    for (let it = 0; it < n; it++) {
      let u = -1;
      for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || dist[u] === Infinity) break;
      done[u] = 1;
      for (const v of adj[u]) dist[v] = Math.min(dist[v], dist[u] + (w.get(`${u}-${v}`) ?? Infinity));
    }
    out('  spot-check walking distance from Vari Hall: ' +
      targetB.map((c) => {
        const b = buildings.find((x) => x.code === c);
        const nd = b?.entrances.find((e) => e.node !== undefined)?.node;
        return `${c}=${nd === undefined ? 'n/a' : Math.round(dist[nd]) + ' m'}`;
      }).join(', '));
  }

  // ---- landuse / trees / pois / terrain ----
  const landuse = read<{ polygons: LandusePoly[] }>('landuse.json').polygons;
  out('\n## Land use');
  out(`  ${landuse.length} polygons: ${fmt(tally(landuse, (p) => p.kind))}`);
  const trees = read<TreesOut>('trees.json');
  out(`\n## Trees\n  ${trees.points.length} tree points, ${trees.rows.length} tree rows, ${trees.woods.length} wood polygons`);
  const pois = read<{ pois: Poi[] }>('pois.json').pois;
  out(`\n## Points of interest\n  ${pois.length}: ${fmt(tally(pois, (p) => p.kind))}`);
  const subway = pois.filter((p) => p.kind === 'subway_station');
  out(`  subway stations: ${[...new Set(subway.map((p) => p.name))].join(', ')}; subway entrances: ${pois.filter((p) => p.kind === 'subway_entrance').length}`);
  if (![...new Set(subway.map((p) => p.name))].some((s) => /York University/.test(s ?? '')) || !subway.some((p) => /Pioneer/.test(p.name ?? ''))) fail('missing York University and/or Pioneer Village subway station POI');
  const terr = read<{ format?: string; width: number; height: number; spacing: number; min: number; max: number; originElevationAsl: number }>('terrain.json');
  const bin = fs.statSync(path.join(PUBLIC_DATA_DIR, 'terrain.bin')).size;
  out(`\n## Terrain\n  ${terr.width} x ${terr.height} @ ${terr.spacing} m; relative height ${terr.min}..${terr.max} m (origin ${terr.originElevationAsl} m ASL); bin size ${bin === terr.width * terr.height * (terr.format?.startsWith('int16') ? 2 : 4) ? 'matches' : 'MISMATCH'} header`);
  if (bin !== terr.width * terr.height * (terr.format?.startsWith('int16') ? 2 : 4)) fail('terrain.bin size does not match terrain.json');
  const bnodes = nav.nodes.filter((nd) => Math.abs(nd.y) > 60);
  if (bnodes.length) fail(`${bnodes.length} nav nodes with |y| > 60 m`);

  out('\n## Preview');
  for (const f of renderPreview()) out('  ' + f);
  out(`\n${failures.length ? `RESULT: ${failures.length} FAILURE(S)` : 'RESULT: OK'}`);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'validation-report.txt'), lines.join('\n'));
  if (failures.length) process.exit(1);
}

main();
