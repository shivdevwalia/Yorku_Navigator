/** Pure spline maths for the intro flyover: Catmull-Rom on camera positions and look targets. */

export interface V3 {
  x: number;
  y: number;
  z: number;
}

/** One key pose: where the camera is and what it looks at. */
export interface Waypoint {
  pos: V3;
  look: V3;
}

export interface IntroPath {
  /** Total length (m) of the position curve. */
  length: number;
  /** Camera pose at path progress `u` (0..1, by distance travelled). */
  sample(u: number): Waypoint;
  /** Progress `u` at which each input waypoint is reached. */
  waypointU: number[];
}

const SAMPLES_PER_SEGMENT = 24;

function cr(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/** Uniform Catmull-Rom between p1 and p2 (t in 0..1). */
export function catmullRom(p0: V3, p1: V3, p2: V3, p3: V3, t: number): V3 {
  return {
    x: cr(p0.x, p1.x, p2.x, p3.x, t),
    y: cr(p0.y, p1.y, p2.y, p3.y, t),
    z: cr(p0.z, p1.z, p2.z, p3.z, t),
  };
}

/** Evaluate a spline through `pts` at parameter `s` in [0, pts.length - 1] (end points are duplicated). */
function evalSpline(pts: readonly V3[], s: number): V3 {
  const n = pts.length;
  if (n === 1) return pts[0]!;
  const sc = Math.min(Math.max(s, 0), n - 1);
  const i = Math.min(Math.floor(sc), n - 2);
  const t = sc - i;
  return catmullRom(
    pts[Math.max(0, i - 1)]!,
    pts[i]!,
    pts[i + 1]!,
    pts[Math.min(n - 1, i + 2)]!,
    t,
  );
}

export function dist3(a: V3, b: V3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Builds a path through the waypoints. Progress is parametrised by distance along the camera
 * curve, so eased time maps to even apparent speed. The path starts at the first waypoint and ends
 * exactly at the last.
 */
export function buildIntroPath(wps: readonly Waypoint[]): IntroPath {
  if (wps.length === 0) throw new Error('buildIntroPath needs at least one waypoint');
  const positions = wps.map((w) => w.pos);
  const looks = wps.map((w) => w.look);
  const segs = Math.max(1, wps.length - 1);
  const total = segs * SAMPLES_PER_SEGMENT;
  // cum[k] = distance along the curve at spline parameter s = k / SAMPLES_PER_SEGMENT.
  const cum: number[] = [0];
  let prev = evalSpline(positions, 0);
  for (let k = 1; k <= total; k++) {
    const p = evalSpline(positions, k / SAMPLES_PER_SEGMENT);
    cum.push(cum[k - 1]! + dist3(prev, p));
    prev = p;
  }
  const length = cum[total]!;
  const waypointU = wps.map((_, i) => (length > 0 ? cum[i * SAMPLES_PER_SEGMENT]! / length : 0));

  const sampleAtS = (s: number): Waypoint => ({
    pos: evalSpline(positions, s),
    look: evalSpline(looks, s),
  });

  return {
    length,
    waypointU,
    sample(u: number): Waypoint {
      if (wps.length === 1 || length <= 0) return sampleAtS(0);
      const d = Math.min(Math.max(u, 0), 1) * length;
      let lo = 0;
      let hi = total;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid]! <= d) lo = mid;
        else hi = mid;
      }
      const span = cum[hi]! - cum[lo]!;
      const f = span > 0 ? (d - cum[lo]!) / span : 0;
      return sampleAtS((lo + f) / SAMPLES_PER_SEGMENT);
    },
  };
}

/** Linear blend between two poses (used for the quick skip-to-player move). */
export function blendPose(a: Waypoint, b: Waypoint, t: number): Waypoint {
  const m = (p: V3, q: V3): V3 => ({
    x: p.x + (q.x - p.x) * t,
    y: p.y + (q.y - p.y) * t,
    z: p.z + (q.z - p.z) * t,
  });
  return { pos: m(a.pos, b.pos), look: m(a.look, b.look) };
}
