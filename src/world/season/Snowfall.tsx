import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { useReducedMotion } from '../../ui/settings/settingsStore';
import { useQualitySettings } from '../quality';
import { useViewStore } from '../viewStore';
import { seasonState } from './seasonState';

const BOX = new THREE.Vector3(44, 26, 44); // volume of flakes that follows the camera

const VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uBox;
uniform vec3 uCam;
uniform float uSize;
attribute vec4 aSeed;
varying float vAlpha;
void main() {
  // Each flake falls and drifts; the volume wraps around the camera, so no flake is ever far away.
  vec3 p = aSeed.xyz * uBox;
  p.y -= uTime * (1.1 + aSeed.w * 0.9);
  p.x += sin(uTime * 0.7 + aSeed.w * 40.0) * 0.6 + uTime * 0.45;
  p.z += cos(uTime * 0.6 + aSeed.w * 25.0) * 0.6;
  vec3 w = uCam - uBox * 0.5 + mod(p - uCam + uBox * 0.5, uBox);
  vec4 mv = viewMatrix * vec4(w, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = -mv.z;
  gl_PointSize = clamp(uSize * (0.6 + aSeed.w * 0.6) / max(d, 0.5), 1.5, 7.0);
  vAlpha = (1.0 - smoothstep(14.0, 22.0, d)) * smoothstep(0.6, 2.0, d);
}`;
const FRAG = /* glsl */ `
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.2, length(c)) * vAlpha;
  if (a < 0.02) discard;
  gl_FragColor = vec4(0.97, 0.98, 1.0, a * 0.9);
}`;

/** Owns the flake material and its uniforms (mutated imperatively each frame). */
class SnowRig {
  readonly uniforms = {
    uTime: { value: 0 },
    uBox: { value: BOX },
    uCam: { value: new THREE.Vector3() },
    uSize: { value: 40 },
  };
  readonly material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    uniforms: this.uniforms,
  });

  /** Flake size in pixels at 1 m distance (about 7 cm flakes), scaled with the canvas height. */
  setSize(heightPx: number): void {
    this.uniforms.uSize.value = 0.07 * heightPx * 0.95;
  }

  update(t: number, cam: THREE.Vector3): void {
    this.uniforms.uTime.value = t;
    this.uniforms.uCam.value.copy(cam);
  }
}

/** Cheap falling snow: one Points draw call, positions computed in the vertex shader around the camera. */
export function Snowfall() {
  const { snowParticles } = useQualitySettings();
  const size = useThree((s) => s.size);
  const active = seasonState.look.snowfall > 0;
  const reduced = useReducedMotion();
  const count = Math.round(snowParticles * seasonState.look.snowfall * (reduced ? 0.25 : 1));

  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const seed = new Float32Array(count * 4);
    let s = 12345;
    const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < count * 4; i++) seed[i] = rnd();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9); // never culled
    return g;
  }, [count]);
  const [rig] = useState(() => new SnowRig());
  const material = rig.material;
  useEffect(
    () => () => {
      geometry.dispose();
    },
    [geometry],
  );
  useEffect(() => () => rig.material.dispose(), [rig]);
  useEffect(() => {
    rig.setSize(size.height);
  }, [rig, size.height]);
  useFrame((state) => rig.update(state.clock.elapsedTime, state.camera.position));

  const overview = useViewStore((s) => s.mode === 'overview');
  if (!active || overview) return null;
  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={50} />;
}
