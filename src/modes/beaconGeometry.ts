import * as THREE from 'three';

/**
 * Map-pin beacon (one low-poly lathe, tip pointing down at y = 0, about 2 m tall). Drawn above the
 * player while flying so the character can be found from far away.
 */
export function buildBeaconGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0)];
  // Cone from the tip up to the head, then a rounded head.
  pts.push(new THREE.Vector2(0.32, 0.9));
  for (let i = 0; i <= 6; i++) {
    const a = -0.55 + (i / 6) * (Math.PI / 2 + 0.55);
    pts.push(new THREE.Vector2(0.6 * Math.cos(a), 1.35 + 0.6 * Math.sin(a)));
  }
  return new THREE.LatheGeometry(pts, 10);
}
