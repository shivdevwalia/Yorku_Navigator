import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createSurfaceMaterial } from '../world/style/styleMaterials';
import { WHEEL_RADIUS } from './bike';
import { bikeCrankAngle } from './bikeCrank';
import { buildFrameGeometry, buildWheelGeometry, poseCranks, WHEEL_Z } from './bikeGeometry';
import { BIKE_MODEL_SCALE, bikeView } from './bikeView';

/**
 * Stylized low-poly bike (procedural, toon-lit, vertex colours): two draw calls — the static frame
 * and an InstancedMesh with both wheels. Lives inside the player group (faces +z), leans into turns.
 * The cranks and pedals are part of the frame mesh: their vertices are re-posed each frame from the
 * same crank angle as the rider's legs (`bikeCrankAngle`), so they add no draw call.
 */
export function BikeModel() {
  const root = useRef<THREE.Group>(null);
  const wheels = useRef<THREE.InstancedMesh>(null);
  const lastCrank = useRef(0);
  const { frameGeo, wheelGeo, material } = useMemo(
    () => ({
      frameGeo: buildFrameGeometry(),
      wheelGeo: buildWheelGeometry(),
      material: createSurfaceMaterial(),
    }),
    [],
  );
  useEffect(
    () => () => {
      frameGeo.dispose();
      wheelGeo.dispose();
      material.dispose();
    },
    [frameGeo, wheelGeo, material],
  );

  const tmp = useMemo(
    () => ({
      m: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      e: new THREE.Euler(),
      p: new THREE.Vector3(),
      s: new THREE.Vector3(1, 1, 1),
    }),
    [],
  );

  useFrame(() => {
    const g = root.current;
    if (!g) return;
    g.visible = bikeView.visible;
    if (!bikeView.visible) return;
    g.rotation.z = -bikeView.lean;
    const crank = bikeCrankAngle(bikeView.pedal);
    if (crank !== lastCrank.current) {
      lastCrank.current = crank;
      poseCranks(frameGeo, crank);
    }
    const w = wheels.current;
    if (!w) return;
    for (let i = 0; i < 2; i++) {
      const front = i === 1;
      tmp.e.set(bikeView.pedal / BIKE_MODEL_SCALE, front ? bikeView.steer * 0.35 : 0, 0, 'YXZ');
      tmp.q.setFromEuler(tmp.e);
      tmp.p.set(0, WHEEL_RADIUS, front ? WHEEL_Z : -WHEEL_Z);
      tmp.m.compose(tmp.p, tmp.q, tmp.s);
      w.setMatrixAt(i, tmp.m);
    }
    w.instanceMatrix.needsUpdate = true;
  });

  return (
    <group ref={root} visible={false} scale={BIKE_MODEL_SCALE}>
      <mesh geometry={frameGeo} material={material} castShadow frustumCulled={false} />
      <instancedMesh ref={wheels} args={[wheelGeo, material, 2]} castShadow frustumCulled={false} />
    </group>
  );
}
