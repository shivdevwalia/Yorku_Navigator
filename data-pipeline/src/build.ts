// Turns raw/ into public/data/*.json (+ terrain.bin). Deterministic: no timestamps in outputs.
import fs from 'node:fs';
import path from 'node:path';
import { buildBuildings, loadOverrides } from './buildings.js';
import { buildLanduse, buildPois, buildTrees } from './features.js';
import { LAT0, LON0, OUT_DIR, PUBLIC_DATA_DIR } from './lib/config.js';
import { loadOsm } from './lib/osm.js';
import { loadMassing } from './massing.js';
import { buildNavGraph } from './navgraph.js';
import { buildProps } from './props.js';
import { buildTerrain, writeTerrain } from './terrain.js';

const log = (m: string): void => console.log(`[build] ${m}`);
const FRAME = { lat0: LAT0, lon0: LON0, units: 'metres', axes: 'x=east, y=up, z=south' };

function writeJson(name: string, data: unknown): void {
  const file = path.join(PUBLIC_DATA_DIR, name);
  fs.writeFileSync(file, JSON.stringify(data));
  log(`${name}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
}

function main(): void {
  fs.mkdirSync(PUBLIC_DATA_DIR, { recursive: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const osm = loadOsm();
  log(`OSM: ${JSON.stringify(osm.stats)}`);

  const terrain = buildTerrain();
  writeTerrain(terrain);
  log(`terrain: ${terrain.width}x${terrain.height} @ ${terrain.spacing} m, relative height ${terrain.min.toFixed(1)}..${terrain.max.toFixed(1)} m (origin is ${terrain.originElevationAsl.toFixed(1)} m ASL)`);

  const massing = loadMassing();
  log(`massing footprints in bbox: ${massing.length}`);

  const overrides = loadOverrides();
  const buildings = buildBuildings(osm, massing, overrides, terrain);
  log(`buildings: ${buildings.length}`);

  const graph = buildNavGraph(osm, buildings, terrain, overrides.addEdges);
  log(`navgraph: ${graph.nodes.length} nodes, ${graph.edges.length} edges; ${JSON.stringify(graph.stats)}`);

  const landuse = buildLanduse(osm);
  const trees = buildTrees(osm, landuse);
  const pois = buildPois(osm);
  log(`landuse: ${landuse.length}, trees: ${trees.points.length} (+${trees.rows.length} rows, ${trees.woods.length} woods), pois: ${pois.length}`);

  writeJson('buildings.json', { version: 1, frame: FRAME, buildings });
  writeJson('navgraph.json', { version: 1, frame: FRAME, nodes: graph.nodes, edges: graph.edges });
  writeJson('landuse.json', { version: 1, frame: FRAME, polygons: landuse });
  writeJson('trees.json', { version: 1, frame: FRAME, ...trees });
  writeJson('pois.json', { version: 1, frame: FRAME, pois });
  writeJson('props.json', { version: 1, frame: FRAME, ...buildProps(osm) });
  fs.writeFileSync(path.join(OUT_DIR, 'navgraph-stats.json'), JSON.stringify(graph.stats, null, 2));
  log('done');
}

main();
