/** The slice of a building the game layer needs (`WorldBuilding` satisfies it). */
export interface GameBuilding {
  id: string;
  name: string;
  named: boolean;
  code: string | null;
  buildingType: string;
  outline: { x: number; z: number }[];
  holes: { x: number; z: number }[][];
  centroid: { x: number; z: number };
  area: number;
  entrances: { x: number; z: number }[];
}

export interface XZ {
  x: number;
  z: number;
}
