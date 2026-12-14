import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createBuildingMaterial } from './buildingMaterial';
import { buildBuildingsGeometry } from './buildingMesh';
import { buildLanduseGeometry, buildPathGeometries } from './groundLayers';
import { createGroundMaterial } from './style/groundMaterial';
import { createSurfaceMaterial, createTreeMaterial } from './style/styleMaterials';
import { lightingState, usePreset } from './style/styleStore';
import { buildTerrainGeometry, decimateTerrain } from './terrainMesh';
import { buildTreeGeometries } from './treeGeometry';
import { placeTrees, TREE_VARIANTS } from './treePlacement';
import type { WorldData } from './worldData';
import { useWorldStore } from './worldStore';

/** The rendered terrain mesh uses every 2nd height sample (8 m grid); collision uses the full grid. */
const MESH_STEP = 2;

/** Dispose three.js resources when they are replaced (style switch) or on unmount. */
function useDispose(item: { dispose: () => void }) {
  useEffect(() => () => item.dispose(), [item]);
}

/** Terrain, ground layers and buildings: a handful of merged meshes, coloured by the style preset. */
export function WorldMeshes({ data }: { data: WorldData }) {
  const preset = usePreset();
  const meshTerrain = useMemo(() => decimateTerrain(data.terrain, MESH_STEP), [data]);
  const terrain = useMemo(
    () => buildTerrainGeometry(meshTerrain, preset.ground),
    [meshTerrain, preset],
  );
  const landuse = useMemo(
    () => buildLanduseGeometry(data.landuse, meshTerrain, 10, preset.ground),
    [data, meshTerrain, preset],
  );
  const paths = useMemo(
    () => buildPathGeometries(data.paths, meshTerrain, preset.ground),
    [data, meshTerrain, preset],
  );
  const buildings = useMemo(
    () =>
      buildBuildingsGeometry(data.buildings, {
        palette: preset.building,
        smoothNormals: preset.building.outline !== null,
      }),
    [data, preset],
  );

  const buildingMat = useMemo(() => createBuildingMaterial(preset), [preset]);
  const mats = useMemo(() => {
    const far = createSurfaceMaterial(preset);
    far.vertexColors = false;
    far.color = new THREE.Color(preset.ground.far);
    return {
      terrain: createGroundMaterial(preset, { grassNoise: true }),
      landuse: createGroundMaterial(preset, { polygonOffset: -1, grassNoise: true }),
      surface: createGroundMaterial(preset, { polygonOffset: -2, pathEdge: true }),
      marks: createGroundMaterial(preset, { polygonOffset: -3 }),
      far,
    };
  }, [preset]);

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
    buildingMat.setNight(lightingState.windowGlow);
  });

  useDispose(terrain);
  useDispose(landuse);
  useDispose(paths.surface);
  useDispose(paths.marks);
  useDispose(buildings);
  useDispose(buildingMat);
  useEffect(
    () => () => {
      for (const m of Object.values(mats)) m.dispose();
    },
    [mats],
  );

  const b = data.terrain.bounds;
  const outerY = data.terrain.minHeight - 0.5;

  return (
    <>
      <mesh geometry={terrain} material={mats.terrain} receiveShadow />
      {/* Far ground beyond the data edge, so the world doesn't end in a void. */}
      <mesh
        position={[(b.minX + b.maxX) / 2, outerY, (b.minZ + b.maxZ) / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={mats.far}
      >
        <planeGeometry args={[9000, 9000]} />
      </mesh>
      <mesh geometry={landuse} material={mats.landuse} receiveShadow />
      <mesh geometry={paths.surface} material={mats.surface} receiveShadow />
      <mesh geometry={paths.marks} material={mats.marks} receiveShadow />
      <mesh geometry={buildings} material={buildingMat.material} castShadow receiveShadow />
      {buildingMat.outline && <mesh geometry={buildings} material={buildingMat.outline} />}
    </>
  );
}

/** Instanced trees: one InstancedMesh per variant. */
export function Trees({ data }: { data: WorldData }) {
  const preset = usePreset();
  const groups = useMemo(() => {
    const instances = placeTrees({
      points: data.trees.points,
      woods: data.trees.woods,
      buildings: data.buildings,
      paths: data.paths,
      terrain: data.terrain,
    });
    const byVariant = Array.from({ length: TREE_VARIANTS }, () => [] as typeof instances);
    for (const t of instances) byVariant[t.variant]!.push(t);
    return byVariant;
  }, [data]);
  const geometries = useMemo(() => buildTreeGeometries(preset.trees), [preset]);
  const material = useMemo(() => createTreeMaterial(preset), [preset]);
  useEffect(
    () => () => {
      geometries.forEach((g) => g.dispose());
    },
    [geometries],
  );
  useDispose(material);

  return (
    <>
      {groups.map((trees, v) => (
        <TreeVariant
          key={`${preset.id}-${v}`}
          geometry={geometries[v]!}
          material={material}
          trees={trees}
        />
      ))}
    </>
  );
}

function TreeVariant({
  geometry,
  material,
  trees,
}: {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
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
  }, [trees, material]);

  if (trees.length === 0) return null;
  return (
    <instancedMesh ref={ref} args={[geometry, material, trees.length]} castShadow receiveShadow />
  );
}
