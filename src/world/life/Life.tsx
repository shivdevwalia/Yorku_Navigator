import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mulberry32 } from '../hash';
import { lightingState } from '../lightingState';
import { useQualityStore } from '../quality';
import type { RealWorld } from '../RealWorld';
import type { Terrain } from '../terrain';
import { decimateTerrain } from '../terrainMesh';
import type { WorldData } from '../worldData';
import { birdPose, makeFlock } from './birds';
import { BlobShadows } from './BlobShadowMesh';
import { SHADOW_LIFT, SHADOW_SIZE, ShadowList, shadowSlots } from './blobShadows';
import type { ShadowSlots } from './blobShadows';
import type { BirdPose, Flock } from './birds';
import { LIFE_COUNTS, lifeDisabled, ROAD_KINDS, WALK_KINDS } from './lifeConfig';
import {
  addInstanceTint,
  buildBirdGeometry,
  buildBusGeometry,
  buildCarGeometry,
  buildPersonGeometry,
} from './lifeGeometry';
import { advanceWalker, buildLifeGraph, sampleWalker } from './lifeGraph';
import type { LifeGraph, PointDir, Walker } from './lifeGraph';
import { createLifeMaterial, lifeTime } from './lifeMaterial';
import {
  applyDensityWeights,
  findHotspots,
  pedestrianCount,
  pickFlockSites,
  pickSpawns,
} from './spawn';
import { usePlayerStore } from '../../player/playerStore';
import { getPropSet, propsDisabled } from '../props/propSet';
import { avoidPlayer } from './avoid';
import type { Avoid } from './avoid';
import { buildStops } from './stops';
import type { StopIndex } from './stops';
import { createVehicle, placeVehicle, stepVehicle } from './vehicles';
import type { Vehicle } from './vehicles';

/** Terrain mesh step used by the renderer, so agents stand on the visible surface. */
const MESH_STEP = 2;

/**
 * Ambient life: pedestrians on the walkways, buses and cars on the roads, gulls circling over open
 * ground. Four InstancedMeshes plus one for the blob shadows under them (5 draw calls). `?life=0`
 * removes all of it.
 */
export function Life({ data, world }: { data: WorldData; world: RealWorld }) {
  return lifeDisabled() ? null : <LifeLayer data={data} world={world} />;
}

function LifeLayer({ data, world }: { data: WorldData; world: RealWorld }) {
  const terrain = useMemo(() => decimateTerrain(data.terrain, MESH_STEP), [data]);
  const hotspots = useMemo(() => findHotspots(data.buildings), [data]);
  const blocked = useMemo(() => (x: number, z: number) => world.buildingAt(x, z) !== null, [world]);
  const walkGraph = useMemo(() => {
    const g = buildLifeGraph(data.navRaw, { kinds: WALK_KINDS, blocked });
    applyDensityWeights(g, hotspots);
    return g;
  }, [data, blocked, hotspots]);
  const roadGraph = useMemo(() => {
    const g = buildLifeGraph(data.navRaw, { kinds: ROAD_KINDS, blocked });
    applyDensityWeights(g, hotspots);
    return g;
  }, [data, blocked, hotspots]);
  // Buses stop at the bus shelters (props) that sit next to a road.
  const stops = useMemo(
    () => buildStops(roadGraph, propsDisabled() ? [] : getPropSet(data).shelter),
    [roadGraph, data],
  );
  const slots = useMemo(
    () => shadowSlots(LIFE_COUNTS.high.pedestrians, LIFE_COUNTS.high.buses, LIFE_COUNTS.high.cars),
    [],
  );
  const shadows = useMemo(() => new ShadowList(slots.total), [slots]);
  const solid = useMemo(() => createLifeMaterial(false), []);
  const wings = useMemo(() => createLifeMaterial(true), []);
  useEffect(
    () => () => {
      solid.dispose();
      wings.dispose();
    },
    [solid, wings],
  );
  useFrame((state) => {
    lifeTime.value = state.clock.elapsedTime;
  });
  return (
    <>
      <Pedestrians graph={walkGraph} terrain={terrain} material={solid} shadows={shadows} />
      <Traffic
        graph={roadGraph}
        terrain={terrain}
        material={solid}
        stops={stops}
        world={world}
        shadows={shadows}
        slots={slots}
      />
      <Birds world={world} terrain={terrain} material={wings} />
      <BlobShadows list={shadows} />
    </>
  );
}

// ---------------------------------------------------------------------------------------------

const SHIRTS = [
  [0.9, 0.25, 0.25],
  [0.25, 0.45, 0.85],
  [0.95, 0.75, 0.2],
  [0.3, 0.7, 0.4],
  [0.9, 0.9, 0.9],
  [0.55, 0.3, 0.7],
  [0.95, 0.5, 0.2],
  [0.2, 0.2, 0.25],
  [0.85, 0.35, 0.55],
  [0.3, 0.75, 0.8],
] as const;

