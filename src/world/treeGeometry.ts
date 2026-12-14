import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Part = {
  geo: THREE.BufferGeometry;
  color: string;
  pos?: [number, number, number];
  scale?: [number, number, number];
};

function bake(parts: Part[]): THREE.BufferGeometry {
  const baked = parts.map((p) => {
    let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    g.deleteAttribute('uv');
    if (p.scale) g.scale(...p.scale);
    if (p.pos) g.translate(...p.pos);
    g.computeVertexNormals(); // flat normals (non-indexed)
    const c = new THREE.Color(p.color);
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g = g.toNonIndexed();
    return g;
  });
  const merged = mergeGeometries(baked, false)!;
  baked.forEach((g) => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}

const TRUNK = '#7a5a3c';

/**
 * Three low-poly tree variants (about 7 m tall at scale 1, base at y = 0):
 * 0 round deciduous (two canopy blobs), 1 conifer (stacked cones), 2 tall oval.
 */
export function buildTreeGeometries(): THREE.BufferGeometry[] {
  const trunk = (h: number, r = 0.22) => new THREE.CylinderGeometry(r * 0.7, r, h, 5);
  const blob = (r: number) => new THREE.IcosahedronGeometry(r, 0);
  const cone = (r: number, h: number) => new THREE.ConeGeometry(r, h, 6);
  const round = bake([
    { geo: trunk(2.6), color: TRUNK, pos: [0, 1.3, 0] },
    { geo: blob(2.5), color: '#4f9a45', pos: [0, 4.4, 0], scale: [1, 0.9, 1] },
    { geo: blob(1.6), color: '#5fae4f', pos: [1.1, 3.6, 0.6] },
  ]);
  const conifer = bake([
    { geo: trunk(1.4, 0.2), color: TRUNK, pos: [0, 0.7, 0] },
    { geo: cone(2.0, 2.6), color: '#2f6f46', pos: [0, 2.4, 0] },
    { geo: cone(1.55, 2.3), color: '#37804f', pos: [0, 4.0, 0] },
    { geo: cone(1.05, 2.0), color: '#3f8f58', pos: [0, 5.5, 0] },
  ]);
  const oval = bake([
    { geo: trunk(3.0), color: TRUNK, pos: [0, 1.5, 0] },
    { geo: blob(2.0), color: '#6aa84a', pos: [0, 5.2, 0], scale: [0.85, 1.45, 0.85] },
    { geo: blob(1.2), color: '#78b956', pos: [-0.5, 3.6, 0.3] },
  ]);
  return [round, conifer, oval];
}
