/**
 * Material factory for the toon look: every lit surface is a `MeshToonMaterial` with vertex colours
 * and a stepped light gradient. Shader patches (buildings, ground) build on these.
 */
import * as THREE from 'three';
import { STYLE } from './style';

let gradient: THREE.DataTexture | null = null;

/** A 1-D nearest-filtered gradient map for `MeshToonMaterial`: one pixel per light band. */
function toonGradient(): THREE.DataTexture {
  if (!gradient) {
    const data = new Uint8Array(
      STYLE.toonBands.map((b) => Math.round(Math.min(1, Math.max(0, b)) * 255)),
    );
    gradient = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
    gradient.minFilter = THREE.NearestFilter;
    gradient.magFilter = THREE.NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

export interface SurfaceOptions {
  polygonOffset?: number;
}

/** A vertex-coloured toon-lit material. */
export function createSurfaceMaterial(opts: SurfaceOptions = {}): THREE.MeshToonMaterial {
  const po = opts.polygonOffset ?? 0;
  return new THREE.MeshToonMaterial({
    vertexColors: true,
    polygonOffset: po !== 0,
    polygonOffsetFactor: po,
    polygonOffsetUnits: po,
    gradientMap: toonGradient(),
  });
}

/** Material for the instanced trees (vertex colours, flat facets). */
export function createTreeMaterial(): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
}
