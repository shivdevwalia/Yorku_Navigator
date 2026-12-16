/**
 * Low-poly geometry for the ambient life: a pedestrian, a bus, a car and a gull. Every vertex has
 * `aPart = (swing, pivotY, tintAmount, flap)` read by the life material (see `lifeMaterial.ts`):
 * limbs swing around a pivot height, `tintAmount` says how much of the per-instance colour applies,
 * and `flap` lifts wing tips. All meshes face +z with their feet/wheels at y = 0.
 */
import * as THREE from 'three';

type RGB = readonly [number, number, number];
type Part = readonly [swing: number, pivotY: number, tint: number, flap: number];
const STATIC: Part = [0, 0, 0, 0];

class Builder {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly part: number[] = [];

  tri(p: readonly number[], n: readonly number[], color: RGB, parts: Part[]): void {
    for (let i = 0; i < 3; i++) {
      this.pos.push(p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!);
      this.nor.push(n[0]!, n[1]!, n[2]!);
      this.col.push(color[0], color[1], color[2]);
      this.part.push(...parts[i]!);
    }
  }

  /** Axis-aligned box centred at (cx, cy, cz). */
  box(
    c: readonly [number, number, number],
    size: readonly [number, number, number],
    color: RGB,
    part: Part = STATIC,
  ): void {
    const [cx, cy, cz] = c;
    const [hx, hy, hz] = [size[0] / 2, size[1] / 2, size[2] / 2];
    const faces: { n: [number, number, number]; v: number[][] }[] = [
      {
        n: [0, 1, 0],
        v: [
          [-1, 1, -1],
          [-1, 1, 1],
          [1, 1, 1],
          [1, 1, -1],
        ],
      },
      {
        n: [0, -1, 0],
        v: [
          [-1, -1, 1],
          [-1, -1, -1],
          [1, -1, -1],
          [1, -1, 1],
        ],
      },
      {
        n: [0, 0, 1],
        v: [
          [-1, -1, 1],
          [1, -1, 1],
          [1, 1, 1],
          [-1, 1, 1],
        ],
      },
      {
        n: [0, 0, -1],
        v: [
          [1, -1, -1],
          [-1, -1, -1],
          [-1, 1, -1],
          [1, 1, -1],
        ],
      },
      {
        n: [1, 0, 0],
        v: [
          [1, -1, 1],
          [1, -1, -1],
          [1, 1, -1],
          [1, 1, 1],
        ],
      },
      {
        n: [-1, 0, 0],
        v: [
          [-1, -1, -1],
          [-1, -1, 1],
          [-1, 1, 1],
          [-1, 1, -1],
        ],
      },
    ];
    for (const f of faces) {
      const w = f.v.map((v) => [cx + v[0]! * hx, cy + v[1]! * hy, cz + v[2]! * hz]);
      const p = (i: number) => w[i]!;
      this.tri([...p(0), ...p(1), ...p(2)], f.n, color, [part, part, part]);
      this.tri([...p(0), ...p(2), ...p(3)], f.n, color, [part, part, part]);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 4));
    return g;
  }
}

/** Adds the per-instance (r, g, b, phase) attribute and returns it for filling. */
export function addInstanceTint(g: THREE.BufferGeometry, capacity: number): Float32Array {
  const arr = new Float32Array(capacity * 4);
  g.setAttribute('aTint', new THREE.InstancedBufferAttribute(arr, 4));
  return arr;
}

const DARK: RGB = [0.18, 0.18, 0.22];
const SKIN: RGB = [0.93, 0.74, 0.58];
const HAIR: RGB = [0.16, 0.12, 0.1];

/** A ~1.65 m person: legs and arms swing, shirt takes the instance colour. */
export function buildPersonGeometry(): THREE.BufferGeometry {
  const b = new Builder();
  b.box([-0.1, 0.4, 0], [0.17, 0.8, 0.2], DARK, [0.65, 0.8, 0, 0]);
  b.box([0.1, 0.4, 0], [0.17, 0.8, 0.2], DARK, [-0.65, 0.8, 0, 0]);
  b.box([0, 1.1, 0], [0.42, 0.6, 0.24], [1, 1, 1], [0, 0, 1, 0]);
  b.box([-0.27, 1.08, 0], [0.1, 0.55, 0.13], [1, 1, 1], [-0.55, 1.35, 1, 0]);
  b.box([0.27, 1.08, 0], [0.1, 0.55, 0.13], [1, 1, 1], [0.55, 1.35, 1, 0]);
  b.box([0, 1.52, 0], [0.22, 0.24, 0.22], SKIN);
  b.box([0, 1.66, -0.01], [0.24, 0.08, 0.24], HAIR);
  return b.build();
}

const WHEEL: RGB = [0.08, 0.08, 0.09];
const GLASS: RGB = [0.22, 0.3, 0.4];

/** Generic TTC-style bus (red and white, no logos), 11 m long, facing +z. */
export function buildBusGeometry(): THREE.BufferGeometry {
  const b = new Builder();
  const L = 11;
  b.box([0, 1.05, 0], [2.5, 1.1, L], [0.78, 0.1, 0.12]);
  b.box([0, 2.0, 0], [2.54, 0.9, L - 0.6], GLASS);
  b.box([0, 2.0, L / 2 - 0.15], [2.4, 0.9, 0.2], GLASS);
  b.box([0, 2.7, 0], [2.5, 0.5, L], [0.96, 0.96, 0.96]);
  for (const x of [-1.2, 1.2]) for (const z of [-3.6, 3.4]) b.box([x, 0.5, z], [0.3, 1, 1], WHEEL);
  return b.build();
}

/** A small car (body takes the instance colour), 4.2 m long, facing +z. */
export function buildCarGeometry(): THREE.BufferGeometry {
  const b = new Builder();
  b.box([0, 0.68, 0], [1.8, 0.6, 4.2], [1, 1, 1], [0, 0, 1, 0]);
  b.box([0, 1.22, -0.2], [1.6, 0.5, 2.2], GLASS);
  b.box([0, 1.52, -0.2], [1.5, 0.08, 2.0], [1, 1, 1], [0, 0, 1, 0]);
  for (const x of [-0.85, 0.85])
    for (const z of [-1.3, 1.3]) b.box([x, 0.35, z], [0.25, 0.7, 0.7], WHEEL);
  return b.build();
}

/** A gull with a 2.2 m wingspan (at scale 2): a body triangle and two flapping wings. */
export function buildBirdGeometry(): THREE.BufferGeometry {
  const b = new Builder();
  const white: RGB = [0.95, 0.95, 0.95];
  const tip: RGB = [0.35, 0.35, 0.4];
  const up = [0, 1, 0];
  const root: Part = STATIC;
  const flap: Part = [0, 0, 0, 0.3];
  b.tri([0, 0, 0.4, 0.09, 0, -0.25, -0.09, 0, -0.25], up, white, [root, root, root]);
  b.tri([-0.09, 0, 0.1, -0.09, 0, -0.18, -0.7, 0, -0.05], up, tip, [root, root, flap]);
  b.tri([0.09, 0, -0.18, 0.09, 0, 0.1, 0.7, 0, -0.05], up, tip, [root, root, flap]);
  return b.build();
}
