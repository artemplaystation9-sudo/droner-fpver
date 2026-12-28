import * as THREE from 'three';
import {
  ForestPropInstance,
  InteractiveProp,
  JammerEntity,
  LaunchPointId,
  MapId,
  MapSettings,
  ObstacleEntity,
  RefineryBuildingSpec,
  RefineryPipeSpec,
  RefinerySectorLayout,
  RefineryTankSpec,
  RefineryTowerSpec,
  RefineryWallSpec,
  TargetEntity,
  TargetKind,
  TownBarrierSpec,
  TownBuildingSpec,
  TownCourtyardSpec,
  TownParkedVehicleSpec,
  TownSectorLayout,
  TownSidewalkSpec,
  TownStreetSpec,
  TrainingGate,
  TrenchSegment,
} from './types';
import {createSeededRandom} from './utils';

export const WORLD_SIZE = 2000;
export const ROAD_WIDTH = 16.0; // Clear winding muddy dirt road, width = 16 units
export const ROAD_HALF_WIDTH = ROAD_WIDTH * 0.5;
export const ROAD_BERM_WIDTH = 2.4;
export const ROAD_TREE_CLEARANCE = 15.0; // Strictly block ANY tree within 15 units of the road curve!
export const STREAM_WATER_Y = -20.0;
export const STREAM_HALF_WIDTH = 0.0;

/**
 * MAP 1: Pure winding muddy dirt road spline (THREE.CatmullRomCurve3) spanning South (+Z) -> North (-Z)
 * smoothly along the border between the dry golden-brown open field (LEFT, -X)
 * and the dense green pine/birch forest belt (RIGHT, +X). ZERO buildings.
 */
const SECTOR_ROAD_CTRL: ReadonlyArray<ReadonlyArray<[number, number]>> = [
  // Sector 1: Smooth sweeping S-curves south to north
  [
    [-12, 860],
    [28, 660],
    [-34, 460],
    [24, 260],
    [-30, 70],
    [26, -120],
    [-28, -320],
    [24, -520],
    [-20, -720],
    [12, -880],
  ],
  // Sector 2: Alternate wider gentle bends
  [
    [18, 860],
    [-32, 640],
    [34, 430],
    [-28, 220],
    [32, 20],
    [-26, -180],
    [30, -390],
    [-24, -600],
    [20, -760],
    [-14, -880],
  ],
  // Sector 3: Long sweeping countryside curves
  [
    [-16, 860],
    [22, 680],
    [-18, 490],
    [38, 290],
    [-36, 90],
    [18, -110],
    [-34, -310],
    [28, -510],
    [-18, -710],
    [10, -880],
  ],
];

/**
 * MAP 2: Standalone Urban City Sector street-route waypoints (strictly centered on wide asphalt avenues!).
 * Each 90° intersection turn is filleted with a smooth circular arc so armored vehicles NEVER clip corners.
 */
const CITY_ROUTE_WAYPOINTS: ReadonlyArray<[number, number]> = [
  [0, 448],
  [0, 340],
  [0, 170],
  [150, 170],
  [150, 0],
  [-150, 0],
  [-150, -170],
  [150, -170],
  [150, -340],
  [0, -340],
  [0, -448],
];

export interface RoadSample {
  t: number;
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number; // Points RIGHT (+X) toward the forest belt when facing North (-Z)
  nz: number;
  rotY: number;
  arcLen: number;
}

interface RoadSplineData {
  curve?: THREE.CatmullRomCurve3;
  samples: RoadSample[];
  totalLength: number;
}

const ROAD_SAMPLE_COUNT = 320;

const forestSplineCache: RoadSplineData[] = SECTOR_ROAD_CTRL.map((pts) => {
  const vectors = pts.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(vectors, false, 'centripetal', 0.5);
  const totalLength = curve.getLength();
  const samples: RoadSample[] = [];
  const tmpPt = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  for (let i = 0; i <= ROAD_SAMPLE_COUNT; i++) {
    const t = i / ROAD_SAMPLE_COUNT;
    curve.getPointAt(t, tmpPt);
    curve.getTangentAt(t, tmpTan);
    const len = Math.max(1e-6, Math.hypot(tmpTan.x, tmpTan.z));
    const tx = tmpTan.x / len;
    const tz = tmpTan.z / len;
    samples.push({
      t,
      x: tmpPt.x,
      z: tmpPt.z,
      tx,
      tz,
      nx: -tz,
      nz: tx,
      rotY: Math.atan2(-tx, -tz),
      arcLen: t * totalLength,
    });
  }
  return {curve, samples, totalLength};
});

/** Build exact filleted street-centerline samples for Map 2 (Standalone Urban City Sector). */
function buildFilletedPolylineSamples(
  waypoints: ReadonlyArray<[number, number]>,
  filletRadius = 16,
  sampleCount = ROAD_SAMPLE_COUNT,
): RoadSplineData {
  const dense: Array<[number, number]> = [];
  for (let i = 0; i < waypoints.length; i++) {
    if (i === 0 || i === waypoints.length - 1) {
      dense.push(waypoints[i]);
      continue;
    }
    const prev = waypoints[i - 1];
    const curr = waypoints[i];
    const next = waypoints[i + 1];
    const v1x = prev[0] - curr[0];
    const v1z = prev[1] - curr[1];
    const l1 = Math.hypot(v1x, v1z) || 1;
    const v2x = next[0] - curr[0];
    const v2z = next[1] - curr[1];
    const l2 = Math.hypot(v2x, v2z) || 1;
    const r = Math.min(filletRadius, l1 * 0.35, l2 * 0.35);
    const pStart: [number, number] = [curr[0] + (v1x / l1) * r, curr[1] + (v1z / l1) * r];
    const pEnd: [number, number] = [curr[0] + (v2x / l2) * r, curr[1] + (v2z / l2) * r];
    const arcSteps = 10;
    for (let s = 0; s <= arcSteps; s++) {
      const u = s / arcSteps;
      const iu = 1 - u;
      // Quadratic Bézier corner fillet staying smoothly inside the wide asphalt intersection
      const bx = iu * iu * pStart[0] + 2 * iu * u * curr[0] + u * u * pEnd[0];
      const bz = iu * iu * pStart[1] + 2 * iu * u * curr[1] + u * u * pEnd[1];
      dense.push([bx, bz]);
    }
  }

  // Compute cumulative arc lengths
  const cumLen: number[] = [0];
  let totalLength = 0;
  for (let i = 1; i < dense.length; i++) {
    totalLength += Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
    cumLen.push(totalLength);
  }

  const samples: RoadSample[] = [];
  let segIdx = 0;
  for (let i = 0; i <= sampleCount; i++) {
    const t = i / sampleCount;
    const targetLen = t * totalLength;
    while (segIdx < dense.length - 2 && cumLen[segIdx + 1] < targetLen) {
      segIdx++;
    }
    const segStart = cumLen[segIdx];
    const segEnd = cumLen[segIdx + 1];
    const frac = segEnd > segStart ? (targetLen - segStart) / (segEnd - segStart) : 0;
    const a = dense[segIdx];
    const b = dense[segIdx + 1];
    const x = a[0] + (b[0] - a[0]) * frac;
    const z = a[1] + (b[1] - a[1]) * frac;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const dLen = Math.max(1e-6, Math.hypot(dx, dz));
    const tx = dx / dLen;
    const tz = dz / dLen;
    samples.push({
      t,
      x,
      z,
      tx,
      tz,
      nx: -tz,
      nz: tx,
      rotY: Math.atan2(-tx, -tz),
      arcLen: targetLen,
    });
  }
  return {samples, totalLength};
}

const cityRouteData = buildFilletedPolylineSamples(CITY_ROUTE_WAYPOINTS, 18, ROAD_SAMPLE_COUNT);

/**
 * MAP 3: Wide straight/sweeping asphalt industrial highway spanning South (+Z) -> North (-Z)
 * straight between the eastern fuel tank farms and western distillation columns of the oil refinery (НПЗ).
 */
const REFINERY_HIGHWAY_CTRL: ReadonlyArray<[number, number]> = [
  [0, 820],
  [0, 520],
  [12, 220],
  [0, -40],
  [-10, -280],
  [0, -560],
  [0, -820],
];

const refineryRouteData: RoadSplineData = (() => {
  const vectors = REFINERY_HIGHWAY_CTRL.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(vectors, false, 'centripetal', 0.5);
  const totalLength = curve.getLength();
  const samples: RoadSample[] = [];
  const tmpPt = new THREE.Vector3();
  const tmpTan = new THREE.Vector3();
  for (let i = 0; i <= ROAD_SAMPLE_COUNT; i++) {
    const t = i / ROAD_SAMPLE_COUNT;
    curve.getPointAt(t, tmpPt);
    curve.getTangentAt(t, tmpTan);
    const len = Math.max(1e-6, Math.hypot(tmpTan.x, tmpTan.z));
    const tx = tmpTan.x / len;
    const tz = tmpTan.z / len;
    samples.push({
      t,
      x: tmpPt.x,
      z: tmpPt.z,
      tx,
      tz,
      nx: -tz,
      nz: tx,
      rotY: Math.atan2(-tx, -tz),
      arcLen: t * totalLength,
    });
  }
  return {curve, samples, totalLength};
})();

function getSplineData(sector: number, mapId: MapId = 'forest'): RoadSplineData {
  if (mapId === 'city') return cityRouteData;
  if (mapId === 'refinery') return refineryRouteData;
  const idx = Math.max(0, Math.min(forestSplineCache.length - 1, sector - 1));
  return forestSplineCache[idx];
}

