/** Entrance detail distances (m from the camera) and plaque thinning per quality setting. */
export const ENTRANCE_QUALITY = {
  high: { doorDist: 170, signDist: 150, atlasScale: 1, signMinArea: 0 },
  low: { doorDist: 80, signDist: 90, atlasScale: 0.5, signMinArea: 1500 },
} as const;
