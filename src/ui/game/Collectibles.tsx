import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useGameStore } from '../../game/gameStore';
import { reducedMotionNow } from '../settings/settingsStore';
import type { RealWorld } from '../../world/RealWorld';

const HOVER = 1.3;
const MAX_SPARKS = 24;

/**
 * Floating red tokens: one InstancedMesh for all of them (collected ones are scaled to zero), plus
 * a small pooled sparkle burst on pickup. Reads the game store; nothing else changes per frame.
 */
export function Collectibles({ world }: { world: RealWorld }) {
  const enabled = useGameStore((s) => s.enabled);
  const tokens = useGameStore((s) => s.collectibles);
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const sparkRef = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const ground = useMemo(() => tokens.map((t) => world.groundHeight(t.x, t.z)), [tokens, world]);
  const burst = useRef({
    t: -1,
    x: 0,
    y: 0,
    z: 0,
    seen: 0,
  });
  const geo = useMemo(() => new THREE.OctahedronGeometry(0.42, 0), []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color('#e31837') }), []);
  const sparkGeo = useMemo(() => new THREE.OctahedronGeometry(0.08, 0), []);
  const sparkMat = useMemo(
    () => new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd34d'), transparent: true }),
    [],
  );
  useEffect(
    () => () => {
      geo.dispose();
      mat.dispose();
      sparkGeo.dispose();
      sparkMat.dispose();
    },
    [geo, mat, sparkGeo, sparkMat],
  );

  useFrame((state, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const time = state.clock.elapsedTime;
    const { save, lastPickup } = useGameStore.getState();
    const got = new Set(save.collected);
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]!;
      const s = got.has(t.id) ? 0 : 1;
      const still = reducedMotionNow(); // no spinning or bobbing
      dummy.position.set(
        t.x,
        ground[i]! + HOVER + (still ? 0 : Math.sin(time * 1.6 + i) * 0.15),
        t.z,
      );
      dummy.rotation.set(0, still ? i : time * 1.4 + i, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;

    const b = burst.current;
    if (lastPickup && lastPickup.n !== b.seen) {
      b.seen = lastPickup.n;
      b.t = 0;
      b.x = lastPickup.x;
      b.z = lastPickup.z;
      b.y = world.groundHeight(lastPickup.x, lastPickup.z) + HOVER;
    }
    const sp = sparkRef.current;
    if (sp) {
      if (b.t >= 0 && b.t < 0.7) {
        b.t += delta;
        for (let i = 0; i < MAX_SPARKS; i++) {
          const a = (i / MAX_SPARKS) * Math.PI * 2;
          const r = b.t * 3;
          dummy.position.set(
            b.x + Math.cos(a) * r,
            b.y + b.t * 2 - b.t * b.t * 3 + Math.sin(i * 7) * 0.3,
            b.z + Math.sin(a) * r,
          );
          dummy.rotation.set(a, a, 0);
          dummy.scale.setScalar(1 - b.t / 0.7);
          dummy.updateMatrix();
          sp.setMatrixAt(i, dummy.matrix);
        }
        sp.visible = true;
        sp.instanceMatrix.needsUpdate = true;
      } else if (sp.visible) {
        sp.visible = false;
      }
    }
  });

  if (!enabled || tokens.length === 0) return null;
  return (
    <>
      <instancedMesh
        ref={meshRef}
        args={[geo, mat, tokens.length]}
        frustumCulled={false}
        castShadow={false}
      />
      <instancedMesh
        ref={sparkRef}
        args={[sparkGeo, sparkMat, MAX_SPARKS]}
        frustumCulled={false}
        visible={false}
      />
    </>
  );
}
