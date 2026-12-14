import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createBuildingMaterial } from './buildingMaterial';
import { buildBuildingsGeometry } from './buildingMesh';
import { buildLanduseGeometry, buildPathGeometries } from './groundLayers';
import { buildTerrainGeometry, decimateTerrain } from './terrainMesh';
import { buildTreeGeometries } from './treeGeometry';
import { placeTrees, TREE_VARIANTS } from './treePlacement';
import type { WorldData } from './worldData';
import { useWorldStore } from './worldStore';

/** The rendered terrain mesh uses every 2nd height sample (8 m grid); collision uses the full grid. */
const MESH_STEP = 2;

/** Terrain, ground layers and buildings: a handful of merged meshes. */
export function WorldMeshes({ data }: { data: WorldData }) {
  const built = useMemo(() => {
    const meshTerrain = decimateTerrain(data.terrain, MESH_STEP);
    const terrain = buildTerrainGeometry(meshTerrain);
    const landuse = buildLanduseGeometry(data.landuse, meshTerrain);
    const { surface, marks } = buildPathGeometries(data.paths, meshTerrain);
    const buildings = buildBuildingsGeometry(data.buildings);
    return { meshTerrain, terrain, landuse, surface, marks, buildings };
  }, [data]);

  const buildingMat = useMemo(() => createBuildingMaterial(), []);
  const highlightedId = useWorldStore((s) => s.highlightedId);
  const indexById = useMemo(() => {
    const m = new Map<string, number>();
    data.buildings.forEach((b, i) => m.set(b.id, i));
    return m;
  }, [data]);

  useLayoutEffect(() => {
    buildingMat.setHighlight(highlightedId === null ? -1 : (indexById.get(highlightedId) ?? -1));
  }, [highlightedId, indexById, buildingMat]);
  useFrame((state) => {
    buildingMat.setTime(state.clock.elapsedTime);
  });

  useEffect(
    () => () => {
      built.terrain.dispose();
      built.landuse.dispose();
      built.surface.dispose();
      built.marks.dispose();
      built.buildings.dispose();
      buildingMat.material.dispose();
    },
    [built, buildingMat],
  );

  const b = data.terrain.bounds;
  const outerY = data.terrain.minHeight - 0.5;

  return (
    <>
      <mesh geometry={built.terrain} receiveShadow>
        <meshStandardMaterial vertexColors roughness={1} />
      </mesh>
      {/* Far ground beyond the data edge, so the world doesn't end in a void. */}
      <mesh
        position={[(b.minX + b.maxX) / 2, outerY, (b.minZ + b.maxZ) / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[9000, 9000]} />
        <meshStandardMaterial color="#7fae66" roughness={1} />
      </mesh>
      <mesh geometry={built.landuse} receiveShadow>
        <meshStandardMaterial
          vertexColors
          roughness={1}
          polygonOffset
          polygonOffsetFactor={-1}
          polygonOffsetUnits={-1}
        />
      </mesh>
      <mesh geometry={built.surface} receiveShadow>
        <meshStandardMaterial
          vertexColors
          roughness={0.95}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
        />
      </mesh>
      <mesh geometry={built.marks} receiveShadow>
        <meshStandardMaterial
          vertexColors
          roughness={0.9}
          polygonOffset
          polygonOffsetFactor={-3}
          polygonOffsetUnits={-3}
        />
      </mesh>
      <mesh geometry={built.buildings} material={buildingMat.material} castShadow receiveShadow />
    </>
  );
}

/** Instanced trees: one InstancedMesh per variant. */
export function Trees({ data }: { data: WorldData }) {
  const { geometries, groups } = useMemo(() => {
    const instances = placeTrees({
      points: data.trees.points,
      woods: data.trees.woods,
      buildings: data.buildings,
      paths: data.paths,
      terrain: data.terrain,
    });
    const geos = buildTreeGeometries();
    const byVariant = Array.from({ length: TREE_VARIANTS }, () => [] as typeof instances);
    for (const t of instances) byVariant[t.variant]!.push(t);
    return { geometries: geos, groups: byVariant };
  }, [data]);

  useEffect(() => () => geometries.forEach((g) => g.dispose()), [geometries]);

  return (
    <>
      {groups.map((trees, v) => (
        <TreeVariant key={v} geometry={geometries[v]!} trees={trees} />
      ))}
    </>
  );
}

function TreeVariant({
  geometry,
  trees,
}: {
  geometry: THREE.BufferGeometry;
  trees: ReturnType<typeof placeTrees>;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    trees.forEach((t, i) => {
      q.setFromAxisAngle(up, t.rotation);
      pos.set(t.x, t.y - 0.1, t.z);
      scl.set(t.scale * (0.9 + t.tint * 0.2), t.scale, t.scale * (0.9 + t.tint * 0.2));
      m.compose(pos, q, scl);
      mesh.setMatrixAt(i, m);
      // Tint multiplies the vertex colours: shift towards yellow-green or blue-green, vary brightness.
      const warm = t.tint < 0.5;
      const amount = Math.abs(t.tint - 0.5) * 0.7;
      c.setRGB(1, 1, 1).lerp(
        warm ? new THREE.Color(1, 0.95, 0.6) : new THREE.Color(0.8, 1, 0.9),
        amount,
      );
      c.multiplyScalar(0.88 + ((t.tint * 7) % 1) * 0.2);
      mesh.setColorAt(i, c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [trees]);

  if (trees.length === 0) return null;
  return (
    <instancedMesh ref={ref} args={[geometry, undefined, trees.length]} castShadow receiveShadow>
      <meshStandardMaterial vertexColors roughness={0.9} flatShading />
    </instancedMesh>
  );
}