export function getRoadTotalLength(sector: number, mapId: MapId = 'forest'): number {
  return getSplineData(sector, mapId).totalLength;
}

export function getRoadSamples(
  sector: number,
  mapId: MapId = 'forest',
): readonly RoadSample[] {
  return getSplineData(sector, mapId).samples;
}

export function sampleRoadSpline(
  tRaw: number,
  sector: number,
  mapId: MapId = 'forest',
): RoadSample {
  const data = getSplineData(sector, mapId);
  const t = Math.max(0, Math.min(1, tRaw));
  const fIdx = t * ROAD_SAMPLE_COUNT;
  const i0 = Math.min(ROAD_SAMPLE_COUNT - 1, Math.floor(fIdx));
  const frac = fIdx - i0;
  const a = data.samples[i0];
  const b = data.samples[i0 + 1];
  const x = a.x + (b.x - a.x) * frac;
  const z = a.z + (b.z - a.z) * frac;
  const txRaw = a.tx + (b.tx - a.tx) * frac;
  const tzRaw = a.tz + (b.tz - a.tz) * frac;
  const len = Math.max(1e-6, Math.hypot(txRaw, tzRaw));
  const tx = txRaw / len;
  const tz = tzRaw / len;
  return {
    t,
    x,
    z,
    tx,
    tz,
    nx: -tz,
    nz: tx,
    rotY: Math.atan2(-tx, -tz),
    arcLen: a.arcLen + (b.arcLen - a.arcLen) * frac,
  };
}

/** Exact unsigned shortest distance to the active road/street centerline. */
export function distanceToRoadSpline(
  x: number,
  z: number,
  sector: number,
  mapId: MapId = 'forest',
): number {
  return Math.abs(signedDistanceToRoadSpline(x, z, sector, mapId));
}

/**
 * Signed lateral distance from the active road/street curve:
 * For Map 1 ('forest'):
 * Negative (< 0) => LEFT side (Dry Golden-Brown Open Field)
 * Positive (> 0) => RIGHT side (Dense Green Pine & Birch Forest Belt)
 */
export function signedDistanceToRoadSpline(
  x: number,
  z: number,
  sector: number,
  mapId: MapId = 'forest',
): number {
  const samples = getSplineData(sector, mapId).samples;
  let bestDistSq = Infinity;
  let bestSigned = 0;
  for (let i = 0; i < samples.length - 1; i += 2) {
    const a = samples[i];
    const b = samples[Math.min(samples.length - 1, i + 2)];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segLenSq = dx * dx + dz * dz;
    const proj =
      segLenSq > 1e-6
        ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / segLenSq))
        : 0;
    const px = a.x + dx * proj;
    const pz = a.z + dz * proj;
    const vx = x - px;
    const vz = z - pz;
    const dSq = vx * vx + vz * vz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      const nx = a.nx + (b.nx - a.nx) * proj;
      const nz = a.nz + (b.nz - a.nz) * proj;
      bestSigned = vx * nx + vz * nz;
    }
  }
  const sign = bestSigned >= 0 ? 1 : -1;
  return sign * Math.sqrt(bestDistSq);
}

export function sampleStreamZ(_x: number, _sector: number): number {
  return 9999;
}

export function distanceToStream(_x: number, _z: number, _sector: number): number {
  return 9999;
}

export function getLaunchPadForSector(
  sector: number,
  mapId: MapId = 'forest',
): {x: number; z: number} {
  if (mapId === 'city') {
    return {x: -75, z: 382};
  }
  if (mapId === 'refinery') {
    return {x: -24, z: 330};
  }
  const sp = sampleRoadSpline(0.32, sector, 'forest');
  return {x: sp.x + sp.nx * 14, z: sp.z + sp.nz * 14};
}

export interface LaunchPointCoords {
  x: number;
  z: number;
  rotY: number;
  startLanded: boolean;
  startAltOffset: number;
}

/** 3 clean start positions tailored to Map 1 (forest road & field) or Map 2 (standalone urban city). */
export function getLaunchPointCoords(
  sector: number,
  launchPoint: LaunchPointId = 'south',
  mapId: MapId = 'forest',
): LaunchPointCoords {
  if (mapId === 'city') {
    if (launchPoint === 'hilltop') {
      // Rooftop ambush position overlooking central administrative square & avenue!
      return {
        x: -75,
        z: -85,
        rotY: -0.85,
        startLanded: true,
        startAltOffset: 24.5,
      };
    }
    if (launchPoint === 'ambush') {
      // Sidewalk corner overlooking river bridge north approach (z = 170)
      return {
        x: 16.5,
        z: 196,
        rotY: 0.35,
        startLanded: true,
        startAltOffset: 1.45,
      };
    }
    return {
      x: 0,
      z: 365,
      rotY: 0,
      startLanded: false,
      startAltOffset: 42,
    };
  }

  if (mapId === 'refinery') {
    if (launchPoint === 'hilltop') {
      return {
        x: -72,
        z: 110,
        rotY: -0.65,
        startLanded: false,
        startAltOffset: 48,
      };
    }
    if (launchPoint === 'ambush') {
      return {
        x: 22,
        z: 240,
        rotY: 0.18,
        startLanded: true,
        startAltOffset: 1.45,
      };
    }
    return {
      x: 0,
      z: 360,
      rotY: 0,
      startLanded: false,
      startAltOffset: 38,
    };
  }

  const sp = sampleRoadSpline(0.32, sector, 'forest');
  if (launchPoint === 'hilltop') {
    const spHill = sampleRoadSpline(0.36, sector, 'forest');
    return {
      x: spHill.x - spHill.nx * 36,
      z: spHill.z - spHill.nz * 36,
      rotY: spHill.rotY - 0.35,
      startLanded: true,
      startAltOffset: 1.45,
    };
  }
  if (launchPoint === 'ambush') {
    // Hidden right along the grassy forest verge overlooking the muddy road curve
    return {
      x: sp.x + sp.nx * 12.5,
      z: sp.z + sp.nz * 12.5,
      rotY: sp.rotY + 0.14,
      startLanded: true,
      startAltOffset: 1.45,
    };
  }
  return {x: sp.x, z: sp.z, rotY: sp.rotY, startLanded: false, startAltOffset: 28};
}

export const LAUNCH_PAD = getLaunchPadForSector(1, 'forest');

export interface CompoundCenter {
  id: 'fuel' | 'substation' | 'comm_radar';
  x: number;
  z: number;
  t: number;
  side: number;
  roadX: number;
  roadZ: number;
  rotY: number;
}

export function getOutpostCenters(_sector: number): CompoundCenter[] {
  return [];
}

export interface SpurRoadSegment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  width: number;
}

export function getSpurRoads(_sector: number): SpurRoadSegment[] {
  return [];
}

/** Deterministic 2D value noise for subtle natural countryside rolling hills away from roads. */
function makeNoise(seed: number) {
  const rng = createSeededRandom(seed);
  const p = new Uint8Array(512);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 256; i++) p[i + 256] = p[i];
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a: number, b: number, t: number) => a + t * (b - a);
  const grad = (h: number, x: number, y: number) =>
    (h & 1 ? x : -x) + (h & 2 ? y : -y);
  function noise2(x: number, y: number) {
    const X = Math.floor(x) & 255;
    const Y = Math.floor(y) & 255;
    x -= Math.floor(x);
    y -= Math.floor(y);
    const u = fade(x);
    const v = fade(y);
    const A = p[X] + Y;
    const B = p[X + 1] + Y;
    return lerp(
      lerp(grad(p[A], x, y), grad(p[B], x - 1, y), u),
      lerp(grad(p[A + 1], x, y - 1), grad(p[B + 1], x - 1, y - 1), u),
      v,
    );
  }
  return (x: number, y: number, octaves = 3) => {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise2(x * freq, y * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  };
}

const terrainNoises = [makeNoise(1042), makeNoise(2099), makeNoise(3177)];

/**
 * True Terrain-Deformed Zig-Zag Trench Network Specification (Map 1):
 * Each sector has a connected zig-zag earthen trench polyline carved directly INTO terrain vertices down to y = -2.2!
 */
export const TRENCH_CARVE_DEPTH = -2.2;
export const TRENCH_FLOOR_HALF_W = 1.65;
export const TRENCH_WALL_TOP_HALF_W = 3.05;
export const TRENCH_BERM_OUTER_HALF_W = 5.4;

export interface TrenchCarveSegment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  cx: number;
  cz: number;
  len: number;
  rotY: number;
  hasDugout: boolean;
  hasCamoNet: boolean;
}

const _trenchSegCache = new Map<number, TrenchCarveSegment[]>();

