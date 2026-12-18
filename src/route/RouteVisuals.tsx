import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { WorldQuery } from '../world/WorldQuery';
import { usePlayerStore } from '../player/playerStore';
import { reducedMotionNow } from '../ui/settings/settingsStore';
import { buildRibbon } from './ribbon';
import { useRouteStore } from './routeStore';
import { routeRuntime } from './runtime';

const RED = new THREE.Color('#e31837');
const GOLD = new THREE.Color('#ffc72c');

const RIBBON_VERT = /* glsl */ `
attribute float aDist;
attribute float aSide;
attribute vec2 aNormal;
uniform float uHalf;
varying float vDist;
varying float vSide;
varying float vView;
void main() {
  vDist = aDist;
  vSide = aSide;
  // Keep the ribbon readable from far away (overview): widen and lift it with camera distance.
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = length(mv.xyz);
  float extra = max(0.0, d * 0.007 - uHalf);
  vec3 p = position + vec3(aNormal.x, 0.0, aNormal.y) * extra + vec3(0.0, d * 0.002, 0.0);
  vView = d;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const RIBBON_FRAG = /* glsl */ `
uniform float uTime;
uniform float uStart;
uniform vec3 uRed;
uniform vec3 uGold;
varying float vDist;
varying float vSide;
varying float vView;
void main() {
  float behind = vDist - uStart;
  if (behind < -0.5) discard;
  float edge = abs(vSide);
  // Chevrons: bands whose phase lags towards the edges, so their tips point along the route.
  float p = fract(vDist / 3.0 - uTime * 0.7 + edge * 0.38);
  float chevron = smoothstep(0.0, 0.06, p) * (1.0 - smoothstep(0.26, 0.34, p));
  float core = 1.0 - smoothstep(0.55, 1.0, edge);
  vec3 base = mix(uRed, uRed * 1.35 + 0.08, core);
  vec3 col = mix(base, uGold, chevron * (0.35 + 0.65 * core));
  float alpha = (1.0 - smoothstep(0.78, 1.0, edge)) * (0.55 + 0.4 * core + 0.3 * chevron);
  // Fade in over the first metres ahead of the player so it does not poke through the character.
  alpha *= smoothstep(-0.5, 2.5, behind);
  // Fade out right under a low camera (bike, steep zoom) so it never reads as a solid slab.
  alpha *= smoothstep(1.5, 5.0, vView);
  gl_FragColor = vec4(col, min(alpha, 0.95));
}`;

const BEAM_VERT = /* glsl */ `
varying float vH;
void main() {
  vH = uv.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const BEAM_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColor;
varying float vH;
void main() {
  float a = (1.0 - vH) * 0.55 * (0.85 + 0.15 * sin(uTime * 3.0 + vH * 8.0));
  gl_FragColor = vec4(uColor, a);
}`;

function createRibbonMaterial() {
  const material = new THREE.ShaderMaterial({
    vertexShader: RIBBON_VERT,
    fragmentShader: RIBBON_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: {
      uTime: { value: 0 },
      uStart: { value: 0 },
      uHalf: { value: 1.2 },
      uRed: { value: RED },
      uGold: { value: GOLD },
    },
  });
  return {
    material,
    set(time: number, start: number) {
      material.uniforms.uTime!.value = time;
      material.uniforms.uStart!.value = start;
    },
  };
}

function createBeamMaterial() {
  const material = new THREE.ShaderMaterial({
    vertexShader: BEAM_VERT,
    fragmentShader: BEAM_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: GOLD } },
  });
  return {
    material,
    setTime(time: number) {
      material.uniforms.uTime!.value = time;
    },
  };
}

/** Draped ribbon: one draw call. */
function Ribbon({ world }: { world: WorldQuery }) {
  const route = useRouteStore((s) => s.route);
  const ribbonMat = useMemo(() => createRibbonMaterial(), []);
  const geometry = useMemo(() => {
    if (!route) return null;
    const r = buildRibbon(route.polyline, (x, z) => world.groundHeight(x, z));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(r.positions, 3));
    g.setAttribute('aDist', new THREE.BufferAttribute(r.dist, 1));
    g.setAttribute('aSide', new THREE.BufferAttribute(r.side, 1));
    g.setAttribute('aNormal', new THREE.BufferAttribute(r.normal, 2));
    g.setIndex(new THREE.BufferAttribute(r.indices, 1));
    g.computeBoundingSphere();
    return g;
  }, [route, world]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => () => ribbonMat.material.dispose(), [ribbonMat]);

  const shown = useRef(0);
  const version = useRef(-1);
  useFrame((state, delta) => {
    if (version.current !== routeRuntime.routeVersion) {
      version.current = routeRuntime.routeVersion;
      shown.current = routeRuntime.along;
    }
    // Ease towards the 10 Hz tracker value so the trimming glides.
    shown.current += (routeRuntime.along - shown.current) * Math.min(1, delta * 12);
    ribbonMat.set(state.clock.elapsedTime, shown.current);
  });

  if (!geometry) return null;
  return (
    <mesh geometry={geometry} material={ribbonMat.material} frustumCulled={false} renderOrder={5} />
  );
}

/** Tall light beam and bobbing marker at the entrance: two draw calls. */
function Destination({ world }: { world: WorldQuery }) {
  const route = useRouteStore((s) => s.route);
  const end = route?.polyline[route.polyline.length - 1];
  const marker = useRef<THREE.Mesh>(null);
  const group = useRef<THREE.Group>(null);
  const beamMesh = useRef<THREE.Mesh>(null);
  const beam = useMemo(() => createBeamMaterial(), []);
  useEffect(() => () => beam.material.dispose(), [beam]);
  useFrame((state) => {
    beam.setTime(state.clock.elapsedTime);
    const g = group.current;
    if (g) {
      // Grow with camera distance so the beacon stays visible in the overview.
      const k = Math.min(18, Math.max(1, state.camera.position.distanceTo(g.position) / 160));
      beamMesh.current?.scale.set(Math.min(k, 3), 1, Math.min(k, 3));
      marker.current?.scale.setScalar(Math.min(k, 12));
    }
    const m = marker.current;
    if (m) {
      const still = reducedMotionNow();
      m.position.y = 7 + (still ? 0 : Math.sin(state.clock.elapsedTime * 2.2) * 0.6);
      m.rotation.y = still ? 0.6 : state.clock.elapsedTime * 1.4;
    }
  });
  if (!end) return null;
  const y = world.groundHeight(end[0], end[1]);
  return (
    <group ref={group} position={[end[0], y, end[1]]}>
      <mesh ref={beamMesh} position={[0, 45, 0]} material={beam.material} frustumCulled={false}>
        <cylinderGeometry args={[1.1, 1.6, 90, 24, 1, true]} />
      </mesh>
      <mesh ref={marker} position={[0, 7, 0]}>
        <octahedronGeometry args={[1.3, 0]} />
        <meshBasicMaterial color="#ffc72c" />
      </mesh>
    </group>
  );
}

const CONFETTI_COUNT = 220;
const CONFETTI_LIFE = 4.5;
const CONFETTI_COLORS = ['#e31837', '#ffc72c', '#ffffff', '#ff6b81'].map((c) => new THREE.Color(c));

/** Confetti burst around the player when they arrive: one draw call, only while it lasts. */
function Confetti() {
  const status = useRouteStore((s) => s.status);
  const pts = useRef<THREE.Points>(null);
  const sim = useRef({ age: 99, vel: new Float32Array(CONFETTI_COUNT * 3) });
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CONFETTI_COUNT * 3), 3));
    const colors = new Float32Array(CONFETTI_COUNT * 3);
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      const c = CONFETTI_COLORS[i % CONFETTI_COLORS.length]!;
      colors.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useEffect(() => {
    if (status !== 'arrived' || reducedMotionNow()) return; // no confetti with reduced motion
    const p = usePlayerStore.getState().position;
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const v = sim.current.vel;
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 2.5;
      pos.setXYZ(i, p.x + Math.cos(a) * r, p.y + 1.5, p.z + Math.sin(a) * r);
      const out = 2 + Math.random() * 5;
      v[i * 3] = Math.cos(a) * out;
      v[i * 3 + 1] = 7 + Math.random() * 7;
      v[i * 3 + 2] = Math.sin(a) * out;
    }
    pos.needsUpdate = true;
    sim.current.age = 0;
    geometry.computeBoundingSphere();
  }, [status, geometry]);

  useFrame((state, delta) => {
    const s = sim.current;
    const m = pts.current;
    if (!m) return;
    if (s.age > CONFETTI_LIFE) {
      m.visible = false;
      return;
    }
    m.visible = true;
    const dt = Math.min(delta, 0.25); // real-time down to 4 fps
    s.age += dt;
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < CONFETTI_COUNT; i++) {
      s.vel[i * 3 + 1]! -= 9 * dt;
      // Air drag and flutter make it float like paper.
      s.vel[i * 3] = s.vel[i * 3]! * (1 - 1.5 * dt) + Math.sin(t * 3 + i) * 0.6 * dt;
      s.vel[i * 3 + 2] = s.vel[i * 3 + 2]! * (1 - 1.5 * dt) + Math.cos(t * 2.7 + i) * 0.6 * dt;
      if (s.vel[i * 3 + 1]! < -2.2) s.vel[i * 3 + 1] = -2.2;
      pos.setXYZ(
        i,
        pos.getX(i) + s.vel[i * 3]! * dt,
        pos.getY(i) + s.vel[i * 3 + 1]! * dt,
        pos.getZ(i) + s.vel[i * 3 + 2]! * dt,
      );
    }
    pos.needsUpdate = true;
    (m.material as THREE.PointsMaterial).opacity = Math.min(1, (CONFETTI_LIFE - s.age) * 1.5);
  });

  return (
    <points ref={pts} geometry={geometry} frustumCulled={false} visible={false}>
      <pointsMaterial size={0.25} vertexColors transparent depthWrite={false} />
    </points>
  );
}

/** Everything the route adds to the 3D scene. */
export function RouteVisuals({ world }: { world: WorldQuery }) {
  const status = useRouteStore((s) => s.status);
  const showRoute = status === 'navigating';
  return (
    <>
      {showRoute && <Ribbon world={world} />}
      {showRoute && <Destination world={world} />}
      <Confetti />
    </>
  );
}
