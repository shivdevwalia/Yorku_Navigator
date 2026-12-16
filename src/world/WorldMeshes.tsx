import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createBuildingMaterial } from './buildingMaterial';
import { Entrances } from './entrances/Entrances';
import { buildBuildingsGeometry } from './buildingMesh';
import { buildLanduseGeometry, buildPathGeometries } from './groundLayers';
import { Landmarks } from './landmarks/Landmarks';
import { withoutLandmarks } from './landmarks/registry';
import { lightingState } from './lightingState';
import { Props } from './props/Props';
import { propsDisabled } from './props/propSet';
import { withoutShelterBoxes } from './props/shelterBoxes';
import { useQualitySettings } from './quality';
import { RENDER_ORDER } from './renderOrder';
import { createGroundMaterial } from './style/groundMaterial';
import { STYLE } from './style/style';
import { createTreeDepthMaterial, createTreeMaterial } from './style/styleMaterials';
import { buildTerrainGeometry, decimateTerrain } from './terrainMesh';
import { buildTreeGeometries } from './treeGeometry';
import { placeTrees, TREE_VARIANTS } from './treePlacement';
import type { WorldData } from './worldData';
import { useWorldStore } from './worldStore';

/** The rendered terrain mesh uses every 2nd height sample (8 m grid); collision uses the full grid. */
const MESH_STEP = 2;

/** Dispose three.js resources when they are replaced or on unmount. */
function useDispose(item: { dispose: () => void }) {
  useEffect(() => () => item.dispose(), [item]);
}

/** Terrain, ground layers and buildings: a handful of merged meshes, coloured by the style. */
export function WorldMeshes({ data }: { data: WorldData }) {
  const meshTerrain = useMemo(() => decimateTerrain(data.terrain, MESH_STEP), [data]);
  const terrain = useMemo(() => buildTerrainGeometry(meshTerrain, STYLE.ground), [meshTerrain]);
  const landuse = useMemo(
    () => buildLanduseGeometry(data.landuse, meshTerrain, 10, STYLE.ground),
    [data, meshTerrain],
  );
  const paths = useMemo(
    () => buildPathGeometries(data.paths, meshTerrain, STYLE.ground),
    [data, meshTerrain],
  );
  // Landmarks are drawn by <Landmarks>; their generic boxes are emptied (indices stay the same).
  const genericBuildings = useMemo(() => {
    const g = withoutLandmarks(data.buildings);
    return propsDisabled() ? g : withoutShelterBoxes(g); // shelter props replace the OSM boxes
  }, [data]);
  const buildings = useMemo(
    () => buildBuildingsGeometry(genericBuildings, { palette: STYLE.building }),
    [genericBuildings],
  );

  const q = useQualitySettings();
  // Ink outline hull: the full building mesh, or on Low only the larger buildings.
  const outline = useMemo(
    () =>
      q.outlineMinArea > 0
        ? buildBuildingsGeometry(
            genericBuildings.filter((b) => b.area >= q.outlineMinArea),
            { palette: STYLE.building },
          )
        : buildings,
    [genericBuildings, buildings, q.outlineMinArea],
  );
  useEffect(
    () => () => {
      if (outline !== buildings) outline.dispose();
    },
    [outline, buildings],
  );

  const buildingMat = useMemo(() => createBuildingMaterial(), []);
  useLayoutEffect(() => {
    buildingMat.setOutlineScale(q.outlineWidthScale);
  }, [buildingMat, q.outlineWidthScale]);
  const mats = useMemo(() => {
    const far = createGroundMaterial() as THREE.MeshToonMaterial;
    far.vertexColors = false;
    far.color = new THREE.Color(STYLE.ground.far);
    return {
      terrain: createGroundMaterial({ grassNoise: true }),
      landuse: createGroundMaterial({ polygonOffset: -1, grassNoise: true }),
      surface: createGroundMaterial({ polygonOffset: -2, pathEdge: true }),
      marks: createGroundMaterial({ polygonOffset: -3 }),
      far,
    };
  }, []);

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
      <mesh
        geometry={terrain}
        material={mats.terrain}
        receiveShadow
        renderOrder={RENDER_ORDER.terrain}
      />
      {/* Far ground beyond the data edge, so the world doesn't end in a void. */}
      <mesh
        position={[(b.minX + b.maxX) / 2, outerY, (b.minZ + b.maxZ) / 2]}
        rotation={[-Math.PI / 2, 0, 0]}
        material={mats.far}
        renderOrder={RENDER_ORDER.far}
      >
        <planeGeometry args={[9000, 9000]} />
      </mesh>
      <mesh
        geometry={landuse}
        material={mats.landuse}
        receiveShadow
        renderOrder={RENDER_ORDER.landuse}
      />
      <mesh
        geometry={paths.surface}
        material={mats.surface}
        receiveShadow
        renderOrder={RENDER_ORDER.surface}
      />
      <mesh
        geometry={paths.marks}
        material={mats.marks}
        receiveShadow
        renderOrder={RENDER_ORDER.marks}
      />
      <mesh
        geometry={buildings}
        material={buildingMat.material}
        castShadow
        receiveShadow
        renderOrder={RENDER_ORDER.buildings}
      />
      <mesh geometry={outline} material={buildingMat.outline} renderOrder={RENDER_ORDER.outline} />
      <Landmarks data={data} material={buildingMat} />
      <Props data={data} />
      <Entrances data={data} />
    </>
  );
}

/** Instanced trees: one InstancedMesh per variant. */
export function Trees({ data }: { data: WorldData }) {
  const { treeShadows } = useQualitySettings();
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
  const geometries = useMemo(() => buildTreeGeometries(STYLE.trees), []);
  const materials = useMemo(
    () => ({ leafy: createTreeMaterial(false), evergreen: createTreeMaterial(true) }),
    [],
  );
  useEffect(
    () => () => {
      geometries.forEach((g) => g.dispose());
    },
    [geometries],
  );
  useDispose(materials.leafy);
  useDispose(materials.evergreen);
  // The shadow pass must cut out the same fallen leaves as the colour pass (bare winter trees cast
  // a trunk-and-twigs shadow, leafy ones their canopy), so deciduous trees get a matching depth material.
  const leafyDepth = useMemo(() => createTreeDepthMaterial(), []);
  useDispose(leafyDepth);

  return (
    <>
      {groups.map((trees, v) => (
        <TreeVariant
          key={v}
          geometry={geometries[v]!}
          material={v === 1 ? materials.evergreen : materials.leafy}
          trees={trees}
          depthMaterial={v === 1 ? undefined : leafyDepth}
          castShadow={treeShadows}
        />
      ))}
    </>
  );
}

function TreeVariant({
  geometry,
  material,
  depthMaterial,
  trees,
  castShadow,
}: {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  depthMaterial?: THREE.Material;
  trees: ReturnType<typeof placeTrees>;
  castShadow: boolean;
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
    <instancedMesh
      ref={ref}
      args={[geometry, material, trees.length]}
      customDepthMaterial={depthMaterial}
      castShadow={castShadow}
      receiveShadow
    />
  );
}
