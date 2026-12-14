/**
 * Geographic projection for the Keele campus.
 *
 * Local tangent plane on WGS84, centred on ORIGIN. Units are metres.
 * Axes follow Three.js: x = east, y = up, z = south (so north is -z).
 */

export interface LatLon {
  lat: number;
  lon: number;
}

export interface LocalXZ {
  x: number;
  z: number;
}

/** Keele campus centre. Local (0, 0) maps here; height 0 is the ground elevation at this point. */
export const ORIGIN: Readonly<LatLon> = { lat: 43.7735, lon: -79.5019 };

/** Bounding box for all campus data. */
export const CAMPUS_BBOX = {
  minLat: 43.766,
  maxLat: 43.7815,
  minLon: -79.515,
  maxLon: -79.4895,
} as const;

const A = 6378137;
const E2 = 0.00669437999014;
const DEG = Math.PI / 180;

const phi0 = ORIGIN.lat * DEG;
const sin2 = Math.sin(phi0) ** 2;
const N = A / Math.sqrt(1 - E2 * sin2);
const M = (A * (1 - E2)) / (1 - E2 * sin2) ** 1.5;

/** Metres per degree of longitude / latitude at ORIGIN. */
const METRES_PER_DEG_LON = DEG * N * Math.cos(phi0);
const METRES_PER_DEG_LAT = DEG * M;

export function latLonToLocal(lat: number, lon: number): LocalXZ {
  return {
    x: (lon - ORIGIN.lon) * METRES_PER_DEG_LON,
    z: -(lat - ORIGIN.lat) * METRES_PER_DEG_LAT,
  };
}

export function localToLatLon(x: number, z: number): LatLon {
  return {
    lat: ORIGIN.lat - z / METRES_PER_DEG_LAT,
    lon: ORIGIN.lon + x / METRES_PER_DEG_LON,
  };
}

/** Straight-line distance in metres between two lat/lon points (accurate at campus scale). */
export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const a = latLonToLocal(lat1, lon1);
  const b = latLonToLocal(lat2, lon2);
  return Math.hypot(b.x - a.x, b.z - a.z);
}
