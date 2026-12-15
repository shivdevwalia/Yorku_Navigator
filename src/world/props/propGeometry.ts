/**
 * Low-poly, flat-shaded, vertex-coloured geometries for the props (base at y = 0, metres).
 * Local axes: the long side runs along +x, the "front" (where you sit, where a lamp arm reaches,
 * where a shelter opens) faces +z. Colours come from `PROP_STYLE`.
 *
 * Every geometry has an `aGlow` attribute (vec2): `x` is how much the vertex lights up at night,
 * `y` flags the ground light pool of a lamp (then `x` is its radial brightness, 1 in the centre).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropKind } from './placement';

export const PROP_STYLE = {
  wood: '#d98f4e',
  woodDark: '#b86f3a',
  metal: '#4a4568',
  metalLight: '#7a76a0',
  lampPole: '#3f3a5c',
  lantern: '#fff0b0',
  rack: '#4f7bff',
  bin: '#2fae6a',
  binLid: '#2b2748',
  ttcRed: '#e8353f',
  white: '#ffffff',
  glass: '#a6e6ff',
  roofShelter: '#e8353f',
} as const;

interface Part {
  geo: THREE.BufferGeometry;
  color: string;
  pos?: [number, number, number];
  rotY?: number;
  /** Night glow weight (0 none … 1 full) or a ground pool (see file header). */
  glow?: number;
  pool?: boolean;
}

const box = (w: number, h: number, d: number): THREE.BufferGeometry =>
  new THREE.BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg: number, open = false): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);

function bake(parts: Part[]): THREE.BufferGeometry {
  const baked = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    g.deleteAttribute('uv');
    if (p.rotY) g.rotateY(p.rotY);
    if (p.pos) g.translate(...p.pos);
    g.computeVertexNormals();
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(p.color);
    const col = new Float32Array(n * 3);
    const glow = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
      glow[i * 2] = p.glow ?? 0;
      glow[i * 2 + 1] = p.pool ? 1 : 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aGlow', new THREE.BufferAttribute(glow, 2));
    return g;
  });
  const merged = mergeGeometries(baked, false)!;
  baked.forEach((g) => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}

const S = PROP_STYLE;

function bench(): THREE.BufferGeometry {
  return bake([
    { geo: box(1.7, 0.07, 0.48), color: S.wood, pos: [0, 0.46, 0.05] }, // seat
    { geo: box(1.7, 0.42, 0.06), color: S.woodDark, pos: [0, 0.78, -0.2] }, // back
    { geo: box(0.09, 0.46, 0.5), color: S.metal, pos: [-0.72, 0.23, 0.02] }, // legs
    { geo: box(0.09, 0.46, 0.5), color: S.metal, pos: [0.72, 0.23, 0.02] },
  ]);
}

function lamp(): THREE.BufferGeometry {
  const H = 4.6;
  const reach = 0.85;
  const parts: Part[] = [
    { geo: cyl(0.17, 0.2, 0.45, 6), color: S.metal, pos: [0, 0.22, 0] }, // base
    { geo: cyl(0.08, 0.11, H, 6, true), color: S.lampPole, pos: [0, H / 2, 0] }, // pole
    { geo: box(0.08, 0.08, reach + 0.1), color: S.lampPole, pos: [0, H, reach / 2] }, // arm
    { geo: box(0.72, 0.14, 0.44), color: S.metal, pos: [0, H + 0.0, reach] }, // lantern hood
    { geo: box(0.62, 0.2, 0.34), color: S.lantern, pos: [0, H - 0.14, reach], glow: 1 }, // glowing bulb
  ];
  // Ground light pool under the lantern: a disc (centre vertex bright, rim 0) shown only at night.
  const seg = 14;
  const R = 4.4;
  const pos: number[] = [];
  const glow: number[] = [];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    // Wound so the disc faces up.
    pos.push(0, 0, 0, Math.cos(a1) * R, 0, Math.sin(a1) * R, Math.cos(a0) * R, 0, Math.sin(a0) * R);
    glow.push(1, 1, 0, 1, 0, 1);
  }
  const base = bake(parts);
  const disc = new THREE.BufferGeometry();
  disc.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      pos.map((v, i) => (i % 3 === 1 ? 0.1 : i % 3 === 2 ? v + reach : v)),
      3,
    ),
  );
  disc.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      new Array(pos.length / 3).fill(0).flatMap(() => [0, 1, 0]),
      3,
    ),
  );
  const white = new THREE.Color('#ffe08a');
  disc.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(
      new Array(pos.length / 3).fill(0).flatMap(() => [white.r, white.g, white.b]),
      3,
    ),
  );
  disc.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 2));
  const merged = mergeGeometries([base, disc], false)!;
  base.dispose();
  disc.dispose();
  merged.computeBoundingSphere();
  return merged;
}

