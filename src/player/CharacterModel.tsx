import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CHARACTERS, CHARACTER_SCALE, characterUrl } from './characters';
import { cameraState } from './cameraState';
import { dampFactor } from './movement';
import { usePlayerStore } from './playerStore';
import { riderLegs } from './riderFeet';
import { RIDE, riderPose } from './riderPose';
import type { BoneOffset } from './riderPose';

/** Per-frame animation inputs, written by the controller and read here. */
export interface AnimInput {
  speed: number;
  grounded: boolean;
  vy: number;
  /** Increments each time a jump starts, so the jump clip restarts. */
  jumpCount: number;
  /** Seated on the bike: the idle clip plus the riding pose (`riderPose.ts`) instead of walking. */
  riding?: boolean;
  /** Bike crank angle (rad, signed): the legs pedal with it, backwards when reversing. */
  crank?: number;
}

const RIDE_BLEND_RATE = 8; // 1/s
type LimbName = 'torso' | 'head' | 'armLeft' | 'armRight' | 'legLeft' | 'legRight';
const LIMB_BONES: Record<LimbName, string> = {
  torso: 'torso',
  head: 'head',
  armLeft: 'arm-left',
  armRight: 'arm-right',
  legLeft: 'leg-left',
  legRight: 'leg-right',
};
const LIMBS = Object.keys(LIMB_BONES) as LimbName[];
const poseEuler = new THREE.Euler();
const poseQuat = new THREE.Quaternion();

/** Add a pitch/roll offset to a bone's animated rotation, about its parent's (the body's) axes. */
function addPose(bone: THREE.Object3D | undefined, p: BoneOffset): void {
  if (!bone || (p.x === 0 && p.z === 0)) return;
  poseEuler.set(p.x, 0, p.z, 'XYZ');
  bone.quaternion.premultiply(poseQuat.setFromEuler(poseEuler));
}

type ClipName = 'idle' | 'walk' | 'sprint' | 'jump' | 'fall';
const CLIPS: ClipName[] = ['idle', 'walk', 'sprint', 'jump', 'fall'];
const BLEND_RATE = 10; // 1/s; ≈ 0.2 s crossfades
/**
 * Ground speeds (m/s) the clips look right at, unscaled: a 1.4 m/s walk and a 4 m/s sprint. The
 * game's jog (4.5 m/s) and sprint (9 m/s) play the sprint clip sped up, so the feet keep pace with
 * the ground (see `SPRINT_MAX_SCALE`).
 */
const WALK_CLIP_SPEED = 1.4;
const SPRINT_CLIP_SPEED = 4;
/** Speed at which the blend has fully moved from the walk clip to the (slowed) sprint clip. */
const JOG_BLEND_END = 2.2;
/** Fastest playback of the sprint clip: 9 m/s / 4 m/s, so the full sprint doesn't skate. */
const SPRINT_MAX_SCALE = 2.3;

// Only the chosen character is fetched up front; the others load when picked (the picker warms the HTTP
// cache when it opens, see `prefetchCharacters`).
const chosen = CHARACTERS.find((c) => c.id === usePlayerStore.getState().characterId);
if (chosen) useGLTF.preload(characterUrl(chosen));

/** Set the character's opacity (switching the materials to blended only while it is faded). */
function applyFade(
  root: THREE.Object3D,
  materials: readonly THREE.Material[],
  st: { opacity: number },
  op: number,
): void {
  if (Math.abs(op - st.opacity) <= 0.01 && !(op === 1 && st.opacity !== 1)) return;
  const wasOpaque = st.opacity >= 1;
  const opaque = op >= 1;
  st.opacity = op;
  for (const m of materials) {
    m.opacity = op;
    if (wasOpaque !== opaque) {
      m.transparent = !opaque;
      m.depthWrite = opaque;
      m.needsUpdate = true;
    }
  }
  root.visible = op > 0.02;
}

interface Props {
  characterId: string;
  anim: MutableRefObject<AnimInput>;
}

