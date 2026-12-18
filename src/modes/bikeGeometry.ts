import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WHEEL_RADIUS } from './bike';
import { CRANK, crankArmAngle, pedalOffset } from './bikeCrank';
import type { CrankSide } from './bikeCrank';

/** Half the wheelbase: wheels sit at z = ±this, y = WHEEL_RADIUS (the bike faces +z). */
export const WHEEL_Z = 0.55;

const RED = new THREE.Color('#e31837');
const DARK = new THREE.Color('#2a2a30');
const SEAT = new THREE.Color('#1c1c20');
const SILVER = new THREE.Color('#c9ccd2');

function paint(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const n = g.attributes.position!.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Stylized tubes are drawn thicker than a real bike's so the frame reads from behind (MODE-14). */
const TUBE_THICKEN = 1.7;

/** A tube from `a` to `b`. */
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, c: THREE.Color): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const rr = r * TUBE_THICKEN;
  const g = new THREE.CylinderGeometry(rr, rr, len, 6, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    b.clone().sub(a).normalize(),
  );
  g.applyQuaternion(q);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return paint(g.toNonIndexed(), c);
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * The moving part of the frame geometry: the last `count` vertices are the crank arms and pedals,
 * stored here at rest (arm pointing up) relative to the bottom bracket. `poseCranks` rewrites just
 * that range, so the bike stays one draw call.
 */
export interface CrankVertices {
  start: number;
  count: number;
  /** Rest positions relative to the bottom bracket (pedals: relative to their own centre). */
  rest: Float32Array;
  restNormal: Float32Array;
  /** Per vertex: side (+1 left / −1 right). */
  side: Int8Array;
  /** Per vertex: 1 = pedal (translates, stays level), 0 = crank arm (rotates). */
  pedal: Uint8Array;
}

/** Crank arm (pointing up from the bottom bracket) and pedal, at rest, relative to the bottom bracket. */
function crankParts(side: CrankSide): { arm: THREE.BufferGeometry; pedal: THREE.BufferGeometry } {
  const x = side * CRANK.armX;
  const arm = tube(v(x, 0, 0), v(x, CRANK.length, 0), 0.013, SILVER);
  const pedal = paint(new THREE.BoxGeometry(0.1, 0.03, 0.12).toNonIndexed(), DARK);
  return { arm, pedal };
}

/**
 * Frame, fork, handlebars, saddle, cranks and pedals: one draw call, ~700 triangles. The cranks and
 * pedals are the last vertices (`userData.cranks`, a `CrankVertices`) and are posed by `poseCranks`.
 */
export function buildFrameGeometry(): THREE.BufferGeometry {
  const hub = WHEEL_RADIUS;
  const bb = v(0, CRANK.bbY, CRANK.bbZ); // bottom bracket
  const seatTop = v(0, 0.86, -0.18);
  const headBottom = v(0, 0.62, 0.42);
  const headTop = v(0, 0.92, 0.38);
  const rear = v(0, hub, -WHEEL_Z);
  const front = v(0, hub, WHEEL_Z);
  const parts = [
    tube(bb, seatTop, 0.025, RED), // seat tube
    tube(bb, headBottom, 0.03, RED), // down tube
    tube(seatTop, headTop, 0.025, RED), // top tube
    tube(rear, bb, 0.018, RED), // chain stay
    tube(rear, seatTop, 0.018, RED), // seat stay
    tube(front, headBottom, 0.022, SILVER), // fork
    tube(headBottom, headTop, 0.028, SILVER), // head tube
    tube(headTop, v(0, 0.98, 0.36), 0.02, SILVER), // stem
    tube(v(-0.28, 1.0, 0.34), v(0.28, 1.0, 0.34), 0.017, DARK), // handlebars
    tube(seatTop, v(0, 0.92, -0.2), 0.016, SILVER), // seat post
    tube(v(-0.13, bb.y, bb.z), v(0.13, bb.y, bb.z), 0.014, SILVER), // crank axle
  ];
  const saddle = new THREE.BoxGeometry(0.16, 0.05, 0.3).toNonIndexed();
  saddle.translate(0, 0.94, -0.2);
  parts.push(paint(saddle, SEAT));
  for (const side of [-1, 1]) {
    const grip = new THREE.CylinderGeometry(0.024, 0.024, 0.1, 6).toNonIndexed();
    grip.rotateZ(Math.PI / 2);
    grip.translate(side * 0.3, 1.0, 0.34);
    parts.push(paint(grip, DARK));
  }
  // The moving parts go last, so they are one contiguous vertex range.
  const staticCount = parts.reduce((n, g) => n + g.attributes.position!.count, 0);
  const sides: number[] = [];
  const pedals: number[] = [];
  for (const side of [1, -1] as const) {
    const { arm, pedal } = crankParts(side);
    for (const [g, isPedal] of [
      [arm, 0],
      [pedal, 1],
    ] as const) {
      parts.push(g);
      for (let i = 0; i < g.attributes.position!.count; i++) {
        sides.push(side);
        pedals.push(isPedal);
      }
    }
  }
  const merged = mergeGeometries(parts, false)!;
  merged.computeVertexNormals();

  const count = sides.length;
  const pos = merged.attributes.position as THREE.BufferAttribute;
  const nor = merged.attributes.normal as THREE.BufferAttribute;
  const cranks: CrankVertices = {
    start: staticCount,
    count,
    rest: new Float32Array(count * 3),
    restNormal: new Float32Array(count * 3),
    side: Int8Array.from(sides),
    pedal: Uint8Array.from(pedals),
  };
  for (let i = 0; i < count; i++) {
    const k = staticCount + i;
    // Pedals are built centred on the origin; arms start at the bottom bracket (the origin).
    cranks.rest[i * 3] = pos.getX(k);
    cranks.rest[i * 3 + 1] = pos.getY(k);
    cranks.rest[i * 3 + 2] = pos.getZ(k);
    cranks.restNormal[i * 3] = nor.getX(k);
    cranks.restNormal[i * 3 + 1] = nor.getY(k);
    cranks.restNormal[i * 3 + 2] = nor.getZ(k);
  }
  merged.userData.cranks = cranks;
  poseCranks(merged, 0);
  return merged;
}