const tmp: PointDir = { x: 0, z: 0, dx: 0, dz: 1 };
const avoid: Avoid = { speed: 1, offX: 0, offZ: 0 };

/** Writes a translation + yaw + uniform scale into column-major instance matrix `i`. */
function writeYawMatrix(
  arr: Float32Array,
  i: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  s: number,
) {
  const c = Math.cos(yaw) * s;
  const sn = Math.sin(yaw) * s;
  const o = i * 16;
  arr[o] = c;
  arr[o + 1] = 0;
  arr[o + 2] = -sn;
  arr[o + 3] = 0;
  arr[o + 4] = 0;
  arr[o + 5] = s;
  arr[o + 6] = 0;
  arr[o + 7] = 0;
  arr[o + 8] = sn;
  arr[o + 9] = 0;
  arr[o + 10] = c;
  arr[o + 11] = 0;
  arr[o + 12] = x;
  arr[o + 13] = y;
  arr[o + 14] = z;
  arr[o + 15] = 1;
}

interface PedSim {
  rng: () => number;
  walkers: Walker[];
  speed: number[];
  scale: number[];
  heading: number[];
  /** Eased sideways step away from the player (m). */
  offX: number[];
  offZ: number[];
  lastX: number[];
  lastZ: number[];
  ready: boolean;
}

function updatePedestrians(
  m: THREE.InstancedMesh | null,
  sim: PedSim,
  graph: LifeGraph,
  terrain: Terrain,
  dt: number,
  want: number,
  shadows: ShadowList,
): void {
  if (!m || sim.walkers.length === 0) return;
  const n = Math.min(sim.walkers.length, want);
  shadows.hideRange(n, sim.walkers.length);
  const arr = m.instanceMatrix.array as Float32Array;
  const phases = (m.geometry.getAttribute('aTint') as THREE.BufferAttribute).array as Float32Array;
  const t = lifeTime.value;
  const pl = usePlayerStore.getState().position;
  const ease = Math.min(1, dt * 6);
  for (let i = 0; i < n; i++) {
    const w = sim.walkers[i]!;
    // Step aside / slow down when the player is close (cheap: one distance test per pedestrian).
    const px0 = sim.lastX[i]!;
    const pz0 = sim.lastZ[i]!;
    avoidPlayer(px0, pz0, pl.x, pl.z, avoid);
    sim.offX[i] = sim.offX[i]! + (avoid.offX - sim.offX[i]!) * ease;
    sim.offZ[i] = sim.offZ[i]! + (avoid.offZ - sim.offZ[i]!) * ease;
    advanceWalker(graph, w, sim.speed[i]! * avoid.speed * dt, sim.rng);
    const p = sampleWalker(graph, w, tmp);
    sim.lastX[i] = p.x;
    sim.lastZ[i] = p.z;
    p.x += sim.offX[i]!;
    p.z += sim.offZ[i]!;
    const target = Math.atan2(p.dx, p.dz);
    const d = Math.atan2(Math.sin(target - sim.heading[i]!), Math.cos(target - sim.heading[i]!));
    sim.heading[i] = sim.ready ? sim.heading[i]! + d * Math.min(1, dt * 8) : target;
    const bob = Math.abs(Math.cos(t * 7 + phases[i * 4 + 3]!)) * 0.05;
    const ground = terrain.heightAt(p.x, p.z);
    writeYawMatrix(arr, i, p.x, ground + bob, p.z, sim.heading[i]!, sim.scale[i]!);
    const sz = SHADOW_SIZE.pedestrian;
    shadows.set(
      i,
      p.x,
      ground + SHADOW_LIFT,
      p.z,
      sim.heading[i]!,
      sz.width * sim.scale[i]!,
      sz.length * sim.scale[i]!,
    );
  }
  sim.ready = true;
  m.count = n;
  m.visible = n > 0;
  m.instanceMatrix.needsUpdate = true;
}