/** Build deterministic connected zig-zag trench segments winding beside the road inside the forest belt. */
export function getForestTrenchCarveSegments(sector: number): TrenchCarveSegment[] {
  const cached = _trenchSegCache.get(sector);
  if (cached) return cached;

  // Define a connected zig-zag chain along the forest edge (road t = 0.33 .. 0.56)
  const nodesSpec: ReadonlyArray<{t: number; off: number; hasDugout?: boolean; hasCamoNet?: boolean}> = [
    {t: 0.33, off: 26, hasDugout: true, hasCamoNet: true},
    {t: 0.362, off: 39, hasCamoNet: false},
    {t: 0.394, off: 27, hasCamoNet: true},
    {t: 0.426, off: 41, hasDugout: true},
    {t: 0.458, off: 29, hasCamoNet: true},
    {t: 0.49, off: 40},
    {t: 0.522, off: 26, hasDugout: true, hasCamoNet: true},
    {t: 0.554, off: 38, hasCamoNet: false},
    {t: 0.585, off: 29},
  ];
  const pts = nodesSpec.map((n) => {
    const sp = sampleRoadSpline(n.t, sector, 'forest');
    return {x: sp.x + sp.nx * n.off, z: sp.z + sp.nz * n.off, hasDugout: Boolean(n.hasDugout), hasCamoNet: Boolean(n.hasCamoNet)};
  });

  const segs: TrenchCarveSegment[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    segs.push({
      x0: a.x,
      z0: a.z,
      x1: b.x,
      z1: b.z,
      cx: (a.x + b.x) * 0.5,
      cz: (a.z + b.z) * 0.5,
      len,
      rotY: Math.atan2(-dx, -dz),
      hasDugout: a.hasDugout,
      hasCamoNet: a.hasCamoNet,
    });
  }
  _trenchSegCache.set(sector, segs);
  return segs;
}

/** World-space bounding box of the high-res carved trench patch for Map 1 (zero Z-fighting!). */
export function getForestTrenchPatchBounds(sector: number): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cz: number;
  width: number;
  depth: number;
} {
  const segs = getForestTrenchCarveSegments(sector);
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of segs) {
    minX = Math.min(minX, s.x0, s.x1);
    maxX = Math.max(maxX, s.x0, s.x1);
    minZ = Math.min(minZ, s.z0, s.z1);
    maxZ = Math.max(maxZ, s.z0, s.z1);
  }
  const pad = 28;
  minX = Math.floor(minX - pad);
  maxX = Math.ceil(maxX + pad);
  minZ = Math.floor(minZ - pad);
  maxZ = Math.ceil(maxZ + pad);
  return {
    minX,
    maxX,
    minZ,
    maxZ,
    cx: (minX + maxX) * 0.5,
    cz: (minZ + maxZ) * 0.5,
    width: maxX - minX,
    depth: maxZ - minZ,
  };
}

/** Returns minimum distance from (x,z) to the zig-zag trench centerline & the carved vertical height offset. */
export function sampleTrenchCarve(
  x: number,
  z: number,
  sector: number,
): {dist: number; offset: number} {
  const segs = getForestTrenchCarveSegments(sector);
  let minDistSq = Infinity;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const vx = s.x1 - s.x0;
    const vz = s.z1 - s.z0;
    const lenSq = vx * vx + vz * vz;
    const t =
      lenSq > 1e-6
        ? Math.max(0, Math.min(1, ((x - s.x0) * vx + (z - s.z0) * vz) / lenSq))
        : 0;
    const px = s.x0 + vx * t;
    const pz = s.z0 + vz * t;
    const dx = x - px;
    const dz = z - pz;
    const dSq = dx * dx + dz * dz;
    if (dSq < minDistSq) minDistSq = dSq;
  }
  const dist = Math.sqrt(minDistSq);
  if (dist >= TRENCH_BERM_OUTER_HALF_W) return {dist, offset: 0};
  if (dist <= TRENCH_FLOOR_HALF_W) {
    // Slightly bumpy muddy floor around y = -2.2
    const ripple = Math.sin(x * 0.9 + z * 0.7) * 0.06;
    return {dist, offset: TRENCH_CARVE_DEPTH + ripple};
  }
  if (dist <= TRENCH_WALL_TOP_HALF_W) {
    // Steep carved dark wet clay trench wall climbing from -2.2 up to +0.34 rim lip!
    const u = (dist - TRENCH_FLOOR_HALF_W) / (TRENCH_WALL_TOP_HALF_W - TRENCH_FLOOR_HALF_W);
    const smooth = u * u * (3 - 2 * u);
    const wobble = Math.sin(x * 1.4 - z * 1.1) * 0.08 * (1 - Math.abs(u - 0.5) * 2);
    return {dist, offset: TRENCH_CARVE_DEPTH + smooth * (0.34 - TRENCH_CARVE_DEPTH) + wobble};
  }
  // Gentle outer spoil berm blending smoothly back down to 0.0 natural forest floor
  const u = (dist - TRENCH_WALL_TOP_HALF_W) / (TRENCH_BERM_OUTER_HALF_W - TRENCH_WALL_TOP_HALF_W);
  const smooth = u * u * (3 - 2 * u);
  return {dist, offset: 0.34 * (1 - smooth)};
}

/**
 * MAP 2: Full-Scale Standalone Urban City Sector (Pure City Environment):
 * - Intersecting wide asphalt avenues (22u wide) with crosswalks & dashed markings
 * - Concrete raised sidewalks framing every city block
 * - 18 multi-story panel apartment buildings (4–5 floors) & brick warehouses/houses with open windows & landable roofs
 * - Concrete Jersey roadblocks flanking intersections (never blocking active convoy lane!)
 * - 10 burned-out cars & parked civilian/utility vehicles
 */
