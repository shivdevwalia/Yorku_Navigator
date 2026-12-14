import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STYLE_PRESETS } from './style/stylePreset';
import type { TreeStyle } from './style/stylePreset';

type Part = {
  geo: THREE.BufferGeometry;
  color: string;
  pos?: [number, number, number];
  scale?: [number, number, number];
  /** Canopy: normals point away from the part's centre (soft, puffy shading) and the colour fades darker towards the bottom. */
  canopy?: boolean;
};

function bake(parts: Part[], style: TreeStyle): THREE.BufferGeometry {
  const baked = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    g.deleteAttribute('uv');
    if (p.scale) g.scale(...p.scale);
    if (p.pos) g.translate(...p.pos);
    g.computeVertexNormals(); // flat normals (non-indexed)
    const position = g.getAttribute('position');
    const n = position.count;
    if (p.canopy && style.soft) {
      // Radial normals around the canopy centre: the blob reads as one soft shape.
      const centre = new THREE.Vector3(...(p.pos ?? [0, 0, 0]));
      const v = new THREE.Vector3();
      const normal = g.getAttribute('normal');
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(position, i).sub(centre).normalize();
        normal.setXYZ(i, v.x, v.y, v.z);
      }
    }
    const c = new THREE.Color(p.color);
    const col = new Float32Array(n * 3);
    g.computeBoundingBox();
    const y0 = g.boundingBox!.min.y;
    const y1 = g.boundingBox!.max.y;
    for (let i = 0; i < n; i++) {
      // Darker towards the bottom of a canopy: cheap ambient occlusion.
      const t = p.canopy ? (position.getY(i) - y0) / Math.max(1e-3, y1 - y0) : 1;
      const k = 1 - style.canopyShade * (1 - t);
      col[i * 3] = c.r * k;
      col[i * 3 + 1] = c.g * k;
      col[i * 3 + 2] = c.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
  const merged = mergeGeometries(baked, false)!;
  baked.forEach((g) => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Three low-poly tree variants (about 7 m tall at scale 1, base at y = 0):
 * 0 round deciduous (two canopy blobs), 1 conifer (stacked cones), 2 tall oval.
 * Colours and shading (flat facets vs soft radial normals) come from the style.
 */
export function buildTreeGeometries(
  style: TreeStyle = STYLE_PRESETS.a.trees,
): THREE.BufferGeometry[] {
  const trunk = (h: number, r = 0.22) => new THREE.CylinderGeometry(r * 0.7, r, h, 5, 1, true);
  const blob = (r: number) => new THREE.IcosahedronGeometry(r, style.soft ? 1 : 0);
  const cone = (r: number, h: number) => new THREE.ConeGeometry(r, h, 6, 1, true);
  const TRUNK = style.trunk;
  const round = bake(
    [
      { geo: trunk(2.6), color: TRUNK, pos: [0, 1.3, 0] },
      { geo: blob(2.5), color: style.round[0], pos: [0, 4.4, 0], scale: [1, 0.9, 1], canopy: true },
      { geo: blob(1.6), color: style.round[1], pos: [1.1, 3.6, 0.6], canopy: true },
    ],
    style,
  );
  const conifer = bake(
    [
      { geo: trunk(1.4, 0.2), color: TRUNK, pos: [0, 0.7, 0] },
      { geo: cone(2.0, 2.6), color: style.conifer[0], pos: [0, 2.4, 0], canopy: true },
      { geo: cone(1.55, 2.3), color: style.conifer[1], pos: [0, 4.0, 0], canopy: true },
      { geo: cone(1.05, 2.0), color: style.conifer[2], pos: [0, 5.5, 0], canopy: true },
    ],
    style,
  );
  const oval = bake(
    [
      { geo: trunk(3.0), color: TRUNK, pos: [0, 1.5, 0] },
      {
        geo: blob(2.0),
        color: style.oval[0],
        pos: [0, 5.2, 0],
        scale: [0.85, 1.45, 0.85],
        canopy: true,
      },
      { geo: blob(1.2), color: style.oval[1], pos: [-0.5, 3.6, 0.3], canopy: true },
    ],
    style,
  );
  return [round, conifer, oval];
}
