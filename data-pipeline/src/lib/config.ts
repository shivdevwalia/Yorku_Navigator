import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const PIPELINE_DIR = path.resolve(here, '..', '..');
export const REPO_DIR = path.resolve(PIPELINE_DIR, '..');
export const RAW_DIR = path.join(PIPELINE_DIR, 'raw');
export const OUT_DIR = path.join(PIPELINE_DIR, 'out'); // gitignored debug output (previews, reports)
export const PUBLIC_DATA_DIR = path.join(REPO_DIR, 'public', 'data');
export const OVERRIDES_PATH = path.join(PIPELINE_DIR, 'overrides.json');

/** Generic client identity: no personal info. */
export const USER_AGENT = 'yorku-navigator-pipeline/0.1';

/** Campus bounding box for data (CLAUDE.md). */
export const BBOX = { south: 43.766, north: 43.7815, west: -79.515, east: -79.4895 };

/** Local frame origin (CLAUDE.md). */
export const LAT0 = 43.7735;
export const LON0 = -79.5019;