export function buildStandaloneCityLayout(): TownSectorLayout {
  const streets: TownStreetSpec[] = [
    // 5 Vertical North-South Asphalt Avenues (width = 24)
    {x: -300, z: 0, width: 24, length: 920, rotY: 0},
    {x: -150, z: 0, width: 24, length: 920, rotY: 0},
    {x: 0, z: 0, width: 24, length: 920, rotY: 0},
    {x: 150, z: 0, width: 24, length: 920, rotY: 0},
    {x: 300, z: 0, width: 24, length: 920, rotY: 0},
    // 5 Horizontal East-West Asphalt Avenues (width = 24)
    {x: 0, z: -340, width: 820, length: 24, rotY: 0},
    {x: 0, z: -170, width: 820, length: 24, rotY: 0},
    {x: 0, z: 0, width: 820, length: 24, rotY: 0},
    {x: 0, z: 170, width: 820, length: 24, rotY: 0},
    {x: 0, z: 340, width: 820, length: 24, rotY: 0},
  ];

  // Elevated concrete sidewalk blocks spanning between the 5×5 avenue grid (skip river canal band z ∈ [229, 281])
  const sidewalks: TownSidewalkSpec[] = [];
  const blockCentersX = [-225, -75, 75, 225];
  const blockCentersZ = [-255, -85, 85, 395];
  for (const bx of blockCentersX) {
    for (const bz of blockCentersZ) {
      sidewalks.push({
        x: bx,
        z: bz,
        width: 124,
        depth: bz === 395 ? 86 : 144,
      });
    }
  }
  for (const bx of blockCentersX) {
    sidewalks.push({x: bx, z: -402, width: 124, depth: 98});
  }

  // 28 Distinct Buildings across the expanded skyline (Panel Apartments 4–8F, Administrative Civic 4–6F, Brick Warehouses & Houses)
  const buildings: TownBuildingSpec[] = [
    // --- Central Administrative & High-Rise Row (z ≈ -85) ---
    {id: 301, x: -75, z: -85, rotY: 0, width: 62, depth: 30, stories: 6, height: 24.0, tint: '#b5b8ba', style: 'administrative'},
    {id: 302, x: 75, z: -85, rotY: Math.PI, width: 58, depth: 28, stories: 5, height: 20.5, tint: '#adb2b5', style: 'administrative'},
    {id: 303, x: -206, z: -50, rotY: 0, width: 48, depth: 22, stories: 7, height: 25.5, tint: '#9ea2a0', style: 'panel'},
    {id: 304, x: -242, z: -120, rotY: Math.PI, width: 46, depth: 22, stories: 6, height: 21.8, tint: '#929796', style: 'panel'},
    {id: 305, x: 205, z: -52, rotY: 0, width: 48, depth: 22, stories: 8, height: 29.0, tint: '#a4a59e', style: 'panel'},
    {id: 306, x: 244, z: -122, rotY: Math.PI, width: 42, depth: 20, stories: 4, height: 14.8, tint: '#929998', style: 'panel'},

    // --- South Residential Courtyard Row (z ≈ +85) ---
    {id: 307, x: -112, z: 85, rotY: Math.PI * 0.5, width: 68, depth: 22, stories: 6, height: 22.0, tint: '#9da19f', style: 'panel'},
    {id: 308, x: -42, z: 54, rotY: 0, width: 42, depth: 20, stories: 5, height: 18.2, tint: '#a2a29b', style: 'panel'},
    {id: 309, x: -42, z: 120, rotY: Math.PI, width: 40, depth: 20, stories: 3, height: 11.4, tint: '#966554', style: 'brick_house'},
    {id: 310, x: 112, z: 85, rotY: -Math.PI * 0.5, width: 66, depth: 22, stories: 7, height: 25.5, tint: '#9ca09e', style: 'panel'},
    {id: 311, x: 42, z: 54, rotY: 0, width: 42, depth: 20, stories: 5, height: 18.2, tint: '#a6a49d', style: 'panel'},
    {id: 312, x: 42, z: 118, rotY: Math.PI, width: 44, depth: 22, stories: 4, height: 14.8, tint: '#969c9c', style: 'panel'},
    {id: 313, x: -225, z: 54, rotY: 0, width: 52, depth: 22, stories: 5, height: 18.2, tint: '#a0a29e', style: 'panel'},
    {id: 314, x: -225, z: 118, rotY: Math.PI, width: 48, depth: 22, stories: 2, height: 8.6, tint: '#8e5a4b', style: 'brick_warehouse'},
    {id: 315, x: 206, z: 52, rotY: 0, width: 46, depth: 22, stories: 6, height: 22.0, tint: '#9a9f9e', style: 'panel'},
    {id: 316, x: 242, z: 122, rotY: Math.PI, width: 40, depth: 20, stories: 3, height: 11.4, tint: '#9c6a58', style: 'brick_house'},

    // --- North Skyline & Power Substation District (z ≈ -255) ---
    {id: 317, x: -112, z: -255, rotY: Math.PI * 0.5, width: 68, depth: 22, stories: 7, height: 25.5, tint: '#9ca1a1', style: 'panel'},
    {id: 318, x: -42, z: -222, rotY: 0, width: 42, depth: 20, stories: 5, height: 18.2, tint: '#a3a29c', style: 'panel'},
    {id: 319, x: -42, z: -288, rotY: Math.PI, width: 42, depth: 20, stories: 6, height: 22.0, tint: '#959b9c', style: 'panel'},
    {id: 320, x: 75, z: -222, rotY: 0, width: 54, depth: 24, stories: 4, height: 16.5, tint: '#b0b4b6', style: 'administrative'},
    {id: 321, x: 75, z: -288, rotY: Math.PI, width: 50, depth: 22, stories: 2, height: 8.8, tint: '#885647', style: 'brick_warehouse'},
    {id: 322, x: -225, z: -255, rotY: 0, width: 52, depth: 24, stories: 5, height: 18.2, tint: '#9c9e9a', style: 'panel'},

    // --- Far North Edge (z ≈ -402) ---
    {id: 323, x: -75, z: -402, rotY: 0, width: 60, depth: 24, stories: 8, height: 29.0, tint: '#9a9e9e', style: 'panel'},
    {id: 324, x: 75, z: -402, rotY: 0, width: 56, depth: 24, stories: 6, height: 22.0, tint: '#a4a49c', style: 'panel'},
    {id: 325, x: -225, z: -402, rotY: 0, width: 46, depth: 22, stories: 2, height: 8.6, tint: '#8d5b4c', style: 'brick_warehouse'},

    // --- South Riverbank District (z ≈ +395) ---
    {id: 326, x: -75, z: 395, rotY: Math.PI, width: 58, depth: 24, stories: 4, height: 14.8, tint: '#989e9d', style: 'panel'},
    {id: 327, x: 75, z: 395, rotY: Math.PI, width: 56, depth: 24, stories: 5, height: 18.2, tint: '#a0a29a', style: 'panel'},
    {id: 328, x: -225, z: 395, rotY: Math.PI, width: 44, depth: 22, stories: 3, height: 11.4, tint: '#946352', style: 'brick_house'},
  ];

  // Concrete Jersey roadblocks placed along avenue shoulders & bridge approaches
  const barriers: TownBarrierSpec[] = [
    {x: -13.5, z: 300, rotY: 0.04, length: 6.4},
    {x: 13.5, z: 210, rotY: -0.05, length: 6.4},
    {x: -13.5, z: 120, rotY: 0.05, length: 6.2},
    {x: 13.5, z: 42, rotY: -0.04, length: 6.2},
    {x: 75, z: 183, rotY: Math.PI * 0.5, length: 6.2},
    {x: 163.5, z: 85, rotY: 0.04, length: 6.2},
    {x: -75, z: 13.5, rotY: Math.PI * 0.5, length: 6.2},
    {x: -163.5, z: -85, rotY: -0.04, length: 6.2},
    {x: -48, z: -156.5, rotY: Math.PI * 0.5, length: 6.0},
    {x: 56, z: -183.5, rotY: Math.PI * 0.5, length: 6.0},
    {x: 163.5, z: -255, rotY: 0.04, length: 6.2},
    {x: 75, z: -326.5, rotY: Math.PI * 0.5, length: 6.2},
    {x: -13.5, z: -380, rotY: -0.05, length: 6.2},
    {x: 136.5, z: 300, rotY: 0.05, length: 6.0},
  ];

  // Burned-out cars & abandoned vehicles scattered beside curbs across the city
  const parkedVehicles: TownParkedVehicleSpec[] = [
    {x: -15.5, z: 325, rotY: 0.18, kind: 'burned_car', color: '#2b2928', burned: true},
    {x: 68, z: 185, rotY: Math.PI * 0.5 + 0.12, kind: 'burned_car', color: '#2d2a29', burned: true},
    {x: 165, z: 120, rotY: -0.14, kind: 'van', color: '#6c757d'},
    {x: 24, z: -15, rotY: Math.PI * 0.5 - 0.08, kind: 'burned_car', color: '#292726', burned: true},
    {x: -75, z: 15.5, rotY: Math.PI * 0.5 + 0.06, kind: 'sedan', color: '#4f5d66'},
    {x: -134.5, z: -48, rotY: 0.12, kind: 'burned_car', color: '#2c2927', burned: true},
    {x: -82, z: -154.5, rotY: Math.PI * 0.5 - 0.14, kind: 'cargo', color: '#5c6150'},
    {x: 165, z: -115, rotY: -0.16, kind: 'burned_car', color: '#2a2826', burned: true},
    {x: 15.5, z: -260, rotY: 0.08, kind: 'sedan', color: '#7a5440'},
    {x: 134.5, z: -295, rotY: 0.24, kind: 'burned_car', color: '#282625', burned: true},
    {x: -165, z: 85, rotY: 0.06, kind: 'van', color: '#5d6b73'},
    {x: -55, z: 325, rotY: Math.PI * 0.5 + 0.2, kind: 'burned_car', color: '#2c2724', burned: true},
    {x: 240, z: 15.5, rotY: Math.PI * 0.5 - 0.1, kind: 'cargo', color: '#5e6352'},
    {x: -245, z: -154.5, rotY: Math.PI * 0.5 + 0.05, kind: 'sedan', color: '#6b4e3d'},
  ];

  const courtyards: TownCourtyardSpec[] = [
    {x: -75, z: 85, width: 52, depth: 58},
    {x: 75, z: 85, width: 52, depth: 58},
    {x: -225, z: -85, width: 50, depth: 54},
    {x: 225, z: 85, width: 50, depth: 54},
    {x: -75, z: -255, width: 56, depth: 58},
  ];

  return {
    centerX: 0,
    centerZ: 0,
    halfWidth: 440,
    halfDepth: 490,
    streets,
    sidewalks,
    courtyards,
    bridge: {
      z: 255,
      riverWidth: 52,
      spanWidth: 880,
      deckY: 0.14,
      roadXs: [-300, -150, 0, 150, 300],
    },
    substation: {
      x: 225,
      z: -255,
      width: 112,
      depth: 126,
    },
    buildings,
    barriers,
    parkedVehicles,
  };
}

export function buildTownSector(_sector: number): TownSectorLayout {
  return buildStandaloneCityLayout();
}

export function getTownCenterForSector(_sector: number) {
  return {x: 0, z: 0, halfWidth: 440, halfDepth: 490};
}

export function distanceToTownFootprint(x: number, z: number, _sector: number): number {
  const dx = Math.max(0, Math.abs(x) - 440);
  const dz = Math.max(0, Math.abs(z) - 490);
  return Math.hypot(dx, dz);
}

/**
 * Terrain height function cleanly separated per map:
 * - Map 1 ('forest'): Flat along the winding muddy dirt road corridor, soft overcast hills in far field & forest margins.
 * - Map 2 ('city'): Completely flat (y = 0) across the entire standalone urban district & surrounding apron, gentle hills far outside.
 */
export function getTerrainHeight(
  x: number,
  z: number,
  sector = 1,
  mapId: MapId = 'forest',
): number {
  return sampleTerrainHeight(x, z, sector, mapId);
}

