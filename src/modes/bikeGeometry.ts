import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WHEEL_RADIUS } from './bike';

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

/** Frame, fork, handlebars, saddle, cranks and pedals (static): one draw call, ~700 triangles. */
export function buildFrameGeometry(): THREE.BufferGeometry {
  const hub = WHEEL_RADIUS;
  const bb = v(0, 0.3, 0.05); // bottom bracket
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
    tube(v(-0.13, 0.3, 0.05), v(0.13, 0.3, 0.05), 0.014, SILVER), // crank axle
    tube(v(-0.15, 0.3, 0.05), v(-0.15, 0.2, 0.1), 0.013, SILVER), // cranks
    tube(v(0.15, 0.3, 0.05), v(0.15, 0.4, 0.0), 0.013, SILVER),
  ];
  const saddle = new THREE.BoxGeometry(0.16, 0.05, 0.3).toNonIndexed();
  saddle.translate(0, 0.94, -0.2);
  parts.push(paint(saddle, SEAT));
  for (const side of [-1, 1]) {
    const pedal = new THREE.BoxGeometry(0.1, 0.03, 0.12).toNonIndexed();
    pedal.translate(side * 0.19, side < 0 ? 0.2 : 0.4, side < 0 ? 0.1 : 0.0);
    parts.push(paint(pedal, DARK));
    const grip = new THREE.CylinderGeometry(0.024, 0.024, 0.1, 6).toNonIndexed();
    grip.rotateZ(Math.PI / 2);
    grip.translate(side * 0.3, 1.0, 0.34);
    parts.push(paint(grip, DARK));
  }
  const merged = mergeGeometries(parts, false)!;
  merged.computeVertexNormals();
  return merged;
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
