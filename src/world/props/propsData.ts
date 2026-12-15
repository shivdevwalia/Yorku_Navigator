/** Mapped (OpenStreetMap) props from `props.json`, parsed tolerantly. See docs/DATA_FORMAT.md. */

export interface MappedPoint {
  x: number;
  z: number;
  /** Direction of the long axis (radians, `atan2(dz, dx)`), when the data has one. */
  axis?: number;
}

export interface MappedBusStop {
  x: number;
  z: number;
  name?: string;
  shelter: boolean;
  covered: boolean;
  bench: boolean;
  bin: boolean;
}

export interface MappedShelter {
  x: number;
  z: number;
  axis: number;
  length: number;
  width: number;
}

export interface PropsData {
  benches: MappedPoint[];
  lamps: MappedPoint[];
  bikeRacks: MappedPoint[];
  bins: MappedPoint[];
  busStops: MappedBusStop[];
  /** Bus shelter buildings (also drawn as generic buildings). */
  shelters: MappedShelter[];
  subwayEntrances: MappedPoint[];
}

export const EMPTY_PROPS: PropsData = {
  benches: [],
  lamps: [],
  bikeRacks: [],
  bins: [],
  busStops: [],
  shelters: [],
  subwayEntrances: [],
};

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;

function list(raw: Rec, key: string): Rec[] {
  const v = raw[key];
  return Array.isArray(v) ? v.filter(isRec) : [];
}

function points(raw: Rec, key: string): MappedPoint[] {
  const out: MappedPoint[] = [];
  for (const r of list(raw, key)) {
    const x = num(r.x);
    const z = num(r.z);
    if (x === undefined || z === undefined) continue;
    const axis = num(r.axis);
    out.push(axis === undefined ? { x, z } : { x, z, axis });
  }
  return out;
}

/** Parses `props.json`; anything malformed is dropped, a missing file gives empty lists. */
export function parseProps(raw: unknown): PropsData {
  if (!isRec(raw)) return EMPTY_PROPS;
  const busStops: MappedBusStop[] = [];
  for (const r of list(raw, 'busStops')) {
    const x = num(r.x);
    const z = num(r.z);
    if (x === undefined || z === undefined) continue;
    busStops.push({
      x,
      z,
      name: typeof r.name === 'string' ? r.name : undefined,
      shelter: r.shelter === true,
      covered: r.covered === true,
      bench: r.bench === true,
      bin: r.bin === true,
    });
  }
  const shelters: MappedShelter[] = [];
  for (const r of list(raw, 'shelters')) {
    const x = num(r.x);
    const z = num(r.z);
    if (x === undefined || z === undefined) continue;
    shelters.push({
      x,
      z,
      axis: num(r.axis) ?? 0,
      length: num(r.length) ?? 3,
      width: num(r.width) ?? 1.5,
    });
  }
  return {
    benches: points(raw, 'benches'),
    lamps: points(raw, 'lamps'),
    bikeRacks: points(raw, 'bikeRacks'),
    bins: points(raw, 'bins'),
    busStops,
    shelters,
    subwayEntrances: points(raw, 'subwayEntrances'),
  };
}
