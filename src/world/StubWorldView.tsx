import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { usePlayerStore } from '../player/playerStore';
import type { StubWorld } from './StubWorld';

const TERRAIN_SIZE = 600;
const TERRAIN_SEGMENTS = 150; // 4 m grid
const SUN_OFFSET = new THREE.Vector3(40, 70, 25);
const SHADOW_EXTENT = 38; // half-width (m) of the shadow frustum around the player

function checkerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#86c46f';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#7ab864';
  g.fillRect(0, 0, 32, 32);
  g.fillRect(32, 32, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(TERRAIN_SIZE / 8, TERRAIN_SIZE / 8);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Renders the stub world (rolling terrain + box buildings) and a shadow-casting sun that follows the player. */
export function StubWorldView({ world }: { world: StubWorld }) {
  const terrain = useMemo(() => {
    const geo = new THREE.PlaneGeometry(
      TERRAIN_SIZE,
      TERRAIN_SIZE,
      TERRAIN_SEGMENTS,
      TERRAIN_SEGMENTS,
    );
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position!;
    for (let i = 0; i < pos.count; i++) pos.setY(i, world.groundHeight(pos.getX(i), pos.getZ(i)));
    geo.computeVertexNormals();
    return geo;
  }, [world]);
  const grass = useMemo(() => checkerTexture(), []);

  const buildings = useMemo(
    () =>
      world.buildings.map((b) => {
        const shape = new THREE.Shape(b.obstacle.points.map((p) => new THREE.Vector2(p.x, -p.z)));
        // Sink the base 3 m so buildings sit on sloping ground instead of floating above it.
        const geo = new THREE.ExtrudeGeometry(shape, { depth: b.height + 3, bevelEnabled: false });
        geo.rotateX(-Math.PI / 2);
        geo.translate(0, -3, 0);
        return { name: b.name, color: b.color, geo };
      }),
    [world],
  );

  useEffect(
    () => () => {
      terrain.dispose();
      grass.dispose();
      buildings.forEach((b) => b.geo.dispose());
    },
    [terrain, grass, buildings],
  );

  const sun = useRef<THREE.DirectionalLight>(null);
  const sunTarget = useMemo(() => new THREE.Object3D(), []);
  useFrame(() => {
    const l = sun.current;
    if (!l) return;
    const { x, y, z } = usePlayerStore.getState().position;
    // Snap to a coarse grid so the shadow map doesn't shimmer as the player moves.
    const gx = Math.round(x / 2) * 2;
    const gz = Math.round(z / 2) * 2;
    l.position.set(gx + SUN_OFFSET.x, y + SUN_OFFSET.y, gz + SUN_OFFSET.z);
    sunTarget.position.set(gx, y, gz);
    sunTarget.updateMatrixWorld();
  });

  return (
    <>
      <hemisphereLight args={['#dff1ff', '#7a9a5a', 0.9]} />
      <directionalLight
        ref={sun}
        intensity={2.2}
        target={sunTarget}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-SHADOW_EXTENT}
        shadow-camera-right={SHADOW_EXTENT}
        shadow-camera-top={SHADOW_EXTENT}
        shadow-camera-bottom={-SHADOW_EXTENT}
        shadow-camera-near={1}
        shadow-camera-far={200}
        shadow-bias={-0.0005}
        shadow-normalBias={0.05}
      />
      <primitive object={sunTarget} />
      <mesh geometry={terrain} receiveShadow>
        <meshStandardMaterial map={grass} />
      </mesh>
      {buildings.map((b) => (
        <mesh key={b.name} geometry={b.geo} castShadow receiveShadow>
          <meshStandardMaterial color={b.color} />
        </mesh>
      ))}
    </>
  );
}