export function buildRefineryLayout(): RefinerySectorLayout {
  const tanks: RefineryTankSpec[] = [
    // East Tank Farm — large white/grey crude oil cylindrical storage tanks
    {id: 1, x: 78, z: 165, radius: 18, height: 15, color: '#cbd1d6', stripeColor: '#ca8a04'},
    {id: 2, x: 132, z: 165, radius: 18, height: 15, color: '#c4c9cd', stripeColor: '#b91c1c'},
    {id: 3, x: 78, z: 108, radius: 16, height: 14, color: '#d0d5d9', stripeColor: '#ca8a04'},
    {id: 4, x: 132, z: 108, radius: 16, height: 14, color: '#b6bec4', stripeColor: '#ea580c'},
    // North-East Refined Fuel Tank Farm
    {id: 5, x: 84, z: -120, radius: 20, height: 16, color: '#cbd2d8', stripeColor: '#b91c1c'},
    {id: 6, x: 144, z: -120, radius: 20, height: 16, color: '#c0c6cb', stripeColor: '#ca8a04'},
    {id: 7, x: 84, z: -182, radius: 15, height: 13, color: '#b5b8ba', stripeColor: '#ea580c'},
    {id: 8, x: 144, z: -182, radius: 15, height: 13, color: '#cbd1d6', stripeColor: '#ca8a04'},
    // West Auxiliary Spherical/Cylindrical Tanks
    {id: 9, x: -78, z: 180, radius: 13, height: 12, color: '#c3c9ce', stripeColor: '#3b82f6'},
    {id: 10, x: -120, z: 180, radius: 13, height: 12, color: '#bcc2c7', stripeColor: '#b91c1c'},
  ];

  const towers: RefineryTowerSpec[] = [
    // West Primary Distillation & Fractionating Column Cluster
    {id: 1, x: -74, z: -18, radius: 4.4, height: 42},
    {id: 2, x: -94, z: -26, radius: 3.8, height: 34},
    {id: 3, x: -112, z: -12, radius: 5.0, height: 48},
    {id: 4, x: -76, z: -56, radius: 3.4, height: 29},
    {id: 5, x: -104, z: -64, radius: 4.2, height: 37},
    // North Cracking Towers
    {id: 6, x: -78, z: -185, radius: 4.6, height: 40},
    {id: 7, x: -104, z: -195, radius: 3.6, height: 32},
    // Tall Flare Stack burning orange-yellow flame high above the complex!
    {id: 8, x: -148, z: -110, radius: 1.8, height: 64, isFlare: true},
    // East Secondary Exhaust Stack
    {id: 9, x: 168, z: 22, radius: 2.1, height: 44, isFlare: true},
  ];

  const pipes: RefineryPipeSpec[] = [
    // Overhead steel pipe racks bridging cleanly across the asphalt highway!
    {x0: -78, z0: 42, x1: 82, z1: 42, y: 12.5, radius: 0.9},
    {x0: -78, z0: -88, x1: 82, z1: -88, y: 13.0, radius: 1.0},
    // Longitudinal pipe runs linking columns to tank farms
    {x0: -78, z0: -195, x1: -78, z1: 180, y: 8.2, radius: 0.75},
    {x0: 56, z0: -185, x1: 56, z1: 170, y: 7.4, radius: 0.75},
    {x0: 56, z0: 136, x1: 134, z1: 136, y: 5.5, radius: 0.65},
    {x0: 56, z0: -150, x1: 146, z1: -150, y: 5.8, radius: 0.65},
  ];

  const walls: RefineryWallSpec[] = [
    // Bund containment concrete walls surrounding East Tank Farm
    {x: 105, z: 196, length: 98, height: 2.6, rotY: 0},
    {x: 105, z: 78, length: 98, height: 2.6, rotY: 0},
    {x: 158, z: 137, length: 118, height: 2.6, rotY: Math.PI / 2},
    // Bund walls surrounding North-East Tank Farm
    {x: 114, z: -90, length: 106, height: 2.6, rotY: 0},
    {x: 114, z: -214, length: 106, height: 2.6, rotY: 0},
    {x: 168, z: -152, length: 124, height: 2.6, rotY: Math.PI / 2},
    // Highway blast barriers along flanks (never blocking asphalt lane!)
    {x: -16.5, z: 220, length: 12, height: 1.8, rotY: Math.PI / 2},
    {x: 18.5, z: 85, length: 12, height: 1.8, rotY: Math.PI / 2},
    {x: -16.5, z: -135, length: 12, height: 1.8, rotY: Math.PI / 2},
  ];

  const buildings: RefineryBuildingSpec[] = [
    // Control House & Pump Station Buildings
    {id: 1, x: -56, z: 72, width: 28, depth: 16, height: 8.5, rotY: 0, color: '#6e757a'},
    {id: 2, x: 54, z: 0, width: 24, depth: 18, height: 9.0, rotY: 0, color: '#787b75'},
    {id: 3, x: -52, z: -128, width: 26, depth: 16, height: 7.5, rotY: 0, color: '#656c70'},
    {id: 4, x: 50, z: 248, width: 16, depth: 12, height: 5.5, rotY: 0, color: '#74787a'},
  ];

  return {
    highwayWidth: 22.0,
    tanks,
    towers,
    pipes,
    walls,
    buildings,
  };
}

export function sampleTerrainHeight(
  x: number,
  z: number,
  sector: number,
  mapId: MapId = 'forest',
): number {
  if (mapId === 'city') {
    const tDist = distanceToTownFootprint(x, z, sector);
    if (tDist < 90) return 0;
    const idx = Math.max(0, Math.min(2, sector - 1));
    const fbm = terrainNoises[idx];
    const fade = Math.min(1, (tDist - 90) / 260);
    const smooth = fade * fade * (3 - 2 * fade);
    return smooth * (fbm(x * 0.003, z * 0.003, 2) * 0.5 + 0.5) * 32.0;
  }

  if (mapId === 'refinery') {
    const dBox = Math.hypot(
      Math.max(0, Math.abs(x) - 210),
      Math.max(0, Math.abs(z) - 420),
    );
    if (dBox < 65) return 0;
    const idx = Math.max(0, Math.min(2, sector - 1));
    const fbm = terrainNoises[idx];
    const fade = Math.min(1, (dBox - 65) / 280);
    const smooth = fade * fade * (3 - 2 * fade);
    return smooth * (fbm(x * 0.0028, z * 0.0028, 2) * 0.5 + 0.5) * 26.0;
  }

  const idx = Math.max(0, Math.min(2, sector - 1));
  const fbm = terrainNoises[idx];
  const rDist = distanceToRoadSpline(x, z, sector, 'forest');
  let baseH = 0;
  if (rDist >= 36) {
    const edgeFade = Math.min(1, (rDist - 36) / 140);
    const smooth = edgeFade * edgeFade * (3 - 2 * edgeFade);
    const gentle = (fbm(x * 0.0032, z * 0.0032, 3) * 0.5 + 0.5) * 14.0;
    const distC = Math.hypot(x, z);
    const rimT = Math.max(0, Math.min(1, (distC - 660) / 300));
    const rimSmooth = rimT * rimT * (3 - 2 * rimT);
    const rim = rimSmooth * (fbm(x * 0.0045, z * 0.0045, 2) * 0.5 + 0.5) * 38.0;
    baseH = gentle * smooth + rim;
  }
  // True terrain-deformed zig-zag trench carve down to y = -2.2!
  const trenchCarve = sampleTrenchCarve(x, z, sector);
  return baseH + trenchCarve.offset;
}

export interface SectorLayout {
  mapId: MapId;
  targets: TargetEntity[];
  jammers: JammerEntity[];
  obstacles: ObstacleEntity[];
  trenches: TrenchSegment[];
  interactiveProps: InteractiveProp[];
  gates: TrainingGate[];
  town: TownSectorLayout | null;
  refinery: RefinerySectorLayout | null;
  pineTrees: ForestPropInstance[];
  oakTrees: ForestPropInstance[];
  birchTrees: ForestPropInstance[];
  deadTrees: ForestPropInstance[];
  shrubs: ForestPropInstance[];
  fallenLogs: ForestPropInstance[];
  boulders: ForestPropInstance[];
  treeTrunks: Array<{
    x: number;
    z: number;
    y: number;
    radius: number;
    height: number;
  }>;
}

const INFANTRY_UNIFORMS = ['#3b4a33', '#49523b', '#36443d', '#4d4838'];
const INFANTRY_HELMETS = ['#252e20', '#2e3326', '#212926', '#332f25'];

function makeTarget(
  id: number,
  kind: TargetKind,
  x: number,
  z: number,
  sector: number,
  mapId: MapId,
  opts: Partial<TargetEntity> = {},
): TargetEntity {
  const groundY = Math.max(0, sampleTerrainHeight(x, z, sector, mapId));
  const defaults: Record<
    TargetKind,
    {radius: number; hp: number; points: number; required: boolean; yOffset: number}
  > = {
    apc: {radius: 4.3, hp: 1, points: 320, required: true, yOffset: 0}, // Main Battle Tank (T-72/T-90)
    btr: {radius: 4.1, hp: 1, points: 260, required: true, yOffset: 0}, // Wheeled APC / BTR 8x8
    ifv: {radius: 3.9, hp: 1, points: 260, required: true, yOffset: 0}, // Tracked IFV / BMP
    sam_pantsir: {radius: 4.6, hp: 1, points: 480, required: true, yOffset: 0}, // Pantsir-S1 Mobile AD Truck
    sam_patriot: {radius: 5.4, hp: 1, points: 550, required: true, yOffset: 0}, // Patriot SAM Launcher & Radar
    truck: {radius: 4.3, hp: 1, points: 240, required: true, yOffset: 0}, // 6x6 Supply & Fuel Truck
    buggy: {radius: 3.1, hp: 1, points: 240, required: true, yOffset: 0}, // Fast 4x4 MRAP / Armored Buggy
    jeep: {radius: 2.9, hp: 1, points: 200, required: true, yOffset: 0}, // Open-Top UAZ-style Off-Road Jeep
    motorcycle: {radius: 2.0, hp: 1, points: 160, required: true, yOffset: 0}, // Military Sidecar Motorcycle
    arv: {radius: 4.5, hp: 1, points: 400, required: false, yOffset: 0},
    barrel: {radius: 3.1, hp: 1, points: 100, required: false, yOffset: 0},
    drone: {radius: 3.4, hp: 1, points: 500, required: false, yOffset: 28},
    uav: {radius: 4.8, hp: 1, points: 500, required: false, yOffset: 118},
    infantry: {radius: 1.35, hp: 1, points: 100, required: true, yOffset: 0},
    netbarrier: {radius: 6.4, hp: 1, points: 0, required: false, yOffset: 0},
  };
  const d = defaults[kind];
  const hasCage = opts.hasCopeCage ?? false;
  return {
    id,
    kind,
    required: opts.required ?? d.required,
    x,
    y: opts.y ?? groundY + d.yOffset,
    z,
    rotY: opts.rotY ?? 0,
    radius: opts.radius ?? d.radius,
    hp: d.hp,
    maxHp: d.hp,
    alive: true,
    missionTag: opts.missionTag,
    hasCopeCage: hasCage,
    cageIntact: hasCage,
    hasEwJammer: opts.hasEwJammer ?? false,
    ewRange: opts.ewRange ?? (opts.hasEwJammer ? 180 : 0),
    isInterceptor: false,
    points: opts.points ?? d.points,
    splineT: opts.splineT,
    splineSpeed: opts.splineSpeed,
    splineDir: opts.splineDir,
    splineLaneOffset: opts.splineLaneOffset,
    despawnAtEnd: opts.despawnAtEnd ?? false,
    pairId: opts.pairId,
    patrolCenterX: opts.patrolCenterX,
    patrolCenterZ: opts.patrolCenterZ,
    patrolRadius: opts.patrolRadius,
    patrolSpeed: opts.patrolSpeed,
    patrolAngle: opts.patrolAngle,
    ellipseRatio: opts.ellipseRatio ?? 1.0,
    baseAltitude: opts.baseAltitude ?? opts.y ?? groundY + d.yOffset,
    lineAxis: opts.lineAxis,
    lineStart: opts.lineStart,
    lineEnd: opts.lineEnd,
    lineFixed: opts.lineFixed,
    lineSpeed: opts.lineSpeed,
    lineDir: opts.lineDir ?? 1,
    bobPhase: opts.bobPhase ?? id * 1.1,
    fireCooldown: 0.9 + (id % 5) * 0.25,
    burstLeft: 0,
    aimProgress: 0,
    alerted: false,
    muzzleFlash: 0,
    contrailTimer: 0,
    pausedTimer: 0,
    smokeTimer: 0,
    evadeTimer: 0,
    evadeSide: id % 2 === 0 ? 1 : -1,
    evadeOffset: 0,
    turretYaw: 0,
    uniformColor: INFANTRY_UNIFORMS[id % INFANTRY_UNIFORMS.length],
    helmetColor: INFANTRY_HELMETS[id % INFANTRY_HELMETS.length],
    hasOptic: opts.hasOptic ?? false,
    hasThermalScope: opts.hasThermalScope ?? false,
    scopeGlintTimer: 0,
    spotReactionTimer: 0,
    panicDuck: false,
    inTrench: opts.inTrench ?? false,
  };
}

