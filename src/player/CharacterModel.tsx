import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { MutableRefObject } from 'react';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CHARACTERS, CHARACTER_SCALE, characterUrl } from './characters';
import { RUN_SPEED, WALK_SPEED, dampFactor } from './movement';
import { usePlayerStore } from './playerStore';

/** Per-frame animation inputs, written by the controller and read here. */
export interface AnimInput {
  speed: number;
  grounded: boolean;
  vy: number;
  /** Increments each time a jump starts, so the jump clip restarts. */
  jumpCount: number;
}

type ClipName = 'idle' | 'walk' | 'sprint' | 'jump' | 'fall';
const CLIPS: ClipName[] = ['idle', 'walk', 'sprint', 'jump', 'fall'];
const BLEND_RATE = 10; // 1/s; ≈ 0.2 s crossfades

// Only the chosen character is fetched up front; the others load when picked (the picker warms the HTTP
// cache when it opens, see `prefetchCharacters`).
const chosen = CHARACTERS.find((c) => c.id === usePlayerStore.getState().characterId);
if (chosen) useGLTF.preload(characterUrl(chosen));

interface Props {
  characterId: string;
  anim: MutableRefObject<AnimInput>;
}

/** Skinned character with animation blending (crossfades) driven by speed and air state. */
export function CharacterModel({ characterId, anim }: Props) {
  const info = CHARACTERS.find((c) => c.id === characterId) ?? CHARACTERS[0]!;
  const gltf = useGLTF(characterUrl(info));

  const { root, mixer, actions } = useMemo(() => {
    const root = cloneSkinned(gltf.scene) as THREE.Object3D;
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.frustumCulled = false; // skinned bounds don't follow the animation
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
    return { root, mixer, actions };
  }, [gltf]);

  useEffect(() => () => void mixer.stopAllAction(), [mixer]);

  const state = useRef({
    weights: { idle: 1, walk: 0, sprint: 0, jump: 0, fall: 0 },
    jumpCount: 0,
  });

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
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
    if (!a.grounded) {
      const jumpDone = !actions.jump || actions.jump.time >= actions.jump.getClip().duration - 0.02;
      if (a.vy > 0.5 && !jumpDone) target.jump = 1;
      else target.fall = 1;
    } else if (a.speed < 0.15) {
      target.idle = 1;
    } else if (a.speed <= WALK_SPEED) {
      const t = a.speed / WALK_SPEED;
      target.idle = 1 - t;
      target.walk = t;
    } else if (a.speed < RUN_SPEED) {
      const t = (a.speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED);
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
    actions.walk?.setEffectiveTimeScale(Math.min(1.5, Math.max(0.6, a.speed / WALK_SPEED)));
    actions.sprint?.setEffectiveTimeScale(Math.min(1.6, Math.max(0.8, a.speed / RUN_SPEED)));

    mixer.update(dt);
  });

  // Kenney models already face +Z in their local space, which is our heading 0: no extra rotation.
  return <primitive object={root} scale={CHARACTER_SCALE} />;
}
