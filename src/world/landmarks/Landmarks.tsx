import { useEffect, useMemo } from 'react';
import type { BuildingMaterial } from '../buildingMaterial';
import { RENDER_ORDER } from '../renderOrder';
import type { WorldData } from '../worldData';
import { createLandmarkMaterial } from './landmarkMaterial';
import { buildLandmarks } from './registry';

/**
 * The hand-built landmark buildings: one merged mesh (plus its ink outline hull) drawn with the
 * shared building material, so the window shader, night glow and route highlight all apply.
 */
export function Landmarks({ data, material }: { data: WorldData; material: BuildingMaterial }) {
  const { geometry } = useMemo(() => buildLandmarks(data.buildings), [data]);
  const mat = useMemo(() => createLandmarkMaterial(material), [material]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => () => mat.dispose(), [mat]);
  if (!geometry) return null;
  return (
    <>
      <mesh
        geometry={geometry}
        material={mat}
        castShadow
        receiveShadow
        renderOrder={RENDER_ORDER.buildings}
      />
      <mesh geometry={geometry} material={material.outline} renderOrder={RENDER_ORDER.outline} />
    </>
  );
}
