/**
 * Small synthetic campus used by the unit tests (raw JSON shapes, as the pipeline would write them).
 *
 *   A(0,0) ---- B(100,0) ---- C(200,0)
 *    |  \         | (steps)     |
 *   D(0,100) --- E(100,100) -- F(200,100)        G(500,500)--H(550,500)  (disconnected island)
 *
 * A-E is a short diagonal of steps; the step-free way A -> E is via D (200 m).
 */

export const fixtureNavGraphJson = {
  nodes: [
    { id: 'A', x: 0, z: 0, y: 10 },
    { id: 'B', x: 100, z: 0, y: 10 },
    { id: 'C', x: 200, z: 0, y: 10 },
    { id: 'D', x: 0, z: 100, y: 12 },
    { id: 'E', x: 100, z: 100, y: 12 },
    { id: 'F', x: 200, z: 100, y: 12 },
    { id: 'G', x: 500, z: 500, y: 0 },
    { id: 'H', x: 550, z: 500, y: 0 },
  ],
  edges: [
    { a: 'A', b: 'B', length: 100, kind: 'footway', stepFree: true },
    { a: 'B', b: 'C', length: 100, kind: 'footway', stepFree: true },
    { a: 'D', b: 'E', length: 100, kind: 'footway', stepFree: true },
    { a: 'E', b: 'F', length: 100, kind: 'footway', stepFree: true },
    { a: 'A', b: 'D', length: 100, kind: 'footway', stepFree: true },
    { a: 'C', b: 'F', length: 100, kind: 'crossing', stepFree: true },
    { a: 'B', b: 'E', length: 100, kind: 'road', stepFree: true },
    { a: 'A', b: 'E', length: 141.42, kind: 'steps', stepFree: false },
    { a: 'G', b: 'H', length: 50, kind: 'footway', stepFree: true },
  ],
};

export const fixtureBuildingsJson = [
  {
    id: 'vari-hall',
    name: 'Vari Hall',
    code: 'VH',
    aliases: ['Vari'],
    outline: [
      [80, 120],
      [120, 120],
      [120, 160],
      [80, 160],
    ],
    height: 20,
    levels: 4,
    buildingType: 'university',
    entrances: [
      { x: 100, z: 118, type: 'main' },
      { x: 60, z: 140, type: 'yes' },
    ],
    centroid: [100, 140],
  },
  {
    id: 'lassonde',
    name: 'Lassonde Building',
    code: 'LAS',
    aliases: ['Lassonde', 'Engineering'],
    outline: [
      [190, 110],
      [230, 110],
      [230, 150],
      [190, 150],
    ],
    height: 25,
    levels: 5,
    buildingType: 'university',
    entrances: [{ x: 200, z: 108, type: 'main' }],
    centroid: { x: 210, z: 130 },
  },
  {
    id: 'scott-library',
    name: 'Scott Library',
    code: 'SCOTT',
    aliases: ['Scott', 'Main Library'],
    outline: [
      [-40, 20],
      [-10, 20],
      [-10, 60],
      [-40, 60],
    ],
    height: 15,
    levels: 3,
    buildingType: 'library',
    entrances: [{ x: -8, z: 40, type: 'main' }],
    centroid: [-25, 40],
  },
];