export type RoadVehicleKind =
  | 'apc'
  | 'btr'
  | 'ifv'
  | 'sam_pantsir'
  | 'sam_patriot'
  | 'truck'
  | 'buggy'
  | 'jeep'
  | 'motorcycle';

export const ROAD_VEHICLE_KINDS: readonly RoadVehicleKind[] = [
  'apc', // Main Battle Tank (T-72/T-90)
  'btr', // 8x8 Wheeled APC (BTR)
  'ifv', // Tracked IFV (BMP)
  'sam_pantsir', // Pantsir-S1 Mobile Air Defense Truck
  'sam_patriot', // Patriot SAM Launcher Trailer & Radar
  'truck', // Heavy 6x6 Military Supply & Fuel Truck
  'buggy', // Fast Recon MRAP / Armored Buggy
  'jeep', // Open-Top Military Off-Road Jeep (UAZ style)
  'motorcycle', // Military Sidecar Motorcycle (3-wheel)
];

export function createRoadArmoredVehicle(
  id: number,
  kind: RoadVehicleKind,
  sector: number,
  startT = 0.005,
  copeCagesEnabled = true,
  hasEwJammer = false,
  mapId: MapId = 'forest',
): TargetEntity {
  const pt = sampleRoadSpline(startT, sector, mapId);
  const speed =
    kind === 'motorcycle'
      ? 22.5
      : kind === 'jeep'
        ? 21.0
        : kind === 'buggy'
          ? 19.5
          : kind === 'btr'
            ? 16.5
            : kind === 'ifv'
              ? 15.0
              : kind === 'sam_pantsir'
                ? 12.5
                : kind === 'sam_patriot'
                  ? 10.5
                  : kind === 'truck'
                    ? 13.5
                    : 13.0;
  return makeTarget(id, kind, pt.x, pt.z, sector, mapId, {
    y: sampleTerrainHeight(pt.x, pt.z, sector, mapId) + 0.08,
    rotY: pt.rotY,
    splineT: startT,
    splineSpeed: speed,
    splineDir: 1,
    despawnAtEnd: true,
    hasCopeCage:
      kind === 'buggy' ||
      kind === 'jeep' ||
      kind === 'motorcycle' ||
      kind === 'sam_patriot' ||
      kind === 'sam_pantsir'
        ? false
        : copeCagesEnabled,
    hasEwJammer: hasEwJammer || kind === 'sam_pantsir',
    ewRange: hasEwJammer || kind === 'sam_pantsir' ? 180 : 0,
    missionTag: hasEwJammer ? 'ew_truck' : 'convoy_armor',
  });
}

export const PATROL_PAIR_ROAD_TS = [0.28, 0.37, 0.46, 0.55, 0.64, 0.74] as const;

/** Fixed sidewalk & building-entrance patrol anchors for Map 2 (Standalone Urban City Sector). */
const CITY_INFANTRY_PATROLS: ReadonlyArray<{
  x: number;
  z: number;
  axis: 'x' | 'z';
  start: number;
  end: number;
  hasOptic?: boolean;
}> = [
  {x: -18, z: 196, axis: 'z', start: 186, end: 226, hasOptic: true}, // Bridge north approach west sidewalk
  {x: 75, z: 92, axis: 'x', start: 42, end: 102}, // Residential courtyard patrol
  {x: -75, z: -22, axis: 'x', start: -120, end: -30, hasOptic: true}, // Administrative building plaza
  {x: 170, z: -230, axis: 'z', start: -300, end: -195}, // Power substation security perimeter
  {x: -16, z: -250, axis: 'z', start: -315, end: -195, hasOptic: true}, // Northern residential avenue
  {x: 132, z: 115, axis: 'z', start: 40, end: 150}, // East courtyard entrance
];

/**
 * Spawns a fresh 2-man enemy infantry patrol pair (human height = 1.80 units).
 * - Map 1 ('forest'): patrols open golden field alongside the forest edge.
 * - Map 2 ('city'): patrols wide sidewalks and building entrances.
 */
export function createInfantryPatrolPair(
  pairId: number,
  startId: number,
  sector: number,
  fromNorthernSpawn = false,
  mapId: MapId = 'forest',
): TargetEntity[] {
  const pairIdx = Math.max(0, pairId - 1);

  if (mapId === 'city') {
    const anchor = CITY_INFANTRY_PATROLS[pairIdx % CITY_INFANTRY_PATROLS.length];
    const spawnX = fromNorthernSpawn ? anchor.x : anchor.x;
    const spawnZ = fromNorthernSpawn ? Math.min(anchor.z, -210) : anchor.z;
    const members: TargetEntity[] = [];
    for (let member = 0; member < 2; member++) {
      const offX = anchor.axis === 'z' ? (member === 0 ? -1.4 : 1.4) : 0;
      const offZ = anchor.axis === 'x' ? (member === 0 ? -1.4 : 1.4) : 0;
      const sx = spawnX + offX;
      const sz = spawnZ + offZ;
      const isSpotter = member === 0 && Boolean(anchor.hasOptic);
      members.push(
        makeTarget(startId + member, 'infantry', sx, sz, sector, 'city', {
          y: 0.14, // Flush on raised sidewalk surface (y = 0.14)
          rotY: Math.PI,
          required: true,
          points: isSpotter ? 140 : 100,
          pairId,
          hasOptic: isSpotter,
          hasThermalScope: isSpotter && pairIdx % 4 === 0,
          lineAxis: anchor.axis,
          lineStart: fromNorthernSpawn ? Math.min(anchor.start, spawnZ) : anchor.start,
          lineEnd: anchor.end,
          lineFixed: anchor.axis === 'x' ? sz : sx,
          lineSpeed: 2.1 + (pairIdx % 3) * 0.25,
          lineDir: 1,
        }),
      );
    }
    return members;
  }

  const homeT = PATROL_PAIR_ROAD_TS[pairIdx % PATROL_PAIR_ROAD_TS.length];
  const spHome = sampleRoadSpline(homeT, sector, 'forest');
  const fieldOffset = 15 + (pairIdx % 3) * 14;
  const homeBaseX = spHome.x - spHome.nx * fieldOffset;
  const homeBaseZ = spHome.z - spHome.nz * fieldOffset;

  const spSpawn = fromNorthernSpawn ? sampleRoadSpline(0.84, sector, 'forest') : spHome;
  const spawnBaseX = fromNorthernSpawn
    ? spSpawn.x - spSpawn.nx * (18 + (pairIdx % 3) * 9)
    : homeBaseX;
  const spawnBaseZ = fromNorthernSpawn
    ? spSpawn.z - spSpawn.nz * (18 + (pairIdx % 3) * 9)
    : homeBaseZ;

  const patrolSpeed = 2.1 + ((pairIdx * 37) % 10) * 0.09;
  const members: TargetEntity[] = [];
  for (let member = 0; member < 2; member++) {
    const sideShift = member === 0 ? -1.8 : 1.8;
    const sx = spawnBaseX - spSpawn.nx * sideShift;
    const sz = spawnBaseZ - spSpawn.nz * sideShift;
    const endZ = fromNorthernSpawn
      ? Math.max(spawnBaseZ, homeBaseZ + 22)
      : homeBaseZ + 26;
    const startZ = fromNorthernSpawn
      ? Math.min(spawnBaseZ, homeBaseZ - 26)
      : homeBaseZ - 26;
    const isSpotter = member === 0 && pairIdx % 2 === 0;
    members.push(
      makeTarget(startId + member, 'infantry', sx, sz, sector, 'forest', {
        y: sampleTerrainHeight(sx, sz, sector, 'forest'),
        rotY: Math.PI,
        required: true,
        points: isSpotter ? 140 : 100,
        pairId,
        hasOptic: isSpotter,
        hasThermalScope: isSpotter && pairIdx % 4 === 0,
        lineAxis: 'z',
        lineStart: startZ,
        lineEnd: endZ,
        lineFixed: sx,
        lineSpeed: patrolSpeed,
        lineDir: 1,
      }),
    );
  }
  return members;
}

