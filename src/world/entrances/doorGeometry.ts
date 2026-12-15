/**
 * One small geometry for an entrance: a door (frame, dark glazed panel, step), an awning with
 * posts, and a wheelchair sign. The local frame has the wall at z = 0, +z pointing out of the
 * building, y up and the door centred on x = 0 with its foot at y = 0.
 *
 * Each vertex carries `aPart` (0 door, 1 awning, 2 accessible sign); instances choose which extras
 * they show (see `doorMaterial.ts`), so all entrances of the campus are a single instanced draw.
 */
import * as THREE from 'three';
import { DOOR_HEIGHT, DOOR_WIDTH } from './placement';

export const PART_DOOR = 0;
export const PART_AWNING = 1;
export const PART_ACCESS_SIGN = 2;

export const DOOR_COLOURS = {
  frame: '#f6f1e4',
  panel: '#1b2a52',
  glass: '#2f5aa8',
  step: '#d9d3c4',
  awning: '#e8344e',
  awningPost: '#2a1d3c',
  signBlue: '#1f6fe0',
  signWhite: '#ffffff',
};

type V3 = [number, number, number];

class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  part: number[] = [];
  idx: number[] = [];

  /** A quad or triangle fan with a given outward normal; winding is fixed to match it. */
  face(pts: V3[], n: V3, colour: string, part: number): void {
    const c = new THREE.Color(colour);
    const first = this.pos.length / 3;
    for (const p of pts) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(c.r, c.g, c.b);
      this.part.push(part);
    }
    for (let i = 1; i + 1 < pts.length; i++) {
      const a = pts[0]!;
      const b = pts[i]!;
      const d = pts[i + 1]!;
      const ux = b[0] - a[0];
      const uy = b[1] - a[1];
      const uz = b[2] - a[2];
      const vx = d[0] - a[0];
      const vy = d[1] - a[1];
      const vz = d[2] - a[2];
      const dot =
        (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
      if (dot >= 0) this.idx.push(first, first + i, first + i + 1);
      else this.idx.push(first, first + i + 1, first + i);
    }
  }

  /** Axis-aligned box from (x0,y0,z0) to (x1,y1,z1); the back (z = z0) face is left out. */
  box(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    colour: string,
    part: number,
  ): void {
    this.face(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      [0, 0, 1],
      colour,
      part,
    );
    this.face(
      [
        [x1, y0, z0],
        [x1, y0, z1],
        [x1, y1, z1],
        [x1, y1, z0],
      ],
      [1, 0, 0],
      colour,
      part,
    );
    this.face(
      [
        [x0, y0, z0],
        [x0, y1, z0],
        [x0, y1, z1],
        [x0, y0, z1],
      ],
      [-1, 0, 0],
      colour,
      part,
    );
    this.face(
      [
        [x0, y1, z0],
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
      ],
      [0, 1, 0],
      colour,
      part,
    );
    this.face(
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
      ],
      [0, -1, 0],
      colour,
      part,
    );
  }

  /** A flat regular polygon facing +z. */
  disc(
    cx: number,
    cy: number,
    z: number,
    r: number,
    sides: number,
    colour: string,
    part: number,
  ): void {
    const pts: V3[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z]);
    }
    this.face(pts, [0, 0, 1], colour, part);
  }

  rect(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    z: number,
    colour: string,
    part: number,
  ): void {
    this.face(
      [
        [x0, y0, z],
        [x1, y0, z],
        [x1, y1, z],
        [x0, y1, z],
      ],
      [0, 0, 1],
      colour,
      part,
    );
  }
}

export function buildDoorGeometry(): THREE.BufferGeometry {
  const b = new Builder();
  const C = DOOR_COLOURS;
  const hw = DOOR_WIDTH / 2;
  const H = DOOR_HEIGHT;

  // Door: dark glazed panel set into a light frame (the frame stands proud, so the panel reads as recessed).
  b.rect(-hw + 0.08, 0.04, hw - 0.08, H - 0.08, 0.03, C.panel, PART_DOOR);
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -hw + 0.18 : 0.06;
    b.rect(x0, 0.35, x0 + hw - 0.24, H - 0.3, 0.045, C.glass, PART_DOOR);
  }
  b.box(-hw - 0.06, 0, 0, -hw + 0.1, H, 0.12, C.frame, PART_DOOR);
  b.box(hw - 0.1, 0, 0, hw + 0.06, H, 0.12, C.frame, PART_DOOR);
  b.box(-hw - 0.06, H - 0.1, 0, hw + 0.06, H + 0.06, 0.12, C.frame, PART_DOOR);
  b.box(-hw - 0.15, 0.0, 0, hw + 0.15, 0.1, 0.5, C.step, PART_DOOR);

  // Awning: red canopy with a valance and two posts.
  const aw = 1.65;
  const ay = H + 0.16;
  b.box(-aw, ay, 0, aw, ay + 0.12, 1.6, C.awning, PART_AWNING);
  b.box(-aw, ay - 0.16, 1.5, aw, ay, 1.6, C.awning, PART_AWNING);
  for (const side of [-1, 1])
    b.box(
      side * (aw - 0.12) - 0.04,
      0,
      1.46,
      side * (aw - 0.12) + 0.04,
      ay,
      1.54,
      C.awningPost,
      PART_AWNING,
    );

  // Wheelchair sign: blue plate with a white pictogram (head, back and seat, wheel ring).
  const sx = hw + 0.5;
  const sy = 1.35;
  b.rect(sx - 0.17, sy - 0.17, sx + 0.17, sy + 0.17, 0.03, C.signBlue, PART_ACCESS_SIGN);
  b.rect(sx - 0.05, sy + 0.07, sx + 0.01, sy + 0.13, 0.04, C.signWhite, PART_ACCESS_SIGN);
  b.rect(sx - 0.05, sy - 0.04, sx - 0.01, sy + 0.06, 0.04, C.signWhite, PART_ACCESS_SIGN);
  b.rect(sx - 0.05, sy - 0.04, sx + 0.07, sy, 0.04, C.signWhite, PART_ACCESS_SIGN);
  b.disc(sx, sy - 0.04, 0.04, 0.1, 8, C.signWhite, PART_ACCESS_SIGN);
  b.disc(sx, sy - 0.04, 0.045, 0.068, 8, C.signBlue, PART_ACCESS_SIGN);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(b.part, 1));
  geo.setIndex(b.idx);
  geo.computeBoundingSphere();
  return geo;
}