/**
 * Turn the cranks to the rider's crank angle (`bikeCrankAngle`): the arms rotate about the bottom
 * bracket, the pedals follow the arm ends and stay level. Rewrites only the crank vertex range.
 */
export function poseCranks(geo: THREE.BufferGeometry, crank: number): void {
  const c = geo.userData.cranks as CrankVertices | undefined;
  if (!c) return;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const pa = pos.array as Float32Array;
  const na = nor.array as Float32Array;
  const arm = (side: CrankSide) => {
    const psi = crankArmAngle(side, crank);
    return { cs: Math.cos(psi), sn: Math.sin(psi), end: pedalOffset(psi) };
  };
  const left = arm(1);
  const right = arm(-1);
  for (let i = 0; i < c.count; i++) {
    const side = c.side[i] as CrankSide;
    const { cs, sn, end: e } = side === 1 ? left : right;
    const o = (c.start + i) * 3;
    const rx = c.rest[i * 3]!;
    const ry = c.rest[i * 3 + 1]!;
    const rz = c.rest[i * 3 + 2]!;
    const nx = c.restNormal[i * 3]!;
    const ny = c.restNormal[i * 3 + 1]!;
    const nz = c.restNormal[i * 3 + 2]!;
    if (c.pedal[i]) {
      // Level pedal: carried to the arm end, never rotated.
      pa[o] = rx + side * CRANK.pedalX;
      pa[o + 1] = CRANK.bbY + e.y + ry;
      pa[o + 2] = CRANK.bbZ + e.z + rz;
      na[o] = nx;
      na[o + 1] = ny;
      na[o + 2] = nz;
    } else {
      // Arm: rotated about the x axis through the bottom bracket.
      pa[o] = rx;
      pa[o + 1] = CRANK.bbY + ry * cs - rz * sn;
      pa[o + 2] = CRANK.bbZ + ry * sn + rz * cs;
      na[o] = nx;
      na[o + 1] = ny * cs - nz * sn;
      na[o + 2] = ny * sn + nz * cs;
    }
  }
  pos.clearUpdateRanges();
  pos.addUpdateRange(c.start * 3, c.count * 3);
  pos.needsUpdate = true;
  nor.clearUpdateRanges();
  nor.addUpdateRange(c.start * 3, c.count * 3);
  nor.needsUpdate = true;
}

/** One wheel centred on the origin, axle along x (tyre, rim, spokes). Instanced twice. */
export function buildWheelGeometry(): THREE.BufferGeometry {
  const tyre = new THREE.TorusGeometry(WHEEL_RADIUS - 0.045, 0.045, 5, 16).toNonIndexed();
  tyre.rotateY(Math.PI / 2);
  const parts: THREE.BufferGeometry[] = [paint(tyre, DARK)];
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.BoxGeometry(0.012, (WHEEL_RADIUS - 0.04) * 2, 0.012).toNonIndexed();
    spoke.rotateX((i * Math.PI) / 3);
    parts.push(paint(spoke, SILVER));
  }
  const hubG = new THREE.CylinderGeometry(0.03, 0.03, 0.08, 6).toNonIndexed();
  hubG.rotateZ(Math.PI / 2);
  parts.push(paint(hubG, SILVER));
  const merged = mergeGeometries(parts, false)!;
  merged.computeVertexNormals();
  return merged;
}