function Pedestrians({
  graph,
  terrain,
  material,
  shadows,
}: {
  graph: LifeGraph;
  terrain: Terrain;
  material: THREE.Material;
  shadows: ShadowList;
}) {
  const max = LIFE_COUNTS.high.pedestrians;
  const sim = useMemo<PedSim>(() => {
    const rng = mulberry32(0x9e3779b1);
    const walkers: Walker[] = pickSpawns(graph, max, rng);
    return {
      rng,
      walkers,
      speed: walkers.map(() => 1.1 + rng() * 0.5),
      scale: walkers.map(() => 0.92 + rng() * 0.16),
      heading: walkers.map(() => 0),
      offX: walkers.map(() => 0),
      offZ: walkers.map(() => 0),
      lastX: walkers.map(() => 1e6),
      lastZ: walkers.map(() => 1e6),
      ready: false,
    };
  }, [graph, max]);
  const geometry = useMemo(() => {
    const g = buildPersonGeometry();
    const tint = addInstanceTint(g, max);
    const rng = mulberry32(77);
    for (let i = 0; i < max; i++) {
      const c = SHIRTS[Math.floor(rng() * SHIRTS.length)]!;
      tint.set([c[0], c[1], c[2], rng() * Math.PI * 2], i * 4);
    }
    return g;
  }, [max]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const mesh = useRef<THREE.InstancedMesh>(null);

  useFrame((_, delta) => {
    const quality = useQualityStore.getState().quality;
    const want = pedestrianCount(LIFE_COUNTS[quality].pedestrians, lightingState.windowGlow);
    updatePedestrians(mesh.current, sim, graph, terrain, Math.min(delta, 0.25), want, shadows);
  });

  if (graph.edges.length === 0) return null;
  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, material, max]}
      frustumCulled={false}
      receiveShadow
    />
  );
}

// ---------------------------------------------------------------------------------------------

const CAR_COLOURS = [
  [0.85, 0.85, 0.88],
  [0.15, 0.17, 0.2],
  [0.7, 0.12, 0.12],
  [0.2, 0.35, 0.7],
  [0.75, 0.75, 0.2],
  [0.4, 0.45, 0.5],
] as const;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);

/** Pose of a vehicle on the terrain, pitched to the slope under its front and back. */
function setVehicleMatrix(
  m: THREE.InstancedMesh,
  i: number,
  v: Vehicle,
  half: number,
  terrain: Terrain,
) {
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  const hF = terrain.heightAt(v.x + fx * half, v.z + fz * half);
  const hB = terrain.heightAt(v.x - fx * half, v.z - fz * half);
  _e.set(-Math.atan2(hF - hB, half * 2), v.heading, 0);
  _q.setFromEuler(_e);
  _p.set(v.x, (hF + hB) / 2, v.z);
  _m.compose(_p, _q, _s);
  m.setMatrixAt(i, _m);
}

interface FleetShadow {
  list: ShadowList;
  /** First slot of this fleet in the shared shadow list. */
  base: number;
  size: { readonly width: number; readonly length: number };
}

interface Fleet {
  vehicles: Vehicle[];
  rng: () => number;
}

function useFleet(graph: LifeGraph, count: number, cruise: [number, number], seed: number): Fleet {
  return useMemo(() => {
    const rng = mulberry32(seed);
    const vehicles = pickSpawns(graph, count, rng).map((w) => {
      const v = createVehicle(w, cruise[0] + rng() * (cruise[1] - cruise[0]), 1.7);
      placeVehicle(graph, v);
      return v;
    });
    return { vehicles, rng };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, count, seed]);
}

function updateFleet(
  mesh: THREE.InstancedMesh | null,
  fleet: Fleet,
  graph: LifeGraph,
  terrain: Terrain,
  dt: number,
  want: number,
  half: number,
  shadow: FleetShadow,
  stops?: StopIndex,
): void {
  if (!mesh) return;
  const n = Math.min(fleet.vehicles.length, want);
  shadow.list.hideRange(shadow.base + n, shadow.base + fleet.vehicles.length);
  for (let i = 0; i < n; i++) {
    const v = fleet.vehicles[i]!;
    stepVehicle(graph, v, dt, fleet.rng, stops);
    setVehicleMatrix(mesh, i, v, half, terrain);
    const fx = Math.sin(v.heading) * half;
    const fz = Math.cos(v.heading) * half;
    const y =
      Math.max(
        terrain.heightAt(v.x, v.z),
        terrain.heightAt(v.x + fx, v.z + fz),
        terrain.heightAt(v.x - fx, v.z - fz),
      ) + SHADOW_LIFT;
    shadow.list.set(shadow.base + i, v.x, y, v.z, v.heading, shadow.size.width, shadow.size.length);
  }
  mesh.count = n;
  mesh.visible = n > 0;
  mesh.instanceMatrix.needsUpdate = true;
}

