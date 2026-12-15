import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useQualityStore } from '../quality';
import type { WorldData } from '../worldData';
import { ENTRANCE_QUALITY } from './entranceQuality';
import { buildDoorGeometry } from './doorGeometry';
import { createDoorMaterial, createSignMaterial } from './doorMaterial';
import { planEntrances } from './placement';
import { buildSignGeometry, drawSignAtlas } from './signAtlas';

/**
 * Doors with awnings and accessible signs (one instanced draw call) and building name plaques
 * (one merged quad mesh sampling a canvas atlas, one draw call) on the walls of campus buildings.
 * `exclude` lists building ids drawn elsewhere (landmarks) that should not get generic doors.
 */
export function Entrances({ data, exclude }: { data: WorldData; exclude?: ReadonlySet<string> }) {
  const quality = useQualityStore((s) => s.quality);
  const q = ENTRANCE_QUALITY[quality];

  const plan = useMemo(
    () =>
      planEntrances(data.buildings, { heightAt: (x, z) => data.terrain.heightAt(x, z), exclude }),
    [data, exclude],
  );

  // Doors: one instanced mesh.
  const doorGeo = useMemo(() => {
    const g = buildDoorGeometry();
    g.setAttribute(
      'aFlag',
      new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, plan.doors.length)), 1),
    );
    return g;
  }, [plan.doors.length]);
  const door = useMemo(() => createDoorMaterial(q.doorDist), [q.doorDist]);
  const doorRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const doorMesh = doorRef.current;
    if (!doorMesh) return;
    const m = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const flags = doorGeo.getAttribute('aFlag') as THREE.InstancedBufferAttribute;
    plan.doors.forEach((d, i) => {
      quat.setFromAxisAngle(up, d.yaw);
      pos.set(d.x, d.y, d.z);
      scl.setScalar(d.scale);
      m.compose(pos, quat, scl);
      doorMesh.setMatrixAt(i, m);
      flags.setX(i, (d.awning ? 1 : 0) + (d.accessible ? 2 : 0));
    });
    doorMesh.instanceMatrix.needsUpdate = true;
    flags.needsUpdate = true;
  }, [plan.doors, doorGeo, door]);

  // Signs: merged quads + atlas.
  const signs = useMemo(
    () => plan.signs.filter((s) => s.area >= q.signMinArea || s.code !== null),
    [plan.signs, q.signMinArea],
  );
  const signParts = useMemo(() => {
    if (signs.length === 0) return null;
    const map = drawSignAtlas(signs, q.atlasScale);
    const geometry = buildSignGeometry(signs);
    const mat = createSignMaterial(map, q.signDist);
    const mesh = new THREE.Mesh(geometry, mat.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    return { map, geometry, mat, mesh };
  }, [signs, q.atlasScale, q.signDist]);

  useEffect(() => () => doorGeo.dispose(), [doorGeo]);
  useEffect(() => () => door.material.dispose(), [door]);
  useEffect(
    () => () => {
      if (!signParts) return;
      signParts.map.dispose();
      signParts.geometry.dispose();
      signParts.mat.material.dispose();
    },
    [signParts],
  );

  return (
    <>
      <instancedMesh
        // Remount when the count changes (an InstancedMesh's capacity is fixed).
        key={plan.doors.length}
        ref={doorRef}
        args={[doorGeo, door.material, Math.max(1, plan.doors.length)]}
        count={plan.doors.length}
        frustumCulled={false} // spans the campus; the vertex shader distance-culls
        renderOrder={3}
      />
      {signParts && <primitive object={signParts.mesh} />}
    </>
  );
}
