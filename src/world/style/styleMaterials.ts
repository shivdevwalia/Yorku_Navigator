/**
 * Material factory: the one place where the preset's `material` model (standard / flat / toon)
 * switches code paths. Everything else (shader patches, colours) is shared.
 */
import * as THREE from 'three';
import type { StylePreset } from './stylePreset';

const gradientCache = new Map<string, THREE.DataTexture>();

/** A 1-D nearest-filtered gradient map for `MeshToonMaterial`: one pixel per light band. */
export function toonGradient(bands: readonly number[]): THREE.DataTexture {
  const key = bands.join(',');
  let tex = gradientCache.get(key);
  if (!tex) {
    const data = new Uint8Array(bands.map((b) => Math.round(Math.min(1, Math.max(0, b)) * 255)));
    tex = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    gradientCache.set(key, tex);
  }
  return tex;
}

export interface SurfaceOptions {
  roughness?: number;
  polygonOffset?: number;
}

/** A vertex-coloured lit material in the preset's material model. */
export function createSurfaceMaterial(
  preset: StylePreset,
  opts: SurfaceOptions = {},
): THREE.MeshStandardMaterial | THREE.MeshToonMaterial {
  const po = opts.polygonOffset ?? 0;
  const common = {
    vertexColors: true,
    polygonOffset: po !== 0,
    polygonOffsetFactor: po,
    polygonOffsetUnits: po,
  };
  if (preset.material === 'toon') {
    const m = new THREE.MeshToonMaterial({
      ...common,
      gradientMap: toonGradient(preset.toonBands),
    });
    // Flat shading isn't part of MeshToonMaterial's typings, but the renderer honours it.
    (m as unknown as { flatShading: boolean }).flatShading = false;
    return m;
  }
  return new THREE.MeshStandardMaterial({
    ...common,
    roughness: opts.roughness ?? 0.95,
    metalness: 0,
    flatShading: preset.material === 'flat',
  });
}

/** Material for the instanced trees (vertex colours; flat facets unless the canopy is soft). */
export function createTreeMaterial(preset: StylePreset): THREE.Material {
  if (preset.material === 'toon') {
    return new THREE.MeshToonMaterial({
      vertexColors: true,
      gradientMap: toonGradient(preset.toonBands),
    });
  }
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    flatShading: !preset.trees.soft,
  });
}