/**
 * Builds ONE of two completely separate environments based on `options.mapId`:
 * - 'forest': Pure Forest-Edge Dirt Road & Golden Field (ZERO buildings or city blocks anywhere!)
 * - 'city': Standalone Urban City Sector (18 panel apartments & brick warehouses, avenues, sidewalks, roadblocks, burned-out cars)
 */
export function buildSectorLayout(
  sector: number,
  options?: Partial<MapSettings>,
): SectorLayout {
  const mapId: MapId =
    options?.mapId === 'city'
      ? 'city'
      : options?.mapId === 'refinery'
        ? 'refinery'
        : 'forest';
  const mode = options?.mode ?? 'freeflight';
  const missionId = options?.missionId ?? 'm1';
  const isCampaign = mode === 'campaign';
  const copeCagesEnabled =
    isCampaign && missionId === 'm5'
      ? true
      : (options?.copeCagesEnabled ?? true);
  const uavCount =
    isCampaign && missionId === 'm4'
      ? 2
      : Math.max(0, Math.min(4, options?.uavCount ?? 2));

  const targets: TargetEntity[] = [];
  const jammers: JammerEntity[] = [];
  const obstacles: ObstacleEntity[] = [];
  const trenches: TrenchSegment[] = [];
  const interactiveProps: InteractiveProp[] = [];
  const pineTrees: ForestPropInstance[] = [];
  const oakTrees: ForestPropInstance[] = [];
  const birchTrees: ForestPropInstance[] = [];
  const deadTrees: ForestPropInstance[] = [];
  const shrubs: ForestPropInstance[] = [];
  const fallenLogs: ForestPropInstance[] = [];
  const boulders: ForestPropInstance[] = [];
  const treeTrunks: SectorLayout['treeTrunks'] = [];
  const rng = createSeededRandom(
    sector * 31991 + (mapId === 'city' ? 911 : mapId === 'refinery' ? 433 : 55),
  );

  let nextId = 1;

  // --- 1. INITIAL CONVOY (ALL 9 distinct vehicle types including UAZ Jeep & Sidecar Motorcycle!) ---
  const initTs =
    mapId === 'city'
      ? [0.06, 0.16, 0.26, 0.36, 0.46, 0.56, 0.66, 0.76, 0.85]
      : mapId === 'refinery'
        ? [0.1, 0.19, 0.28, 0.37, 0.46, 0.55, 0.64, 0.73, 0.82]
        : [0.14, 0.22, 0.3, 0.38, 0.46, 0.54, 0.62, 0.7, 0.78];
  const initKinds: RoadVehicleKind[] = [
    'jeep',
    'apc',
    'btr',
    'ifv',
    'motorcycle',
    'sam_pantsir',
    'sam_patriot',
    'truck',
    'buggy',
  ];
  initKinds.forEach((kind, idx) => {
    targets.push(
      createRoadArmoredVehicle(
        nextId++,
        kind,
        sector,
        initTs[idx],
        kind === 'buggy' ||
          kind === 'jeep' ||
          kind === 'motorcycle' ||
          kind === 'sam_patriot' ||
          kind === 'sam_pantsir'
          ? false
          : copeCagesEnabled,
        kind === 'truck' && missionId === 'm2',
        mapId,
      ),
    );
  });

  // --- 2. INFANTRY PAIRS (6 × 2 SOLDIERS, height = 1.80u) ---
  if (mapId === 'refinery') {
    const refInfantryAnchors: ReadonlyArray<{
      x: number;
      z: number;
      axis: 'x' | 'z';
      start: number;
      end: number;
    }> = [
      {x: 42, z: 145, axis: 'z', start: 95, end: 185},
      {x: 42, z: -135, axis: 'z', start: -195, end: -100},
      {x: -44, z: -20, axis: 'z', start: -75, end: 25},
      {x: -40, z: 170, axis: 'x', start: -95, end: -25},
      {x: 24, z: 220, axis: 'z', start: 195, end: 265},
      {x: -24, z: -175, axis: 'z', start: -230, end: -135},
    ];
    refInfantryAnchors.forEach((a, idx) => {
      for (let m = 0; m < 2; m++) {
        const sx = a.axis === 'z' ? a.x + (m === 0 ? -1.4 : 1.4) : a.x;
        const sz = a.axis === 'x' ? a.z + (m === 0 ? -1.4 : 1.4) : a.z;
        targets.push(
          makeTarget(nextId++, 'infantry', sx, sz, sector, 'refinery', {
            y: 0.04,
            rotY: Math.PI,
            pairId: idx + 1,
            hasOptic: m === 0 && idx % 2 === 0,
            lineAxis: a.axis,
            lineStart: a.start,
            lineEnd: a.end,
            lineFixed: a.axis === 'x' ? sz : sx,
            lineSpeed: 2.0 + (idx % 3) * 0.25,
            lineDir: 1,
          }),
        );
      }
    });
  } else {
    PATROL_PAIR_ROAD_TS.forEach((_, pairIdx) => {
      const pairMembers = createInfantryPatrolPair(pairIdx + 1, nextId, sector, false, mapId);
      nextId += pairMembers.length;
      targets.push(...pairMembers);
    });
  }

  // --- 3. OPTIONAL HIGH-ALTITUDE RECON UAVs ---
  for (let u = 0; u < uavCount; u++) {
    const rad = mapId === 'city' ? 190 + u * 60 : mapId === 'refinery' ? 210 + u * 55 : 220 + u * 70;
    const startAng = (u / Math.max(1, uavCount)) * Math.PI * 2 + 0.5;
    targets.push(
      makeTarget(nextId++, 'uav', Math.cos(startAng) * rad, Math.sin(startAng) * rad, sector, mapId, {
        y: 120,
        baseAltitude: 120,
        patrolCenterX: 0,
        patrolCenterZ: 0,
        patrolRadius: rad,
        patrolSpeed: (15.0 / rad) * (u % 2 === 0 ? 1 : -1),
        patrolAngle: startAng,
        required: isCampaign && missionId === 'm4',
        missionTag: missionId === 'm4' ? 'sky_uav' : undefined,
      }),
    );
  }

  // --- MAP 2: STANDALONE URBAN CITY SECTOR (ZERO forest belt clutter!) ---
  if (mapId === 'city') {
    const town = buildStandaloneCityLayout();
    const gates: TrainingGate[] = [0.22, 0.42, 0.62, 0.8].map((tv, gi) => {
      const gp = sampleRoadSpline(tv, sector, 'city');
      return {
        id: gi + 1,
        x: gp.x,
        y: 14 + (gi % 2) * 3,
        z: gp.z,
        rotY: gp.rotY,
        radius: 8.2,
        passed: false,
      };
    });
    return {
      mapId: 'city',
      targets,
      jammers,
      obstacles,
      trenches,
      interactiveProps,
      gates,
      town,
      refinery: null,
      pineTrees,
      oakTrees,
      birchTrees,
      deadTrees,
      shrubs,
      fallenLogs,
      boulders,
      treeTrunks,
    };
  }

  // --- MAP 3: STANDALONE INDUSTRIAL OIL REFINERY (НПЗ) & ASPHALT HIGHWAY ---
  if (mapId === 'refinery') {
    const refinery = buildRefineryLayout();
    // Add chain-exploding fuel barrel clusters beside the tank farms and loading bay!
    const barrelSpots: Array<[number, number]> = [
      [52, 165],
      [52, 118],
      [52, -125],
      [52, -172],
      [-50, 152],
      [-54, -44],
      [-36, 98],
    ];
    for (const [bx, bz] of barrelSpots) {
      targets.push(
        makeTarget(nextId++, 'barrel', bx, bz, sector, 'refinery', {
          y: 0.04,
          required: false,
          points: 180,
          missionTag: 'lead_fuel',
        }),
      );
    }
    const gates: TrainingGate[] = [0.2, 0.38, 0.56, 0.74].map((tv, gi) => {
      const gp = sampleRoadSpline(tv, sector, 'refinery');
      return {
        id: gi + 1,
        x: gp.x,
        y: 16 + (gi % 2) * 4,
        z: gp.z,
        rotY: gp.rotY,
        radius: 8.4,
        passed: false,
      };
    });
    return {
      mapId: 'refinery',
      targets,
      jammers,
      obstacles,
      trenches,
      interactiveProps,
      gates,
      town: null,
      refinery,
      pineTrees,
      oakTrees,
      birchTrees,
      deadTrees,
      shrubs,
      fallenLogs,
      boulders,
      treeTrunks,
    };
  }

  // --- MAP 1: OVERCAST FOREST TRENCHES & MUDDY DIRT ROAD (ZERO BUILDINGS!) ---
  // Generate connected zig-zag earthen trench network directly synced with terrain-deformed vertex carve (y = -2.2!)
  const carveSegs = getForestTrenchCarveSegments(sector);
  carveSegs.forEach((seg, ti) => {
    const floorY = sampleTerrainHeight(seg.cx, seg.cz, sector, 'forest');
    trenches.push({
      id: ti + 1,
      x: seg.cx,
      y: floorY, // sits directly on the carved y = -2.2 trench bottom!
      z: seg.cz,
      rotY: seg.rotY,
      length: seg.len,
      hasDugout: seg.hasDugout,
      hasCamoNet: seg.hasCamoNet,
    });
    // Populate each zig-zag trench segment with 1–2 camouflaged soldiers standing on duckboards at y = -2.14!
    const soldierCount = ti % 2 === 0 ? 2 : 1;
    for (let si = 0; si < soldierCount; si++) {
      const frac = soldierCount === 2 ? (si === 0 ? 0.28 : 0.72) : 0.5;
      const sx = seg.x0 + (seg.x1 - seg.x0) * frac;
      const sz = seg.z0 + (seg.z1 - seg.z0) * frac;
      const sy = sampleTerrainHeight(sx, sz, sector, 'forest') + 0.06;
      targets.push(
        makeTarget(nextId++, 'infantry', sx, sz, sector, 'forest', {
          y: sy,
          rotY: seg.rotY + Math.PI * 0.5,
          required: true,
          points: 130,
          inTrench: true,
          hasOptic: ti % 3 === 0 && si === 0,
        }),
      );
    }
  });

  // Also add 2 agile Military Sidecar Motorcycles patrolling across the open grassy field on Map 1!
  const motoSpots = [
    {t: 0.31, sideOff: -56, rad: 46, spd: 0.36},
    {t: 0.54, sideOff: -68, rad: 54, spd: -0.32},
  ];
  for (const ms of motoSpots) {
    const sp = sampleRoadSpline(ms.t, sector, 'forest');
    const cx = sp.x + sp.nx * ms.sideOff;
    const cz = sp.z + sp.nz * ms.sideOff;
    targets.push(
      makeTarget(nextId++, 'motorcycle', cx + ms.rad, cz, sector, 'forest', {
        y: sampleTerrainHeight(cx + ms.rad, cz, sector, 'forest') + 0.08,
        required: true,
        points: 180,
        patrolCenterX: cx,
        patrolCenterZ: cz,
        patrolRadius: ms.rad,
        patrolSpeed: ms.spd,
        patrolAngle: 0,
      }),
    );
  }

  const isBlockedForTree = (tx: number, tz: number): boolean => {
    // STRICT RULE: ZERO trees within 15 units of the road curve centerline!
    if (distanceToRoadSpline(tx, tz, sector, 'forest') < ROAD_TREE_CLEARANCE) return true;
    // Keep launch clearing uncluttered
    const pad = getLaunchPadForSector(sector, 'forest');
    if (Math.hypot(tx - pad.x, tz - pad.z) < 12) return true;
    // Keep deep carved zig-zag trench corridor clear of clipping tree trunks!
    if (sampleTrenchCarve(tx, tz, sector).dist < TRENCH_BERM_OUTER_HALF_W + 2.8) return true;
    return false;
  };

  const pushForestTree = (tx: number, tz: number) => {
    if (isBlockedForTree(tx, tz)) return;
    // Realistic height = 12–16 units (relative to 1.8u human soldiers & 3.6×7.5m tanks)
    const scale = 0.68 + rng() * 0.22;
    const ty = sampleTerrainHeight(tx, tz, sector, 'forest');
    const inst: ForestPropInstance = {
      x: tx,
      y: ty,
      z: tz,
      rotY: rng() * Math.PI * 2,
      scale,
      leanX: (rng() - 0.5) * 0.06,
      leanZ: (rng() - 0.5) * 0.06,
      colorIdx: Math.floor(rng() * 3),
    };
    const r = rng();
    if (r < 0.14 && deadTrees.length < 180) {
      // Bare dead/charred tree trunks mixed realistically through the overcast forest!
      deadTrees.push(inst);
    } else if (r < 0.64) {
      pineTrees.push(inst);
    } else if (r < 0.87) {
      birchTrees.push(inst);
    } else {
      oakTrees.push(inst);
    }
    treeTrunks.push({x: tx, z: tz, y: ty, radius: 0.85 * scale, height: 17.8 * scale});
  };

  // A) Dense tree wall running continuously along the RIGHT forest border of the winding road (ALL the way north!)
  const roadSamples = getRoadSamples(sector, 'forest');
  for (let i = 4; i < roadSamples.length - 4; i += 2) {
    const rs = roadSamples[i];
    for (let layer = 0; layer < 4; layer++) {
      const distRight = 17.5 + layer * 16.0 + rng() * 8.0;
      const tx = rs.x + rs.nx * distRight + (rng() - 0.5) * 5.0;
      const tz = rs.z + rs.nz * distRight + (rng() - 0.5) * 5.0;
      pushForestTree(tx, tz);
    }
    if (shrubs.length < 240) {
      const sx = rs.x + rs.nx * (13.0 + rng() * 14.0);
      const sz = rs.z + rs.nz * (13.0 + rng() * 14.0);
      if (distanceToRoadSpline(sx, sz, sector, 'forest') >= 12.5) {
        shrubs.push({
          x: sx,
          y: sampleTerrainHeight(sx, sz, sector, 'forest'),
          z: sz,
          rotY: rng() * Math.PI * 2,
          scale: 0.8 + rng() * 1.15,
          leanX: 0,
          leanZ: 0,
          colorIdx: Math.floor(rng() * 3),
        });
      }
    }
  }

  // B) Deep pine/birch forest belt across the entire RIGHT side (+X, signedDist >= 15.0)
  for (let gz = -900; gz <= 900; gz += 38) {
    for (let gx = -120; gx <= 900; gx += 38) {
      if (pineTrees.length + birchTrees.length + oakTrees.length >= 1500) break;
      const x = gx + (rng() - 0.5) * 18;
      const z = gz + (rng() - 0.5) * 18;
      if (Math.hypot(x, z) > 960) continue;
      const sDist = signedDistanceToRoadSpline(x, z, sector, 'forest');
      if (sDist < ROAD_TREE_CLEARANCE) continue;
      pushForestTree(x, z);
    }
  }

  // Sparse low bushes on the left field border for soldier concealment cover
  for (let i = 10; i < roadSamples.length - 10 && shrubs.length < 310; i += 6) {
    const rs = roadSamples[i];
    const sx = rs.x - rs.nx * (14.5 + rng() * 38.0);
    const sz = rs.z - rs.nz * (14.5 + rng() * 38.0);
    if (distanceToRoadSpline(sx, sz, sector, 'forest') >= 13.5) {
      shrubs.push({
        x: sx,
        y: sampleTerrainHeight(sx, sz, sector, 'forest'),
        z: sz,
        rotY: rng() * Math.PI * 2,
        scale: 0.75 + rng() * 0.9,
        leanX: 0,
        leanZ: 0,
        colorIdx: Math.floor(rng() * 3),
      });
    }
  }

  // Natural forest props only (fallen logs & mossy rocks deep inside right forest belt)
  for (let i = 0; i < 34; i++) {
    const sp = sampleRoadSpline(0.08 + rng() * 0.84, sector, 'forest');
    const lx = sp.x + sp.nx * (20 + rng() * 36);
    const lz = sp.z + sp.nz * (20 + rng() * 36);
    if (distanceToRoadSpline(lx, lz, sector, 'forest') < ROAD_TREE_CLEARANCE + 2) continue;
    const ty = sampleTerrainHeight(lx, lz, sector, 'forest');
    if (i % 2 === 0) {
      fallenLogs.push({
        x: lx,
        y: ty,
        z: lz,
        rotY: rng() * Math.PI,
        scale: 0.8 + rng() * 0.5,
        leanX: 0,
        leanZ: 0,
        colorIdx: 0,
      });
    } else {
      boulders.push({
        x: lx,
        y: ty,
        z: lz,
        rotY: rng() * Math.PI,
        scale: 0.9 + rng() * 0.8,
        leanX: 0,
        leanZ: 0,
        colorIdx: 0,
      });
    }
  }

  const gates: TrainingGate[] = [0.24, 0.36, 0.48, 0.6, 0.72].map((tv, gi) => {
    const gp = sampleRoadSpline(tv, sector, 'forest');
    return {
      id: gi + 1,
      x: gp.x,
      y: 12 + (gi % 2) * 2,
      z: gp.z,
      rotY: gp.rotY,
      radius: 7.6,
      passed: false,
    };
  });

  return {
    mapId: 'forest',
    targets,
    jammers,
    obstacles,
    trenches,
    interactiveProps,
    gates,
    town: null, // ZERO buildings on Map 1!
    refinery: null,
    pineTrees,
    oakTrees,
    birchTrees,
    deadTrees,
    shrubs,
    fallenLogs,
    boulders,
    treeTrunks,
  };
}

export function spawnEscalatedWave(
  wave: number,
  sector: number,
  startId: number,
  copeCagesEnabled: boolean,
  mapId: MapId = 'forest',
): TargetEntity[] {
  const created: TargetEntity[] = [];
  let id = startId;
  const count = Math.min(5, 2 + Math.floor(wave * 0.5));
  for (let i = 0; i < count; i++) {
    const startT = 0.015 + i * 0.045;
    const kind = ROAD_VEHICLE_KINDS[(wave + i) % ROAD_VEHICLE_KINDS.length];
    created.push(
      createRoadArmoredVehicle(
        id++,
        kind,
        sector,
        startT,
        kind === 'buggy' ? false : copeCagesEnabled,
        i === 0,
        mapId,
      ),
    );
  }
  return created;
}
