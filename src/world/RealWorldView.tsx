import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { buildBuildingsGeometry } from './buildingMesh';
import { createBuildingMaterial } from './buildingMaterial';
import { buildLanduseGeometry, buildPathGeometries } from './groundLayers';
import { buildTerrainGeometry, decimateTerrain } from './terrainMesh';
import { buildTreeGeometries } from './treeGeometry';
import { placeTrees } from './treePlacement';
import type { TreeInstance } from './treePlacement';
import type { WorldData } from './worldData';
import { useWorldStore } from './worldStore';

/** Terrain mesh grid step relative to the 4 m data grid (2 = 8 m cells). */
const TERRAIN_STEP = 2;

const groundMaterial = (offset: number) =>
  new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -offset,
    polygonOffsetUnits: -offset,
  });

function Trees({ trees }: { trees: TreeInstance[] }) {
  const geometries = useMemo(() => buildTreeGeometries(), []);
  const material = useMemo(
    () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true }),
    [],
  );
  const refs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const byVariant = useMemo(() => {
    const out: TreeInstance[][] = geometries.map(() => []);
    for (const t of trees) out[t.variant]?.push(t);
    return out;
  }, [trees, geometries]);

  useEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    byVariant.forEach((list, vi) => {
      const mesh = refs.current[vi];
      if (!mesh) return;
      list.forEach((t, i) => {
        q.setFromAxisAngle(up, t.rotation);
        s.set(t.scale, t.scale * (0.9 + t.tint * 0.25), t.scale);
        p.set(t.x, t.y - 0.15, t.z);
        mesh.setMatrixAt(i, m.compose(p, q, s));
        // Tint multiplies the baked vertex colours: ±12 % brightness and a slight hue drift.
        c.setHSL(0.0, 0.0, 0.88 + t.tint * 0.24);
        c.r *= 1 - (t.tint - 0.5) * 0.12;
        c.b *= 1 + (t.tint - 0.5) * 0.12;
        mesh.setColorAt(i, c);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  }, [byVariant]);

  useEffect(
    () => () => {
      geometries.forEach((g) => g.dispose());
      material.dispose();
    },
    [geometries, material],
  );

  return (
    <>
      {geometries.map((g, i) => (
        <instancedMesh
          key={i}
          ref={(m) => {
            refs.current[i] = m;
          }}
          args={[g, material, Math.max(1, byVariant[i]!.length)]}
          count={byVariant[i]!.length}
          castShadow
          receiveShadow
          frustumCulled={false}
        />
      ))}
    </>
  );
}

/** The real campus: terrain, ground layers, merged buildings with the facade shader, and trees. */
export function RealWorldView({ data }: { data: WorldData }) {
  const markRendered = useWorldStore((s) => s.markRendered);
  const highlightedId = useWorldStore((s) => s.highlightedId);

  const built = useMemo(() => {
    const mesh = decimateTerrain(data.terrain, TERRAIN_STEP);
    const terrain = buildTerrainGeometry(mesh);
    const land = buildLanduseGeometry(data.landuse, mesh);
    const paths = buildPathGeometries(data.paths, mesh);
    const buildings = buildBuildingsGeometry(data.buildings);
    const trees = placeTrees({
      points: data.trees.points,
      woods: data.trees.woods,
      buildings: data.buildings,
      paths: data.paths,
      terrain: data.terrain,
    });
    return { terrain, land, paths, buildings, trees };
  }, [data]);

  const buildingMat = useMemo(() => createBuildingMaterial(), []);
  const mats = useMemo(
    () => ({
      terrain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 }),
      land: groundMaterial(1),
      path: groundMaterial(2),
      marks: groundMaterial(3),
    }),
    [],
  );

  const indexById = useMemo(() => {
    const m = new Map<string, number>();
    data.buildings.forEach((b, i) => m.set(b.id, i));
    return m;
  }, [data]);

  useEffect(() => {
    buildingMat.uniforms.uHighlight.value =
      highlightedId === null ? -1 : (indexById.get(highlightedId) ?? -1);
  }, [highlightedId, indexById, buildingMat]);

  const frames = useRef(0);
  useFrame((state) => {
    buildingMat.uniforms.uTime.value = state.clock.elapsedTime;
    // Hide the loading screen once a few frames of the finished world have been drawn.
    if (frames.current < 3 && ++frames.current === 3) markRendered();
  });

  useEffect(
    () => () => {
      Object.values(built).forEach((v) => {
        if (v instanceof THREE.BufferGeometry) v.dispose();
      });
      built.paths.surface.dispose();
      built.paths.marks.dispose();
      Object.values(mats).forEach((m) => m.dispose());
      buildingMat.material.dispose();
    },
    [built, mats, buildingMat],
  );

  return (
    <>
      <mesh geometry={built.terrain} material={mats.terrain} receiveShadow />
      <mesh geometry={built.land} material={mats.land} receiveShadow renderOrder={1} />
      <mesh geometry={built.paths.surface} material={mats.path} receiveShadow renderOrder={2} />
      <mesh geometry={built.paths.marks} material={mats.marks} receiveShadow renderOrder={3} />
      <mesh geometry={built.buildings} material={buildingMat.material} castShadow receiveShadow />
      <Trees trees={built.trees} />
    </>
  );
}
