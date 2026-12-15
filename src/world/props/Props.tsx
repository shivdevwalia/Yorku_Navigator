import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import { lightingState } from '../lightingState';
import { useQualityStore } from '../quality';
import { decimateTerrain } from '../terrainMesh';
import type { WorldData } from '../worldData';
import { placeProps, PROP_KINDS } from './placement';
import type { PropKind } from './placement';
import { PROP_CAPACITY, PROP_QUALITY, PropField, REFILL_DISTANCE } from './propCulling';
import { buildPropGeometries } from './propGeometry';
import { createLampMaterial, createPropMaterial } from './propMaterial';
import { EMPTY_PROPS } from './propsData';

/** The same coarser grid the terrain mesh uses, so props sit on the visible surface. */
const MESH_STEP = 2;

/**
 * Street furniture on the real campus: benches, lamp posts (with a warm glow and a pool of light
 * at night), bike racks, waste bins, bus shelters and TTC signs. One InstancedMesh per kind
 * (6 draw calls at most), filled with the instances near the camera only.
 */
export function Props({ data }: { data: WorldData }) {
  return propsDisabled() ? null : <PropsLayer data={data} />;
}

/** `?props=0` hides all props (for before/after measurements). */
function propsDisabled(): boolean {
  try {
    return new URLSearchParams(window.location.search).get('props') === '0';
  } catch {
    return false;
  }
}

function PropsLayer({ data }: { data: WorldData }) {
  const set = useMemo(
    () =>
      placeProps({
        props: data.props ?? EMPTY_PROPS,
        buildings: data.buildings,
        paths: data.paths,
        landuse: data.landuse,
        terrain: decimateTerrain(data.terrain, MESH_STEP),
      }),
    [data],
  );
  const fields = useMemo(
    () =>
      Object.fromEntries(PROP_KINDS.map((k) => [k, new PropField(set[k])])) as Record<
        PropKind,
        PropField
      >,
    [set],
  );
  const geometries = useMemo(() => buildPropGeometries(), []);
  const plain = useMemo(() => createPropMaterial(), []);
  const lamp = useMemo(() => createLampMaterial(), []);
  useEffect(
    () => () => {
      Object.values(geometries).forEach((g) => g.dispose());
      plain.dispose();
      lamp.dispose();
    },
    [geometries, plain, lamp],
  );

  const meshes = useRef<Partial<Record<PropKind, THREE.InstancedMesh>>>({});
  const last = useRef({ x: Infinity, z: Infinity, quality: '' });

  useFrame(({ camera }) => {
    lamp.setNight(lightingState.windowGlow);
    const quality = useQualityStore.getState().quality;
    const l = last.current;
    const moved = Math.hypot(camera.position.x - l.x, camera.position.z - l.z);
    if (moved < REFILL_DISTANCE && quality === l.quality) return;
    l.x = camera.position.x;
    l.z = camera.position.z;
    l.quality = quality;
    for (const k of PROP_KINDS) {
      const mesh = meshes.current[k];
      if (!mesh) continue;
      const q = PROP_QUALITY[quality][k];
      const n = fields[k].fill(
        l.x,
        l.z,
        q.radius,
        q.density,
        mesh.instanceMatrix.array as Float32Array,
        mesh.instanceMatrix.count,
      );
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <>
      {PROP_KINDS.map((k) =>
        set[k].length === 0 ? null : (
          <instancedMesh
            key={k}
            ref={(m) => {
              if (m) meshes.current[k] = m;
              else delete meshes.current[k];
            }}
            args={[
              geometries[k],
              k === 'lamp' ? lamp.material : plain,
              Math.min(PROP_CAPACITY[k], set[k].length),
            ]}
            frustumCulled={false}
            receiveShadow
            visible={false}
          />
        ),
      )}
    </>
  );
}
