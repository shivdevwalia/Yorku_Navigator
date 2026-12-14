import * as THREE from 'three';
import { valueNoise } from './hash';
import { STYLE_PRESETS } from './style/stylePreset';
import type { GroundStyle } from './style/stylePreset';
import { Terrain } from './terrain';

/** Keep every `step`-th sample of the grid (a coarser mesh grid with the same extent). */
export function decimateTerrain(src: Terrain, step: number): Terrain {
  if (step <= 1) return src;
  const { x0, z0, spacing, width, height } = src.meta;
  const w = Math.floor((width - 1) / step) + 1;
  const h = Math.floor((height - 1) / step) + 1;
  const heights = new Float32Array(w * h);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) heights[r * w + c] = src.heights[r * step * width + c * step]!;
  }
  return new Terrain({ x0, z0, spacing: spacing * step, width: w, height: h }, heights);
}

/** Unit surface normal of the terrain mesh around (x, z), by central differences. */
export function terrainNormal(t: Terrain, x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const e = t.meta.spacing * 0.5;
  const dhdx = (t.heightAt(x + e, z) - t.heightAt(x - e, z)) / (2 * e);
  const dhdz = (t.heightAt(x, z + e) - t.heightAt(x, z - e)) / (2 * e);
  return out.set(-dhdx, 1, -dhdz).normalize();
}

/**
 * One indexed mesh for the whole heightmap, with a soft grass colour field in vertex colours.
 * Each cell is split along the NE–SW diagonal, matching `Terrain.meshHeightAt`, so ground layers
 * draped on `meshHeightAt` sit exactly on the visible surface.
 */
export function buildTerrainGeometry(
  t: Terrain,
  ground: GroundStyle = STYLE_PRESETS.a.ground,
): THREE.BufferGeometry {
  const grassA = new THREE.Color(ground.grassA);
  const grassB = new THREE.Color(ground.grassB);
  const dirt = new THREE.Color(ground.dirt);
  const { x0, z0, spacing, width, height } = t.meta;
  const count = width * height;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const tmp = new THREE.Color();
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const i = r * width + c;
      const x = x0 + c * spacing;
      const z = z0 + r * spacing;
      const y = t.heights[i]!;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      const n = valueNoise(x / 55, z / 55) * 0.65 + valueNoise(x / 17, z / 17) * 0.35;
      tmp.copy(grassA).lerp(grassB, n);
      // Steeper ground shows a bit of bare earth.
      const slope = Math.abs(t.heightAt(x + 4, z) - t.heightAt(x - 4, z)) / 8;
      tmp.lerp(dirt, Math.min(0.5, Math.max(0, slope - 0.18) * 2));
      col[i * 3] = tmp.r;
      col[i * 3 + 1] = tmp.g;
      col[i * 3 + 2] = tmp.b;
    }
  }
  const cells = (width - 1) * (height - 1);
  const index = new Uint32Array(cells * 6);
  let k = 0;
  for (let r = 0; r < height - 1; r++) {
    for (let c = 0; c < width - 1; c++) {
      const a = r * width + c; // NW
      const b = a + 1; // NE
      const d = a + width; // SW
      const e = d + 1; // SE
      // Counter-clockwise seen from above (+y): north is −z, east is +x.
      index[k++] = a;
      index[k++] = d;
      index[k++] = b;
      index[k++] = b;
      index[k++] = d;
      index[k++] = e;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}