/** Skinned character with animation blending (crossfades) driven by speed and air state. */
export function CharacterModel({ characterId, anim }: Props) {
  const info = CHARACTERS.find((c) => c.id === characterId) ?? CHARACTERS[0]!;
  const gltf = useGLTF(characterUrl(info));

  const { root, mixer, actions, materials, bones } = useMemo(() => {
    const root = cloneSkinned(gltf.scene) as THREE.Object3D;
    const materials: THREE.Material[] = [];
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        o.castShadow = true;
        o.frustumCulled = false; // skinned bounds don't follow the animation
        // Own copies, so fading this character (camera pressed against it) leaves the cached model alone.
        const own = (m: THREE.Material) => {
          const c = m.clone();
          materials.push(c);
          return c;
        };
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
      }
    });
    const mixer = new THREE.AnimationMixer(root);
    const actions = {} as Record<ClipName, THREE.AnimationAction>;
    for (const name of CLIPS) {
      const clip = THREE.AnimationClip.findByName(gltf.animations, name);
      if (!clip) continue;
      const action = mixer.clipAction(clip);
      action.setEffectiveWeight(name === 'idle' ? 1 : 0);
      action.play();
      actions[name] = action;
    }
    if (actions.jump) {
      actions.jump.setLoop(THREE.LoopOnce, 1);
      actions.jump.clampWhenFinished = true;
    }
    const bones: Partial<Record<LimbName, THREE.Object3D>> = {};
    for (const limb of LIMBS) {
      const bone = root.getObjectByName(LIMB_BONES[limb]);
      if (bone) bones[limb] = bone;
    }
    return { root, mixer, actions, materials, bones };
  }, [gltf]);

  useEffect(() => () => void mixer.stopAllAction(), [mixer]);
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);

  const state = useRef({
    weights: { idle: 1, walk: 0, sprint: 0, jump: 0, fall: 0 },
    jumpCount: 0,
    opacity: 1,
    ride: 0,
    /** Each posed bone's rotation before the riding offset was added (restored next frame). */
    unposed: {} as Partial<Record<LimbName, THREE.Quaternion>>,
  });

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.25);
    const a = anim.current;
    const st = state.current;
    const w = st.weights;

    // Restart the jump clip on each takeoff.
    if (a.jumpCount !== st.jumpCount) {
      st.jumpCount = a.jumpCount;
      actions.jump?.reset().play();
    }

    // Target blend weights.
    const target: Record<ClipName, number> = { idle: 0, walk: 0, sprint: 0, jump: 0, fall: 0 };
    if (a.riding) {
      // Seated: no walk cycle (the legs pedal, see below).
      target.idle = 1;
    } else if (!a.grounded) {
      const jumpDone = !actions.jump || actions.jump.time >= actions.jump.getClip().duration - 0.02;
      if (a.vy > 0.5 && !jumpDone) target.jump = 1;
      else target.fall = 1;
    } else if (a.speed < 0.15) {
      target.idle = 1;
    } else if (a.speed <= WALK_CLIP_SPEED) {
      const t = a.speed / WALK_CLIP_SPEED;
      target.idle = 1 - t;
      target.walk = t;
    } else if (a.speed < JOG_BLEND_END) {
      const t = (a.speed - WALK_CLIP_SPEED) / (JOG_BLEND_END - WALK_CLIP_SPEED);
      target.walk = 1 - t;
      target.sprint = t;
    } else {
      target.sprint = 1;
    }

    const k = dampFactor(BLEND_RATE, dt);
    for (const name of CLIPS) {
      w[name] += (target[name] - w[name]) * k;
      actions[name]?.setEffectiveWeight(Math.max(0, w[name]));
    }
    // Keep foot speed roughly matched to ground speed.
    actions.walk?.setEffectiveTimeScale(Math.min(1.6, Math.max(0.6, a.speed / WALK_CLIP_SPEED)));
    actions.sprint?.setEffectiveTimeScale(
      Math.min(SPRINT_MAX_SCALE, Math.max(0.55, a.speed / SPRINT_CLIP_SPEED)),
    );

    // Fade out when the camera is squeezed right up against the character (never fill the screen).
    applyFade(root, materials, st, cameraState.characterOpacity);

    // Undo last frame's riding offsets first. The mixer only writes a bone whose blended value
    // changed, and the idle clip has no leg channels, so without this the offsets would stack up
    // every frame (the legs spun round while riding at a steady crank angle).
    for (const limb of LIMBS) {
      const saved = st.unposed[limb];
      if (saved) bones[limb]?.quaternion.copy(saved);
    }

    mixer.update(dt);

    // Riding pose on top of the idle clip, blended in and out as the rider gets on and off.
    st.ride += ((a.riding ? 1 : 0) - st.ride) * dampFactor(RIDE_BLEND_RATE, dt);
    const crank = a.crank ?? 0;
    const pose = st.ride > 0.001 ? riderPose(crank, st.ride) : null;
    // The legs have no knees: each one is aimed at its pedal and stretched so the sole stays on it
    // (`riderFeet.ts`), instead of the approximate swing in `riderPose`.
    const legs = pose ? riderLegs(crank, st.ride) : null;
    if (pose && legs) {
      pose.legLeft = { x: legs.left.pitch, z: 0 };
      pose.legRight = { x: legs.right.pitch, z: 0 };
    }
    for (const limb of LIMBS) {
      const bone = bones[limb];
      if (!bone) continue;
      if (pose) {
        (st.unposed[limb] ??= new THREE.Quaternion()).copy(bone.quaternion);
        addPose(bone, pose[limb]);
      } else {
        delete st.unposed[limb];
      }
    }
    // Shorter arms while seated, so the hands end on the grips (the clips never scale the arms).
    const armScale = 1 + (RIDE.armScale - 1) * st.ride;
    bones.armLeft?.scale.setScalar(armScale);
    bones.armRight?.scale.setScalar(armScale);
    // Leg length along the bone (local y): set outright every frame, so nothing accumulates.
    bones.legLeft?.scale.set(1, legs?.left.stretch ?? 1, 1);
    bones.legRight?.scale.set(1, legs?.right.stretch ?? 1, 1);
  });

  // Kenney models already face +Z in their local space, which is our heading 0: no extra rotation.
  return <primitive object={root} scale={CHARACTER_SCALE} />;
}
