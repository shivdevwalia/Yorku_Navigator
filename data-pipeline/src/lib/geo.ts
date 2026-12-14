// Projection exactly per CLAUDE.md: local tangent plane, WGS84.
// x = east, y = up, z = south (north is -z). Units: metres.
import { LAT0, LON0 } from './config.js';

const A = 6378137;
const E2 = 0.00669437999014;
const D2R = Math.PI / 180;
const phi0 = LAT0 * D2R;
const s2 = Math.sin(phi0) ** 2;
const N = A / Math.sqrt(1 - E2 * s2);
const M = (A * (1 - E2)) / (1 - E2 * s2) ** 1.5;
const KX = D2R * N * Math.cos(phi0); // metres per degree of longitude
const KZ = D2R * M; // metres per degree of latitude

export function project(lat: number, lon: number): { x: number; z: number } {
  return { x: (lon - LON0) * KX, z: -(lat - LAT0) * KZ };
}

export function unproject(x: number, z: number): { lat: number; lon: number } {
  return { lat: LAT0 - z / KZ, lon: LON0 + x / KX };
}

export type XZ = [number, number];

export const r2 = (v: number): number => Math.round(v * 100) / 100;

/** Signed area (shoelace). In the x-east/z-south frame positive = clockwise when viewed from above (north up). */
export function signedArea(ring: XZ[]): number {
  let a = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % n];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}

export function ringCentroid(ring: XZ[]): XZ {
  let a = 0,
    cx = 0,
    cz = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % n];
    const f = x1 * z2 - x2 * z1;
    a += f;
    cx += (x1 + x2) * f;
    cz += (z1 + z2) * f;
  }
  if (Math.abs(a) < 1e-9) {
    const sx = ring.reduce((s, p) => s + p[0], 0);
    const sz = ring.reduce((s, p) => s + p[1], 0);
    return [sx / ring.length, sz / ring.length];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

export function pointInRing(px: number, pz: number, ring: XZ[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if (zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function bboxOf(ring: XZ[]): [number, number, number, number] {
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  for (const [x, z] of ring) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return [x0, z0, x1, z1];
}

/** Closest point on segment ab to p. Returns point, parameter t in [0,1] and distance. */
export function closestOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): { x: number; z: number; t: number; d: number } {
  const dx = bx - ax,
    dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (pz - az) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  const x = ax + t * dx,
    z = az + t * dz;
  return { x, z, t, d: Math.hypot(px - x, pz - z) };
}