function bikeRack(): THREE.BufferGeometry {
  const parts: Part[] = [{ geo: box(1.7, 0.06, 0.06), color: S.rack, pos: [0, 0.8, 0] }];
  for (const x of [-0.75, -0.25, 0.25, 0.75]) {
    parts.push({ geo: box(0.05, 0.8, 0.05), color: S.rack, pos: [x, 0.4, 0] });
  }
  parts.push({ geo: box(1.7, 0.04, 0.5), color: S.metalLight, pos: [0, 0.03, 0] }); // base rail
  return bake(parts);
}

function bin(): THREE.BufferGeometry {
  return bake([
    { geo: cyl(0.27, 0.23, 0.82, 8), color: S.bin, pos: [0, 0.41, 0] },
    { geo: cyl(0.3, 0.3, 0.1, 8), color: S.binLid, pos: [0, 0.87, 0] },
    { geo: box(0.2, 0.05, 0.05), color: S.binLid, pos: [0, 0.66, 0.26] }, // slot
  ]);
}

function shelter(): THREE.BufferGeometry {
  const L = 3.4;
  const D = 1.5;
  const H = 2.45;
  return bake([
    { geo: box(L + 0.3, 0.1, D + 0.4), color: S.roofShelter, pos: [0, H, 0.1] }, // roof
    { geo: box(L + 0.3, 0.1, 0.1), color: S.white, pos: [0, H - 0.1, D / 2 + 0.28] }, // front fascia
    { geo: box(L, H - 0.2, 0.05), color: S.glass, pos: [0, H / 2 - 0.05, -D / 2] }, // back glass
    { geo: box(0.05, H - 0.2, D), color: S.glass, pos: [-L / 2, H / 2 - 0.05, 0] }, // end glass
    { geo: box(0.05, H - 0.2, D), color: S.glass, pos: [L / 2, H / 2 - 0.05, 0] },
    { geo: box(0.09, H, 0.09), color: S.metal, pos: [-L / 2, H / 2, D / 2] }, // front posts
    { geo: box(0.09, H, 0.09), color: S.metal, pos: [L / 2, H / 2, D / 2] },
    { geo: box(0.09, H, 0.09), color: S.metal, pos: [0, H / 2, -D / 2] },
    { geo: box(2.2, 0.07, 0.4), color: S.wood, pos: [0, 0.48, -D / 2 + 0.3] }, // bench
  ]);
}

/** A TTC-style pole sign (red plate with a white band); scaled up it serves as a station pylon. */
function sign(): THREE.BufferGeometry {
  return bake([
    { geo: cyl(0.04, 0.05, 2.7, 5, true), color: S.metal, pos: [0, 1.35, 0] },
    { geo: box(0.5, 0.62, 0.05), color: S.ttcRed, pos: [0, 2.35, 0] },
    { geo: box(0.4, 0.2, 0.06), color: S.white, pos: [0, 2.35, 0] },
  ]);
}

const BUILDERS: Record<PropKind, () => THREE.BufferGeometry> = {
  bench,
  lamp,
  bikeRack,
  bin,
  shelter,
  sign,
};

export function buildPropGeometries(): Record<PropKind, THREE.BufferGeometry> {
  return {
    bench: BUILDERS.bench(),
    lamp: BUILDERS.lamp(),
    bikeRack: BUILDERS.bikeRack(),
    bin: BUILDERS.bin(),
    shelter: BUILDERS.shelter(),
    sign: BUILDERS.sign(),
  };
}