function Traffic({
  graph,
  terrain,
  material,
  stops,
  world,
  shadows,
  slots,
}: {
  graph: LifeGraph;
  terrain: Terrain;
  material: THREE.Material;
  stops: StopIndex;
  world: RealWorld;
  shadows: ShadowList;
  slots: ShadowSlots;
}) {
  const maxBuses = LIFE_COUNTS.high.buses;
  const maxCars = LIFE_COUNTS.high.cars;
  const buses = useFleet(graph, maxBuses, [6, 8], 11);
  const cars = useFleet(graph, maxCars, [7, 10], 23);
  const busGeo = useMemo(() => {
    const g = buildBusGeometry();
    addInstanceTint(g, maxBuses);
    return g;
  }, [maxBuses]);
  const carGeo = useMemo(() => {
    const g = buildCarGeometry();
    const tint = addInstanceTint(g, maxCars);
    for (let i = 0; i < maxCars; i++) {
      const c = CAR_COLOURS[i % CAR_COLOURS.length]!;
      tint.set([c[0], c[1], c[2], 0], i * 4);
    }
    return g;
  }, [maxCars]);
  useEffect(
    () => () => {
      busGeo.dispose();
      carGeo.dispose();
    },
    [busGeo, carGeo],
  );
  const busMesh = useRef<THREE.InstancedMesh>(null);
  const carMesh = useRef<THREE.InstancedMesh>(null);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.25); // real-time down to 4 fps
    const counts = LIFE_COUNTS[useQualityStore.getState().quality];
    const busShadow = { list: shadows, base: slots.busBase, size: SHADOW_SIZE.bus };
    const carShadow = { list: shadows, base: slots.carBase, size: SHADOW_SIZE.car };
    updateFleet(busMesh.current, buses, graph, terrain, dt, counts.buses, 4.5, busShadow, stops);
    updateFleet(carMesh.current, cars, graph, terrain, dt, counts.cars, 2, carShadow);
    // Buses and cars are solid for the player (small dynamic obstacle list in RealWorld).
    const dyn = world.dynamic;
    dyn.clear();
    for (let i = 0; i < Math.min(buses.vehicles.length, counts.buses); i++) {
      const v = buses.vehicles[i]!;
      dyn.addVehicle(v.x, v.z, v.heading, 4.5, 1.3);
    }
    for (let i = 0; i < Math.min(cars.vehicles.length, counts.cars); i++) {
      const v = cars.vehicles[i]!;
      dyn.addVehicle(v.x, v.z, v.heading, 2, 1);
    }
  });
  useEffect(() => () => world.dynamic.clear(), [world]);

  if (graph.edges.length === 0) return null;
  return (
    <>
      <instancedMesh
        ref={busMesh}
        args={[busGeo, material, maxBuses]}
        frustumCulled={false}
        receiveShadow
      />
      <instancedMesh
        ref={carMesh}
        args={[carGeo, material, maxCars]}
        frustumCulled={false}
        receiveShadow
      />
    </>
  );
}

// ---------------------------------------------------------------------------------------------

function Birds({
  world,
  terrain,
  material,
}: {
  world: RealWorld;
  terrain: Terrain;
  material: THREE.Material;
}) {
  const high = LIFE_COUNTS.high;
  const flocks = useMemo(() => {
    const rng = mulberry32(4242);
    const sites = pickFlockSites(high.flocks, rng, (x, z) => world.buildingAt(x, z) === null);
    return sites.map((s) => ({
      flock: makeFlock(s, rng, high.birdsPerFlock),
      ground: terrain.heightAt(s.x, s.z),
    }));
  }, [world, terrain, high.flocks, high.birdsPerFlock]);
  const capacity = Math.max(1, flocks.length * high.birdsPerFlock);
  const geometry = useMemo(() => {
    const g = buildBirdGeometry();
    const tint = addInstanceTint(g, capacity);
    const rng = mulberry32(5);
    for (let i = 0; i < capacity; i++) tint.set([1, 1, 1, rng() * Math.PI * 2], i * 4);
    return g;
  }, [capacity]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const pose = useMemo<BirdPose>(() => ({ x: 0, y: 0, z: 0, yaw: 0, roll: 0 }), []);
  const scale = useMemo(() => new THREE.Vector3(2, 2, 2), []);

  useFrame(() => {
    const m = mesh.current;
    if (!m) return;
    const quality = useQualityStore.getState().quality;
    const counts = LIFE_COUNTS[quality];
    const night = lightingState.windowGlow > 0.6;
    const nFlocks = night ? 0 : Math.min(flocks.length, counts.flocks);
    const t = lifeTime.value;
    let k = 0;
    for (let f = 0; f < nFlocks; f++) {
      const { flock, ground } = flocks[f] as { flock: Flock; ground: number };
      for (let i = 0; i < counts.birdsPerFlock; i++) {
        birdPose(flock, i, t, pose);
        _e.set(0, pose.yaw, pose.roll);
        _q.setFromEuler(_e);
        _p.set(pose.x, ground + pose.y, pose.z);
        _m.compose(_p, _q, scale);
        m.setMatrixAt(k++, _m);
      }
    }
    m.count = k;
    m.visible = k > 0;
    m.instanceMatrix.needsUpdate = true;
  });

  if (flocks.length === 0) return null;
  return <instancedMesh ref={mesh} args={[geometry, material, capacity]} frustumCulled={false} />;
}
