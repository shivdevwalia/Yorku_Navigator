import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { lightingState } from '../lightingState';
import { blobTextureData, shadowOpacity } from './blobShadows';
import type { ShadowList } from './blobShadows';

/**
 * One instanced draw call (2 triangles per agent) of soft round contact shadows. The matrices are
 * written by the pedestrian/traffic layers into `list`; this only uploads them and fades the
 * shadows with the light.
 */
export function BlobShadows({ list }: { list: ShadowList }) {
  const texture = useMemo(() => {
    const size = 32;
    const t = new THREE.DataTexture(blobTextureData(size), size, size, THREE.RGBAFormat);
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  }, []);
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2); // lie flat, normal up
    return g;
  }, []);
  useEffect(
    () => () => {
      texture.dispose();
      geometry.dispose();
    },
    [texture, geometry],
  );
  const mesh = useRef<THREE.InstancedMesh>(null);
  const material = useRef<THREE.MeshBasicMaterial>(null);

  useFrame(() => {
    const m = mesh.current;
    const mat = material.current;
    if (!m || !mat) return;
    const o = shadowOpacity(lightingState.windowGlow);
    mat.opacity = o;
    m.visible = o > 0.005;
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, undefined, list.capacity]}
      count={list.capacity}
      frustumCulled={false}
    >
      <instancedBufferAttribute
        attach="instanceMatrix"
        args={[list.arr, 16]}
        usage={THREE.DynamicDrawUsage}
      />
      <meshBasicMaterial
        ref={material}
        map={texture}
        color={0x000000}
        transparent
        opacity={0}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
      />
    </instancedMesh>
  );
}
