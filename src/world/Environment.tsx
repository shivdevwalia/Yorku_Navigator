import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { skyLighting, solarPosition, sunDirection } from '../core/sun';
import type { RGB } from '../core/sun';
import { usePlayerStore } from '../player/playerStore';
import type { StylePreset } from './style/stylePreset';
import { lightingState, usePreset } from './style/styleStore';
import { useViewStore } from './viewStore';

/** Half-width (m) of the area around the player covered by the shadow map. */
export const SHADOW_EXTENT = 70;
const SHADOW_MAP_SIZE = 2048;
const LIGHT_DISTANCE = 160;

/** `?time=HH:MM` pins the sun to a local clock time today (handy for screenshots and testing). */
function pinnedTime(): Date | null {
  try {
    const t = new URLSearchParams(window.location.search).get('time');
    const m = t && /^(\d{1,2})(?::(\d{2}))?$/.exec(t);
    if (!m) return null;
    const d = new Date();
    d.setHours(Number(m[1]), Number(m[2] ?? 0), 0, 0);
    return d;
  } catch {
    return null;
  }
}

const rgb = (c: RGB) => new THREE.Color(c[0], c[1], c[2]);

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
  gl_Position.z = gl_Position.w * 0.99999; // always at the far plane
}`;
const SKY_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uDay;
uniform float uTime;
uniform float uBands;
uniform float uClouds;
uniform float uCloudHard;
uniform float uSunGlow;
varying vec3 vDir;
float sHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float sNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), f.x), mix(sHash(i + vec2(0.0, 1.0)), sHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float cloudField(vec2 p) {
  return sNoise(p) * 0.55 + sNoise(p * 2.3 + 7.0) * 0.3 + sNoise(p * 5.1 + 3.0) * 0.15;
}
void main() {
  vec3 dir = normalize(vDir);
  float h = clamp(vDir.y, -0.2, 1.0);
  float t = pow(clamp(h, 0.0, 1.0), 0.55);
  if (uBands > 0.5) t = floor(t * uBands) / uBands; // comic: stepped sky gradient
  vec3 col = mix(uHorizon, uZenith, t);
  // Soft glow around the sun.
  float s = max(dot(dir, uSunDir), 0.0);
  col += uSunColor * (pow(s, 8.0) * 0.18 * uSunGlow + pow(s, 600.0) * 1.2) * uDay;
  // Clouds on a flat layer: soft puffs, or hard-edged comic clouds with a shaded underside.
  if (uClouds > 0.0 && dir.y > 0.03) {
    vec2 p = dir.xz / (dir.y + 0.3) * 1.7 + vec2(uTime * 0.006, 0.0);
    float n = cloudField(p);
    float thr = 0.74 - 0.28 * uClouds;
    float soft = mix(0.16, 0.025, uCloudHard);
    float c = smoothstep(thr - soft, thr + soft, n);
    float under = smoothstep(thr - soft, thr + soft, cloudField(p + vec2(0.0, 0.07)));
    vec3 cloudCol = mix(uHorizon * 1.05 + 0.1, vec3(1.0), uDay);
    cloudCol *= 1.0 - 0.16 * uCloudHard * (c - under * c > 0.0 ? 1.0 : 0.0) - 0.0;
    cloudCol = mix(cloudCol, cloudCol * vec3(0.86, 0.9, 1.0), clamp(c - under, 0.0, 1.0) * uCloudHard);
    float fadeH = smoothstep(0.03, 0.28, dir.y);
    col = mix(col, cloudCol, c * fadeH * (0.55 + 0.4 * uCloudHard));
  }
  col = mix(col, uHorizon * 0.85, smoothstep(0.0, -0.2, vDir.y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Imperative owner of the sky/fog/light state (a plain class: three.js objects are mutated here, not in React). */
class EnvironmentRig {
  readonly fog = new THREE.Fog('#bfdcf2', 200, 900);
  readonly target = new THREE.Object3D();
  readonly skyMaterial = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color('#3f86d6') },
      uHorizon: { value: new THREE.Color('#bfdcf2') },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color('#fff1d6') },
      uDay: { value: 1 },
      uTime: { value: 0 },
      uBands: { value: 0 },
      uClouds: { value: 0 },
      uCloudHard: { value: 0 },
      uSunGlow: { value: 1 },
    },
  });
  readonly pinned = pinnedTime();
  private lastSlot = -1;
  /** Forces a lighting refresh (a new preset, or a time change). */
  invalidate(): void {
    this.lastSlot = -1;
  }

  /** Sky shader look, tone mapping and shadow softness of a style; refreshes the lighting. */
  applyPreset(
    preset: StylePreset,
    renderer: THREE.WebGLRenderer,
    sun: THREE.DirectionalLight | null,
  ) {
    const u = this.skyMaterial.uniforms;
    u.uBands!.value = preset.sky.bands;
    u.uClouds!.value = preset.sky.clouds;
    u.uCloudHard!.value = preset.sky.cloudHard;
    u.uSunGlow!.value = preset.sky.sunGlow;
    renderer.toneMapping =
      preset.toneMapping === 'aces'
        ? THREE.ACESFilmicToneMapping
        : preset.toneMapping === 'neutral'
          ? THREE.NeutralToneMapping
          : THREE.NoToneMapping;
    renderer.toneMappingExposure = preset.exposure;
    if (sun) {
      sun.shadow.radius = preset.shadowRadius;
      sun.shadow.normalBias = preset.shadowNormalBias;
    }
    this.invalidate();
  }
  private readonly lightDir = new THREE.Vector3(0.4, 0.8, 0.3);

  attach(scene: THREE.Scene): void {
    scene.fog = this.fog;
    scene.add(this.target);
  }

  detach(scene: THREE.Scene): void {
    scene.fog = null;
    scene.remove(this.target);
  }

  dispose(): void {
    this.skyMaterial.dispose();
  }

  update(
    delta: number,
    camera: THREE.Camera,
    sky: THREE.Object3D | null,
    sun: THREE.DirectionalLight | null,
    hemi: THREE.HemisphereLight | null,
    preset: StylePreset,
    elapsed: number,
  ): void {
    const now = this.pinned ?? new Date();
    const slot = Math.floor(now.getTime() / 15000); // recompute the sun every 15 s
    if (slot !== this.lastSlot && sun && hemi) {
      this.lastSlot = slot;
      const pos = solarPosition(now);
      const lighting = skyLighting(pos.altitude, preset.lighting);
      lightingState.windowGlow = lighting.windowGlow;
      const dir = sunDirection(pos);
      // Light direction: the sun by day; by night a moon opposite it. Never below the minimum elevation.
      const az = lighting.day > 0.02 ? pos.azimuth : pos.azimuth + Math.PI;
      const e = lighting.lightElevation;
      this.lightDir.set(Math.sin(az) * Math.cos(e), Math.sin(e), -Math.cos(az) * Math.cos(e));
      sun.color.copy(rgb(lighting.lightColor));
      sun.intensity = lighting.lightIntensity;
      hemi.color.copy(rgb(lighting.hemiSky));
      hemi.groundColor.copy(rgb(lighting.hemiGround));
      hemi.intensity = lighting.hemiIntensity;
      const u = this.skyMaterial.uniforms;
      u.uZenith!.value.copy(rgb(lighting.skyZenith));
      u.uHorizon!.value.copy(rgb(lighting.skyHorizon));
      u.uSunColor!.value.copy(rgb(lighting.lightColor));
      u.uDay!.value = lighting.day;
      u.uSunDir!.value.set(dir.x, dir.y, dir.z);
      this.fog.color.copy(rgb(lighting.fogColor));
    }

    this.skyMaterial.uniforms.uTime!.value = elapsed;

    // Fog: close in on the ground, off in the overview so the whole campus is visible.
    const overview = useViewStore.getState().mode === 'overview';
    const wantNear = overview ? 4000 : 220;
    const wantFar = overview ? 9000 : 1000;
    const k = 1 - Math.exp(-delta * 4);
    this.fog.near += (wantNear - this.fog.near) * k;
    this.fog.far += (wantFar - this.fog.far) * k;

    if (sky) sky.position.copy(camera.position); // the sky dome follows the camera

    // The shadow light follows the player on a coarse grid so the shadow map doesn't shimmer.
    if (sun) {
      const p = usePlayerStore.getState().position;
      const gx = Math.round(p.x / 4) * 4;
      const gz = Math.round(p.z / 4) * 4;
      const ld = this.lightDir;
      this.target.position.set(gx, p.y, gz);
      this.target.updateMatrixWorld();
      sun.position.set(
        gx + ld.x * LIGHT_DISTANCE,
        p.y + ld.y * LIGHT_DISTANCE,
        gz + ld.z * LIGHT_DISTANCE,
      );
    }
  }
}

/**
 * Sky dome, hemisphere light, one shadow-casting sun/moon that follows the player, and fog, all driven
 * by the real sun position over Keele campus at the current time.
 */
export function Environment() {
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const sky = useRef<THREE.Mesh>(null);
  const gl = useThree((s) => s.gl);
  const preset = usePreset();
  const [rig] = useState(() => new EnvironmentRig());

  // A new style: sky shader look, tone mapping, shadow softness, and a fresh lighting pass.
  useEffect(() => {
    rig.applyPreset(preset, gl, sun.current);
  }, [preset, rig, gl]);

  useEffect(() => {
    rig.attach(scene);
    return () => {
      rig.detach(scene);
      rig.dispose();
    };
  }, [scene, rig]);

  useFrame((state, delta) => {
    rig.update(
      delta,
      camera,
      sky.current,
      sun.current,
      hemi.current,
      preset,
      state.clock.elapsedTime,
    );
  });

  return (
    <>
      <mesh
        ref={sky}
        renderOrder={-10}
        frustumCulled={false}
        scale={3000}
        material={rig.skyMaterial}
      >
        <sphereGeometry args={[1, 24, 16]} />
      </mesh>
      <hemisphereLight ref={hemi} args={['#cfe8ff', '#8aa468', 0.9]} />
      <directionalLight
        ref={sun}
        target={rig.target}
        castShadow
        intensity={2.2}
        shadow-mapSize={[SHADOW_MAP_SIZE, SHADOW_MAP_SIZE]}
        shadow-camera-left={-SHADOW_EXTENT}
        shadow-camera-right={SHADOW_EXTENT}
        shadow-camera-top={SHADOW_EXTENT}
        shadow-camera-bottom={-SHADOW_EXTENT}
        shadow-camera-near={1}
        shadow-camera-far={LIGHT_DISTANCE + 160}
        shadow-bias={-0.0005}
        shadow-normalBias={0.14}
      />
    </>
  );
}
