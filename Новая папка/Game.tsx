import {Canvas, useFrame, useThree} from '@react-three/fiber';
import {Bloom, EffectComposer, HueSaturation, Noise, Vignette} from '@react-three/postprocessing';
import {CuboidCollider, Physics, RigidBody} from '@react-three/rapier';
import type {MutableRefObject} from 'react';
import React, {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import {fpvAudio} from './audio';
import {
  BACKPACK_DRONE_BUILDS,
  BATTERY_PRESETS,
  CAMPAIGN_MISSIONS,
  DEFAULT_LOADOUT,
  DEFAULT_MAP_SETTINGS,
  DEFAULT_TUNING,
  getConfig,
  PAYLOAD_PRESETS,
  resolveBiomeTheme,
  SectorTheme,
  SQUAD_TEMPLATES,
  TIME_OF_DAY_PRESETS,
  TOTAL_LEVELS,
  WARHEAD_PRESETS,
} from './constants';
import {
  buildSectorLayout,
  createInfantryPatrolPair,
  createRoadArmoredVehicle,
  distanceToRoadSpline,
  getForestTrenchPatchBounds,
  getLaunchPadForSector,
  getLaunchPointCoords,
  getRoadSamples,
  getRoadTotalLength,
  PATROL_PAIR_ROAD_TS,
  ROAD_HALF_WIDTH,
  ROAD_VEHICLE_KINDS,
  sampleRoadSpline,
  sampleTerrainHeight,
  sampleTrenchCarve,
  signedDistanceToRoadSpline,
  spawnEscalatedWave,
  TRENCH_WALL_TOP_HALF_W,
  WORLD_SIZE,
} from './environment';
import {AirDefenseModeScene} from './AirDefenseMode';
import {MenuHeroScene} from './MenuHeroScene';
import {
  checkSolidCollidersHit,
  cityBuildingColliderEntries,
  cityBuildingColliders,
  clearSolidColliders,
  populateCityCollidersFromLayout,
  removeSolidCollidersByBarrier,
  removeSolidCollidersBySection,
  resolveInfantrySolidCollision,
  sampleSolidRoofHeight,
  segmentHitsSolidColliders,
  solidColliders,
  type SolidHitResult,
} from './solidColliders';
import {
  DeadTreesInstancedField,
  DenseGrassInstancedField,
  RefineryGround,
  RefinerySectorMesh,
  TrenchNetworkMesh,
  TrenchTerrainDeformedPatch,
} from './RefineryAndTrenches';
import {TownSectorMesh} from './TownSector';
import {UavOperatorModeScene} from './UavOperatorMode';
import {
  FieldDeploymentStation,
  type InfantryVisualRef,
  InteractiveWorldProps,
  M4A1CarbineRig,
  OperatorSoldierBody,
  TacticalBackpackRig,
} from './InfantryModels';
import {type InputSnapshot, useInput} from './input';
import {
  BlackboxFlightPathLine,
  DetachedPartDebrisMesh,
  DroneFrameRig,
  type DroneVisualRef,
  FinnedMortarMunition,
  FlyingTurretDebris,
  ForestInstancedField,
  ObstacleMesh,
  OperatorGcsRig,
  ParkedSquadDrone,
  RainStreaks,
  RelayUavModel,
  SkyDome,
  TargetMesh,
  ThirdPersonDroneModel,
  TopplingTreeMesh,
  TrainingGates,
  useSharedMaterials,
} from './models';
import {
  ROAD_DUST_COLOR,
  SMOKE_MAX_LIFE_SEC,
  SMOKE_MAX_OPACITY,
  SoftSmokeSpritePool,
  TACTICAL_SMOKE_COLOR,
} from './SoftSmokeSprites';
import {
  applyMaxAnisotropy,
  createCraterTexture,
  createHighResOvercastGroundPBR,
  createMudTrackTexture,
  createSnowTerrainPBR,
  createSplitTerrainDetailPBR,
  createWetMudRoadPBR,
  disposePBRSet,
  setMaxAnisotropy,
} from './textures';
import type {
  BackpackDroneBuildId,
  BatteryId,
  BdaHitType,
  BiomeId,
  BlackboxPoint,
  DetachedPartKind,
  DroneLoadout,
  ForestPropInstance,
  FpvTuning,
  GraphicsQuality,
  HudTelemetry,
  InfantrySlot,
  InfantryStance,
  InteractiveProp,
  LinkMode,
  MapId,
  MapSettings,
  ObstacleEntity,
  PayloadId,
  PlayerPerspective,
  PrimaryGameMode,
  RadarBlip,
  RadioContractInfo,
  SamBatteryType,
  SamCameraMode,
  SamTelemetry,
  SandboxSpawnRequest,
  SkylineFireSpec,
  SortieSummary,
  SortieToast,
  SquadDroneStatus,
  SquadSlotSummary,
  TargetEntity,
  TargetMarker2D,
  TopplingTreeState,
  TownBuildingSpec,
  TrenchSegment,
  UavModelId,
  UavOperatorTelemetry,
  UavPartId,
  VisionMode,
  WallBreachDecal,
  WarheadId,
  WeatherMode,
} from './types';
import {
  approach,
  createSeededRandom,
  gameAudio,
  type GameState,
  shapeAxis,
  shapeStick,
  usePageVisibility,
} from './utils';

/** Touch input state shared by App.tsx touch controls overlay. */
export interface TouchState {
  stickX: number;
  stickY: number;
  stickActive: boolean;
  held: Record<string, boolean>;
  taps: Record<string, number>;
  usingTouch: boolean;
}

declare interface PlaygroundWindow extends Window {
  __PLAYGROUND_RENDER_ON_CAPTURE__?: boolean;
  __PLAYGROUND_WRAP_WEBGL_RENDERER__?: unknown;
}

// Pre-allocated scratch math objects (zero allocations in useFrame)
const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecForward = new THREE.Vector3();
const _vecThrust = new THREE.Vector3();
const _vecRight = new THREE.Vector3();
const _vecUp = new THREE.Vector3();
const _dronePosVec = new THREE.Vector3();
const _droneNoseVec = new THREE.Vector3();
const _prevDroneVec = new THREE.Vector3();
const _uavHitBox = new THREE.Box3();
const _droneSphere = new THREE.Sphere();
const _projVec = new THREE.Vector3();
const _losOrigin = new THREE.Vector3();
const _losDir = new THREE.Vector3();
const _bombVelDir = new THREE.Vector3();
const _bombNoseAxis = new THREE.Vector3(0, -1, 0);
const _bombQuat = new THREE.Quaternion();
const _raycaster = new THREE.Raycaster();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _dummy = new THREE.Object3D();
const _colorTmp = new THREE.Color();

const MAX_PARTICLES = 360;
const MAX_DUST_PUFFS = 220;
const MAX_SHRAPNEL = 96;
const MAX_TURRETS = 6;
const MAX_DETACHED_PARTS = 24;
const MAX_TOPPLING_TREES = 18;
const MAX_WALL_BREACHES = 28;
const MAX_SLABS = 28;
const MAX_CRATERS = 24;
const MAX_SKIDS = 120;
const MAX_SHELLS = 10;
const MAX_FIBER_PTS = 240;
const FIBER_MAX_LENGTH_M = 1200;
const RELAY_ALTITUDE = 220;
const DUST_COUNT = 260;
const LAUNCH_ALTITUDE = 58;
const RADAR_RANGE = 285;
const MAX_FIREBALLS = 8;
const MAX_BOMBS = 6;
const MAX_TRACERS = 48;
const MAX_BULLETS = 32;
const MAX_AMMO_DROPS = 2;
const BOMB_GRAVITY = 15.5;
const BOMB_DRAG_COEFF = 0.018;
const WARHEAD_DETONATION_SPEED_THRESHOLD = 1.0;
const ARTILLERY_HOLD_SEC = 3.0;
const ARTILLERY_COOLDOWN_SEC = 18.0;
const ASSEMBLY_DURATION_SEC = 3.2;

interface PlayerBullet {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

interface ArtilleryShell {
  active: boolean;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  vx: number;
  vy: number;
  vz: number;
  delay: number;
  whistled: boolean;
}

interface CookOffEvent {
  timer: number;
  x: number;
  y: number;
  z: number;
  big: boolean;
}

interface FallingSlab {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  sx: number;
  sy: number;
  sz: number;
  isSteel: boolean;
  smokeTimer: number;
}

interface FlyingTurret {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  smokeTimer: number;
}

interface DetachedPartPhysics {
  id: number;
  kind: DetachedPartKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  burning: boolean;
  smokeTimer: number;
  settled: boolean;
}

interface ShrapnelRay {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  hot: boolean;
}

interface TracerRound {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  isRed: boolean;
}

interface DroppedBomb {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
}

interface FireballEffect {
  active: boolean;
  x: number;
  y: number;
  z: number;
  age: number;
  duration: number;
  maxRadius: number;
}

interface DustPuff {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rot: number;
  vrot: number;
  startScale: number;
  endScale: number;
  age: number;
  maxLife: number;
}

interface DebrisParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  vrx: number;
  vry: number;
  scale: number;
  life: number;
  maxLife: number;
  kind:
    | 'fire'
    | 'smoke'
    | 'blacksmoke'
    | 'whitesmoke'
    | 'dust'
    | 'mud'
    | 'water'
    | 'metal'
    | 'glass'
    | 'spark'
    | 'contrail';
}

interface WreckSmoke {
  x: number;
  y: number;
  z: number;
  timer: number;
}

interface BlastCrater {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
}

interface ShockwaveState {
  active: boolean;
  x: number;
  y: number;
  z: number;
  age: number;
  duration: number;
  maxRadius: number;
}

interface ReplaySample {
  t: number; // monotonic flight seconds
  x: number;
  y: number;
  z: number;
  pitch: number;
  yaw: number;
  roll: number;
  fov: number;
  tiltDeg: number;
  rpmNorm: number;
}

interface ReplayTargetFrame {
  t: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

const REPLAY_WINDOW_SEC = 2.6;
const REPLAY_TAIL_SEC = 1.85;
const MAX_REPLAY_SAMPLES = 240;

/** Shortest-angle interpolation in radians (prevents 360° spin across -PI / +PI). */
function lerpAngleRad(a: number, b: number, f: number): number {
  const delta =
    THREE.MathUtils.euclideanModulo(b - a + Math.PI, Math.PI * 2) - Math.PI;
  return a + delta * f;
}

interface SceneProps {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  inputRef: MutableRefObject<InputSnapshot>;
  touchRef: MutableRefObject<TouchState>;
  gameStateRef: MutableRefObject<GameState>;
  isPaused: boolean;
  assistOnRef: MutableRefObject<boolean>;
  loadout: DroneLoadout;
  tuning: FpvTuning;
  mapSettings: MapSettings;
  graphicsQuality: GraphicsQuality;
  visionMode: VisionMode;
  onCycleVision: () => void;
  onCycleClass: () => void;
  relaunchTrigger: number;
  replayAgainTrigger: number;
  replayCamToggleTrigger: number;
  replayPauseTrigger: number;
  replaySpeedTrigger: number;
  thirdPersonToggleTrigger: number;
  audioMuted: boolean;
  sandboxSpawnRequest?: SandboxSpawnRequest | null;
  onToggleSandbox?: () => void;
  irLaserToggleTrigger?: number;
  operatorViewToggleTrigger?: number;
  targetLockToggleTrigger?: number;
  switchSquadRequest?: {slot: number; seq: number} | null;
  backpackBuild?: BackpackDroneBuildId;
  onActiveLoadoutSync?: (
    payload: PayloadId,
    warhead: WarheadId,
    battery: BatteryId,
    linkMode?: LinkMode,
  ) => void;
  onTelemetry: (data: HudTelemetry) => void;
  onRecordRun?: (score: number, ambushStreak: number, wave: number) => void;
  gogglesOffToggleTrigger?: number;
  infantrySlotRequest?: {slot: InfantrySlot; seq: number} | null;
  deployBackpackTrigger?: number;
  onSortieComplete?: (summary: SortieSummary) => void;
  onExitMenu: () => void;
  samBatteryRequest?: {type: SamBatteryType; seq: number} | null;
  samCameraRequest?: {mode: SamCameraMode; seq: number} | null;
  samFireTrigger?: number;
  uavLaunchTrigger?: number;
  uavFlareTrigger?: number;
  uavModelChangeSeq?: number;
  onSamTelemetry?: (sam: SamTelemetry) => void;
  onUavOpTelemetry?: (uav: UavOperatorTelemetry) => void;
}

interface SquadDroneState {
  slot: 0 | 1 | 2;
  roleShort: string;
  roleName: string;
  status: SquadDroneStatus;
  payload: PayloadId;
  warhead: WarheadId;
  batteryId: BatteryId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  throttle: number;
  cameraTiltDeg: number;
  battery: number;
  batteryVoltage: number;
  batteryRestVoltage: number;
  batterySagV: number;
  hull: number;
  ammoDrops: number;
  damagedMotors: [boolean, boolean, boolean, boolean];
  landed: boolean;
  onRooftop: boolean;
  motorCut: boolean;
  hiddenInCover: boolean;
  fiberCableLengthM: number;
  fiberCut: boolean;
  fiberPts: number[];
}

function createFreshSquad(): SquadDroneState[] {
  return SQUAD_TEMPLATES.map((tpl) => ({
    slot: tpl.slot,
    roleShort: tpl.roleShort,
    roleName: tpl.roleName,
    status: tpl.slot === 0 ? 'active' : 'ready',
    payload: tpl.payload,
    warhead: tpl.warhead,
    batteryId: tpl.battery,
    x: 0,
    y: LAUNCH_ALTITUDE,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: -0.32,
    roll: 0,
    throttle: 0.62,
    cameraTiltDeg: 18,
    battery: 100,
    batteryVoltage: 25.2,
    batteryRestVoltage: 25.2,
    batterySagV: 0,
    hull: 100,
    ammoDrops: MAX_AMMO_DROPS,
    damagedMotors: [false, false, false, false],
    landed: false,
    onRooftop: false,
    motorCut: false,
    hiddenInCover: false,
    fiberCableLengthM: 0,
    fiberCut: false,
    fiberPts: [],
  }));
}

/** Closest point squared distance from point P(px,py,pz) to 3D segment AB. Zero allocations. */
function distPointToSegSq3D(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const lenSq = abx * abx + aby * aby + abz * abz;
  const t =
    lenSq > 1e-6
      ? Math.max(
          0,
          Math.min(1, ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq),
        )
      : 0;
  const cx = ax + abx * t - px;
  const cy = ay + aby * t - py;
  const cz = az + abz * t - pz;
  return cx * cx + cy * cy + cz * cz;
}

/** Check if 3D segment AB intersects an oriented Y-axis box centered at (ox, oz), base oy. */
function segmentHitsOrientedBox(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  ox: number,
  oy: number,
  oz: number,
  rotY: number,
  halfX: number,
  height: number,
  halfZ: number,
  pad = 0.75,
): boolean {
  const cos = Math.cos(-rotY);
  const sin = Math.sin(-rotY);
  // Transform segment endpoints into box local space
  const alx = (ax - ox) * cos - (az - oz) * sin;
  const alz = (ax - ox) * sin + (az - oz) * cos;
  const blx = (bx - ox) * cos - (bz - oz) * sin;
  const blz = (bx - ox) * sin + (bz - oz) * cos;
  const minX = -halfX - pad;
  const maxX = halfX + pad;
  const minY = oy - 0.5;
  const maxY = oy + height + pad * 0.4;
  const minZ = -halfZ - pad;
  const maxZ = halfZ + pad;

  // Slab intersection test
  let tMin = 0;
  let tMax = 1;
  const dArr = [blx - alx, by - ay, blz - alz];
  const pArr = [alx, ay, alz];
  const minArr = [minX, minY, minZ];
  const maxArr = [maxX, maxY, maxZ];
  for (let i = 0; i < 3; i++) {
    const dir = dArr[i];
    if (Math.abs(dir) < 1e-6) {
      if (pArr[i] < minArr[i] || pArr[i] > maxArr[i]) return false;
    } else {
      let t1 = (minArr[i] - pArr[i]) / dir;
      let t2 = (maxArr[i] - pArr[i]) / dir;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) return false;
    }
  }
  return true;
}

/** Check if 3D segment AB hits a vertical cylinder at (cx, cy..cy+h, cz). */
function segmentHitsCylinder(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  height: number,
): boolean {
  const maxSegY = Math.max(ay, by);
  const minSegY = Math.min(ay, by);
  if (maxSegY < cy - 0.4 || minSegY > cy + height) return false;
  // Find closest approach in XZ plane
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  const t =
    lenSq > 1e-6
      ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cz - az) * dz) / lenSq))
      : 0;
  const px = ax + dx * t;
  const py = ay + (by - ay) * t;
  const pz = az + dz * t;
  if (py < cy - 0.4 || py > cy + height) return false;
  const distSq = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
  return distSq <= radius * radius;
}

/** Return accurate oriented half-extents for solid cover obstacles matching models.tsx. */
function getObstacleHitBounds(obs: ObstacleEntity): {
  halfX: number;
  halfZ: number;
  height: number;
} {
  return {halfX: obs.radius * 0.88, halfZ: obs.radius * 0.88, height: obs.height};
}

/** Check if any solid cover obstacle blocks the 3D segment from A to B. */
function isBlockedByCover(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  obstacles: ObstacleEntity[],
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-4) return false;
  const maxH = Math.max(ay, by);
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (!obs.blocksLos) continue;
    if (obs.y > maxH + 0.5 || obs.y + obs.height < Math.min(ay, by)) continue;
    const t = Math.max(
      0,
      Math.min(1, ((obs.x - ax) * dx + (obs.z - az) * dz) / lenSq),
    );
    const px = ax + dx * t;
    const py = ay + (by - ay) * t;
    const pz = az + dz * t;
    if (py > obs.y + obs.height) continue;
    const dSq = (px - obs.x) * (px - obs.x) + (pz - obs.z) * (pz - obs.z);
    const r = obs.radius * 0.85;
    if (dSq < r * r) return true;
  }
  return false;
}

/**
 * Full infantry line-of-sight check blocking enemy soldier vision & fire through:
 * terrain hills, solid cover obstacles, forest trees/canopies, bushes/shrubs, and trench sandbag parapets.
 */
function isInfantryLosBlocked(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  sector: number,
  obstacles: ObstacleEntity[],
  treeTrunks: Array<{x: number; z: number; y: number; radius: number; height: number}>,
  shrubs: ForestPropInstance[],
  trenches: TrenchSegment[],
  townBuildings: TownBuildingSpec[] = [],
  mapId: MapId = 'forest',
): boolean {
  // 0) Solid city buildings block LOS completely (Map 2 only; empty array on Map 1)
  for (let bi = 0; bi < townBuildings.length; bi++) {
    const b = townBuildings[bi];
    if (
      segmentHitsOrientedBox(
        ax,
        ay,
        az,
        bx,
        by,
        bz,
        b.x,
        0.14,
        b.z,
        b.rotY,
        b.width * 0.5,
        b.height,
        b.depth * 0.5,
        0.1,
      )
    ) {
      return true;
    }
  }
  // 1) Solid obstacles & walls
  if (isBlockedByCover(ax, ay, az, bx, by, bz, obstacles)) return true;

  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-4) return false;

  // 2) Terrain hills & ridge lines (sample intermediate points along ray)
  const samples = Math.max(3, Math.min(10, Math.ceil(Math.sqrt(lenSq) / 48)));
  for (let s = 1; s < samples; s++) {
    const t = s / samples;
    const px = ax + dx * t;
    const py = ay + dy * t;
    const pz = az + dz * t;
    if (sampleTerrainHeight(px, pz, sector, mapId) + 0.45 > py) return true;
  }

  // 3) Forest trees & dense lower foliage canopies (ignore immediate 3m around endpoints)
  const minDistSq = 9.0;
  for (let i = 0; i < treeTrunks.length; i++) {
    const tr = treeTrunks[i];
    const t = Math.max(0, Math.min(1, ((tr.x - ax) * dx + (tr.z - az) * dz) / lenSq));
    if (t <= 0.02 || t >= 0.98) continue;
    const px = ax + dx * t;
    const py = ay + dy * t;
    const pz = az + dz * t;
    if (py > tr.y + tr.height * 0.85 || py < tr.y) continue;
    const dToA = (px - ax) * (px - ax) + (pz - az) * (pz - az);
    if (dToA < minDistSq) continue;
    const r = tr.radius * 2.4;
    const dSq = (px - tr.x) * (px - tr.x) + (pz - tr.z) * (pz - tr.z);
    if (dSq < r * r) return true;
  }

  // 4) Bushes / shrubs concealing low-profile soldiers & drones
  for (let i = 0; i < shrubs.length; i++) {
    const sh = shrubs[i];
    const t = Math.max(0, Math.min(1, ((sh.x - ax) * dx + (sh.z - az) * dz) / lenSq));
    if (t <= 0.02 || t >= 0.98) continue;
    const px = ax + dx * t;
    const py = ay + dy * t;
    const pz = az + dz * t;
    const topY = sh.y + sh.scale * 1.45;
    if (py > topY) continue;
    const r = sh.scale * 1.65;
    const dSq = (px - sh.x) * (px - sh.x) + (pz - sh.z) * (pz - sh.z);
    if (dSq < r * r) return true;
  }

  // 5) Trench sandbag parapets blocking sight when line crosses low over another trench wall
  for (let i = 0; i < trenches.length; i++) {
    const tr = trenches[i];
    // Ignore trench the observer/target is literally standing right inside
    if (Math.hypot(ax - tr.x, az - tr.z) < 4.5 || Math.hypot(bx - tr.x, bz - tr.z) < 4.5) {
      continue;
    }
    const t = Math.max(0, Math.min(1, ((tr.x - ax) * dx + (tr.z - az) * dz) / lenSq));
    if (t <= 0.04 || t >= 0.96) continue;
    const px = ax + dx * t;
    const py = ay + dy * t;
    const pz = az + dz * t;
    if (py > tr.y + 1.55) continue;
    const halfLen = tr.length * 0.5;
    if (Math.hypot(px - tr.x, pz - tr.z) < halfLen) return true;
  }

  return false;
}

/** True when player is concealed near forest bushes, tree canopies, or inside a sandbag trench. */
function isPointInFoliageOrTrench(
  x: number,
  z: number,
  shrubs: ForestPropInstance[],
  treeTrunks: Array<{x: number; z: number; radius: number}>,
  trenches: TrenchSegment[],
): boolean {
  for (let i = 0; i < trenches.length; i++) {
    if (Math.hypot(x - trenches[i].x, z - trenches[i].z) < trenches[i].length * 0.55) {
      return true;
    }
  }
  for (let i = 0; i < shrubs.length; i++) {
    const sh = shrubs[i];
    const r = sh.scale * 2.8 + 1.6;
    if ((x - sh.x) * (x - sh.x) + (z - sh.z) * (z - sh.z) < r * r) return true;
  }
  for (let i = 0; i < treeTrunks.length; i++) {
    const tr = treeTrunks[i];
    const r = tr.radius * 4.5 + 2.2;
    if ((x - tr.x) * (x - tr.x) + (z - tr.z) * (z - tr.z) < r * r) return true;
  }
  return false;
}

/** Check if 2D point falls within a rotated town building footprint. */
function isPointInTownBuilding(
  x: number,
  z: number,
  b: TownBuildingSpec,
  pad = 0.4,
): boolean {
  const cos = Math.cos(-b.rotY);
  const sin = Math.sin(-b.rotY);
  const lx = (x - b.x) * cos - (z - b.z) * sin;
  const lz = (x - b.x) * sin + (z - b.z) * cos;
  return (
    Math.abs(lx) <= b.width * 0.5 + pad &&
    Math.abs(lz) <= b.depth * 0.5 + pad
  );
}

/** Return ground elevation OR exact solid Box3 building roof elevation when flying over Map 2 roofs. */
function sampleLandingSurface(
  x: number,
  y: number,
  z: number,
  sector: number,
  townBuildings: TownBuildingSpec[] = [],
  mapId: MapId = 'forest',
): {y: number; isRooftop: boolean} {
  const groundY = sampleTerrainHeight(x, z, sector, mapId);
  if (mapId === 'city' && solidColliders.length > 0) {
    const solidRoof = sampleSolidRoofHeight(x, y, z);
    if (solidRoof !== null && solidRoof > groundY) {
      return {y: solidRoof, isRooftop: true};
    }
  }
  for (let i = 0; i < townBuildings.length; i++) {
    const b = townBuildings[i];
    const roofY = 0.14 + b.height + 0.33;
    if (y >= roofY - 1.4 && isPointInTownBuilding(x, z, b, -0.25)) {
      return {y: roofY, isRooftop: true};
    }
  }
  return {y: groundY, isRooftop: false};
}

/** Helper identifying any of the military convoy vehicle target kinds (including jeep & sidecar motorcycle). */
function isArmoredVehicleKind(kind: TargetEntity['kind']): boolean {
  return (
    kind === 'apc' ||
    kind === 'btr' ||
    kind === 'ifv' ||
    kind === 'sam_pantsir' ||
    kind === 'sam_patriot' ||
    kind === 'truck' ||
    kind === 'buggy' ||
    kind === 'jeep' ||
    kind === 'motorcycle'
  );
}

/** Volumetric-style multi-layered horizon haze cylinders blending distant hills smoothly into sky. */
const HazeWall = React.memo(function HazeWall({
  radius = 1850,
  height = 380,
  color = '#9aa5b0',
}: {
  radius?: number;
  height?: number;
  color?: string;
}) {
  const texture = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const col = new THREE.Color(color);
    const r = Math.round(col.r * 255);
    const g = Math.round(col.g * 255);
    const b = Math.round(col.b * 255);
    const gr = ctx.createLinearGradient(0, 256, 0, 0);
    gr.addColorStop(0, `rgba(${r},${g},${b},0.88)`);
    gr.addColorStop(0.42, `rgba(${r},${g},${b},0.46)`);
    gr.addColorStop(0.78, `rgba(${r},${g},${b},0.16)`);
    gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = gr;
    ctx.fillRect(0, 0, 16, 256);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [color]);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <group>
      {/* Distant horizon mist blend (kept far out so the full winding road renders clearly!) */}
      <mesh position={[0, height * 0.34, 0]}>
        <cylinderGeometry args={[radius, radius, height, 48, 1, true]} />
        <meshBasicMaterial
          map={texture}
          transparent
          opacity={0.78}
          side={THREE.DoubleSide}
          fog={false}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
});

/**
 * High-detail 2500x2500 forest landscape with rolling hills, shallow ravines, flat valley floor,
 * 14-unit wide winding dirt road WITH raised mud shoulders/berms, and compound access spur roads.
 */
const ForestTerrain = React.memo(function ForestTerrain({
  sector,
  theme,
  biome = 'summer',
  visionMode = 'day',
  weather = 'clear',
  terrainMeshRef,
}: {
  sector: number;
  theme: SectorTheme;
  biome?: BiomeId;
  visionMode?: VisionMode;
  weather?: WeatherMode;
  terrainMeshRef?: React.RefObject<THREE.Mesh | null>;
}) {
  const {gl} = useThree();
  const isThermal = visionMode === 'thermal';
  const isWet = weather === 'rain';
  const patchBounds = useMemo(() => getForestTrenchPatchBounds(sector), [sector]);
  const geometry = useMemo(() => {
    const geom = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 180, 180);
    geom.rotateX(-Math.PI / 2);
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      // Tuck coarse vertices cleanly beneath the high-res deformed trench patch (zero Z-fighting!)
      const inPatch =
        x > patchBounds.minX + 12 &&
        x < patchBounds.maxX - 12 &&
        z > patchBounds.minZ + 12 &&
        z < patchBounds.maxZ - 12;
      pos.setY(i, inPatch ? -5.8 : sampleTerrainHeight(x, z, sector));
    }
    geom.computeVertexNormals();
    return geom;
  }, [sector, patchBounds]);

  // Subtle vertex color modulation preserving the 1024x1024 olive grass (#4e5938), dry straw (#6e6445)
  // and wet mud (#3d3328) texture while coloring steep carved trench walls dark wet clay (#3b2d22)!
  const splitGeometry = useMemo(() => {
    const pos = geometry.attributes.position;
    const norm = geometry.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const fieldTint = new THREE.Color('#dad0bc'); // subtle warm straw lift on open field
    const fieldAlt = new THREE.Color('#e6dbc4');
    const forestTint = new THREE.Color('#b8bfa8'); // rich overcast damp olive tone inside forest
    const mudEdgeCol = new THREE.Color('#8f7f6c');
    const clayWallCol = new THREE.Color('#3b2d22');
    const tmpC = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const sDist = signedDistanceToRoadSpline(x, z, sector);
      const carve = sampleTrenchCarve(x, z, sector);
      if (biome === 'winter') {
        tmpC.set('#dce6f0');
      } else if (carve.dist <= TRENCH_WALL_TOP_HALF_W || norm.getY(i) < 0.84) {
        tmpC.copy(clayWallCol);
      } else if (sDist < -9) {
        const furrow = (Math.sin(x * 0.42 + z * 0.04) * 0.5 + 0.5) * 0.4;
        tmpC.copy(fieldTint).lerp(fieldAlt, furrow);
      } else if (sDist > 9) {
        const patch = (Math.sin(x * 0.06) * Math.cos(z * 0.06) * 0.5 + 0.5) * 0.2;
        tmpC.copy(forestTint).multiplyScalar(0.9 + patch);
      } else {
        const k = (sDist + 9) / 18;
        if (k < 0.5) {
          tmpC.copy(fieldTint).lerp(mudEdgeCol, k * 2);
        } else {
          tmpC.copy(mudEdgeCol).lerp(forestTint, (k - 0.5) * 2);
        }
      }
      colors[i * 3 + 0] = tmpC.r;
      colors[i * 3 + 1] = tmpC.g;
      colors[i * 3 + 2] = tmpC.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
  }, [geometry, sector, biome]);

  // 18-unit wide deeply rutted wet mud winding road ribbon elevated cleanly at y = 0.06 (zero clipping!)
  const roadGeometry = useMemo(() => {
    const samples = getRoadSamples(sector);
    const count = samples.length;
    const positions = new Float32Array(count * 2 * 3);
    const uvs = new Float32Array(count * 2 * 2);
    const indices: number[] = [];

    for (let i = 0; i < count; i++) {
      const s = samples[i];
      const lx = s.x - s.nx * ROAD_HALF_WIDTH;
      const lz = s.z - s.nz * ROAD_HALF_WIDTH;
      const rx = s.x + s.nx * ROAD_HALF_WIDTH;
      const rz = s.z + s.nz * ROAD_HALF_WIDTH;
      const baseY = Math.max(0, sampleTerrainHeight(s.x, s.z, sector)) + 0.14;

      const vIdx = i * 2;
      positions[vIdx * 3 + 0] = lx;
      positions[vIdx * 3 + 1] = baseY;
      positions[vIdx * 3 + 2] = lz;
      positions[(vIdx + 1) * 3 + 0] = rx;
      positions[(vIdx + 1) * 3 + 1] = baseY;
      positions[(vIdx + 1) * 3 + 2] = rz;

      const vCoord = s.arcLen / 18.0;
      uvs[vIdx * 2 + 0] = 0;
      uvs[vIdx * 2 + 1] = vCoord;
      uvs[(vIdx + 1) * 2 + 0] = 1;
      uvs[(vIdx + 1) * 2 + 1] = vCoord;

      if (i < count - 1) {
        const a = vIdx;
        const b = vIdx + 1;
        const c = vIdx + 2;
        const d = vIdx + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }, [sector]);

  const floorSet = useMemo(() => {
    if (biome === 'winter') return createSnowTerrainPBR();
    return createHighResOvercastGroundPBR(44, 44);
  }, [biome]);

  const mudRoadSet = useMemo(() => createWetMudRoadPBR(), []);

  useEffect(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();
    setMaxAnisotropy(maxAniso);
    [floorSet, mudRoadSet].forEach((set) => {
      applyMaxAnisotropy(set.map, maxAniso);
      applyMaxAnisotropy(set.bumpMap, maxAniso);
      applyMaxAnisotropy(set.normalMap, maxAniso);
      applyMaxAnisotropy(set.roughnessMap, maxAniso);
    });
  }, [gl, floorSet, mudRoadSet]);

  useEffect(() => {
    return () => {
      splitGeometry.dispose();
      roadGeometry.dispose();
      disposePBRSet(floorSet);
      disposePBRSet(mudRoadSet);
    };
  }, [splitGeometry, roadGeometry, floorSet, mudRoadSet]);

  const isWinter = biome === 'winter';

  return (
    <group>
      <mesh ref={terrainMeshRef} geometry={splitGeometry} receiveShadow>
        {isThermal ? (
          <meshBasicMaterial color="#0d141c" />
        ) : (
          <meshStandardMaterial
            vertexColors={!isWinter}
            color={isWinter ? '#dce6f0' : '#ffffff'}
            map={floorSet.map}
            bumpMap={floorSet.bumpMap}
            bumpScale={0.62}
            roughnessMap={floorSet.roughnessMap}
            roughness={isWinter ? 0.92 : isWet ? 0.7 : 0.95}
            metalness={isWet && !isWinter ? 0.14 : 0.04}
            envMapIntensity={isWet ? 1.5 : 1.05}
          />
        )}
      </mesh>
      {/* Winding 16-unit dark wet mud dirt road with deep tire-rut normal relief & glossy 0.12 puddles */}
      <mesh geometry={roadGeometry} receiveShadow frustumCulled={false}>
        {isThermal ? (
          <meshBasicMaterial
            color="#212d3b"
            side={THREE.DoubleSide}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        ) : (
          <meshStandardMaterial
            color={isWinter ? '#cfd9e2' : '#ffffff'}
            map={mudRoadSet.map}
            normalMap={mudRoadSet.normalMap}
            bumpMap={mudRoadSet.normalMap ? undefined : mudRoadSet.bumpMap}
            bumpScale={0.48}
            roughnessMap={mudRoadSet.roughnessMap}
            roughness={isWinter ? 0.8 : isWet ? 0.82 : 1.0}
            metalness={isWet ? 0.34 : 0.24}
            side={THREE.DoubleSide}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
            envMapIntensity={isWet ? 2.55 : 2.3}
          />
        )}
      </mesh>
    </group>
  );
});

/**
 * Flat urban ground plane extending seamlessly out to distant rim hills for Map 2 (Standalone City Sector).
 * Zero muddy dirt road or forest belt clutter.
 */
const CityGround = React.memo(function CityGround({
  sector,
  biome = 'summer',
  visionMode = 'day',
  terrainMeshRef,
}: {
  sector: number;
  biome?: BiomeId;
  visionMode?: VisionMode;
  terrainMeshRef?: React.RefObject<THREE.Mesh | null>;
}) {
  const {gl} = useThree();
  const isThermal = visionMode === 'thermal';
  const isWinter = biome === 'winter';

  const geometry = useMemo(() => {
    const geom = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 120, 120);
    geom.rotateX(-Math.PI / 2);
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, sampleTerrainHeight(x, z, sector, 'city'));
    }
    geom.computeVertexNormals();
    return geom;
  }, [sector]);

  const groundSet = useMemo(() => {
    if (biome === 'winter') return createSnowTerrainPBR();
    return createSplitTerrainDetailPBR();
  }, [biome]);

  useEffect(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();
    applyMaxAnisotropy(groundSet.map, maxAniso);
    applyMaxAnisotropy(groundSet.bumpMap, maxAniso);
    applyMaxAnisotropy(groundSet.normalMap, maxAniso);
    applyMaxAnisotropy(groundSet.roughnessMap, maxAniso);
  }, [gl, groundSet]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      disposePBRSet(groundSet);
    };
  }, [geometry, groundSet]);

  return (
    <mesh ref={terrainMeshRef} geometry={geometry} receiveShadow>
      {isThermal ? (
        <meshBasicMaterial color="#0b1118" />
      ) : (
        <meshStandardMaterial
          color={isWinter ? '#cfdce8' : '#6f6c61'}
          map={groundSet.map}
          normalMap={groundSet.normalMap}
          bumpMap={groundSet.normalMap ? undefined : groundSet.bumpMap}
          bumpScale={0.28}
          roughnessMap={groundSet.roughnessMap}
          roughness={1.0}
          metalness={0.04}
        />
      )}
    </mesh>
  );
});

/** Camera-following sunlit forest pollen & floating atmospheric dust particles across 2000x2000 map. */
function ForestPollen({color}: {color: string}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const data = useMemo(() => {
    const rng = createSeededRandom(551);
    return Array.from({length: DUST_COUNT}, () => ({
      ox: (rng() - 0.5) * 220,
      oy: (rng() - 0.3) * 85,
      oz: (rng() - 0.5) * 220,
      vx: (rng() - 0.5) * 2.2,
      vz: (rng() - 0.5) * 1.4,
      s: 0.14 + rng() * 0.24,
    }));
  }, []);

  useFrame(({camera, clock}, delta) => {
    const m = meshRef.current;
    if (!m) return;
    const t = clock.elapsedTime;
    const dt = Math.min(delta, 0.1);
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    for (let i = 0; i < DUST_COUNT; i++) {
      const p = data[i];
      p.ox += p.vx * dt;
      p.oz += p.vz * dt;
      if (p.ox > 110) p.ox = -110;
      else if (p.ox < -110) p.ox = 110;
      if (p.oz > 110) p.oz = -110;
      else if (p.oz < -110) p.oz = 110;
      _dummy.position.set(
        cx + p.ox,
        Math.max(1.2, cy + p.oy + Math.sin(t * 0.85 + i) * 1.4),
        cz + p.oz,
      );
      _dummy.scale.setScalar(p.s);
      _dummy.updateMatrix();
      m.setMatrixAt(i, _dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, DUST_COUNT]}
      frustumCulled={false}>
      <dodecahedronGeometry args={[1, 0]} />
      <meshBasicMaterial
        color={color}
        transparent
        opacity={0.44}
        depthWrite={false}
      />
    </instancedMesh>
  );
}

/** Procedural IBL environment map matching the forest sky, time-of-day & bounce light (no network HDR fetch). */
function EnvironmentIBL({
  theme,
  skyZenith,
  skyHorizon,
  sunColor,
}: {
  theme: SectorTheme;
  skyZenith?: string;
  skyHorizon?: string;
  sunColor?: string;
}) {
  const {gl, scene} = useThree();
  const zCol = skyZenith ?? theme.skyZenith;
  const hCol = skyHorizon ?? theme.skyHorizon;
  const sCol = sunColor ?? theme.sunColor;
  useEffect(() => {
    scene.background = new THREE.Color(hCol);
    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();
    const envScene = new THREE.Scene();

    const domeGeo = new THREE.SphereGeometry(20, 16, 12);
    const domeMat = new THREE.MeshBasicMaterial({
      color: hCol,
      side: THREE.BackSide,
    });
    envScene.add(new THREE.Mesh(domeGeo, domeMat));

    const zenithGeo = new THREE.SphereGeometry(
      19.5,
      16,
      8,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.45,
    );
    const zenithMat = new THREE.MeshBasicMaterial({
      color: zCol,
      side: THREE.BackSide,
    });
    envScene.add(new THREE.Mesh(zenithGeo, zenithMat));

    const groundGeo = new THREE.CircleGeometry(18, 16);
    const groundMat = new THREE.MeshBasicMaterial({
      color: theme.floorBase,
      side: THREE.DoubleSide,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -4;
    envScene.add(ground);

    const sunGeo = new THREE.SphereGeometry(2.6, 10, 10);
    const sunMat = new THREE.MeshBasicMaterial({color: sCol});
    const sun = new THREE.Mesh(sunGeo, sunMat);
    sun.position.set(10, 12, 8);
    envScene.add(sun);

    const rt = pmrem.fromScene(envScene, 0.04);
    scene.environment = rt.texture;

    return () => {
      scene.environment = null;
      rt.dispose();
      pmrem.dispose();
      domeGeo.dispose();
      domeMat.dispose();
      zenithGeo.dispose();
      zenithMat.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      sunGeo.dispose();
      sunMat.dispose();
    };
  }, [gl, scene, theme.floorBase, zCol, hCol, sCol]);
  return null;
}

/** Main 3D scene handling Acro/Angle flight physics, rooftop landing, cope cages, UAV intercepts & radar. */
  const TARGET_LABELS_RU: Record<TargetEntity['kind'], string> = {
    apc: 'Танк Т-72/Т-90',
    btr: 'БТР (8×8)',
    ifv: 'БМП',
    sam_pantsir: 'Панцирь-С1 (8×8)',
    sam_patriot: 'Пэтриот (PAC-3)',
    truck: 'Грузовик / Топливозаправщик',
    buggy: 'МРАП / Багги (4×4)',
    jeep: 'Армейский джип (УАЗ)',
    motorcycle: 'Мотоцикл с коляской',
    arv: 'БРЭМ (тягач)',
    uav: 'БПЛА-разведчик',
    drone: 'Перехватчик',
    barrel: 'Топливные бочки',
    infantry: 'Пехотинец',
    netbarrier: 'Сетчатый барьер',
  };

function Scene({
  gameState,
  setGameState,
  inputRef,
  touchRef,
  gameStateRef,
  isPaused,
  assistOnRef,
  loadout,
  tuning,
  mapSettings,
  graphicsQuality,
  visionMode,
  onCycleVision,
  onCycleClass,
  relaunchTrigger,
  replayAgainTrigger,
  replayCamToggleTrigger,
  replayPauseTrigger,
  replaySpeedTrigger,
  thirdPersonToggleTrigger,
  audioMuted,
  sandboxSpawnRequest,
  onToggleSandbox,
  irLaserToggleTrigger = 0,
  operatorViewToggleTrigger = 0,
  targetLockToggleTrigger = 0,
  switchSquadRequest = null,
  gogglesOffToggleTrigger = 0,
  infantrySlotRequest = null,
  deployBackpackTrigger = 0,
  backpackBuild = 'kamikaze',
  onActiveLoadoutSync,
  onTelemetry,
  onRecordRun,
  onSortieComplete,
  onExitMenu,
  samBatteryRequest = null,
  samCameraRequest = null,
  samFireTrigger = 0,
  uavLaunchTrigger = 0,
  uavFlareTrigger = 0,
  uavModelChangeSeq = 0,
  onSamTelemetry,
  onUavOpTelemetry,
}: SceneProps): React.ReactElement {
  const {camera, size} = useThree();
  const activePrimaryMode: PrimaryGameMode = mapSettings.primaryMode ?? 'fpv';
  const activeMapId: MapId =
    mapSettings.mapId === 'city'
      ? 'city'
      : mapSettings.mapId === 'refinery'
        ? 'refinery'
        : 'forest';
  const activeBiome = mapSettings.biome ?? 'summer';
  const isCampaign = mapSettings.mode === 'campaign';
  const activeMission = useMemo(
    () =>
      CAMPAIGN_MISSIONS.find((m) => m.id === mapSettings.missionId) ??
      CAMPAIGN_MISSIONS[0],
    [mapSettings.missionId],
  );
  const sectorNum = Math.max(1, Math.min(TOTAL_LEVELS, mapSettings.sector || gameState.level || 1));
  const sectorTheme = useMemo(
    () => resolveBiomeTheme(sectorNum, activeBiome),
    [sectorNum, activeBiome],
  );
  const todPreset =
    TIME_OF_DAY_PRESETS.find((t) => t.id === mapSettings.timeOfDay) ??
    TIME_OF_DAY_PRESETS[0];
  const payloadPreset =
    PAYLOAD_PRESETS.find((p) => p.id === loadout.payload) ?? PAYLOAD_PRESETS[1];
  const warheadPreset =
    WARHEAD_PRESETS.find((w) => w.id === loadout.warhead) ?? WARHEAD_PRESETS[1];
  const batteryPreset =
    BATTERY_PRESETS.find((b) => b.id === loadout.battery) ?? BATTERY_PRESETS[0];

  const sharedMats = useSharedMaterials();
  const craterTex = useMemo(() => createCraterTexture(), []);
  const mudTrackTex = useMemo(() => createMudTrackTexture(), []);
  // Soft radial-gradient Sprite billboard pool for road dust (#524d46) and engine/tactical smoke (#3a3a3a)
  // (transparent: true, max opacity 0.22, depthWrite: false, fades to 0 within 2.0s)
  const smokeSprites = useMemo(() => new SoftSmokeSpritePool(MAX_DUST_PUFFS), []);
  useEffect(
    () => () => {
      craterTex.dispose();
      mudTrackTex.dispose();
      smokeSprites.dispose();
    },
    [craterTex, mudTrackTex, smokeSprites],
  );

  // Timed Road Spawner: spawns 1–2 vehicles from 5-vehicle pool every 30s at road start!
  const roadSpawnTimerRef = useRef(30.0);
  // Continuous Army Respawn: 25s timer per eliminated 2-man infantry patrol pair (northern spawn)
  const patrolRespawnTimersRef = useRef<Record<number, number>>({});

  const layout = useMemo(
    () => buildSectorLayout(sectorNum, mapSettings),
    [
      activeMapId,
      sectorNum,
      mapSettings.biome,
      mapSettings.mode,
      mapSettings.missionId,
      mapSettings.copeCagesEnabled,
      mapSettings.infantryEnabled,
      mapSettings.uavCount,
    ],
  );

  // Immediately populate persistent Map 2 city Box3 colliders when city loads; clear ONLY when switching away from city!
  useLayoutEffect(() => {
    if (activeMapId === 'city' && layout.town) {
      populateCityCollidersFromLayout(layout.town);
    } else {
      clearSolidColliders('city');
    }
    if (activeMapId !== 'refinery') {
      clearSolidColliders('refinery');
    }
  }, [activeMapId, layout.town]);
  const targetsRef = useRef<TargetEntity[]>([]);
  const targetGroupRefs = useRef<Map<number, THREE.Group>>(new Map());
  const wrecksRef = useRef<WreckSmoke[]>([]);
  const [renderedTargets, setRenderedTargets] = useState<TargetEntity[]>([]);
  const [aliveMask, setAliveMask] = useState<Record<number, boolean>>({});
  const [wreckMask, setWreckMask] = useState<Record<number, boolean>>({});
  const [cageMask, setCageMask] = useState<Record<number, boolean>>({});
  const [replayIntactIds, setReplayIntactIds] = useState<Record<number, boolean>>({});
  // Realistic Multi-Part Destruction State
  const detachedPartsRef = useRef<DetachedPartPhysics[]>([]);
  const detachedPartIdRef = useRef(1);
  const detachedPartGroupRefs = useRef<Map<number, THREE.Group>>(new Map());
  const [detachedPartsState, setDetachedPartsState] = useState<DetachedPartPhysics[]>([]);
  const topplingTreesRef = useRef<TopplingTreeState[]>([]);
  const topplingTreeGroupRefs = useRef<Map<string, THREE.Group>>(new Map());
  const [topplingTreesState, setTopplingTreesState] = useState<TopplingTreeState[]>([]);
  const [snappedTreeKeys, setSnappedTreeKeys] = useState<Record<string, boolean>>({});
  const brokenBarriersRef = useRef<Record<number, boolean>>({});
  const [brokenBarrierMask, setBrokenBarrierMask] = useState<Record<number, boolean>>({});
  const [wallBreachesState, setWallBreachesState] = useState<WallBreachDecal[]>([]);
  const carvedSectionsRef = useRef<Record<string, boolean>>({});
  const [carvedSectionsState, setCarvedSectionsState] = useState<Record<string, boolean>>({});
  const buildingDamageRef = useRef<Record<number, number>>({});
  const [buildingDamageState, setBuildingDamageState] = useState<Record<number, number>>({});
  const skylineFiresRef = useRef<SkylineFireSpec[]>([]);
  const [skylineFiresState, setSkylineFiresState] = useState<SkylineFireSpec[]>([]);
  const nextSkylineFireIdRef = useRef(1);
  const snappedTreeKeysRef = useRef<Record<string, boolean>>({});
  const [gatesPassedMask, setGatesPassedMask] = useState<Record<number, boolean>>({});
  const gatesPassedRef = useRef<Record<number, boolean>>({});
  const cratersMeshRef = useRef<THREE.InstancedMesh>(null);
  const cratersPoolRef = useRef<BlastCrater[]>([]);
  const craterWriteIdxRef = useRef(0);
  const craterIdRef = useRef(1);
  const skidsMeshRef = useRef<THREE.InstancedMesh>(null);
  const skidWriteIdxRef = useRef(0);
  const shellsMeshRef = useRef<THREE.InstancedMesh>(null);
  const shellsRef = useRef<ArtilleryShell[]>(
    Array.from({length: MAX_SHELLS}, () => ({
      active: false,
      x: 0,
      y: 350,
      z: 0,
      tx: 0,
      ty: 0,
      tz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      delay: 0,
      whistled: false,
    })),
  );
  const nextWaveIdRef = useRef(500);

  const pushMudSkid = useCallback(
    (x: number, y: number, z: number, rotY: number) => {
      const m = skidsMeshRef.current;
      if (!m) return;
      const idx = skidWriteIdxRef.current % MAX_SKIDS;
      skidWriteIdxRef.current++;
      _dummy.position.set(x, y + 0.085, z);
      _dummy.rotation.set(-Math.PI / 2, 0, rotY);
      _dummy.scale.set(3.2, 4.4, 1);
      _dummy.updateMatrix();
      m.setMatrixAt(idx, _dummy.matrix);
      m.instanceMatrix.needsUpdate = true;
    },
    [],
  );

  const clearMudSkids = useCallback(() => {
    skidWriteIdxRef.current = 0;
    const m = skidsMeshRef.current;
    if (!m) return;
    for (let i = 0; i < MAX_SKIDS; i++) {
      _dummy.position.set(0, -999, 0);
      _dummy.scale.setScalar(0.001);
      _dummy.updateMatrix();
      m.setMatrixAt(i, _dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  }, []);

  const pushPooledCrater = useCallback(
    (x: number, y: number, z: number, radius: number) => {
      const pool = cratersPoolRef.current;
      const idx = craterWriteIdxRef.current % MAX_CRATERS;
      craterWriteIdxRef.current++;
      const entry: BlastCrater = {id: craterIdRef.current++, x, y, z, radius};
      if (pool.length < MAX_CRATERS) pool.push(entry);
      else pool[idx] = entry;
      const m = cratersMeshRef.current;
      if (m) {
        _dummy.position.set(x, y, z);
        _dummy.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
        _dummy.scale.set(radius * 2, radius * 2, 1);
        _dummy.updateMatrix();
        m.setMatrixAt(idx, _dummy.matrix);
        m.instanceMatrix.needsUpdate = true;
      }
    },
    [],
  );

  const clearPooledCraters = useCallback(() => {
    cratersPoolRef.current.length = 0;
    craterWriteIdxRef.current = 0;
    const m = cratersMeshRef.current;
    if (m) {
      for (let i = 0; i < MAX_CRATERS; i++) {
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.001);
        _dummy.updateMatrix();
        m.setMatrixAt(i, _dummy.matrix);
      }
      m.instanceMatrix.needsUpdate = true;
    }
  }, []);

  useEffect(() => {
    const cloned = layout.targets.map((t) => ({...t}));
    targetsRef.current = cloned;
    setRenderedTargets(cloned);
    wrecksRef.current = [];
    clearPooledCraters();
    clearMudSkids();
    gatesPassedRef.current = {};
    setGatesPassedMask({});
    nextWaveIdRef.current = Math.max(500, ...cloned.map((t) => t.id + 10));
    const initialAlive: Record<number, boolean> = {};
    const initialCage: Record<number, boolean> = {};
    for (const t of layout.targets) {
      initialAlive[t.id] = true;
      if (t.hasCopeCage) initialCage[t.id] = true;
    }
    setAliveMask(initialAlive);
    setWreckMask({});
    setCageMask(initialCage);
    roadSpawnTimerRef.current = 30.0;
    patrolRespawnTimersRef.current = {};
    // Clear previous map's destruction state completely
    detachedPartsRef.current = [];
    setDetachedPartsState([]);
    detachedPartGroupRefs.current.clear();
    topplingTreesRef.current = [];
    setTopplingTreesState([]);
    topplingTreeGroupRefs.current.clear();
    snappedTreeKeysRef.current = {};
    setSnappedTreeKeys({});
    brokenBarriersRef.current = {};
    setBrokenBarrierMask({});
    setWallBreachesState([]);
    carvedSectionsRef.current = {};
    setCarvedSectionsState({});
    buildingDamageRef.current = {};
    setBuildingDamageState({});
    skylineFiresRef.current = [];
    setSkylineFiresState([]);
    smokeSprites.clear();
    const clonedProps = layout.interactiveProps.map((p) => ({...p}));
    interactivePropsRef.current = clonedProps;
    setInteractivePropsState(clonedProps);
  }, [layout, clearPooledCraters, clearMudSkids, smokeSprites]);

  const frameGroupRef = useRef<THREE.Group>(null);
  const thirdPersonDroneRef = useRef<THREE.Group>(null);
  const operatorGcsRef = useRef<THREE.Group>(null);
  const m4RigRef = useRef<THREE.Group>(null);
  const backpackRigRef = useRef<THREE.Group>(null);
  const bulletsMeshRef = useRef<THREE.InstancedMesh>(null);
  const relayUavRef = useRef<THREE.Group>(null);

  const infantryVisualRef = useRef<InfantryVisualRef>({
    active: true,
    slot: 1,
    recoil: 0,
    muzzleFlash: 0,
    bobPhase: 0,
    moving: false,
    crouching: false,
    aimingDownSights: false,
    shellEject: 0,
  });
  const assemblyProgressRef = useRef(0);
  const interactivePropsRef = useRef<InteractiveProp[]>([]);
  const [interactivePropsState, setInteractivePropsState] = useState<InteractiveProp[]>([]);
  const [deployStationPos, setDeployStationPos] = useState<{
    visible: boolean;
    x: number;
    y: number;
    z: number;
    rotY: number;
  }>({visible: false, x: 0, y: 0, z: 0, rotY: 0});
  const [operatorBodyState, setOperatorBodyState] = useState<{
    visible: boolean;
    x: number;
    y: number;
    z: number;
    rotY: number;
    stance: InfantryStance;
  }>({visible: false, x: 0, y: 0, z: 0, rotY: 0, stance: 'stand'});
  const bulletsRef = useRef<PlayerBullet[]>(
    Array.from({length: MAX_BULLETS}, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
    })),
  );
  const infantryRef = useRef({
    mode: 'infantry' as PlayerPerspective,
    slot: 1 as InfantrySlot,
    stance: 'stand' as InfantryStance,
    x: 0,
    y: 1.72,
    z: 0,
    vy: 0,
    grounded: true,
    yaw: 0,
    pitch: -0.05,
    hp: 100,
    maxHp: 100,
    m4Ammo: 30,
    m4MaxAmmo: 30,
    reloading: false,
    reloadTimer: 0,
    fireCooldown: 0,
    recoil: 0,
    muzzleFlash: 0,
    bobPhase: 0,
    stepTimer: 0,
    shellEject: 0,
    assemblyProgress: 0,
    lastAssemblyStage: -1,
    backpackDeployed: false,
    backpackX: 0,
    backpackY: 0,
    backpackZ: 0,
    backpackRotY: 0,
    operatorUnderFireTimer: 0,
    operatorMortarTimer: 26,
    stashedDroneInWorld: false,
    dronesLaunchedCount: 0,
    sortieToast: null as SortieToast | null,
    sortieToastTimer: 0,
    pendingToast: null as SortieToast | null,
  });
  const lastGogglesOffTriggerRef = useRef(gogglesOffToggleTrigger);
  const lastInfantrySlotSeqRef = useRef(infantrySlotRequest?.seq ?? 0);
  const lastDeployBackpackTriggerRef = useRef(deployBackpackTrigger);
  const squadRef = useRef<SquadDroneState[]>(createFreshSquad());
  const activeSquadSlotRef = useRef<0 | 1 | 2>(0);
  const [parkedDrones, setParkedDrones] = useState<
    Array<{
      slot: 0 | 1 | 2;
      x: number;
      y: number;
      z: number;
      rotY: number;
      payload: PayloadId;
      warhead: WarheadId;
    }>
  >([]);
  const syncParkedDrones = useCallback(() => {
    const activeSlot = activeSquadSlotRef.current;
    const list: Array<{
      slot: 0 | 1 | 2;
      x: number;
      y: number;
      z: number;
      rotY: number;
      payload: PayloadId;
      warhead: WarheadId;
    }> = [];
    for (let i = 0; i < squadRef.current.length; i++) {
      const sd = squadRef.current[i];
      if (sd.slot !== activeSlot && sd.status === 'ambush') {
        list.push({
          slot: sd.slot,
          x: sd.x,
          y: sd.y - 1.35,
          z: sd.z,
          rotY: sd.yaw,
          payload: sd.payload,
          warhead: sd.warhead,
        });
      }
    }
    setParkedDrones(list);
  }, []);
  const irDotRef = useRef<THREE.Mesh>(null);
  const irConeRef = useRef<THREE.Mesh>(null);
  const terrainMeshRef = useRef<THREE.Mesh>(null);
  const losGroupRef = useRef<THREE.Group>(null);
  const particlesMeshRef = useRef<THREE.InstancedMesh>(null);
  const dustMeshRef = useRef<THREE.InstancedMesh>(null);
  const shrapnelMeshRef = useRef<THREE.InstancedMesh>(null);
  const slabsMeshRef = useRef<THREE.InstancedMesh>(null);
  const fireballsMeshRef = useRef<THREE.InstancedMesh>(null);
  const cookOffsRef = useRef<CookOffEvent[]>([]);
  const slabsRef = useRef<FallingSlab[]>(
    Array.from({length: MAX_SLABS}, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 0,
      vry: 0,
      sx: 1,
      sy: 1,
      sz: 1,
      isSteel: false,
      smokeTimer: 0,
    })),
  );
  // Dynamic fiber-optic spool trailing thread (THREE.Line) back to launch point
  const fiberPtsRef = useRef<number[]>([]);
  const fiberLineGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(MAX_FIBER_PTS * 3);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setDrawRange(0, 0);
    return g;
  }, []);
  const fiberLineMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#a5f3fc',
        transparent: true,
        opacity: 0.72,
      }),
    [],
  );
  const fiberLineObj = useMemo(
    () => new THREE.Line(fiberLineGeo, fiberLineMat),
    [fiberLineGeo, fiberLineMat],
  );
  // Dynamic IR laser pointer beam (visible strictly through NVG night-vision optics)
  const irBeamGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    return g;
  }, []);
  const irBeamMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#bef264',
        transparent: true,
        opacity: 0.9,
      }),
    [],
  );
  const irBeamObj = useMemo(
    () => new THREE.Line(irBeamGeo, irBeamMat),
    [irBeamGeo, irBeamMat],
  );
  // Artillery laser designator beam (B key, amber-red target painting)
  const artyDotRef = useRef<THREE.Mesh>(null);
  const artyBeamGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    return g;
  }, []);
  const artyBeamMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#f97316',
        transparent: true,
        opacity: 0.92,
      }),
    [],
  );
  const artyBeamObj = useMemo(
    () => new THREE.Line(artyBeamGeo, artyBeamMat),
    [artyBeamGeo, artyBeamMat],
  );
  // Visible steel tow cable connecting enemy ARV to immobilized tank / EW truck
  const towCableGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    return g;
  }, []);
  const towCableMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#e2e8f0',
        linewidth: 2,
      }),
    [],
  );
  const towCableObj = useMemo(
    () => new THREE.Line(towCableGeo, towCableMat),
    [towCableGeo, towCableMat],
  );
  useEffect(() => {
    return () => {
      fiberLineGeo.dispose();
      fiberLineMat.dispose();
      irBeamGeo.dispose();
      irBeamMat.dispose();
      artyBeamGeo.dispose();
      artyBeamMat.dispose();
      towCableGeo.dispose();
      towCableMat.dispose();
    };
  }, [
    fiberLineGeo,
    fiberLineMat,
    irBeamGeo,
    irBeamMat,
    artyBeamGeo,
    artyBeamMat,
    towCableGeo,
    towCableMat,
  ]);
  const bombGroupRefs = useRef<Array<THREE.Group | null>>([
    null,
    null,
    null,
    null,
    null,
    null,
  ]);
  const turretGroupRefs = useRef<Array<THREE.Group | null>>([
    null,
    null,
    null,
    null,
    null,
    null,
  ]);
  const flyingTurretsRef = useRef<FlyingTurret[]>(
    Array.from({length: MAX_TURRETS}, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      vrx: 0,
      vry: 0,
      vrz: 0,
      smokeTimer: 0,
    })),
  );
  const tracersMeshRef = useRef<THREE.InstancedMesh>(null);
  const dropReticleRef = useRef<THREE.Group>(null);
  const dropReticleMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const shockwaveRef = useRef<THREE.Mesh>(null);
  const flashLightRef = useRef<THREE.PointLight>(null);
  const sunLightRef = useRef<THREE.DirectionalLight>(null);
  const sunTargetObj = useMemo(() => new THREE.Object3D(), []);
  const {scene: r3fScene} = useThree();
  useEffect(() => {
    r3fScene.add(sunTargetObj);
    return () => {
      r3fScene.remove(sunTargetObj);
    };
  }, [r3fScene, sunTargetObj]);
  const landedFlagRef = useRef(false);
  const droneVisualRef = useRef<DroneVisualRef>({
    rpmNorm: 0.6,
    cameraTiltDeg: 18,
    ammoDrops: MAX_AMMO_DROPS,
    damagedMotors: [false, false, false, false],
    propwash: 0,
    pitchInput: 0,
    rollInput: 0,
    yawInput: 0,
    throttle: 0.62,
    signal: 100,
    ewActive: false,
  });
  const shrapnelRef = useRef<ShrapnelRay[]>(
    Array.from({length: MAX_SHRAPNEL}, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 1.0,
      hot: true,
    })),
  );
  const tracersRef = useRef<TracerRound[]>(
    Array.from({length: MAX_TRACERS}, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 1.6,
      isRed: false,
    })),
  );
  const bombsRef = useRef<DroppedBomb[]>(
    Array.from({length: MAX_BOMBS}, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
    })),
  );
  const fireballsRef = useRef<FireballEffect[]>(
    Array.from({length: MAX_FIREBALLS}, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      age: 0,
      duration: 0.75,
      maxRadius: 10,
    })),
  );
  const lastRelaunchRef = useRef(relaunchTrigger);
  const lastReplayAgainRef = useRef(replayAgainTrigger);
  const lastReplayCamToggleRef = useRef(replayCamToggleTrigger);
  const lastReplayPauseRef = useRef(replayPauseTrigger);
  const lastReplaySpeedRef = useRef(replaySpeedTrigger);
  const lastThirdPersonToggleRef = useRef(thirdPersonToggleTrigger);
  const lastIrLaserTriggerRef = useRef(irLaserToggleTrigger);
  const lastOperatorViewTriggerRef = useRef(operatorViewToggleTrigger);
  const lastTargetLockTriggerRef = useRef(targetLockToggleTrigger);
  const lastSwitchSquadSeqRef = useRef(switchSquadRequest?.seq ?? 0);
  const lastSandboxSeqRef = useRef(sandboxSpawnRequest?.seq ?? 0);
  const sandboxCountRef = useRef(0);

  // Time-based rolling flight recorder + Blackbox sortie telemetry path + moving target track snapshots
  const flightTimeRef = useRef(0);
  const flightHistoryRef = useRef<ReplaySample[]>([]);
  const blackboxRef = useRef<BlackboxPoint[]>([]);
  const blackboxTimerRef = useRef(0);
  const targetHistoryRef = useRef<Map<number, ReplayTargetFrame[]>>(new Map());
  const replayDataRef = useRef<{
    samples: ReplaySample[];
    targetTracks: Map<number, ReplayTargetFrame[]>;
    destroyedIds: number[];
    elapsed: number; // elapsed replay flight time in seconds (0..durationSec)
    durationSec: number;
    startTime: number;
    impactX: number;
    impactY: number;
    impactZ: number;
    impactYaw: number;
    impactPitch: number;
    exploded: boolean;
    hasExplosion: boolean;
    tailTimer: number;
    skipGuard: number;
    camMode: 'chase' | 'fpv';
    paused: boolean;
    speed: 0.25 | 0.5 | 1;
    orbitAngle: number;
    pullInitialized: boolean;
    pullCamX: number;
    pullCamY: number;
    pullCamZ: number;
    intactShown: boolean;
  }>({
    samples: [],
    targetTracks: new Map(),
    destroyedIds: [],
    elapsed: 0,
    durationSec: 2.2,
    startTime: 0,
    impactX: 0,
    impactY: 0,
    impactZ: 0,
    impactYaw: 0,
    impactPitch: -0.25,
    exploded: false,
    hasExplosion: true,
    tailTimer: 0,
    skipGuard: 0,
    camMode: 'chase',
    paused: false,
    speed: 0.5,
    orbitAngle: 0,
    pullInitialized: false,
    pullCamX: 0,
    pullCamY: 0,
    pullCamZ: 0,
    intactShown: false,
  });

  /** Restore target meshes back to their true live/wrecked positions after leaving replay. */
  const restoreTargetsAfterReplay = useCallback(() => {
    const r = replayDataRef.current;
    if (r.intactShown) {
      r.intactShown = false;
      setReplayIntactIds({});
    }
    for (let i = 0; i < targetsRef.current.length; i++) {
      const tgt = targetsRef.current[i];
      const grp = targetGroupRefs.current.get(tgt.id);
      if (grp) {
        grp.position.set(tgt.x, tgt.y, tgt.z);
        grp.rotation.set(0, tgt.rotY, 0);
      }
    }
  }, []);

  // Sync mute state to procedural Web Audio engine
  useEffect(() => {
    fpvAudio.setMuted(audioMuted);
  }, [audioMuted]);

  // Silence motors when Scene unmounts
  useEffect(() => {
    return () => {
      fpvAudio.update({
        active: false,
        motorsRunning: false,
        landedAmbush: false,
        throttle: 0,
        speedKmh: 0,
        boosting: false,
        windWave: 0,
      });
    };
  }, []);

  const dustPuffsRef = useRef<DustPuff[]>(
    Array.from({length: MAX_DUST_PUFFS}, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rot: 0,
      vrot: 0,
      startScale: 1.4,
      endScale: 4.5,
      age: 0,
      maxLife: 1.2,
    })),
  );

  const particlesRef = useRef<DebrisParticle[]>(
    Array.from({length: MAX_PARTICLES}, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      vrx: 0,
      vry: 0,
      scale: 0,
      life: 0,
      maxLife: 1,
      kind: 'fire',
    })),
  );

  const shockwaveRefState = useRef<ShockwaveState>({
    active: false,
    x: 0,
    y: -999,
    z: 0,
    age: 0,
    duration: 0.65,
    maxRadius: 24,
  });

  const launchCoords = useMemo(
    () => getLaunchPointCoords(sectorNum, mapSettings.launchPoint ?? 'south', activeMapId),
    [sectorNum, mapSettings.launchPoint, activeMapId],
  );
  const padPos = useMemo(
    () => getLaunchPadForSector(sectorNum, activeMapId),
    [sectorNum, activeMapId],
  );
  const totalRoadLen = useMemo(
    () => getRoadTotalLength(sectorNum, activeMapId),
    [sectorNum, activeMapId],
  );

  const droneRef = useRef({
    x: padPos.x,
    y: LAUNCH_ALTITUDE,
    z: padPos.z,
    vx: 0,
    vy: 0,
    vz: -28,
    yaw: 0,
    pitch: -0.34,
    roll: 0,
    yawVel: 0,
    pitchVel: 0,
    rollVel: 0,
    cameraTiltDeg: 18, // Adjustable via ArrowUp / ArrowDown before or during flight!
    throttle: 0.62,
    speed: 28,
    battery: 100,
    batteryVoltage: 25.2,
    batteryRestVoltage: 25.2,
    batterySagV: 0,
    currentDrawA: 18,
    propwashLevel: 0,
    groundEffectActive: false,
    motorRpmNorm: 0.62,
    dropReticleLocked: false,
    ammoDrops: MAX_AMMO_DROPS,
    ambushStreak: 0,
    bestAmbushStreak: 0,
    hull: 100,
    signal: 100,
    linkQuality: 100,
    losBlocked: false,
    losObstacle: 'none' as 'none' | 'terrain' | 'trees' | 'building' | 'range',
    losCheckTimer: 0,
    videoInterference: 0,
    lowSignalTree: false,
    jammed: false,
    boostTime: 0,
    boostCooldown: 0,
    armingTimer: 0.7,
    dronesLost: 0,
    kills: 0,
    wave: 1,
    combo: 0,
    landed: false,
    descending: false,
    onRooftop: false,
    motorCut: false,
    landLockTimer: 0,
    takeoffGraceTimer: 0,
    ambushBonusTimer: 0,
    underFireTimer: 0,
    hitFlash: 0,
    hiddenInCover: false,
    entangled: false,
    entangleTimer: 0,
    ewStrength: 0,
    ewActive: false,
    ewCleared: false,
    ewTruckCount: 1,
    gyroDriftDeg: 0,
    enemyDroneLock: false,
    enemyDroneDist: 999,
    enemyLockWarnTimer: 0,
    missionStatus: 'none' as 'none' | 'active' | 'completed' | 'failed',
    missionProgress: '',
    missionTimeLeft: 0,
    fiberCableLengthM: 0,
    fiberCut: false,
    relayActive: false,
    relayX: padPos.x,
    relayY: RELAY_ALTITUDE,
    relayZ: padPos.z,
    relayAngle: 0,
    irLaserActive: false,
    irRangeDistM: 0,
    thirdPerson: false,
    operatorView: false,
    orbitYawOffset: 0,
    orbitPitchOffset: 0.28,
    cvLockedTargetId: -1,
    cvTargetLabel: '',
    cvTargetDistM: 0,
    cvScreenX: 50,
    cvScreenY: 50,
    cvBoxSizePct: 8,
    cvInFront: false,
    cvEwAssist: false,
    rthActive: false,
    batteryFailsafe: false,
    damagedMotors: [false, false, false, false] as [boolean, boolean, boolean, boolean],
    motorDamageCooldown: 0,
    freeCam: false,
    freeCamX: padPos.x,
    freeCamY: LAUNCH_ALTITUDE,
    freeCamZ: padPos.z,
    freeCamYaw: 0,
    freeCamPitch: -0.25,
    slowMoTimer: 0,
    slowMoCooldown: 0,
    signalLostTimer: 0,
    droneState: 'countdown' as
      | 'flying'
      | 'entangled'
      | 'impact'
      | 'replay'
      | 'signal_lost'
      | 'summary'
      | 'countdown',
    replayProgress: 0,
    summary: null as SortieSummary | null,
    countdownTimer: 1.2,
    impactTimer: 0,
    hitStop: 0,
    shake: 0,
    distanceFlownM: 0,
    ambushTimeSec: 0,
    flightDurationSec: 0,
    sortieScoreStart: 0,
    sortieKillsStart: 0,
    sortieEwCleared: false,
    sortiePenetratedNet: false,
    sortieAirIntercept: false,
    lastPitchInput: 0,
    lastRollInput: 0,
    lastYawInput: 0,
    nearestVehDist: 999,
    // Part 8: Artillery laser designator, water droplet lens splash, ARV & tactical radio chatter
    artilleryProgress: 0,
    artilleryCooldown: 0,
    artilleryTickTimer: 0,
    artilleryTargetLabel: '',
    artilleryActive: false,
    artilleryIncoming: false,
    waterSplashLevel: 0,
    waterSplashCooldown: 0,
    radioSubtitle: '',
    radioTimer: 0,
    contract: null as RadioContractInfo | null,
    contractCooldown: 14,
    lastEvent: '',
    lastEventTimer: 0,
    hudTimer: 0,
    signalWarnTimer: 0,
    outcomePending: '' as '' | 'sector_clear' | 'victory',
    outcomeTimer: 0,
  });

  const pushRadioChatter = useCallback((text: string, duration = 5.5) => {
    const d = droneRef.current;
    d.radioSubtitle = text;
    d.radioTimer = duration;
    fpvAudio.playRadioChirp();
  }, []);

  const launchArtilleryBarrage = useCallback(
    (tx: number, ty: number, tz: number, label: string) => {
      const shells = shellsRef.current;
      let fired = 0;
      for (let i = 0; i < MAX_SHELLS && fired < 5; i++) {
        const sh = shells[i];
        if (sh.active) continue;
        const ox = tx + (Math.random() - 0.5) * 18;
        const oz = tz + (Math.random() - 0.5) * 18;
        const oy = sampleTerrainHeight(ox, oz, sectorNum);
        const startX = ox + (Math.random() - 0.5) * 30;
        const startY = Math.max(ty, oy) + 270 + fired * 24;
        const startZ = oz + 120 + fired * 18;
        const flightTime = 1.45;
        sh.active = true;
        sh.delay = fired * 0.44;
        sh.whistled = false;
        sh.x = startX;
        sh.y = startY;
        sh.z = startZ;
        sh.tx = ox;
        sh.ty = oy;
        sh.tz = oz;
        sh.vx = (ox - startX) / flightTime;
        sh.vy = (oy - startY) / flightTime;
        sh.vz = (oz - startZ) / flightTime;
        fired++;
      }
      const d = droneRef.current;
      d.artilleryCooldown = ARTILLERY_COOLDOWN_SEC;
      d.artilleryProgress = 0;
      d.artilleryActive = false;
      d.artilleryIncoming = true;
      pushRadioChatter(
        `Артиллерия: Цель «${label}» принята! Залп 5 снарядов — отойти!`,
        5.5,
      );
      if (d.contract && d.contract.id === 'arty' && d.contract.status === 'active') {
        d.contract.status = 'completed';
        setGameState((prev) => ({
          ...prev,
          score: prev.score + d.contract!.bonusPoints,
        }));
        gameAudio.playVictoryFanfare();
      }
    },
    [sectorNum, pushRadioChatter, setGameState],
  );

  const dispatchEnemyArv = useCallback(
    (damagedTarget: TargetEntity) => {
      if (damagedTarget.arvDispatched) return;
      const existingArv = targetsRef.current.some(
        (t) => t.alive && t.kind === 'arv',
      );
      if (existingArv) return;
      damagedTarget.arvDispatched = true;
      const spawnPt = sampleRoadSpline(0.93, sectorNum, activeMapId);
      const groundY = Math.max(0, sampleTerrainHeight(spawnPt.x, spawnPt.z, sectorNum, activeMapId));
      const newId = nextWaveIdRef.current++;
      const arvEntity: TargetEntity = {
        id: newId,
        kind: 'arv',
        required: false,
        x: spawnPt.x,
        y: groundY + 0.08,
        z: spawnPt.z,
        rotY: spawnPt.rotY + Math.PI,
        radius: 4.6,
        hp: 1,
        maxHp: 1,
        alive: true,
        hasCopeCage: true,
        cageIntact: true,
        splineT: 0.93,
        splineSpeed: 17.5,
        splineDir: -1,
        towTargetId: damagedTarget.id,
        arvState: 'approach',
        arvAttachTimer: 0,
        points: 400,
      };
      targetsRef.current = [...targetsRef.current, arvEntity];
      setRenderedTargets((prev) => [...prev, arvEntity]);
      setAliveMask((prev) => ({...prev, [arvEntity.id]: true}));
      setCageMask((prev) => ({...prev, [arvEntity.id]: true}));
      pushRadioChatter(
        'Командование: Противник выслал БРЭМ с севера на буксировку подбитой техники!',
        6.5,
      );
      const d = droneRef.current;
      d.contract = {
        id: 'arv',
        title: 'Перехватить вражескую БРЭМ',
        timeLeft: 75,
        bonusPoints: 500,
        status: 'active',
      };
    },
    [sectorNum, activeMapId, pushRadioChatter],
  );

  const spawnDrone = useCallback(
    (withCountdown: boolean) => {
      const d = droneRef.current;
      const lc = launchCoords;
      const groundY = sampleTerrainHeight(lc.x, lc.z, sectorNum, activeMapId);
      d.x = lc.x;
      d.z = lc.z;
      d.yaw = lc.rotY;
      d.roll = 0;
      d.yawVel = 0;
      d.pitchVel = 0;
      d.rollVel = 0;

      if (lc.startLanded) {
        // Hidden Roadside Ambush launch point: start silently landed with motors cut!
        d.y = groundY + 1.45;
        d.vx = 0;
        d.vy = 0;
        d.vz = 0;
        d.pitch = -0.02;
        d.throttle = 0.0;
        d.speed = 0;
        d.landed = true;
        d.motorCut = true;
        d.motorRpmNorm = 0;
        landedFlagRef.current = true;
      } else {
        d.y = groundY + lc.startAltOffset;
        const fx = -Math.sin(lc.rotY);
        const fz = -Math.cos(lc.rotY);
        d.vx = fx * 24;
        d.vy = -4;
        d.vz = fz * 24;
        d.pitch = -0.32;
        d.throttle = 0.62;
        d.speed = 28;
        d.landed = false;
        d.motorCut = false;
        d.motorRpmNorm = 0.62;
        landedFlagRef.current = false;
      }
      d.battery = 100;
      d.batteryVoltage = 25.2;
      d.batteryRestVoltage = 25.2;
      d.batterySagV = 0;
      d.currentDrawA = 18;
      d.propwashLevel = 0;
      d.groundEffectActive = false;
      d.motorRpmNorm = 0.62;
      d.dropReticleLocked = false;
      d.ammoDrops = MAX_AMMO_DROPS;
      d.hull = 100;
      d.signal = 100;
      d.linkQuality = 100;
      d.losBlocked = false;
      d.losObstacle = 'none';
      d.losCheckTimer = 0;
      d.videoInterference = 0;
      d.jammed = false;
      d.boostTime = 0;
      d.boostCooldown = 0;
      d.armingTimer = 0.7;
      d.descending = false;
      d.onRooftop = false;
      d.entangled = false;
      d.entangleTimer = 0;
      d.ewStrength = 0;
      d.ewActive = false;
      d.gyroDriftDeg = 0;
      d.thirdPerson = false;
      d.orbitYawOffset = 0;
      d.orbitPitchOffset = 0.28;
      d.cvLockedTargetId = -1;
      d.cvTargetLabel = '';
      d.cvTargetDistM = 0;
      d.cvInFront = false;
      d.cvEwAssist = false;
      d.rthActive = false;
      d.batteryFailsafe = false;
      d.damagedMotors = [false, false, false, false];
      d.motorDamageCooldown = 0;
      d.freeCam = false;
      d.slowMoTimer = 0;
      d.slowMoCooldown = 0;
      d.signalLostTimer = 0;
      d.replayProgress = 0;
      d.summary = null;
      d.landLockTimer = 0;
      d.takeoffGraceTimer = 0;
      d.ambushBonusTimer = 0;
      d.underFireTimer = 0;
      d.hitFlash = 0;
      d.hiddenInCover = lc.startLanded;
      d.droneState = withCountdown && !lc.startLanded ? 'countdown' : 'flying';
      d.countdownTimer = withCountdown && !lc.startLanded ? 1.0 : 0;
      d.impactTimer = 0;
      d.hitStop = 0;
      d.shake = 0;
      d.distanceFlownM = 0;
      d.ambushTimeSec = 0;
      d.flightDurationSec = 0;
      d.sortieScoreStart = gameStateRef.current.score;
      d.sortieKillsStart = d.kills;
      d.sortieEwCleared = false;
      d.sortiePenetratedNet = false;
      d.sortieAirIntercept = false;
      d.lastPitchInput = 0;
      d.lastRollInput = 0;
      d.lastYawInput = 0;
      restoreTargetsAfterReplay();
      flightTimeRef.current = 0;
      flightHistoryRef.current.length = 0;
      blackboxRef.current = [];
      blackboxTimerRef.current = 0;
      cookOffsRef.current.length = 0;
      fiberPtsRef.current = [lc.x, groundY + 1.0, lc.z];
      fiberLineGeo.setDrawRange(0, 0);
      d.fiberCableLengthM = 0;
      d.fiberCut = false;
      d.relayActive = false;
      d.irRangeDistM = 0;
      d.enemyDroneLock = false;
      d.enemyDroneDist = 999;
      d.missionStatus = isCampaign ? 'active' : 'none';
      d.missionTimeLeft = isCampaign ? activeMission.timeLimitSec : 0;
      targetHistoryRef.current.clear();
      replayDataRef.current.paused = false;
      replayDataRef.current.skipGuard = 0;
      replayDataRef.current.pullInitialized = false;
      for (let i = 0; i < bombsRef.current.length; i++) {
        bombsRef.current[i].active = false;
      }
      for (let i = 0; i < tracersRef.current.length; i++) {
        tracersRef.current[i].active = false;
      }
      for (let i = 0; i < shrapnelRef.current.length; i++) {
        shrapnelRef.current[i].active = false;
      }
      for (let i = 0; i < flyingTurretsRef.current.length; i++) {
        flyingTurretsRef.current[i].active = false;
      }
      for (let i = 0; i < slabsRef.current.length; i++) {
        slabsRef.current[i].active = false;
      }
      for (let i = 0; i < shellsRef.current.length; i++) {
        shellsRef.current[i].active = false;
      }
      d.artilleryProgress = 0;
      d.artilleryActive = false;
      d.artilleryIncoming = false;
      d.artilleryTargetLabel = '';
      d.waterSplashLevel = 0;
      if (inputRef.current) {
        inputRef.current.boostTrigger = 0;
        inputRef.current.landTrigger = 0;
        inputRef.current.keyFTrigger = 0;
        inputRef.current.keyLTrigger = 0;
        inputRef.current.ambushATrigger = 0;
        inputRef.current.visionTrigger = 0;
        inputRef.current.classTrigger = 0;
        inputRef.current.freeCamTrigger = 0;
        inputRef.current.dropTrigger = 0;
        inputRef.current.thirdPersonTrigger = 0;
        inputRef.current.rthTrigger = 0;
        inputRef.current.relayTrigger = 0;
        inputRef.current.irLaserTrigger = 0;
        inputRef.current.sandboxTrigger = 0;
        inputRef.current.operatorViewTrigger = 0;
        inputRef.current.targetLockTrigger = 0;
        inputRef.current.nextSquadTrigger = 0;
        inputRef.current.squadSlotRequest = -1;
      }
      if (touchRef.current?.taps) {
        touchRef.current.taps.land = 0;
        touchRef.current.taps.boost = 0;
        touchRef.current.taps.drop = 0;
      }
      // Sync active squad slot status
      const activeSlot = activeSquadSlotRef.current;
      const sd = squadRef.current[activeSlot];
      if (sd) {
        sd.status = 'active';
        sd.battery = d.battery;
        sd.batteryVoltage = d.batteryVoltage;
        sd.hull = d.hull;
        sd.ammoDrops = d.ammoDrops;
        sd.damagedMotors = [...d.damagedMotors] as [boolean, boolean, boolean, boolean];
        sd.landed = d.landed;
        sd.fiberCableLengthM = 0;
        sd.fiberCut = false;
        sd.fiberPts = [...fiberPtsRef.current];
      }
      syncParkedDrones();
    },
    [
      activeMapId,
      sectorNum,
      launchCoords,
      isCampaign,
      activeMission.timeLimitSec,
      fiberLineGeo,
      gameStateRef,
      inputRef,
      touchRef,
      restoreTargetsAfterReplay,
      syncParkedDrones,
    ],
  );

  /** Persist current drone telemetry into its squad slot (preserving parked ambush drones!). */
  const saveCurrentSquadDrone = useCallback(
    (forceStatus?: SquadDroneStatus) => {
      const d = droneRef.current;
      const sd = squadRef.current[activeSquadSlotRef.current];
      if (!sd) return;
      sd.x = d.x;
      sd.y = d.y;
      sd.z = d.z;
      sd.vx = d.vx;
      sd.vy = d.vy;
      sd.vz = d.vz;
      sd.yaw = d.yaw;
      sd.pitch = d.pitch;
      sd.roll = d.roll;
      sd.throttle = d.throttle;
      sd.cameraTiltDeg = d.cameraTiltDeg;
      sd.battery = d.battery;
      sd.batteryVoltage = d.batteryVoltage;
      sd.batteryRestVoltage = d.batteryRestVoltage;
      sd.batterySagV = d.batterySagV;
      sd.hull = d.hull;
      sd.ammoDrops = d.ammoDrops;
      sd.damagedMotors = [...d.damagedMotors] as [boolean, boolean, boolean, boolean];
      sd.landed = d.landed;
      sd.onRooftop = d.onRooftop;
      sd.motorCut = d.motorCut;
      sd.hiddenInCover = d.hiddenInCover;
      sd.fiberCableLengthM = d.fiberCableLengthM;
      sd.fiberCut = d.fiberCut;
      sd.fiberPts = [...fiberPtsRef.current];
      if (forceStatus) {
        sd.status = forceStatus;
      } else if (d.droneState === 'flying' && d.landed) {
        sd.status = 'ambush';
      } else if (d.droneState === 'flying') {
        // Keep mid-air parked smoothly if switching away, safely hovering/ambush
        sd.status = 'ambush';
        sd.landed = true;
        sd.motorCut = true;
        sd.vx = 0;
        sd.vy = 0;
        sd.vz = 0;
        const gY = sampleLandingSurface(
          sd.x,
          sd.y,
          sd.z,
          sectorNum,
          layout.town?.buildings ?? [],
          activeMapId,
        ).y;
        sd.y = gY + 1.45;
      }
    },
    [activeMapId, sectorNum, layout.obstacles, layout.town],
  );

  /** Switch seamlessly to squad drone 0, 1, or 2 (resumes parked ambush drones OR launches ready drones!). */
  const switchToSquadSlot = useCallback(
    (targetSlotRaw: number) => {
      const slot = Math.max(0, Math.min(2, targetSlotRaw)) as 0 | 1 | 2;
      if (slot === activeSquadSlotRef.current && droneRef.current.droneState === 'flying') {
        return;
      }
      const next = squadRef.current[slot];
      if (!next) return;
      if (next.status === 'expended' || next.status === 'entangled') {
        gameAudio.playErrorBuzz();
        return;
      }

      const d = droneRef.current;
      // Preserve previous active drone if still alive
      if (d.droneState === 'flying' || d.droneState === 'countdown') {
        saveCurrentSquadDrone(d.landed ? 'ambush' : 'ambush');
      }

      activeSquadSlotRef.current = slot;
      onActiveLoadoutSync?.(next.payload, next.warhead, next.batteryId);
      d.cvLockedTargetId = -1;
      d.cvTargetLabel = '';
      d.cvTargetDistM = 0;
      d.cvInFront = false;
      d.cvEwAssist = false;
      d.rthActive = false;
      d.freeCam = false;
      d.entangled = false;
      d.summary = null;
      restoreTargetsAfterReplay();

      if (next.status === 'ambush') {
        // Restore parked ambush drone right where it was hidden on the forest road!
        next.status = 'active';
        d.x = next.x;
        d.y = next.y;
        d.z = next.z;
        d.vx = 0;
        d.vy = 0;
        d.vz = 0;
        d.speed = 0;
        d.yaw = next.yaw;
        d.pitch = -0.02;
        d.roll = 0;
        d.throttle = 0;
        d.cameraTiltDeg = next.cameraTiltDeg;
        d.battery = next.battery;
        d.batteryVoltage = next.batteryVoltage;
        d.batteryRestVoltage = next.batteryRestVoltage;
        d.batterySagV = 0;
        d.hull = next.hull;
        d.ammoDrops = next.ammoDrops;
        d.damagedMotors = [...next.damagedMotors] as [boolean, boolean, boolean, boolean];
        d.landed = true;
        d.descending = false;
        d.onRooftop = next.onRooftop;
        d.motorCut = true;
        d.hiddenInCover = next.hiddenInCover;
        d.fiberCableLengthM = next.fiberCableLengthM;
        d.fiberCut = next.fiberCut;
        fiberPtsRef.current = [...next.fiberPts];
        landedFlagRef.current = true;
        d.droneState = 'flying';
        d.countdownTimer = 0;
        syncParkedDrones();
        gameAudio.playConfirmSelect();
      } else {
        // Launch ready drone freshly from launch point!
        next.status = 'active';
        spawnDrone(true);
        gameAudio.playConfirmSelect();
      }
    },
    [onActiveLoadoutSync, restoreTargetsAfterReplay, saveCurrentSquadDrone, spawnDrone, syncParkedDrones],
  );

  /** Launch next ready drone from 3-drone squad (N key). Refreshes squad if all 3 were expended. */
  const launchNextSquadDrone = useCallback(() => {
    const d = droneRef.current;
    const ready = squadRef.current.find(
      (s) => s.slot !== activeSquadSlotRef.current && s.status === 'ready',
    );
    if (ready) {
      switchToSquadSlot(ready.slot);
      return;
    }
    const ambush = squadRef.current.find(
      (s) => s.slot !== activeSquadSlotRef.current && s.status === 'ambush',
    );
    if (ambush && d.droneState !== 'flying') {
      switchToSquadSlot(ambush.slot);
      return;
    }
    // All 3 drones expended/entangled: deploy fresh squad of 3 ready drones!
    squadRef.current = createFreshSquad();
    activeSquadSlotRef.current = 0;
    const first = squadRef.current[0];
    onActiveLoadoutSync?.(first.payload, first.warhead, first.batteryId);
    spawnDrone(true);
    gameAudio.playPowerupChime();
  }, [onActiveLoadoutSync, spawnDrone, switchToSquadSlot]);

  /** Onboard Computer-Vision Optical Target Lock (X key) within 350m center crosshair cone. */
  const toggleOpticalTargetLock = useCallback(() => {
    const d = droneRef.current;
    if (d.cvLockedTargetId >= 0) {
      d.cvLockedTargetId = -1;
      d.cvTargetLabel = '';
      d.cvTargetDistM = 0;
      d.cvInFront = false;
      d.cvEwAssist = false;
      gameAudio.playCrispClick();
      return;
    }
    camera.getWorldDirection(_vecForward);
    let bestId = -1;
    let bestScore = Infinity;
    let bestLabel = '';
    let bestDist = 0;
    for (let i = 0; i < targetsRef.current.length; i++) {
      const tgt = targetsRef.current[i];
      if (!tgt.alive || tgt.kind === 'netbarrier') continue;
      const ty = tgt.kind === 'uav' || tgt.kind === 'drone' ? tgt.y : tgt.y + 2.0;
      const dx = tgt.x - d.x;
      const dy = ty - d.y;
      const dz = tgt.z - d.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 4 || dist > 350) continue;
      const dot = (dx * _vecForward.x + dy * _vecForward.y + dz * _vecForward.z) / dist;
      if (dot < 0.945) continue; // ~19° optical crosshair lock cone
      const score = (1 - dot) * 400 + dist * 0.2;
      if (score < bestScore) {
        bestScore = score;
        bestId = tgt.id;
        bestLabel = TARGET_LABELS_RU[tgt.kind];
        bestDist = Math.round(dist);
      }
    }
    if (bestId >= 0) {
      d.cvLockedTargetId = bestId;
      d.cvTargetLabel = bestLabel;
      d.cvTargetDistM = bestDist;
      d.cvInFront = true;
      gameAudio.playConfirmSelect();
    } else {
      gameAudio.playErrorBuzz();
    }
  }, [camera]);

  const markGatePassed = useCallback(
    (gateId: number) => {
      gatesPassedRef.current[gateId] = true;
      const updatedMask = {...gatesPassedRef.current};
      setGatesPassedMask(updatedMask);
      const passedCount = Object.keys(updatedMask).length;
      gameAudio.playPowerupChime();
      setGameState((prev) => ({...prev, score: prev.score + 50}));
      const d = droneRef.current;
      if (passedCount >= layout.gates.length) {
        d.lastEvent = `СЛАЛОМ ЗАВЕРШЁН! (${passedCount}/${layout.gates.length}) +50`;
        setTimeout(() => {
          gatesPassedRef.current = {};
          setGatesPassedMask({});
        }, 1400);
      } else {
        d.lastEvent = `ВОРОТА ${passedCount}/${layout.gates.length} (+50)`;
      }
      d.lastEventTimer = 1.6;
    },
    [layout.gates.length, setGameState],
  );

  const breakCage = useCallback((targetId: number) => {
    setCageMask((prev) => (prev[targetId] === false ? prev : {...prev, [targetId]: false}));
  }, []);

  const markTargetDead = useCallback((targetId: number) => {
    setAliveMask((prev) => (prev[targetId] === false ? prev : {...prev, [targetId]: false}));
  }, []);

  const markTargetWrecked = useCallback((targetId: number) => {
    setWreckMask((prev) => (prev[targetId] === true ? prev : {...prev, [targetId]: true}));
  }, []);

  const captureReplaySnapshot = useCallback(
    (
      ix: number,
      iy: number,
      iz: number,
      yaw: number,
      pitch: number,
      roll: number,
      tiltDeg: number,
      fov: number,
      rpmNorm: number,
      hasExplosion: boolean,
      destroyedIds: number[] = [],
    ) => {
      const r = replayDataRef.current;
      const hist = flightHistoryRef.current;
      const nowT = flightTimeRef.current;
      const minT = nowT - REPLAY_WINDOW_SEC;
      const sliced = hist.filter((s) => s.t >= minT);

      // Always append the exact final impact frame so the drone visually hits the target!
      const last = sliced[sliced.length - 1];
      const finalT = last ? Math.max(last.t + 0.016, nowT) : nowT + 0.016;
      sliced.push({
        t: finalT,
        x: ix,
        y: iy,
        z: iz,
        pitch,
        yaw,
        roll,
        fov,
        tiltDeg,
        rpmNorm,
      });

      // Freeze moving target trajectories covering the same time window
      const frozenTracks = new Map<number, ReplayTargetFrame[]>();
      targetHistoryRef.current.forEach((frames, id) => {
        const keep = frames.filter((f) => f.t >= minT);
        if (keep.length > 0) frozenTracks.set(id, keep);
      });

      r.samples = sliced;
      r.targetTracks = frozenTracks;
      r.destroyedIds = destroyedIds;
      r.startTime = sliced[0].t;
      r.durationSec = Math.max(0.25, finalT - sliced[0].t);
      r.elapsed = 0;
      r.impactX = ix;
      r.impactY = iy;
      r.impactZ = iz;
      r.impactYaw = yaw;
      r.impactPitch = pitch;
      r.exploded = false;
      r.hasExplosion = hasExplosion;
      r.tailTimer = 0;
      r.skipGuard = 0.5;
      r.paused = false;
      r.orbitAngle = yaw + 0.55;
      r.pullInitialized = false;
      r.intactShown = false;
    },
    [],
  );

  const beginReplayPlayback = useCallback(() => {
    const r = replayDataRef.current;
    const d = droneRef.current;
    if (r.samples.length < 2) {
      d.droneState = 'summary';
      return;
    }
    r.elapsed = 0;
    r.exploded = false;
    r.tailTimer = 0;
    r.skipGuard = 0.5;
    r.paused = false;
    r.pullInitialized = false;
    r.orbitAngle = r.impactYaw + 0.55;
    d.replayProgress = 0;
    d.droneState = 'replay';
    d.hitFlash = 0;
    d.shake = 0;

    // Temporarily display destroyed targets INTACT during the replay approach!
    if (r.destroyedIds.length > 0) {
      const intactMap: Record<number, boolean> = {};
      for (let i = 0; i < r.destroyedIds.length; i++) {
        intactMap[r.destroyedIds[i]] = true;
      }
      r.intactShown = true;
      setReplayIntactIds(intactMap);
    }
  }, []);

  const startBackpackAssembly = useCallback(
    (skipToReady = false) => {
      const inf = infantryRef.current;
      const distToExistingMast = inf.backpackDeployed
        ? Math.hypot(inf.x - inf.backpackX, inf.z - inf.backpackZ)
        : Infinity;
      // Preserve the deployed tripod antenna & backpack exactly where left if still nearby (<= 6m),
      // otherwise relocate the field deployment station to the player's new cover position!
      if (!inf.backpackDeployed || distToExistingMast > 6.0) {
        const fx = -Math.sin(inf.yaw);
        const fz = -Math.cos(inf.yaw);
        const bx = inf.x + fx * 2.15;
        const bz = inf.z + fz * 2.15;
        const by =
          activeMapId === 'city'
            ? 0.14
            : sampleTerrainHeight(bx, bz, sectorNum, activeMapId);
        inf.backpackDeployed = true;
        inf.backpackX = bx;
        inf.backpackY = by;
        inf.backpackZ = bz;
        inf.backpackRotY = inf.yaw;
        setDeployStationPos({visible: true, x: bx, y: by, z: bz, rotY: inf.yaw});
      }
      inf.mode = 'assembly';
      inf.assemblyProgress = skipToReady ? 0.88 : 0;
      inf.lastAssemblyStage = -1;
      assemblyProgressRef.current = inf.assemblyProgress;
      fpvAudio.playAssemblyClick(0);
    },
    [activeMapId, sectorNum],
  );

  const exitGogglesToInfantry = useCallback(() => {
    const inf = infantryRef.current;
    const d = droneRef.current;
    if (inf.mode !== 'fpv') return;
    // Save active drone safely in place as ambush drone so player can jump right back into it later!
    if (d.droneState === 'flying') {
      saveCurrentSquadDrone('ambush');
      inf.stashedDroneInWorld = true;
      syncParkedDrones();
    }
    inf.mode = 'infantry';
    inf.slot = 2; // Equip M4A1 immediately so operator can defend position!
    inf.operatorUnderFireTimer = 0;
    inf.fireCooldown = 0.25;
    if (inputRef.current) {
      inputRef.current.pointer.freeDx = 0;
      inputRef.current.pointer.freeDy = 0;
    }
    if (typeof document !== 'undefined' && !document.pointerLockElement) {
      const canvas = document.querySelector('canvas');
      if (canvas && typeof canvas.requestPointerLock === 'function') {
        try {
          Promise.resolve(canvas.requestPointerLock()).catch(() => {});
        } catch {}
      }
    }
    if (frameGroupRef.current) frameGroupRef.current.visible = false;
    if (thirdPersonDroneRef.current) thirdPersonDroneRef.current.visible = false;
    if (operatorGcsRef.current) operatorGcsRef.current.visible = false;
    setOperatorBodyState((prev) => (prev.visible ? {...prev, visible: false} : prev));
    gameAudio.playCrispClick();
    pushRadioChatter('Оператор: Очки сняты — переход к обороне позиции с M4A1!', 3.8);
  }, [inputRef, pushRadioChatter, saveCurrentSquadDrone, syncParkedDrones]);

  const resetInfantrySpawn = useCallback(() => {
    const inf = infantryRef.current;
    const lc = launchCoords;
    const startX =
      activeMapId === 'city'
        ? 14.5
        : activeMapId === 'refinery'
          ? 22
          : (() => {
              const sp = sampleRoadSpline(0.32, sectorNum, 'forest');
              return sp.x + sp.nx * 11.2;
            })();
    const startZ =
      activeMapId === 'city'
        ? 214
        : activeMapId === 'refinery'
          ? 240
          : (() => {
              const sp = sampleRoadSpline(0.32, sectorNum, 'forest');
              return sp.z + sp.nz * 11.2;
            })();
    const startRotY =
      activeMapId === 'city'
        ? 0.14
        : activeMapId === 'refinery'
          ? 0.18
          : sampleRoadSpline(0.32, sectorNum, 'forest').rotY + 0.08;
    const gy =
      activeMapId === 'city'
        ? 0.14
        : sampleTerrainHeight(startX, startZ, sectorNum, activeMapId);
    inf.mode = 'infantry';
    inf.slot = 1;
    inf.stance = 'stand';
    inf.x = startX;
    inf.y = gy + 1.72;
    inf.z = startZ;
    inf.vy = 0;
    inf.grounded = true;
    inf.yaw = startRotY;
    inf.pitch = 0.02;
    inf.hp = 100;
    inf.m4Ammo = 30;
    inf.reloading = false;
    inf.reloadTimer = 0;
    inf.fireCooldown = 0;
    inf.recoil = 0;
    inf.muzzleFlash = 0;
    inf.assemblyProgress = 0;
    inf.lastAssemblyStage = -1;
    inf.operatorUnderFireTimer = 0;
    inf.operatorMortarTimer = 28;
    inf.stashedDroneInWorld = false;
    inf.dronesLaunchedCount = 0;
    inf.sortieToast = null;
    inf.sortieToastTimer = 0;
    inf.pendingToast = null;
    // Automatically set up folding portable signal mast & generator beside cover!
    const mastX = activeMapId === 'city' ? startX + 2.2 : startX + 2.4;
    const mastZ = activeMapId === 'city' ? startZ - 2.4 : startZ - 2.2;
    const mastY =
      activeMapId === 'city' ? 0.14 : sampleTerrainHeight(mastX, mastZ, sectorNum, activeMapId);
    inf.backpackDeployed = true;
    inf.backpackX = mastX;
    inf.backpackY = mastY;
    inf.backpackZ = mastZ;
    inf.backpackRotY = startRotY;
    assemblyProgressRef.current = 0;
    setDeployStationPos({visible: true, x: mastX, y: mastY, z: mastZ, rotY: lc.rotY});
    setOperatorBodyState({
      visible: false,
      x: startX,
      y: gy,
      z: startZ,
      rotY: -0.08,
      stance: 'stand',
    });
    for (let i = 0; i < bulletsRef.current.length; i++) {
      bulletsRef.current[i].active = false;
    }
  }, [activeMapId, launchCoords, sectorNum]);

  // Trigger quick relaunch from App.tsx button (launches next ready squad drone in FPV!)
  useEffect(() => {
    if (relaunchTrigger !== lastRelaunchRef.current) {
      lastRelaunchRef.current = relaunchTrigger;
      fpvAudio.unlock();
      infantryRef.current.mode = 'fpv';
      launchNextSquadDrone();
    }
  }, [relaunchTrigger, launchNextSquadDrone]);

  // Handle Goggles-Off trigger from Pause menu button
  useEffect(() => {
    if (gogglesOffToggleTrigger !== lastGogglesOffTriggerRef.current) {
      lastGogglesOffTriggerRef.current = gogglesOffToggleTrigger;
      exitGogglesToInfantry();
    }
  }, [gogglesOffToggleTrigger, exitGogglesToInfantry]);

  const requestM4PointerLock = useCallback(() => {
    if (typeof document === 'undefined') return;
    if (document.pointerLockElement) return;
    const canvas = document.querySelector('canvas');
    if (canvas && typeof canvas.requestPointerLock === 'function') {
      try {
        Promise.resolve(canvas.requestPointerLock()).catch(() => {});
      } catch {}
    }
  }, []);

  const releasePointerLock = useCallback(() => {
    if (typeof document === 'undefined') return;
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch {}
    }
  }, []);

  // Handle clickable Infantry Equipment Slot 1/2 buttons
  useEffect(() => {
    if (
      !infantrySlotRequest ||
      infantrySlotRequest.seq === lastInfantrySlotSeqRef.current
    ) {
      return;
    }
    lastInfantrySlotSeqRef.current = infantrySlotRequest.seq;
    if (infantryRef.current.mode === 'infantry') {
      infantryRef.current.slot = infantrySlotRequest.slot;
      if (inputRef.current) {
        inputRef.current.pointer.freeDx = 0;
        inputRef.current.pointer.freeDy = 0;
      }
      if (infantrySlotRequest.slot === 2) {
        requestM4PointerLock();
      } else {
        releasePointerLock();
      }
      gameAudio.playCrispClick();
    }
  }, [infantrySlotRequest, inputRef, requestM4PointerLock, releasePointerLock]);

  // Handle clickable Deploy Backpack button on mobile/UI
  useEffect(() => {
    if (deployBackpackTrigger !== lastDeployBackpackTriggerRef.current) {
      lastDeployBackpackTriggerRef.current = deployBackpackTrigger;
      if (infantryRef.current.mode === 'infantry') {
        startBackpackAssembly(false);
      }
    }
  }, [deployBackpackTrigger, startBackpackAssembly]);

  // Allow re-watching the exact same post-impact replay on demand
  useEffect(() => {
    if (replayAgainTrigger !== lastReplayAgainRef.current) {
      lastReplayAgainRef.current = replayAgainTrigger;
      if (replayDataRef.current.samples.length >= 2) {
        beginReplayPlayback();
      }
    }
  }, [replayAgainTrigger, beginReplayPlayback]);

  // Toggle replay camera angle (3rd-person chase vs FPV nose feed)
  useEffect(() => {
    if (replayCamToggleTrigger !== lastReplayCamToggleRef.current) {
      lastReplayCamToggleRef.current = replayCamToggleTrigger;
      const r = replayDataRef.current;
      r.camMode = r.camMode === 'chase' ? 'fpv' : 'chase';
      r.pullInitialized = false;
    }
  }, [replayCamToggleTrigger]);

  // Pause / resume replay playback
  useEffect(() => {
    if (replayPauseTrigger !== lastReplayPauseRef.current) {
      lastReplayPauseRef.current = replayPauseTrigger;
      replayDataRef.current.paused = !replayDataRef.current.paused;
    }
  }, [replayPauseTrigger]);

  // Cycle replay speed: 0.25x -> 0.5x -> 1x
  useEffect(() => {
    if (replaySpeedTrigger !== lastReplaySpeedRef.current) {
      lastReplaySpeedRef.current = replaySpeedTrigger;
      const r = replayDataRef.current;
      r.speed = r.speed === 0.5 ? 0.25 : r.speed === 0.25 ? 1 : 0.5;
    }
  }, [replaySpeedTrigger]);

  // Allow toggling 3rd-person inspection camera from Pause menu button
  useEffect(() => {
    if (thirdPersonToggleTrigger !== lastThirdPersonToggleRef.current) {
      lastThirdPersonToggleRef.current = thirdPersonToggleTrigger;
      droneRef.current.thirdPerson = !droneRef.current.thirdPerson;
      droneRef.current.orbitYawOffset = 0;
      droneRef.current.orbitPitchOffset = 0.28;
    }
  }, [thirdPersonToggleTrigger]);

  // Allow toggling Night-Ops IR Illuminator / Laser Pointer from Pause menu button
  useEffect(() => {
    if (irLaserToggleTrigger !== lastIrLaserTriggerRef.current) {
      lastIrLaserTriggerRef.current = irLaserToggleTrigger;
      droneRef.current.irLaserActive = !droneRef.current.irLaserActive;
      gameAudio.playCrispClick();
    }
  }, [irLaserToggleTrigger]);

  // Allow toggling 3D Operator Bunker / Command Van GCS view from Pause menu / App button
  useEffect(() => {
    if (operatorViewToggleTrigger !== lastOperatorViewTriggerRef.current) {
      lastOperatorViewTriggerRef.current = operatorViewToggleTrigger;
      droneRef.current.operatorView = !droneRef.current.operatorView;
      if (droneRef.current.operatorView) {
        droneRef.current.thirdPerson = false;
        droneRef.current.freeCam = false;
      }
      gameAudio.playCrispClick();
    }
  }, [operatorViewToggleTrigger]);

  // Allow toggling Optical Target Lock from App button
  useEffect(() => {
    if (targetLockToggleTrigger !== lastTargetLockTriggerRef.current) {
      lastTargetLockTriggerRef.current = targetLockToggleTrigger;
      toggleOpticalTargetLock();
    }
  }, [targetLockToggleTrigger, toggleOpticalTargetLock]);

  // Handle clickable Squad Bar slot switches from App.tsx
  useEffect(() => {
    if (
      !switchSquadRequest ||
      switchSquadRequest.seq === lastSwitchSquadSeqRef.current
    ) {
      return;
    }
    lastSwitchSquadSeqRef.current = switchSquadRequest.seq;
    switchToSquadSlot(switchSquadRequest.slot);
  }, [switchSquadRequest, switchToSquadSlot]);

  // Custom Scenario / Sandbox Spawner (F1): spawn extra vehicles, EW jammers, UAVs, barrels, hunter drones or net barriers!
  useEffect(() => {
    if (
      !sandboxSpawnRequest ||
      sandboxSpawnRequest.seq === lastSandboxSeqRef.current
    ) {
      return;
    }
    lastSandboxSeqRef.current = sandboxSpawnRequest.seq;
    const d = droneRef.current;
    const {kind, target} = sandboxSpawnRequest;

    let sx = d.x;
    let sz = d.z;
    let rotY = d.yaw;
    let splineT: number | undefined = undefined;

    if (target === 'road') {
      const roadSamples = getRoadSamples(sectorNum, activeMapId);
      let bestDist = Infinity;
      let bestSample = roadSamples[Math.floor(roadSamples.length * 0.5)];
      for (let i = 0; i < roadSamples.length; i++) {
        const rs = roadSamples[i];
        const dd = Math.hypot(rs.x - d.x, rs.z - d.z);
        if (dd < bestDist) {
          bestDist = dd;
          bestSample = rs;
        }
      }
      sx = bestSample.x;
      sz = bestSample.z;
      rotY = bestSample.rotY;
      splineT = bestSample.t;
    } else if (target === 'base') {
      const op = sampleRoadSpline(0.59, sectorNum, activeMapId);
      sx = op.x + op.nx * 20 + (Math.random() - 0.5) * 10;
      sz = op.z + op.nz * 20 + (Math.random() - 0.5) * 10;
      rotY = op.rotY;
    } else {
      const fx = -Math.sin(d.yaw);
      const fz = -Math.cos(d.yaw);
      sx = d.x + fx * 68;
      sz = d.z + fz * 68;
      rotY = d.yaw + Math.PI;
    }

    const groundY = Math.max(0, sampleTerrainHeight(sx, sz, sectorNum, activeMapId));
    const newId = nextWaveIdRef.current++;
    let newEntity: TargetEntity;

    if (kind === 'ew_truck') {
      newEntity = {
        id: newId,
        kind: 'truck',
        required: true,
        x: sx,
        y: groundY + 0.08,
        z: sz,
        rotY,
        radius: 4.3,
        hp: 1,
        maxHp: 1,
        alive: true,
        hasCopeCage: true,
        cageIntact: true,
        hasEwJammer: true,
        ewRange: 180,
        splineT,
        splineSpeed: splineT !== undefined ? 13.5 : 0,
        splineDir: 1,
        points: 300,
      };
      d.ewCleared = false;
    } else if (kind === 'uav') {
      newEntity = {
        id: newId,
        kind: 'uav',
        required: true,
        x: sx,
        y: 120,
        z: sz,
        rotY,
        radius: 4.8,
        hp: 1,
        maxHp: 1,
        alive: true,
        baseAltitude: 120,
        patrolCenterX: sx,
        patrolCenterZ: sz,
        patrolRadius: 165,
        patrolSpeed: 0.1,
        patrolAngle: Math.random() * Math.PI * 2,
        ellipseRatio: 1.0,
        points: 500,
      };
    } else if (kind === 'net_barrier') {
      newEntity = {
        id: newId,
        kind: 'netbarrier',
        required: false,
        x: sx,
        y: groundY,
        z: sz,
        rotY,
        radius: 6.4,
        hp: 1,
        maxHp: 1,
        alive: true,
        hasCopeCage: true,
        cageIntact: true,
        points: 0,
      };
    } else if (kind === 'barrels') {
      newEntity = {
        id: newId,
        kind: 'barrel',
        required: false,
        x: sx,
        y: groundY,
        z: sz,
        rotY,
        radius: 3.1,
        hp: 1,
        maxHp: 1,
        alive: true,
        points: 100,
      };
    } else {
      newEntity = {
        id: newId,
        kind: 'truck',
        required: true,
        x: sx,
        y: groundY + 0.08,
        z: sz,
        rotY,
        radius: 4.3,
        hp: 1,
        maxHp: 1,
        alive: true,
        hasCopeCage: mapSettings.copeCagesEnabled,
        cageIntact: mapSettings.copeCagesEnabled,
        splineT,
        splineSpeed: splineT !== undefined ? 15.0 : 0,
        splineDir: 1,
        points: 250,
      };
    }

    targetsRef.current = [...targetsRef.current, newEntity];
    setRenderedTargets((prev) => [...prev, newEntity]);
    setAliveMask((prev) => ({...prev, [newEntity.id]: true}));
    if (newEntity.hasCopeCage) {
      setCageMask((prev) => ({...prev, [newEntity.id]: true}));
    }
    sandboxCountRef.current += 1;
    d.lastEvent = `ДОБАВЛЕНО: ${TARGET_LABELS_RU[newEntity.kind]}`;
    d.lastEventTimer = 1.6;
    gameAudio.playPowerupChime();
  }, [sandboxSpawnRequest, sectorNum, mapSettings.copeCagesEnabled]);

  useEffect(() => {
    const d = droneRef.current;
    d.dronesLost = 0;
    d.kills = 0;
    d.wave = 1;
    d.combo = 0;
    d.ambushStreak = 0;
    d.bestAmbushStreak = 0;
    d.outcomePending = '';
    d.outcomeTimer = 0;
    d.lastEvent = '';
    d.lastEventTimer = 0;
    d.ewCleared = false;
    squadRef.current = createFreshSquad();
    activeSquadSlotRef.current = 0;
    const first = squadRef.current[0];
    onActiveLoadoutSync?.(first.payload, first.warhead, first.batteryId);
    spawnDrone(false);
    resetInfantrySpawn();
  }, [activeMapId, sectorNum, spawnDrone, resetInfantrySpawn, onActiveLoadoutSync]);

  const spawnDustPuff = useCallback(
    (
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      startScale: number,
      endScale: number,
      maxLife = SMOKE_MAX_LIFE_SEC,
      color = ROAD_DUST_COLOR,
    ) => {
      smokeSprites.spawn({
        x,
        y,
        z,
        vx,
        vy: Math.max(0.55, vy),
        vz,
        startScale,
        endScale,
        color,
        opacity: SMOKE_MAX_OPACITY,
        maxLife: Math.min(SMOKE_MAX_LIFE_SEC, maxLife),
      });
    },
    [smokeSprites],
  );

  const spawnParticle = useCallback(
    (
      kind: DebrisParticle['kind'],
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      scale: number,
      maxLife: number,
    ) => {
      // Route ALL dust, engine smoke, tactical smoke screens & contrails to soft radial-gradient Sprites
      // (NEVER solid opaque dodecahedron/sphere MeshBasicMaterial blobs!)
      if (kind === 'dust') {
        spawnDustPuff(
          x,
          y,
          z,
          vx,
          vy,
          vz,
          scale * 1.15,
          scale * 2.9,
          Math.min(SMOKE_MAX_LIFE_SEC, maxLife),
          ROAD_DUST_COLOR,
        );
        return;
      }
      if (
        kind === 'whitesmoke' ||
        kind === 'smoke' ||
        kind === 'blacksmoke' ||
        kind === 'contrail'
      ) {
        smokeSprites.spawn({
          x,
          y,
          z,
          vx: vx * 0.45,
          vy: Math.max(0.8, vy * 0.38),
          vz: vz * 0.45,
          startScale: Math.max(1.2, scale * 1.05),
          endScale: Math.max(3.0, scale * 2.55),
          color: TACTICAL_SMOKE_COLOR,
          opacity: SMOKE_MAX_OPACITY,
          maxLife: Math.min(SMOKE_MAX_LIFE_SEC, Math.max(1.2, maxLife)),
        });
        return;
      }
      const particles = particlesRef.current;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (p.active) continue;
        p.active = true;
        p.kind = kind;
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = vx;
        p.vy = vy;
        p.vz = vz;
        p.rx = Math.random() * 6;
        p.ry = Math.random() * 6;
        p.vrx = (Math.random() - 0.5) * 9;
        p.vry = (Math.random() - 0.5) * 9;
        p.scale = scale;
        p.life = 0;
        p.maxLife = maxLife;
        return;
      }
    },
    [spawnDustPuff, smokeSprites],
  );

  const spawnFireball = useCallback(
    (x: number, y: number, z: number, big: boolean) => {
      const fbs = fireballsRef.current;
      for (let i = 0; i < fbs.length; i++) {
        if (fbs[i].active) continue;
        fbs[i].active = true;
        fbs[i].x = x;
        fbs[i].y = y;
        fbs[i].z = z;
        fbs[i].age = 0;
        fbs[i].duration = big ? 0.92 : 0.62;
        fbs[i].maxRadius = big ? 13.5 : 8.2;
        return;
      }
    },
    [],
  );

  /** Spawn a tumbling detached 3D component (UAV wing/tail, cope cage, wheel, hatch, tarp, sandbag, metal plate). */
  const spawnDetachedPart = useCallback(
    (
      kind: DetachedPartKind,
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      burning = false,
    ) => {
      const part: DetachedPartPhysics = {
        id: detachedPartIdRef.current++,
        kind,
        x,
        y,
        z,
        vx,
        vy,
        vz,
        rx: Math.random() * 6,
        ry: Math.random() * 6,
        rz: Math.random() * 6,
        vrx: (Math.random() - 0.5) * 9.5,
        vry: (Math.random() - 0.5) * 8.5,
        vrz: (Math.random() - 0.5) * 9.5,
        burning,
        smokeTimer: 0,
        settled: false,
      };
      const arr = detachedPartsRef.current;
      if (arr.length >= MAX_DETACHED_PARTS) {
        arr.shift();
      }
      arr.push(part);
      setDetachedPartsState([...arr]);
    },
    [],
  );

  /** Detach the exact struck UAV mesh part (leftWing/rightWing/tailSection/fuselage) & start burning spiral crash! */
  const triggerUavBreakup = useCallback(
    (uav: TargetEntity, hitX: number, hitY: number, hitZ: number, part?: UavPartId) => {
      let struck: UavPartId = part ?? 'leftWing';
      if (!part) {
        const cosT = Math.cos(-uav.rotY);
        const sinT = Math.sin(-uav.rotY);
        const lx = (hitX - uav.x) * cosT - (hitZ - uav.z) * sinT;
        const lz = (hitX - uav.x) * sinT + (hitZ - uav.z) * cosT;
        if (lx < -1.6) struck = 'leftWing';
        else if (lx > 1.6) struck = 'rightWing';
        else if (lz > 1.6) struck = 'tailSection';
        else struck = Math.random() < 0.5 ? 'leftWing' : 'rightWing';
      }
      uav.detachedUavPart = struck;
      uav.crashingSpiral = true;
      uav.crashed = false;
      uav.spiralTimer = 0;
      const fwdX = -Math.sin(uav.rotY);
      const fwdZ = -Math.cos(uav.rotY);
      const sideSign = struck === 'leftWing' ? -1 : struck === 'rightWing' ? 1 : (Math.random() < 0.5 ? -1 : 1);
      const rightX = Math.cos(uav.rotY);
      const rightZ = -Math.sin(uav.rotY);

      uav.spiralVelX = fwdX * 18 + rightX * sideSign * 4.5;
      uav.spiralVelY = -4.5;
      uav.spiralVelZ = fwdZ * 18 + rightZ * sideSign * 4.5;
      uav.spiralRoll = sideSign * 0.65;
      uav.spiralPitch = -0.35;
      uav.spiralSpinRate = sideSign * (2.6 + Math.random() * 1.4);
      uav.spiralSmokeTimer = 0;

      // Split struck UAV into falling burning pieces: BOTH wings + tail/fuselage debris accelerating with gravity!
      const pieceKind: DetachedPartKind = struck === 'tailSection' ? 'uav_tail' : 'uav_wing';
      const offX = struck === 'tailSection' ? -fwdX * 2.8 : rightX * sideSign * 3.4;
      const offZ = struck === 'tailSection' ? -fwdZ * 2.8 : rightZ * sideSign * 3.4;
      spawnDetachedPart(
        pieceKind,
        uav.x + offX,
        uav.y,
        uav.z + offZ,
        fwdX * 10 + rightX * sideSign * (8 + Math.random() * 5),
        4 + Math.random() * 6,
        fwdZ * 10 + rightZ * sideSign * (8 + Math.random() * 5),
        true,
      );
      // Always eject opposite broken wing section or tail section so aircraft splits cleanly
      spawnDetachedPart(
        struck === 'tailSection' ? 'uav_wing' : 'uav_tail',
        uav.x - offX * 0.65,
        uav.y + 0.3,
        uav.z - offZ * 0.65,
        fwdX * 8 - rightX * sideSign * (7 + Math.random() * 5),
        3 + Math.random() * 5,
        fwdZ * 8 - rightZ * sideSign * (7 + Math.random() * 5),
        true,
      );
      // Spawn burning fuselage/metal shards tumbling down
      for (let i = 0; i < 2; i++) {
        spawnDetachedPart(
          'metal_plate',
          uav.x + offX * 0.5,
          uav.y,
          uav.z + offZ * 0.5,
          (Math.random() - 0.5) * 16,
          2 + Math.random() * 8,
          (Math.random() - 0.5) * 16,
          true,
        );
      }
      // Keep the damaged UAV fuselage visible while spiraling down to its secondary crash explosion!
      setWreckMask((prev) => ({...prev, [uav.id]: true}));
    },
    [spawnDetachedPart],
  );

  /** Spawn falling concrete wall slabs, dust cloud & local scorched breach hole on Map 2 buildings. */
  const spawnWallSlabsAndBreach = useCallback(
    (bx: number, by: number, bz: number, blastR: number) => {
      if (!layout.town) return;
      const pool = slabsRef.current;
      let hitAnyBuilding = false;
      const newBreaches: WallBreachDecal[] = [];

      for (let bi = 0; bi < layout.town.buildings.length; bi++) {
        const b = layout.town.buildings[bi];
        const cos = Math.cos(-b.rotY);
        const sin = Math.sin(-b.rotY);
        const lx = (bx - b.x) * cos - (bz - b.z) * sin;
        const lz = (bx - b.x) * sin + (bz - b.z) * cos;
        const hw = b.width * 0.5;
        const hd = b.depth * 0.5;
        const dx = Math.max(0, Math.abs(lx) - hw);
        const dz = Math.max(0, Math.abs(lz) - hd);
        const roofY = 0.14 + b.height + 0.34;
        const dy = Math.max(0, by - roofY);
        const dist = Math.hypot(dx, dy, dz);
        if (dist > blastR * 0.95 + 3.2) continue;
        hitAnyBuilding = true;

        // Compute outward face normal in building-local space, then rotate back to world space
        let lnx = 0;
        let lny = 0;
        let lnz = 0;
        let clampedX = THREE.MathUtils.clamp(lx, -hw, hw);
        let clampedZ = THREE.MathUtils.clamp(lz, -hd, hd);
        let clampedY = THREE.MathUtils.clamp(by, 1.4, roofY);
        if (by >= roofY - 1.2) {
          lny = 1;
          clampedY = roofY;
        } else if (Math.abs(lx) / Math.max(1, hw) > Math.abs(lz) / Math.max(1, hd)) {
          lnx = lx >= 0 ? 1 : -1;
          clampedX = lnx * hw;
        } else {
          lnz = lz >= 0 ? 1 : -1;
          clampedZ = lnz * hd;
        }
        const cosW = Math.cos(b.rotY);
        const sinW = Math.sin(b.rotY);
        const wx = b.x + clampedX * cosW - clampedZ * sinW;
        const wz = b.z + clampedX * sinW + clampedZ * cosW;
        const wnx = lnx * cosW - lnz * sinW;
        const wnz = lnx * sinW + lnz * cosW;

        newBreaches.push({
          x: wx,
          y: clampedY,
          z: wz,
          nx: wnx,
          ny: lny,
          nz: wnz,
          scale: Math.min(3.4, 1.85 + Math.random() * 1.1),
        });

        // Spawn 8–10 tumbling concrete slabs blasting outward & crashing down to the street!
        let spawned = 0;
        const slabCount = 9;
        for (let si = 0; si < MAX_SLABS && spawned < slabCount; si++) {
          const sl = pool[si];
          if (sl.active) continue;
          sl.active = true;
          sl.x = wx + wnx * 0.6 + (Math.random() - 0.5) * 2.2;
          sl.y = clampedY + (Math.random() - 0.5) * 1.8;
          sl.z = wz + wnz * 0.6 + (Math.random() - 0.5) * 2.2;
          const outSpd = 6 + Math.random() * 12;
          sl.vx = wnx * outSpd + (Math.random() - 0.5) * 9;
          sl.vy = 3.5 + Math.random() * 9.5;
          sl.vz = wnz * outSpd + (Math.random() - 0.5) * 9;
          sl.rx = Math.random() * 3;
          sl.ry = Math.random() * 3;
          sl.rz = Math.random() * 3;
          sl.vrx = (Math.random() - 0.5) * 5.5;
          sl.vry = (Math.random() - 0.5) * 5.0;
          sl.isSteel = spawned % 4 === 0;
          sl.sx = sl.isSteel ? 0.35 : 1.4 + Math.random() * 1.6;
          sl.sy = sl.isSteel ? 2.6 + Math.random() * 1.8 : 0.45 + Math.random() * 0.45;
          sl.sz = sl.isSteel ? 0.35 : 1.2 + Math.random() * 1.4;
          sl.smokeTimer = 0;
          spawned++;
        }

        // Billowing concrete dust puffs tumbling down off the damaged wall/roof
        for (let di = 0; di < 6; di++) {
          spawnDustPuff(
            wx + wnx * (1.2 + Math.random() * 2.0) + (Math.random() - 0.5) * 3.0,
            clampedY + (Math.random() - 0.5) * 2.2,
            wz + wnz * (1.2 + Math.random() * 2.0) + (Math.random() - 0.5) * 3.0,
            wnx * (1.8 + Math.random() * 2.4) + (Math.random() - 0.5) * 2.0,
            -0.5 + Math.random() * 2.0,
            wnz * (1.8 + Math.random() * 2.4) + (Math.random() - 0.5) * 2.0,
            2.2,
            6.2,
            1.2,
          );
        }
        if (newBreaches.length >= 2) break;
      }

      if (hitAnyBuilding && newBreaches.length > 0) {
        setWallBreachesState((prev) => [...prev, ...newBreaches].slice(-MAX_WALL_BREACHES));
        const damageUpdates: Record<number, number> = {};
        const newFires: SkylineFireSpec[] = [];
        const newCarved: Record<string, boolean> = {};
        for (let bi = 0; bi < layout.town.buildings.length; bi++) {
          const b = layout.town.buildings[bi];
          const dXZ = Math.hypot(bx - b.x, bz - b.z);
          if (dXZ > Math.max(b.width, b.depth) * 0.65 + blastR + 8) continue;
          const nextStage = Math.min(2, (buildingDamageRef.current[b.id] ?? 0) + 1);
          buildingDamageRef.current[b.id] = nextStage;
          damageUpdates[b.id] = nextStage;
          // Carve out closest impacted story wall panel so holes are physically open!
          const floorH = b.height / b.stories;
          const storyIdx = THREE.MathUtils.clamp(Math.floor((by - 0.14) / floorH), 0, b.stories - 1);
          const cosB = Math.cos(-b.rotY);
          const sinB = Math.sin(-b.rotY);
          const lx = (bx - b.x) * cosB - (bz - b.z) * sinB;
          const lz = (bx - b.x) * sinB + (bz - b.z) * cosB;
          let faceTag = 'front';
          if (Math.abs(lx) / Math.max(1, b.width * 0.5) > Math.abs(lz) / Math.max(1, b.depth * 0.5)) {
            faceTag = lx < 0 ? 'left' : 'right';
          } else {
            faceTag = lz < 0 ? 'front' : 'back';
          }
          const cKey = `${b.id}:${faceTag}:${storyIdx}`;
          if (!carvedSectionsRef.current[cKey]) {
            carvedSectionsRef.current[cKey] = true;
            newCarved[cKey] = true;
            removeSolidCollidersBySection(b.id, cKey);
          }
          for (let gi = 0; gi < 18; gi++) {
            spawnParticle(
              'glass',
              b.x + (Math.random() - 0.5) * b.width * 0.6,
              Math.max(4, Math.min(b.height, by + (Math.random() - 0.5) * 4)),
              b.z + (Math.random() - 0.5) * b.depth * 0.6,
              (Math.random() - 0.5) * 18,
              2 + Math.random() * 10,
              (Math.random() - 0.5) * 18,
              0.38 + Math.random() * 0.34,
              1.6 + Math.random() * 0.9,
            );
          }
          if (skylineFiresRef.current.length + newFires.length < 12) {
            newFires.push({
              id: nextSkylineFireIdRef.current++,
              x: bx,
              y: Math.max(0.25, Math.min(b.height * 0.85, by)),
              z: bz,
              scale: nextStage >= 2 ? 1.45 : 1.05,
            });
          }
        }
        if (Object.keys(newCarved).length > 0) {
          setCarvedSectionsState((prev) => ({...prev, ...newCarved}));
        }
        if (Object.keys(damageUpdates).length > 0) {
          setBuildingDamageState((prev) => ({...prev, ...damageUpdates}));
        }
        if (newFires.length > 0) {
          skylineFiresRef.current = [...skylineFiresRef.current, ...newFires].slice(-12);
          setSkylineFiresState([...skylineFiresRef.current]);
        }
      }
    },
    [layout.town, spawnDustPuff, spawnParticle],
  );

  /** Shared helper invoked when ANY drone/Shahed/SAM missile strikes a solid building Box3. */
  const handleSolidBuildingHit = useCallback(
    (x: number, y: number, z: number, radius: number, solidHit?: SolidHitResult) => {
      if (solidHit?.entry.kind === 'barrier' && solidHit.entry.barrierIndex !== undefined) {
        removeSolidCollidersByBarrier(solidHit.entry.barrierIndex);
      } else if (
        solidHit?.entry.buildingId !== undefined &&
        solidHit.entry.sectionKey &&
        !solidHit.entry.sectionKey.endsWith(':whole') &&
        (solidHit.entry.kind === 'building_wall' || solidHit.entry.kind === 'building_roof')
      ) {
        const key = solidHit.entry.sectionKey;
        if (!carvedSectionsRef.current[key]) {
          carvedSectionsRef.current[key] = true;
          removeSolidCollidersBySection(solidHit.entry.buildingId, key);
          setCarvedSectionsState((prev) => ({...prev, [key]: true}));
        }
      }
      spawnWallSlabsAndBreach(x, y, z, radius);
      if (solidHit && Math.abs(solidHit.normal.x) + Math.abs(solidHit.normal.y) + Math.abs(solidHit.normal.z) > 0.1) {
        setWallBreachesState((prev) =>
          [
            ...prev,
            {
              x,
              y,
              z,
              nx: solidHit.normal.x,
              ny: solidHit.normal.y,
              nz: solidHit.normal.z,
              scale: 2.6,
            },
          ].slice(-MAX_WALL_BREACHES),
        );
      }
    },
    [spawnWallSlabsAndBreach],
  );

  /** Shatter nearby concrete roadblocks/barriers in Map 2, launching sandbags & metal parts with bounce! */
  const shatterNearbyBarriers = useCallback(
    (bx: number, bz: number, blastR: number) => {
      if (!layout.town) return;
      const updates: Record<number, boolean> = {};
      for (let idx = 0; idx < layout.town.barriers.length; idx++) {
        if (brokenBarriersRef.current[idx]) continue;
        const bar = layout.town.barriers[idx];
        const dist = Math.hypot(bar.x - bx, bar.z - bz);
        if (dist > blastR + bar.length * 0.45 + 1.8) continue;
        brokenBarriersRef.current[idx] = true;
        removeSolidCollidersByBarrier(idx);
        updates[idx] = true;
        // Launch sandbags, metal hazard plates & concrete chunks flying with bounce!
        for (let k = 0; k < 2; k++) {
          spawnDetachedPart(
            'sandbag',
            bar.x + (Math.random() - 0.5) * 2.4,
            0.9,
            bar.z + (Math.random() - 0.5) * 2.4,
            (bar.x - bx) * 1.4 + (Math.random() - 0.5) * 11,
            8 + Math.random() * 8,
            (bar.z - bz) * 1.4 + (Math.random() - 0.5) * 11,
          );
        }
        spawnDetachedPart(
          'metal_plate',
          bar.x,
          1.1,
          bar.z,
          (Math.random() - 0.5) * 14,
          10 + Math.random() * 9,
          (Math.random() - 0.5) * 14,
        );
        // Spawn 4 concrete rubble slabs
        const pool = slabsRef.current;
        let spawned = 0;
        for (let si = 0; si < MAX_SLABS && spawned < 4; si++) {
          const sl = pool[si];
          if (sl.active) continue;
          sl.active = true;
          sl.x = bar.x + (Math.random() - 0.5) * 2.2;
          sl.y = 0.8 + Math.random() * 0.6;
          sl.z = bar.z + (Math.random() - 0.5) * 2.2;
          sl.vx = (Math.random() - 0.5) * 12;
          sl.vy = 7 + Math.random() * 8;
          sl.vz = (Math.random() - 0.5) * 12;
          sl.rx = Math.random() * 3;
          sl.ry = Math.random() * 3;
          sl.rz = Math.random() * 3;
          sl.vrx = (Math.random() - 0.5) * 6;
          sl.vry = (Math.random() - 0.5) * 6;
          sl.isSteel = false;
          sl.sx = 0.8 + Math.random() * 0.6;
          sl.sy = 0.35 + Math.random() * 0.25;
          sl.sz = 0.7 + Math.random() * 0.5;
          sl.smokeTimer = 0;
          spawned++;
        }
      }
      if (Object.keys(updates).length > 0) {
        setBrokenBarrierMask((prev) => ({...prev, ...updates}));
      }
    },
    [layout.town, spawnDetachedPart],
  );

  /** Snap roadside pine/birch/oak tree trunks on Map 1 when blasts detonate nearby so they topple under gravity! */
  const snapNearbyTrees = useCallback(
    (bx: number, bz: number, blastR: number) => {
      if (activeMapId !== 'forest') return;
      const snapRadius = Math.max(12, blastR + 8.0);
      const newlyAdded: TopplingTreeState[] = [];
      const newKeys: Record<string, boolean> = {};
      const pinePal = sectorTheme.pineColors;
      const birchPal = sectorTheme.birchColors;
      const oakPal = ['#4d6b32', '#3d5a26', '#2f471e'];

      const checkList = (
        species: 'pine' | 'birch' | 'oak',
        list: ForestPropInstance[],
        palette: string[],
      ) => {
        for (let i = 0; i < list.length; i++) {
          if (topplingTreesRef.current.length + newlyAdded.length >= MAX_TOPPLING_TREES) {
            return;
          }
          const key = `${species}-${i}`;
          if (snappedTreeKeysRef.current[key]) continue;
          const tr = list[i];
          const dist = Math.hypot(tr.x - bx, tr.z - bz);
          if (dist > snapRadius) continue;
          snappedTreeKeysRef.current[key] = true;
          newKeys[key] = true;
          const awayAngle = Math.atan2(tr.z - bz, tr.x - bx);
          newlyAdded.push({
            id: key,
            species,
            instanceIndex: i,
            x: tr.x,
            y: tr.y,
            z: tr.z,
            scale: tr.scale,
            rotY: tr.rotY,
            fallDirAngle: -awayAngle,
            angle: 0.08,
            angVel: 0.45 + Math.random() * 0.4,
            settled: false,
            dustSpawned: false,
            color: palette[tr.colorIdx % palette.length],
          });
          // Small wood-chip dust burst at snapped trunk
          spawnDustPuff(tr.x, tr.y + 1.2, tr.z, 0, 1.4, 0, 1.4, 3.8, 1.1);
        }
      };

      checkList('pine', layout.pineTrees, pinePal);
      checkList('birch', layout.birchTrees, birchPal);
      checkList('oak', layout.oakTrees, oakPal);

      if (newlyAdded.length > 0) {
        topplingTreesRef.current = [...topplingTreesRef.current, ...newlyAdded];
        setTopplingTreesState([...topplingTreesRef.current]);
        setSnappedTreeKeys((prev) => ({...prev, ...newKeys}));
      }
    },
    [activeMapId, layout.pineTrees, layout.birchTrees, layout.oakTrees, sectorTheme, spawnDustPuff],
  );

  const triggerExplosionVfx = useCallback(
    (x: number, y: number, z: number, big: boolean) => {
      // Expanding incandescent fireball sphere core
      spawnFireball(x, y + 1.0, z, big);

      const count = big ? 82 : 46;
      for (let spawned = 0; spawned < count; spawned++) {
        const r = Math.random();
        const kind: DebrisParticle['kind'] =
          r < 0.34
            ? 'fire'
            : r < 0.62
              ? 'blacksmoke'
              : r < 0.9
                ? 'metal'
                : 'spark';
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.random() * Math.PI * 0.68;
        const spd =
          kind === 'blacksmoke'
            ? 3.5 + Math.random() * 12
            : kind === 'fire'
              ? 8 + Math.random() * 22
              : 18 + Math.random() * 34;
        spawnParticle(
          kind,
          x + (Math.random() - 0.5) * 1.6,
          y + Math.random() * 1.4,
          z + (Math.random() - 0.5) * 1.6,
          Math.sin(phi) * Math.cos(theta) * spd,
          Math.cos(phi) * spd * (kind === 'blacksmoke' ? 1.1 : 1.25) + 5,
          Math.sin(phi) * Math.sin(theta) * spd,
          kind === 'fire'
            ? (big ? 3.2 : 2.1) * (0.7 + Math.random() * 0.6)
            : kind === 'blacksmoke'
              ? (big ? 3.8 : 2.5) * (0.8 + Math.random() * 0.7)
              : kind === 'spark'
                ? 0.35 + Math.random() * 0.25
                : 0.45 + Math.random() * 0.55,
          kind === 'blacksmoke'
            ? 2.2 + Math.random() * 1.3
            : kind === 'metal'
              ? 1.6 + Math.random() * 0.9
              : 0.55 + Math.random() * 0.48,
        );
      }
      const sw = shockwaveRefState.current;
      sw.active = true;
      sw.x = x;
      sw.y = y + 0.6;
      sw.z = z;
      sw.age = 0;
      sw.duration = big ? 0.85 : 0.52;
      sw.maxRadius = big ? 34 : 18;
      // Spawn high-velocity directional shrapnel rays radiating across a hemisphere/cone
      const rays = shrapnelRef.current;
      const shrapCount = big ? 38 : 22;
      let launched = 0;
      for (let i = 0; i < rays.length && launched < shrapCount; i++) {
        const sr = rays[i];
        if (sr.active) continue;
        const az = Math.random() * Math.PI * 2;
        const elev = (Math.random() * 0.72 + 0.08) * Math.PI * 0.5;
        const spd = (big ? 54 : 38) + Math.random() * 44;
        sr.active = true;
        sr.x = x;
        sr.y = y + 0.9;
        sr.z = z;
        sr.vx = Math.cos(az) * Math.cos(elev) * spd;
        sr.vy = Math.sin(elev) * spd + 4.0;
        sr.vz = Math.sin(az) * Math.cos(elev) * spd;
        sr.life = 0;
        sr.maxLife = 0.55 + Math.random() * 0.45;
        sr.hot = Math.random() < 0.72;
        launched++;
      }

      if (flashLightRef.current) {
        flashLightRef.current.position.set(x, y + 4.0, z);
        flashLightRef.current.intensity = big ? 145 : 75;
      }
    },
    [spawnParticle, spawnFireball],
  );

  const applyBlastAt = useCallback(
    (bx: number, by: number, bz: number, blastR: number, isDrop: boolean) => {
      const d = droneRef.current;
      const queue: Array<{x: number; y: number; z: number; r: number}> = [
        {x: bx, y: by, z: bz, r: blastR},
      ];
      let kills = 0;
      let chainKills = 0;
      let earned = 0;
      let vehicleHitAt: {x: number; z: number} | null = null;
      const destroyedIds: number[] = [];
      const changedAlive: Record<number, boolean> = {};
      const changedWreck: Record<number, boolean> = {};
      const newCraters: BlastCrater[] = [];
      const wasAmbush = d.ambushBonusTimer > 0;

      const impactGround = sampleTerrainHeight(bx, bz, sectorNum, activeMapId);
      if (by - impactGround < 14) {
        pushPooledCrater(bx, impactGround + 0.14, bz, isDrop ? 5.6 : 6.8);
      }

      // Environmental Structural Destruction: Map 2 walls/barriers, Map 1 roadside toppling trees!
      if (activeMapId === 'city') {
        spawnWallSlabsAndBreach(bx, by, bz, blastR);
        shatterNearbyBarriers(bx, bz, blastR);
      } else {
        snapNearbyTrees(bx, bz, blastR);
      }

      while (queue.length > 0) {
        const blast = queue.shift()!;
        for (const t of targetsRef.current) {
          if (!t.alive) continue;
          const hitY = t.kind === 'uav' || t.kind === 'drone' ? t.y : t.y + 1.8;
          const dist = Math.hypot(t.x - blast.x, hitY - blast.y, t.z - blast.z);
          const effectiveR = blast.r + t.radius * 0.78;
          if (dist <= effectiveR) {
            t.alive = false;
            destroyedIds.push(t.id);
            const basePts =
              t.kind === 'uav' || t.kind === 'drone'
                ? 500
                : isArmoredVehicleKind(t.kind)
                  ? t.points
                  : 100;
            const persistAsWreck = isArmoredVehicleKind(t.kind);
            if (t.kind === 'uav') {
              // Realistic air-to-air breakup: detach ONLY struck wing/tail & spiral downward in flames!
              triggerUavBreakup(t, blast.x, blast.y, blast.z);
              changedWreck[t.id] = true;
            } else if (t.kind === 'drone') {
              for (let di = 0; di < 3; di++) {
                spawnDetachedPart(
                  'metal_plate',
                  t.x,
                  t.y,
                  t.z,
                  (Math.random() - 0.5) * 16,
                  4 + Math.random() * 8,
                  (Math.random() - 0.5) * 16,
                  true,
                );
              }
              changedAlive[t.id] = false;
            } else if (t.kind === 'infantry') {
              // Persist killed soldiers so their smooth ragdoll collapse fall animation plays
              t.alerted = false;
              t.muzzleFlash = 0;
              t.lineSpeed = 0;
              changedWreck[t.id] = true;
            } else if (persistAsWreck) {
              vehicleHitAt = {x: t.x, z: t.z};
              // Tilt vehicle suspension realistically upon catastrophic hit
              t.wreckTiltX = (Math.random() > 0.5 ? 1 : -1) * (0.045 + Math.random() * 0.055);
              t.wreckTiltZ = (Math.random() > 0.5 ? 1 : -1) * (0.075 + Math.random() * 0.07);

              // Detach anti-drone cage panel if equipped
              if (t.hasCopeCage && t.cageIntact) {
                t.cageIntact = false;
                spawnDetachedPart(
                  'cage_panel',
                  t.x,
                  t.y + 4.4,
                  t.z,
                  (Math.random() - 0.5) * 14,
                  14 + Math.random() * 10,
                  (Math.random() - 0.5) * 14,
                  false,
                );
              }
              // Detach spinning rubber wheel on wheeled vehicles (BTR, Truck, Buggy)
              if (t.kind === 'btr' || t.kind === 'truck' || t.kind === 'buggy') {
                t.wreckWheelMissing = true;
                spawnDetachedPart(
                  'wheel',
                  t.x - 1.5,
                  t.y + 0.9,
                  t.z,
                  -8 - Math.random() * 8,
                  11 + Math.random() * 7,
                  (Math.random() - 0.5) * 10,
                  false,
                );
              }
              // Detach cargo canvas tarp on military supply trucks
              if (t.kind === 'truck') {
                t.wreckTarpLost = true;
                spawnDetachedPart(
                  'tarp',
                  t.x,
                  t.y + 3.4,
                  t.z + 1.1,
                  (Math.random() - 0.5) * 10,
                  12 + Math.random() * 8,
                  (Math.random() - 0.5) * 10,
                  true,
                );
              }
              // Detach armored turret hatch on tanks & IFVs
              if (t.kind === 'apc' || t.kind === 'ifv') {
                t.wreckHatchLost = true;
                spawnDetachedPart(
                  'hatch',
                  t.x + 0.4,
                  t.y + 3.2,
                  t.z,
                  (Math.random() - 0.5) * 16,
                  18 + Math.random() * 10,
                  (Math.random() - 0.5) * 16,
                  true,
                );
              }

              // Launch spinning charred tank/IFV turret skyward on ammo rack cook-off!
              if (t.kind === 'apc' || t.kind === 'ifv') {
                t.wreckTurretLost = true;
                const ftPool = flyingTurretsRef.current;
                for (let fi = 0; fi < MAX_TURRETS; fi++) {
                  const ft = ftPool[fi];
                  if (ft.active) continue;
                  ft.active = true;
                  ft.x = t.x;
                  ft.y = t.y + 3.0;
                  ft.z = t.z;
                  ft.vx = (Math.random() - 0.5) * 14;
                  ft.vy = 26 + Math.random() * 14;
                  ft.vz = (Math.random() - 0.5) * 14;
                  ft.rx = 0;
                  ft.ry = t.turretYaw ?? t.rotY;
                  ft.rz = 0;
                  ft.vrx = (Math.random() > 0.5 ? 1 : -1) * (4.5 + Math.random() * 4.5);
                  ft.vry = (Math.random() - 0.5) * 6;
                  ft.vrz = (Math.random() - 0.5) * 5;
                  ft.smokeTimer = 0;
                  break;
                }
              }
              t.splineSpeed = 0;
              t.lineSpeed = 0;
              t.pausedTimer = 0;
              t.smokeTimer = 0;
              t.evadeTimer = 0;
              t.hasEwJammer = false;
              changedWreck[t.id] = true;
              wrecksRef.current.push({
                x: t.x,
                y: t.y + 2.4,
                z: t.z,
                timer: 0,
              });
              if (wrecksRef.current.length > 18) wrecksRef.current.shift();
              pushPooledCrater(
                t.x,
                sampleTerrainHeight(t.x, t.z, sectorNum, activeMapId) + 0.16,
                t.z,
                8.5,
              );
              if (t.kind === 'truck' || t.kind === 'apc' || t.kind === 'ifv' || t.kind === 'btr') {
                for (let ci = 0; ci < 2; ci++) {
                  cookOffsRef.current.push({
                    timer: 0.45 + ci * (0.48 + Math.random() * 0.35),
                    x: t.x + (Math.random() - 0.5) * 3,
                    y: t.y + 1.6 + Math.random() * 1.8,
                    z: t.z + (Math.random() - 0.5) * 3,
                    big: ci === 0,
                  });
                }
              }
            } else {
              changedAlive[t.id] = false;
            }
            if (t.required) {
              kills++;
              d.kills++;
              earned += basePts;
            } else {
              chainKills++;
              earned += basePts;
              triggerExplosionVfx(t.x, t.y + 1.2, t.z, true);
              queue.push({x: t.x, y: t.y + 1.2, z: t.z, r: blastR * 1.55});
            }
          }
        }
      }

      // Check active bonus side-contracts on kill!
      if (d.contract && d.contract.status === 'active') {
        if (
          d.contract.id === 'ew_bridge' &&
          Object.keys(changedWreck).some((idStr) => {
            const tg = targetsRef.current.find((t) => t.id === Number(idStr));
            return tg && (tg.hasEwJammer || tg.kind === 'truck');
          })
        ) {
          d.contract.status = 'completed';
          earned += d.contract.bonusPoints;
          pushRadioChatter('Командование: Контракт выполнен! +500 бонусных очков!', 5.0);
          gameAudio.playVictoryFanfare();
        } else if (
          d.contract.id === 'arv' &&
          Object.keys(changedWreck).some((idStr) => {
            const tg = targetsRef.current.find((t) => t.id === Number(idStr));
            return tg && tg.kind === 'arv';
          })
        ) {
          d.contract.status = 'completed';
          earned += d.contract.bonusPoints;
          pushRadioChatter('Командование: БРЭМ уничтожена — эвакуация сорвана! +500 очк.!', 5.2);
          gameAudio.playVictoryFanfare();
        } else if (
          d.contract.id === 'dive_armor' &&
          d.speed * 3.6 >= 105 &&
          Object.keys(changedWreck).some((idStr) => {
            const tg = targetsRef.current.find((t) => t.id === Number(idStr));
            return tg && isArmoredVehicleKind(tg.kind);
          })
        ) {
          d.contract.status = 'completed';
          earned += d.contract.bonusPoints;
          pushRadioChatter('Командование: Скоростное попадание подтверждено! +500 очк.!', 5.0);
          gameAudio.playVictoryFanfare();
        }
      }

      // Directional shrapnel secondary damage & impulse against nearby vehicles & infrastructure
      const shrapnelRange = blastR * (isDrop ? 2.25 : 2.1);
      for (let i = 0; i < targetsRef.current.length; i++) {
        const other = targetsRef.current[i];
        if (!other.alive) continue;
        const sDist = Math.hypot(other.x - bx, other.z - bz);
        if (sDist <= shrapnelRange && sDist > blastR * 0.75) {
          // Physical shrapnel impulse jolt on vehicles & mobility-kill immobilization (triggers ARV tow!)
          if (isArmoredVehicleKind(other.kind)) {
            const nx = (other.x - bx) / Math.max(0.1, sDist);
            const nz = (other.z - bz) / Math.max(0.1, sDist);
            const impulse = Math.max(0.15, (1 - sDist / shrapnelRange) * 0.85);
            other.x += nx * impulse;
            other.z += nz * impulse;
            other.pausedTimer = Math.max(other.pausedTimer ?? 0, 5.5);
            other.smokeTimer = Math.max(other.smokeTimer ?? 0, 5.5);
            // Immobilize heavy armor or EW truck on near-miss splash -> dispatches enemy ARV!
            if (
              !other.immobilized &&
              (other.kind === 'apc' || other.kind === 'btr' || other.kind === 'ifv' || other.hasEwJammer)
            ) {
              other.immobilized = true;
              other.splineSpeed = 0;
              other.smokeTimer = 45.0;
              dispatchEnemyArv(other);
            }
          }
          // Light targets & barrels caught in shrapnel cone trigger chain damage
          if (other.kind === 'infantry' || other.kind === 'barrel') {
            other.alive = false;
            destroyedIds.push(other.id);
            if (other.kind === 'infantry') {
              other.alerted = false;
              other.muzzleFlash = 0;
              other.lineSpeed = 0;
              changedWreck[other.id] = true;
            } else {
              changedAlive[other.id] = false;
            }
            if (other.required) {
              kills++;
              d.kills++;
              earned += other.points;
            } else {
              chainKills++;
              earned += other.points;
              triggerExplosionVfx(other.x, other.y + 1.1, other.z, true);
              queue.push({x: other.x, y: other.y + 1.1, z: other.z, r: blastR * 1.4});
            }
          }
        }
      }

      // Tactical Convoy Reaction: surviving vehicles within 220m ACCELERATE, fire THERMOSMOKE canisters,
      // and maneuver off-center toward the forest edge!
      const blastOrigin = vehicleHitAt ?? {x: bx, z: bz};
      for (let i = 0; i < targetsRef.current.length; i++) {
        const other = targetsRef.current[i];
        if (!other.alive) continue;
        if (!isArmoredVehicleKind(other.kind)) {
          continue;
        }
        const nearDist = Math.hypot(
          other.x - blastOrigin.x,
          other.z - blastOrigin.z,
        );
        if (nearDist <= 220) {
          other.pausedTimer = 0;
          other.evadeTimer = 11.0;
          other.smokeTimer = 9.5;
          other.evadeSide = other.id % 2 === 0 ? 1 : -1;
        }
      }

      // Check if all Mobile EW Trucks are destroyed -> permanently clear jamming across the entire map!
      const aliveEwTrucks = targetsRef.current.filter(
        (t) => t.alive && t.hasEwJammer,
      ).length;
      if (aliveEwTrucks === 0 && !d.ewCleared) {
        d.ewCleared = true;
        d.sortieEwCleared = true;
        d.ewActive = false;
        d.ewStrength = 0;
        d.gyroDriftDeg = 0;
        d.lastEvent = 'МАШИНА РЭБ УНИЧТОЖЕНА — ЭФИР ЧИСТ!';
        d.lastEventTimer = 3.2;
        gameAudio.playPowerupChime();
      }
      d.ewTruckCount = aliveEwTrucks;

      void newCraters;
      if (Object.keys(changedAlive).length > 0) {
        setAliveMask((prev) => ({...prev, ...changedAlive}));
      }
      if (Object.keys(changedWreck).length > 0) {
        setWreckMask((prev) => ({...prev, ...changedWreck}));
      }
      triggerExplosionVfx(bx, by, bz, kills > 0 || chainKills > 0);
      fpvAudio.playExplosion(kills > 0 || chainKills > 0);
      if (chainKills > 0) {
        setTimeout(() => fpvAudio.playExplosion(true), 120);
      }

      if (kills > 0 || chainKills > 0) {
        d.combo += kills;
        const ambushBonus = wasAmbush ? 150 : 0;
        if (wasAmbush) {
          d.ambushStreak += 1;
          if (d.ambushStreak > d.bestAmbushStreak) {
            d.bestAmbushStreak = d.ambushStreak;
          }
        }
        const totalScoreAdd = earned + ambushBonus;
        const nextScore = gameStateRef.current.score + totalScoreAdd;
        setGameState((prev) => ({...prev, score: prev.score + totalScoreAdd}));
        onRecordRun?.(nextScore, d.bestAmbushStreak, d.wave);
      } else {
        d.combo = 0;
        if (!isDrop) d.ambushStreak = 0;
      }

      const remainingRequired = targetsRef.current.filter(
        (t) => t.required && t.alive,
      ).length;
      if (remainingRequired === 0) {
        d.wave += 1;
        const newWaveTargets = spawnEscalatedWave(
          d.wave,
          sectorNum,
          nextWaveIdRef.current,
          mapSettings.copeCagesEnabled,
          activeMapId,
        );
        nextWaveIdRef.current += newWaveTargets.length + 5;
        targetsRef.current = [...targetsRef.current, ...newWaveTargets];
        const addAlive: Record<number, boolean> = {};
        const addCage: Record<number, boolean> = {};
        for (const nt of newWaveTargets) {
          addAlive[nt.id] = true;
          if (nt.hasCopeCage) addCage[nt.id] = true;
        }
        setRenderedTargets((prev) => [...prev, ...newWaveTargets]);
        setAliveMask((prev) => ({...prev, ...addAlive}));
        setCageMask((prev) => ({...prev, ...addCage}));
        const spawnedEw = newWaveTargets.filter((t) => t.hasEwJammer).length;
        if (spawnedEw > 0) {
          d.ewCleared = false;
          d.ewTruckCount = spawnedEw;
        }
        d.lastEvent = `ВОЛНА ${d.wave} · УСИЛЕННЫЙ КОНВОЙ`;
        d.lastEventTimer = 2.8;
      }
      return {kills, chainKills, destroyedIds};
    },
    [
      activeMapId,
      dispatchEnemyArv,
      gameStateRef,
      mapSettings.copeCagesEnabled,
      onRecordRun,
      pushPooledCrater,
      pushRadioChatter,
      sectorNum,
      setGameState,
      shatterNearbyBarriers,
      snapNearbyTrees,
      spawnDetachedPart,
      spawnWallSlabsAndBreach,
      triggerExplosionVfx,
      triggerUavBreakup,
    ],
  );

  const detonate = useCallback(
    (
      reason: string,
      exX?: number,
      exY?: number,
      exZ?: number,
      options?: {blockedByCageTargetId?: number; bypassedCage?: boolean; targetKind?: TargetEntity['kind']},
    ) => {
      const d = droneRef.current;
      if (d.droneState !== 'flying') return;
      const bx = exX ?? d.x;
      const by = exY ?? d.y;
      const bz = exZ ?? d.z;
      const assistBonus = assistOnRef.current ? 1.3 : 1.0;
      const blastR =
        getConfig('blastRadius') *
        payloadPreset.blastMultiplier *
        warheadPreset.blastMultiplier *
        assistBonus;

      const impactSpeedKmh = Math.round(d.speed * 3.6);
      const distFromStart = Math.round(
        Math.hypot(d.x - launchCoords.x, d.z - launchCoords.z),
      );

      d.droneState = 'impact';
      d.impactTimer = 0.36;
      d.hitStop = 0.035;
      d.hitFlash = 1.0;
      d.shake = 1.15 * getConfig('screenShakeIntensity');
      d.landed = false;
      d.descending = false;
      d.onRooftop = false;
      d.motorCut = true;
      d.freeCam = false;
      d.slowMoTimer = 0;
      d.landLockTimer = 0;
      d.takeoffGraceTimer = 0;
      landedFlagRef.current = false;
      d.dronesLost += 1;
      d.cvLockedTargetId = -1;
      d.cvTargetLabel = '';
      d.cvTargetDistM = 0;
      d.cvInFront = false;
      // Mark active squad slot as expended while keeping parked ambush drones intact!
      const curSlot = squadRef.current[activeSquadSlotRef.current];
      if (curSlot) curSlot.status = 'expended';
      syncParkedDrones();

      const {kills, chainKills, destroyedIds} = applyBlastAt(bx, by, bz, blastR, false);
      const curFov =
        camera instanceof THREE.PerspectiveCamera ? camera.fov : tuning.cameraFov;

      captureReplaySnapshot(
        bx,
        by,
        bz,
        d.yaw,
        d.pitch,
        d.roll,
        d.cameraTiltDeg,
        curFov,
        d.motorRpmNorm,
        true,
        destroyedIds,
      );

      const firstDestroyed =
        destroyedIds.length > 0
          ? targetsRef.current.find((t) => t.id === destroyedIds[0])
          : undefined;
      const targetKind = options?.targetKind ?? firstDestroyed?.kind;
      const isAirHit = targetKind === 'uav' || targetKind === 'drone';
      if (isAirHit) d.sortieAirIntercept = true;

      let hitType: BdaHitType = 'terrain_crash';
      let hitLocationLabel = 'Столкновение с рельефом';
      if (reason === 'СБИТ ДРОНОМ-ПЕРЕХВАТЧИКОМ') {
        hitType = 'enemy_interceptor';
        hitLocationLabel = 'Сбит дроном-перехватчиком';
      } else if (reason === 'ПОТЕРЯ РАДИОСИГНАЛА') {
        hitType = 'signal_loss';
        hitLocationLabel = 'Потеря радиосигнала';
      } else if (reason === 'СБИТ ОГНЁМ СОПРОВОЖДЕНИЯ') {
        hitType = 'escort_fire';
        hitLocationLabel = 'Сбит огнём сопровождения';
      } else if (isAirHit) {
        hitType = 'mid_air_intercept';
        hitLocationLabel = 'Перехват в воздухе';
      } else if (reason === 'ПРЯМОЕ ПОПАДАНИЕ') {
        hitType = 'direct_hull';
        hitLocationLabel = d.sortiePenetratedNet
          ? 'Пробитие сетки · Прямое попадание'
          : 'Прямое попадание в корпус';
      } else if (kills > 0 || chainKills > 0) {
        hitType = 'shrapnel_splash';
        hitLocationLabel = 'Поражение осколками';
      }

      // Check campaign mission completion status on impact!
      let mResult: 'completed' | 'failed' | undefined = undefined;
      if (isCampaign) {
        const tag =
          activeMission.id === 'm1'
            ? 'lead_fuel'
            : activeMission.id === 'm2'
              ? 'ew_truck'
              : activeMission.id === 'm3'
                ? 'transformer'
                : activeMission.id === 'm5'
                  ? 'convoy_armor'
                  : '';
        if (activeMission.id === 'm4') {
          const leftAir = targetsRef.current.filter(
            (t) =>
              t.alive &&
              (t.missionTag === 'sky_uav' || t.missionTag === 'patrol_drone'),
          ).length;
          if (leftAir === 0) mResult = 'completed';
          else if (d.missionTimeLeft <= 0) mResult = 'failed';
        } else if (tag) {
          const leftTag = targetsRef.current.filter(
            (t) => t.alive && t.missionTag === tag,
          ).length;
          if (leftTag === 0) mResult = 'completed';
        }
        if (mResult) d.missionStatus = mResult;
      }

      const sortieSummary: SortieSummary = {
        outcome: kills > 0 || chainKills > 0 ? 'destroyed' : 'crashed',
        hitType,
        hitLocationLabel,
        targetLabel: targetKind ? TARGET_LABELS_RU[targetKind] : undefined,
        title: hitLocationLabel,
        detail: '',
        scoreAdded: Math.max(0, gameStateRef.current.score - d.sortieScoreStart),
        killsInSortie: Math.max(0, d.kills - d.sortieKillsStart),
        impactSpeedKmh,
        distanceFromStart: distFromStart,
        distanceFlownM: Math.round(d.distanceFlownM),
        ambushTimeSec: Math.round(d.ambushTimeSec * 10) / 10,
        flightDurationSec: Math.round(d.flightDurationSec * 10) / 10,
        penetratedNet: d.sortiePenetratedNet,
        ewClearedThisSortie: d.sortieEwCleared,
        airIntercept: isAirHit,
        missionResult: mResult,
        blackboxPath: [...blackboxRef.current],
      };
      d.summary = sortieSummary;
      // Prepare compact non-intrusive HUD notification shown upon returning to soldier body after SIGNAL LOST glitch
      infantryRef.current.pendingToast = {
        outcome: sortieSummary.outcome,
        label: hitLocationLabel,
        targetLabel: sortieSummary.targetLabel,
        scoreAdded: sortieSummary.scoreAdded,
        killsInSortie: sortieSummary.killsInSortie,
      };
      onSortieComplete?.(sortieSummary);
      d.lastEvent = '';
      d.lastEventTimer = 0;
    },
    [
      activeMission.id,
      applyBlastAt,
      assistOnRef,
      camera,
      captureReplaySnapshot,
      gameStateRef,
      isCampaign,
      launchCoords.x,
      launchCoords.z,
      onSortieComplete,
      payloadPreset.blastMultiplier,
      syncParkedDrones,
      tuning.cameraFov,
      warheadPreset.blastMultiplier,
    ],
  );

  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.rotation.order = 'YXZ';
      camera.far = 4000;
      camera.updateProjectionMatrix();
    }
  }, [camera]);

  const lastCancelRef = useRef(false);
  useFrame(() => {
    const cancel = inputRef.current?.actions?.cancel ?? false;
    if (
      cancel &&
      !lastCancelRef.current &&
      gameStateRef.current.status === 'START'
    ) {
      onExitMenu();
    }
    lastCancelRef.current = cancel;
  });

  // Main 60Hz loop
  useFrame(({clock}, rawDelta) => {
    if (activePrimaryMode !== 'fpv' && gameStateRef.current.status === 'PLAYING') {
      if (sunLightRef.current) {
        const snap = 8.0;
        const sx = Math.round(camera.position.x / snap) * snap;
        const sz = Math.round(camera.position.z / snap) * snap;
        sunTargetObj.position.set(sx, 0, sz);
        sunTargetObj.updateMatrixWorld();
        sunLightRef.current.target = sunTargetObj;
        sunLightRef.current.position.set(
          sx + sectorTheme.sunPos[0] * 1.4,
          Math.max(180, sectorTheme.sunPos[1] * 1.4),
          sz + sectorTheme.sunPos[2] * 1.4,
        );
      }
      fpvAudio.update({
        active: false,
        motorsRunning: false,
        landedAmbush: false,
        throttle: 0,
        speedKmh: 0,
        boosting: false,
        windWave: 0,
      });
      return;
    }
    const rawDt = Math.min(rawDelta, 0.05);
    const status = gameStateRef.current.status;
    const t = clock.elapsedTime;
    const d = droneRef.current;

    // Handle global hotkeys (V = Vision Mode, C = Drone Class, Tab = Free-Cam)
    if (status === 'PLAYING' && !isPaused && inputRef.current) {
      if (inputRef.current.visionTrigger > 0) {
        inputRef.current.visionTrigger = 0;
        onCycleVision();
        gameAudio.playCrispClick();
      }
      if (inputRef.current.classTrigger > 0) {
        inputRef.current.classTrigger = 0;
        onCycleClass();
        gameAudio.playCrispClick();
      }
      if (inputRef.current.freeCamTrigger > 0) {
        inputRef.current.freeCamTrigger = 0;
        d.freeCam = !d.freeCam;
        if (d.freeCam) {
          d.freeCamX = camera.position.x;
          d.freeCamY = camera.position.y;
          d.freeCamZ = camera.position.z;
          d.freeCamYaw = d.yaw;
          d.freeCamPitch = d.pitch;
          d.lastEvent = 'СВОБОДНАЯ КАМЕРА (TAB — НАЗАД)';
          d.lastEventTimer = 1.6;
        }
        gameAudio.playCrispClick();
      }
      if (inputRef.current.thirdPersonTrigger > 0) {
        inputRef.current.thirdPersonTrigger = 0;
        d.thirdPerson = !d.thirdPerson;
        d.orbitYawOffset = 0;
        d.orbitPitchOffset = 0.28;
        d.lastEvent = d.thirdPerson
          ? 'КАМЕРА ОТ 3-ГО ЛИЦА (T — FPV)'
          : 'ВИД ОТ 1-ГО ЛИЦА (FPV)';
        d.lastEventTimer = 1.4;
        gameAudio.playCrispClick();
      }
      if (inputRef.current.rthTrigger > 0) {
        inputRef.current.rthTrigger = 0;
        if (!d.landed && !d.batteryFailsafe && d.droneState === 'flying') {
          d.rthActive = !d.rthActive;
          if (d.rthActive) {
            d.descending = false;
            d.freeCam = false;
            d.lastEvent = 'GPS ВОЗВРАТ ДОМОЙ (H — ОТМЕНА)';
          } else {
            d.lastEvent = 'АВТОПИЛОТ ДОМОЙ ОТКЛЮЧЁН';
          }
          d.lastEventTimer = 1.8;
          gameAudio.playConfirmSelect();
        }
      }
      // R key: Deploy / Recall High-Altitude Relay UAV (altitude = 220m) in Radio VTX mode (skip when reloading M4A1 on foot!)
      if (inputRef.current.relayTrigger > 0) {
        inputRef.current.relayTrigger = 0;
        if (infantryRef.current.mode === 'fpv' && loadout.linkMode === 'radio') {
          d.relayActive = !d.relayActive;
          if (d.relayActive) {
            d.relayX = (d.x + padPos.x) * 0.5;
            d.relayZ = (d.z + padPos.z) * 0.5;
            d.relayY = RELAY_ALTITUDE;
            d.relayAngle = 0;
            d.lastEvent = 'РЕТРАНСЛЯТОР РАЗВЁРНУТ (220м)';
          } else {
            d.lastEvent = 'РЕТРАНСЛЯТОР ОТОЗВАН';
          }
          d.lastEventTimer = 1.8;
          gameAudio.playConfirmSelect();
        }
      }
      // I key: Toggle Night-Ops IR Illuminator & Laser Pointer (strictly visible in NVG optics)
      if (inputRef.current.irLaserTrigger > 0) {
        inputRef.current.irLaserTrigger = 0;
        d.irLaserActive = !d.irLaserActive;
        gameAudio.playCrispClick();
      }
      // F1 key: Toggle Custom Scenario / Sandbox Editor overlay
      if (inputRef.current.sandboxTrigger > 0) {
        inputRef.current.sandboxTrigger = 0;
        onToggleSandbox?.();
        gameAudio.playCrispClick();
      }
      // O key: Toggle 3D Operator Bunker / Command Van GCS view
      if (inputRef.current.operatorViewTrigger > 0) {
        inputRef.current.operatorViewTrigger = 0;
        d.operatorView = !d.operatorView;
        if (d.operatorView) {
          d.thirdPerson = false;
          d.freeCam = false;
        }
        gameAudio.playCrispClick();
      }
      // X key: Optical Target Lock / Terminal Guidance
      if (inputRef.current.targetLockTrigger > 0) {
        inputRef.current.targetLockTrigger = 0;
        if (d.droneState === 'flying') {
          toggleOpticalTargetLock();
        }
      }
      // N key: Launch next ready drone from 3-drone squad (keeps parked ambush drone active!)
      if (inputRef.current.nextSquadTrigger > 0) {
        inputRef.current.nextSquadTrigger = 0;
        launchNextSquadDrone();
      }
      // 1 / 2 / 3 keys: Direct squad drone switching in FPV, OR Equipment Slots 1 (Backpack) & 2 (M4A1) on foot!
      if (inputRef.current.squadSlotRequest >= 0) {
        const reqSlot = inputRef.current.squadSlotRequest;
        inputRef.current.squadSlotRequest = -1;
        if (infantryRef.current.mode === 'infantry') {
          if (reqSlot === 0) {
            infantryRef.current.slot = 1;
            inputRef.current.pointer.freeDx = 0;
            inputRef.current.pointer.freeDy = 0;
            releasePointerLock();
            gameAudio.playCrispClick();
          } else if (reqSlot === 1) {
            infantryRef.current.slot = 2;
            inputRef.current.pointer.freeDx = 0;
            inputRef.current.pointer.freeDy = 0;
            requestM4PointerLock();
            gameAudio.playCrispClick();
          }
        } else {
          switchToSquadSlot(reqSlot);
        }
      }
      // G key in FPV mode: quickly exit goggles back to infantry defense!
      if (
        infantryRef.current.mode === 'fpv' &&
        d.droneState === 'flying' &&
        inputRef.current.gogglesOffTrigger > 0
      ) {
        inputRef.current.gogglesOffTrigger = 0;
        inputRef.current.dropTrigger = 0;
        exitGogglesToInfantry();
      }
    }

    // Parked ambush squad drones passively recover voltage at 0.2A idle draw while you fly another drone!
    if (status === 'PLAYING' && !isPaused) {
      for (let i = 0; i < squadRef.current.length; i++) {
        const sd = squadRef.current[i];
        if (sd.slot !== activeSquadSlotRef.current && sd.status === 'ambush') {
          const soc = Math.max(0, Math.min(1, sd.battery / 100));
          const restV = 19.8 + 5.4 * (0.28 * soc + 0.72 * Math.sqrt(soc));
          sd.batteryRestVoltage = restV;
          sd.batteryVoltage = approach(sd.batteryVoltage, restV, 0.85, rawDt);
        }
      }
    }

    // Cinematic 0.25x Pre-Impact Slow-Motion Zoom (1.5s) right before high-speed impact!
    if (d.slowMoCooldown > 0) d.slowMoCooldown = Math.max(0, d.slowMoCooldown - rawDt);
    let slowMoScale = 1.0;
    if (d.slowMoTimer > 0 && status === 'PLAYING' && !isPaused && d.droneState === 'flying') {
      d.slowMoTimer = Math.max(0, d.slowMoTimer - rawDt);
      slowMoScale = 0.25;
    }
    const dt = rawDt * slowMoScale;

    // Snap wide directional sun shadow frustum (±600) smoothly around active camera/drone so shadows never pop in nearby
    if (sunLightRef.current) {
      const snap = 8.0;
      const sx = Math.round(camera.position.x / snap) * snap;
      const sz = Math.round(camera.position.z / snap) * snap;
      sunTargetObj.position.set(sx, 0, sz);
      sunTargetObj.updateMatrixWorld();
      sunLightRef.current.target = sunTargetObj;
      sunLightRef.current.position.set(
        sx + sectorTheme.sunPos[0] * 1.4,
        Math.max(180, sectorTheme.sunPos[1] * 1.4),
        sz + sectorTheme.sunPos[2] * 1.4,
      );
    }

    // Track nearest active convoy vehicle for distant diesel rumble in silent Ambush Mode
    let nearestVeh = 999;
    for (let i = 0; i < targetsRef.current.length; i++) {
      const tg = targetsRef.current[i];
      if (!tg.alive) continue;
      if (!isArmoredVehicleKind(tg.kind)) continue;
      const vd = Math.hypot(tg.x - d.x, tg.z - d.z);
      if (vd < nearestVeh) nearestVeh = vd;
    }
    d.nearestVehDist = nearestVeh;

    const isInFpvMode = infantryRef.current.mode === 'fpv';
    // Update live 4-motor spatial procedural Web Audio engine (silent forest wind/rumble while on foot!)
    fpvAudio.update({
      active: status === 'PLAYING' && !isPaused,
      motorsRunning:
        isInFpvMode &&
        !d.motorCut &&
        !d.landed &&
        !d.batteryFailsafe &&
        (d.droneState === 'flying' || d.droneState === 'countdown'),
      landedAmbush:
        !isInFpvMode ||
        ((d.landed || d.batteryFailsafe) && d.droneState === 'flying'),
      throttle: d.throttle,
      speedKmh: isInFpvMode ? d.speed * 3.6 : 0,
      boosting: isInFpvMode && d.boostTime > 0,
      windWave: Math.sin(t * 0.55) * 0.6 + Math.cos(t * 1.1) * 0.4,
      isRaining: mapSettings.weather === 'rain',
      pitchInput: d.lastPitchInput,
      rollInput: d.lastRollInput,
      yawInput: d.lastYawInput,
      damagedMotors: d.damagedMotors,
      signal: d.signal,
      ewStrength: d.ewStrength,
      nearestVehicleDist: nearestVeh,
      slowMoFactor: slowMoScale,
    });

    // Update expanding incandescent fireball spheres
    const fbMesh = fireballsMeshRef.current;
    if (fbMesh && !isPaused) {
      const fbs = fireballsRef.current;
      for (let i = 0; i < MAX_FIREBALLS; i++) {
        const fb = fbs[i];
        if (!fb.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          fbMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        fb.age += dt;
        const k = fb.age / fb.duration;
        if (k >= 1) {
          fb.active = false;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          fbMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const easeOut = 1 - Math.pow(1 - k, 3);
        const r = Math.max(0.2, fb.maxRadius * easeOut * (1 - k * 0.28));
        _dummy.position.set(fb.x, fb.y + k * 4.5, fb.z);
        _dummy.rotation.set(fb.age * 1.5, fb.age * 2.1, 0);
        _dummy.scale.setScalar(r);
        _dummy.updateMatrix();
        fbMesh.setMatrixAt(i, _dummy.matrix);
        // Incandescent white-yellow -> fiery orange -> dark ember
        _colorTmp.setRGB(
          Math.max(0.2, 1.0 - k * 0.55),
          Math.max(0.08, 0.95 - k * 0.92),
          Math.max(0.04, 0.42 - k * 0.42),
        );
        fbMesh.setColorAt(i, _colorTmp);
      }
      fbMesh.instanceMatrix.needsUpdate = true;
      if (fbMesh.instanceColor) fbMesh.instanceColor.needsUpdate = true;
    }

    // Thick billowing black smoke plumes rising continuously from burning damaged wrecks
    if (!isPaused) {
      for (let i = 0; i < wrecksRef.current.length; i++) {
        const w = wrecksRef.current[i];
        w.timer -= dt;
        if (w.timer <= 0) {
          w.timer = 0.14 + Math.random() * 0.12;
          spawnParticle(
            'blacksmoke',
            w.x + (Math.random() - 0.5) * 2.2,
            w.y + 0.6,
            w.z + (Math.random() - 0.5) * 2.2,
            (Math.random() - 0.5) * 2.2 + 1.1, // gentle wind drift
            8.5 + Math.random() * 3.5,
            (Math.random() - 0.5) * 2.2,
            2.2 + Math.random() * 1.5,
            3.4,
          );
          if (Math.random() < 0.35) {
            spawnParticle(
              'fire',
              w.x + (Math.random() - 0.5) * 1.4,
              w.y,
              w.z + (Math.random() - 0.5) * 1.4,
              (Math.random() - 0.5) * 1.2,
              4.2 + Math.random() * 2.5,
              (Math.random() - 0.5) * 1.2,
              1.1 + Math.random() * 0.6,
              0.45,
            );
          }
        }
      }
    }

    // Update particles (fire, dark smoke, dust, shrapnel metal, spark, UAV contrails)
    const pMesh = particlesMeshRef.current;
    if (pMesh && !isPaused) {
      const particles = particlesRef.current;
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = particles[i];
        if (!p.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.rotation.set(0, 0, 0);
          _dummy.updateMatrix();
          pMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        p.life += dt;
        if (p.life >= p.maxLife) {
          p.active = false;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          pMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const k = p.life / p.maxLife;
        if (p.kind === 'metal' || p.kind === 'spark' || p.kind === 'glass') {
          p.vy -= p.kind === 'glass' ? 20 * dt : 28 * dt;
        } else if (p.kind === 'mud' || p.kind === 'water') {
          p.vy -= 22 * dt;
        } else if (p.kind === 'blacksmoke' || p.kind === 'smoke') {
          p.vy += 2.6 * dt;
          p.vx *= 1 - 1.1 * dt;
          p.vz *= 1 - 1.1 * dt;
        } else if (p.kind === 'dust') {
          p.vy *= 1 - 1.5 * dt;
          p.vx *= 1 - 1.2 * dt;
          p.vz *= 1 - 1.2 * dt;
        } else if (p.kind === 'contrail') {
          // Gentle fade in place
        } else {
          p.vx *= 1 - 2.3 * dt;
          p.vy *= 1 - 1.8 * dt;
          p.vz *= 1 - 2.3 * dt;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rx += p.vrx * dt;
        p.ry += p.vry * dt;

        // Bounce shrapnel metal gently on ground
        if (p.kind === 'metal') {
          const gY = sampleTerrainHeight(p.x, p.z, sectorNum);
          if (p.y < gY + 0.25) {
            p.y = gY + 0.25;
            p.vy = Math.abs(p.vy) * 0.28;
            p.vx *= 0.65;
            p.vz *= 0.65;
          }
        }

        const sc =
          p.kind === 'whitesmoke'
            ? p.scale * (0.85 + k * 2.5) * (1 - k * 0.38)
            : p.kind === 'blacksmoke' || p.kind === 'smoke'
              ? p.scale * (0.7 + k * 2.1) * (1 - k * 0.45)
              : p.kind === 'dust'
                ? p.scale * (0.85 + k * 1.65) * (1 - k * 0.72)
                : p.kind === 'contrail'
                  ? p.scale * (1 + k * 1.4) * (1 - k)
                  : p.scale * (1 - k * 0.9);
        _dummy.position.set(p.x, p.y, p.z);
        _dummy.rotation.set(p.rx, p.ry, 0);
        _dummy.scale.setScalar(Math.max(0.01, sc));
        _dummy.updateMatrix();
        pMesh.setMatrixAt(i, _dummy.matrix);

        if (p.kind === 'fire') {
          _colorTmp.setRGB(1.0, Math.max(0.18, 0.95 - k * 0.85), 0.1 * (1 - k));
        } else if (p.kind === 'spark') {
          _colorTmp.setRGB(1.0, 0.86, 0.28);
        } else if (p.kind === 'whitesmoke') {
          const g = 0.56 + k * 0.1;
          _colorTmp.setRGB(g, g * 0.97, g * 0.94);
        } else if (p.kind === 'contrail') {
          _colorTmp.setRGB(0.76, 0.79, 0.82);
        } else if (p.kind === 'mud') {
          _colorTmp.setRGB(0.24, 0.16, 0.09);
        } else if (p.kind === 'water') {
          _colorTmp.setRGB(0.52, 0.68, 0.76);
        } else if (p.kind === 'dust') {
          _colorTmp.setRGB(0.43 - k * 0.05, 0.38 - k * 0.04, 0.32 - k * 0.03);
        } else if (p.kind === 'blacksmoke') {
          const g = 0.09 + k * 0.14;
          _colorTmp.setRGB(g, g * 0.98, g * 0.96);
        } else if (p.kind === 'glass') {
          _colorTmp.setRGB(0.68, 0.86, 1.0);
        } else if (p.kind === 'smoke') {
          const g = 0.2 + k * 0.2;
          _colorTmp.setRGB(g, g * 0.96, g * 0.92);
        } else {
          // Dark metal shrapnel
          _colorTmp.setRGB(0.24, 0.25, 0.28);
        }
        pMesh.setColorAt(i, _colorTmp);
      }
      pMesh.instanceMatrix.needsUpdate = true;
      if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
    }

    // Update soft radial-gradient Sprite billboards (#524d46 road dust & #3a3a3a engine/tactical smoke, opacity 0.22, <= 2.0s)
    if (!isPaused) {
      smokeSprites.update(dt);
    }

    // Update directional high-velocity shrapnel rays radiating outward from explosions
    const shMesh = shrapnelMeshRef.current;
    if (shMesh && !isPaused) {
      const rays = shrapnelRef.current;
      for (let i = 0; i < MAX_SHRAPNEL; i++) {
        const sr = rays[i];
        if (!sr.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          shMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        sr.life += dt;
        const spd = Math.hypot(sr.vx, sr.vy, sr.vz);
        const drag = 0.015 * spd;
        sr.vx -= sr.vx * drag * dt;
        sr.vy -= (24.0 + sr.vy * drag) * dt;
        sr.vz -= sr.vz * drag * dt;
        sr.x += sr.vx * dt;
        sr.y += sr.vy * dt;
        sr.z += sr.vz * dt;
        const gH = sampleTerrainHeight(sr.x, sr.z, sectorNum);
        if (sr.life >= sr.maxLife || sr.y <= gH + 0.05) {
          sr.active = false;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          shMesh.setMatrixAt(i, _dummy.matrix);
        } else {
          const fade = 1 - sr.life / sr.maxLife;
          _dummy.position.set(sr.x, sr.y, sr.z);
          _dummy.lookAt(sr.x + sr.vx, sr.y + sr.vy, sr.z + sr.vz);
          _dummy.scale.set(0.08 * fade + 0.03, 0.08 * fade + 0.03, 1.45 + Math.min(2.6, spd * 0.032));
          _dummy.updateMatrix();
          shMesh.setMatrixAt(i, _dummy.matrix);
          if (sr.hot) _colorTmp.setRGB(1.0, 0.65 * fade + 0.2, 0.14);
          else _colorTmp.setRGB(0.85, 0.85, 0.9);
          shMesh.setColorAt(i, _colorTmp);
        }
      }
      shMesh.instanceMatrix.needsUpdate = true;
      if (shMesh.instanceColor) shMesh.instanceColor.needsUpdate = true;
    }

    // Update gravity + quadratic air-drag ballistic dropped munitions with nose-down pitch alignment
    if (!isPaused) {
      const bombs = bombsRef.current;
      for (let i = 0; i < MAX_BOMBS; i++) {
        const b = bombs[i];
        const bGrp = bombGroupRefs.current[i];
        if (!b.active) {
          if (bGrp) bGrp.visible = false;
          continue;
        }
        b.age += dt;
        const bSpd = Math.hypot(b.vx, b.vy, b.vz);
        const airDrag = BOMB_DRAG_COEFF * bSpd;
        b.vx -= b.vx * airDrag * dt;
        b.vz -= b.vz * airDrag * dt;
        b.vy -= (BOMB_GRAVITY + b.vy * airDrag) * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;

      const bPrevX = b.x - b.vx * dt;
      const bPrevY = b.y - b.vy * dt;
      const bPrevZ = b.z - b.vz * dt;
      _prevDroneVec.set(bPrevX, bPrevY, bPrevZ);
      _dronePosVec.set(b.x, b.y, b.z);
      const bSolidHit = checkSolidCollidersHit(_dronePosVec, 0.45, undefined, _prevDroneVec);
      const gh = sampleTerrainHeight(b.x, b.z, sectorNum, activeMapId);
        let hit = Boolean(bSolidHit) || b.y <= gh + 0.35 || b.age > 8.5;
        if (!hit) {
          for (let ti = 0; ti < targetsRef.current.length; ti++) {
            const tg = targetsRef.current[ti];
            if (!tg.alive || tg.kind === 'uav') continue;
            const dist = Math.hypot(
              b.x - tg.x,
              b.y - (tg.y + 1.8),
              b.z - tg.z,
            );
            if (dist < tg.radius + 0.95) {
              hit = true;
              break;
            }
          }
        }
        if (hit) {
          const hx = bSolidHit ? bSolidHit.point.x : b.x;
          const hy = bSolidHit ? bSolidHit.point.y : Math.max(gh + 0.5, b.y);
          const hz = bSolidHit ? bSolidHit.point.z : b.z;
          b.active = false;
          if (bGrp) bGrp.visible = false;
          const dropBlastR =
            getConfig('blastRadius') *
            payloadPreset.blastMultiplier *
            warheadPreset.blastMultiplier *
            (loadout.warhead === 'bomber' ? 1.15 : 0.95);
          if (bSolidHit) {
            handleSolidBuildingHit(hx, hy, hz, dropBlastR, bSolidHit);
          }
          applyBlastAt(hx, hy, hz, dropBlastR, true);
          d.shake = Math.max(d.shake, 0.35 * getConfig('screenShakeIntensity'));
          d.lastEvent = 'ПОПАДАНИЕ СБРОСОМ!';
          d.lastEventTimer = 1.4;
          continue;
        }
        if (bGrp) {
          bGrp.visible = true;
          bGrp.position.set(b.x, b.y, b.z);
          if (bSpd > 0.25) {
            _bombVelDir.set(b.vx / bSpd, b.vy / bSpd, b.vz / bSpd);
            _bombQuat.setFromUnitVectors(_bombNoseAxis, _bombVelDir);
            bGrp.quaternion.copy(_bombQuat);
          }
        }
      }
    }

    // Update screaming incoming allied artillery shells (B key laser designator fire support)
    const shlMesh = shellsMeshRef.current;
    if (shlMesh && !isPaused) {
      const shells = shellsRef.current;
      let anyShellActive = false;
      for (let i = 0; i < MAX_SHELLS; i++) {
        const sh = shells[i];
        if (!sh.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          shlMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        anyShellActive = true;
        if (sh.delay > 0) {
          sh.delay -= rawDt;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          shlMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        if (!sh.whistled) {
          sh.whistled = true;
          fpvAudio.playArtilleryWhistle(1.38);
        }
        sh.x += sh.vx * rawDt;
        sh.y += sh.vy * rawDt;
        sh.z += sh.vz * rawDt;
        if (sh.y <= sh.ty + 0.5) {
          sh.active = false;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          shlMesh.setMatrixAt(i, _dummy.matrix);
          // Massive HE artillery shell detonation, crater & shockwave!
          applyBlastAt(sh.tx, sh.ty + 0.8, sh.tz, 22.0, true);
          d.shake = Math.max(d.shake, 0.82 * getConfig('screenShakeIntensity'));
          if (flashLightRef.current) {
            flashLightRef.current.position.set(sh.tx, sh.ty + 6.0, sh.tz);
            flashLightRef.current.intensity = 220;
          }
        } else {
          _dummy.position.set(sh.x, sh.y, sh.z);
          _dummy.lookAt(sh.x + sh.vx, sh.y + sh.vy, sh.z + sh.vz);
          _dummy.scale.set(0.55, 0.55, 16.5);
          _dummy.updateMatrix();
          shlMesh.setMatrixAt(i, _dummy.matrix);
          _colorTmp.setRGB(1.0, 0.72, 0.24);
          shlMesh.setColorAt(i, _colorTmp);
        }
      }
      d.artilleryIncoming = anyShellActive;
      shlMesh.instanceMatrix.needsUpdate = true;
      if (shlMesh.instanceColor) shlMesh.instanceColor.needsUpdate = true;
    }

    // Update radio chatter subtitle countdown & dynamic side-contracts
    if (!isPaused && status === 'PLAYING') {
      if (d.radioTimer > 0) {
        d.radioTimer = Math.max(0, d.radioTimer - rawDt);
        if (d.radioTimer <= 0) d.radioSubtitle = '';
      }
      if (d.artilleryCooldown > 0) {
        d.artilleryCooldown = Math.max(0, d.artilleryCooldown - rawDt);
      }
      if (d.waterSplashCooldown > 0) {
        d.waterSplashCooldown = Math.max(0, d.waterSplashCooldown - rawDt);
      }
      if (d.contract) {
        if (d.contract.status === 'active') {
          d.contract.timeLeft = Math.max(0, d.contract.timeLeft - rawDt);
          if (d.contract.timeLeft <= 0) {
            d.contract.status = 'failed';
            pushRadioChatter('Командование: Время контракта истекло.', 4.0);
            d.contractCooldown = 18;
          }
        } else {
          d.contractCooldown -= rawDt;
          if (d.contractCooldown <= 0) d.contract = null;
        }
      } else {
        d.contractCooldown -= rawDt;
        if (d.contractCooldown <= 0) {
          const roll = Math.random();
          if (roll < 0.36) {
            d.contract = {
              id: 'ew_bridge',
              title: 'Поразить машину РЭБ / грузовик (+500)',
              timeLeft: 65,
              bonusPoints: 500,
              status: 'active',
            };
            pushRadioChatter(
              'Командование: Машина РЭБ противника подходит к деревянному мосту — нейтрализуйте до переправы колонны!',
              6.5,
            );
          } else if (roll < 0.7) {
            d.contract = {
              id: 'arty',
              title: 'Навести артудар [B] (+500)',
              timeLeft: 70,
              bonusPoints: 500,
              status: 'active',
            };
            pushRadioChatter(
              'Командование: Союзная артиллерия готова. Удерживайте [B] на технике или бункере 3 с для залпа!',
              6.5,
            );
          } else {
            d.contract = {
              id: 'dive_armor',
              title: 'Удар по броне >105 км/ч (+500)',
              timeLeft: 65,
              bonusPoints: 500,
              status: 'active',
            };
            pushRadioChatter(
              'Командование: Цель дня — поразить бронетехнику со скоростного пикирования выше 105 км/ч.',
              6.0,
            );
          }
        }
      }
    }

    // Update secondary delayed cook-off explosions (chain blasts + night-illuminating pointLight flash)
    if (!isPaused && cookOffsRef.current.length > 0) {
      const queue = cookOffsRef.current;
      for (let i = queue.length - 1; i >= 0; i--) {
        const co = queue[i];
        co.timer -= dt;
        if (co.timer <= 0) {
          queue.splice(i, 1);
          triggerExplosionVfx(co.x, co.y, co.z, co.big);
          fpvAudio.playExplosion(co.big);
          if (flashLightRef.current) {
            flashLightRef.current.position.set(co.x, co.y + 4.0, co.z);
            flashLightRef.current.intensity = co.big ? 210 : 120;
          }
        }
      }
    }

    // Update falling fractured concrete/steel structural collapse slabs
    const slMesh = slabsMeshRef.current;
    if (slMesh && !isPaused) {
      const slabs = slabsRef.current;
      for (let i = 0; i < MAX_SLABS; i++) {
        const sl = slabs[i];
        if (!sl.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          slMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        sl.vy -= 9.8 * dt;
        sl.x += sl.vx * dt;
        sl.y += sl.vy * dt;
        sl.z += sl.vz * dt;
        sl.rx += sl.vrx * dt;
        sl.ry += sl.vry * dt;
        const gY = sampleTerrainHeight(sl.x, sl.z, sectorNum, activeMapId);
        const minY = gY + Math.min(sl.sx, sl.sy) * 0.45;
        if (sl.y <= minY) {
          sl.y = minY;
          if (Math.abs(sl.vy) > 3.2) {
            sl.vy = Math.abs(sl.vy) * 0.25;
            sl.vx *= 0.52;
            sl.vz *= 0.52;
            sl.vrx *= 0.4;
            sl.vry *= 0.4;
          } else {
            sl.vy = 0;
            sl.vx = 0;
            sl.vz = 0;
            sl.vrx = 0;
            sl.vry = 0;
          }
        }
        sl.smokeTimer -= dt;
        if (sl.smokeTimer <= 0 && Math.abs(sl.vy) > 1.0) {
          sl.smokeTimer = 0.14;
          spawnParticle(
            'smoke',
            sl.x,
            sl.y,
            sl.z,
            (Math.random() - 0.5) * 1.2,
            2.2,
            (Math.random() - 0.5) * 1.2,
            1.2,
            1.6,
          );
        }
        _dummy.position.set(sl.x, sl.y, sl.z);
        _dummy.rotation.set(sl.rx, sl.ry, sl.rz);
        _dummy.scale.set(sl.sx, sl.sy, sl.sz);
        _dummy.updateMatrix();
        slMesh.setMatrixAt(i, _dummy.matrix);
        if (sl.isSteel) _colorTmp.setRGB(0.35, 0.22, 0.18);
        else _colorTmp.setRGB(0.42, 0.44, 0.46);
        slMesh.setColorAt(i, _colorTmp);
      }
      slMesh.instanceMatrix.needsUpdate = true;
      if (slMesh.instanceColor) slMesh.instanceColor.needsUpdate = true;
    }

    // Update high-altitude hovering Relay UAV orbit (altitude = 220m)
    if (relayUavRef.current) {
      if (d.relayActive && loadout.linkMode === 'radio') {
        d.relayAngle += dt * 0.18;
        relayUavRef.current.visible = true;
        relayUavRef.current.position.set(
          d.relayX + Math.cos(d.relayAngle) * 14,
          RELAY_ALTITUDE + Math.sin(t * 0.8) * 1.4,
          d.relayZ + Math.sin(d.relayAngle) * 14,
        );
        relayUavRef.current.rotation.y = -d.relayAngle;
      } else {
        relayUavRef.current.visible = false;
      }
    }

    // Update spinning charred flying tank/IFV turrets launched on catastrophic explosions
    if (!isPaused) {
      const fts = flyingTurretsRef.current;
      for (let i = 0; i < MAX_TURRETS; i++) {
        const ft = fts[i];
        const grp = turretGroupRefs.current[i];
        if (!ft.active) {
          if (grp) grp.visible = false;
          continue;
        }
        ft.vy -= 26.0 * dt;
        ft.x += ft.vx * dt;
        ft.y += ft.vy * dt;
        ft.z += ft.vz * dt;
        ft.rx += ft.vrx * dt;
        ft.ry += ft.vry * dt;
        ft.rz += ft.vrz * dt;
        const gH = sampleTerrainHeight(ft.x, ft.z, sectorNum, activeMapId);
        if (ft.y <= gH + 0.65) {
          ft.y = gH + 0.65;
          if (Math.abs(ft.vy) > 4.5) {
            ft.vy = Math.abs(ft.vy) * 0.28;
            ft.vx *= 0.58;
            ft.vz *= 0.58;
            ft.vrx *= 0.5;
            ft.vry *= 0.5;
            ft.vrz *= 0.5;
          } else {
            ft.vy = 0;
            ft.vx = 0;
            ft.vz = 0;
            ft.vrx = 0;
            ft.vry = 0;
            ft.vrz = 0;
          }
        }
        ft.smokeTimer -= dt;
        if (ft.smokeTimer <= 0 && (Math.abs(ft.vy) > 1.2 || Math.random() < 0.25)) {
          ft.smokeTimer = 0.08 + Math.random() * 0.06;
          spawnParticle(
            'blacksmoke',
            ft.x,
            ft.y + 0.3,
            ft.z,
            (Math.random() - 0.5) * 1.4,
            3.5 + Math.random() * 2.5,
            (Math.random() - 0.5) * 1.4,
            1.45,
            2.1,
          );
        }
        if (grp) {
          grp.visible = true;
          grp.position.set(ft.x, ft.y, ft.z);
          grp.rotation.set(ft.rx, ft.ry, ft.rz);
        }
      }

      // --- Update Detached Tumbling Component Debris (UAV wings/tail, cope cages, wheels, hatches, tarps, sandbags) ---
      const parts = detachedPartsRef.current;
      for (let i = 0; i < parts.length; i++) {
        const pt = parts[i];
        if (!pt.settled) {
          pt.vy -= 9.8 * dt;
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.z += pt.vz * dt;
          pt.rx += pt.vrx * dt;
          pt.ry += pt.vry * dt;
          pt.rz += pt.vrz * dt;
          const gH = sampleTerrainHeight(pt.x, pt.z, sectorNum, activeMapId) + (activeMapId === 'city' ? 0.14 : 0);
          const minOff = pt.kind === 'wheel' ? 0.55 : pt.kind === 'uav_wing' ? 0.18 : 0.28;
          if (pt.y <= gH + minOff) {
            pt.y = gH + minOff;
            if (Math.abs(pt.vy) > 2.4) {
              pt.vy = Math.abs(pt.vy) * 0.34;
              pt.vx *= 0.62;
              pt.vz *= 0.62;
              pt.vrx *= 0.55;
              pt.vry *= 0.55;
              pt.vrz *= 0.55;
              spawnDustPuff(pt.x, gH + 0.3, pt.z, 0, 0.8, 0, 1.0, 2.8, 0.9);
              if (pt.burning && (pt.kind === 'uav_wing' || pt.kind === 'uav_tail')) {
                triggerExplosionVfx(pt.x, gH + 0.6, pt.z, false);
                fpvAudio.playExplosion(false);
              }
            } else {
              pt.vy = 0;
              pt.vx = 0;
              pt.vz = 0;
              pt.vrx = 0;
              pt.vry = 0;
              pt.vrz = 0;
              pt.settled = true;
            }
          }
        }
        if (pt.burning && (!pt.settled || Math.random() < 0.16)) {
          pt.smokeTimer -= dt;
          if (pt.smokeTimer <= 0) {
            pt.smokeTimer = pt.settled ? 0.26 : 0.075;
            spawnParticle(
              'blacksmoke',
              pt.x,
              pt.y + 0.2,
              pt.z,
              (Math.random() - 0.5) * 1.1,
              2.6 + Math.random() * 1.6,
              (Math.random() - 0.5) * 1.1,
              pt.settled ? 0.9 : 1.15,
              1.6,
            );
          }
        }
        const pGrp = detachedPartGroupRefs.current.get(pt.id);
        if (pGrp) {
          pGrp.position.set(pt.x, pt.y, pt.z);
          pGrp.rotation.set(pt.rx, pt.ry, pt.rz);
        }
      }

      // --- Update Snapped Toppling Roadside Trees accelerating under gravity! ---
      const trees = topplingTreesRef.current;
      for (let i = 0; i < trees.length; i++) {
        const tr = trees[i];
        if (!tr.settled) {
          // Torque from gravity: alpha ∝ sin(angle)
          tr.angVel += Math.sin(Math.max(0.1, tr.angle)) * 3.8 * dt;
          tr.angle += tr.angVel * dt;
          if (tr.angle >= Math.PI * 0.49) {
            tr.angle = Math.PI * 0.49;
            tr.angVel = 0;
            tr.settled = true;
            if (!tr.dustSpawned) {
              tr.dustSpawned = true;
              const tipX = tr.x + Math.cos(-tr.fallDirAngle) * (8 * tr.scale);
              const tipZ = tr.z + Math.sin(-tr.fallDirAngle) * (8 * tr.scale);
              spawnDustPuff(tipX, tr.y + 1.0, tipZ, 0, 1.8, 0, 2.5, 7.2, 1.2);
              gameAudio.playJumpLandingThud();
            }
          }
        }
        const tGrp = topplingTreeGroupRefs.current.get(tr.id);
        if (tGrp) {
          tGrp.rotation.set(0, tr.fallDirAngle, tr.angle);
        }
      }

      // --- Update Damaged Spiraling UAVs trailing thick black smoke ribbons until secondary ground crash! ---
      for (let i = 0; i < targetsRef.current.length; i++) {
        const uav = targetsRef.current[i];
        if (!uav.crashingSpiral || uav.crashed || uav.kind !== 'uav') continue;
        uav.spiralTimer = (uav.spiralTimer ?? 0) + dt;
        // Lose lift continuously under gravity + tumble into a tight spiral
        uav.spiralVelY = (uav.spiralVelY ?? -4) - 9.8 * dt;
        const spin = uav.spiralSpinRate ?? 2.8;
        uav.rotY += spin * 0.72 * dt;
        uav.spiralRoll = (uav.spiralRoll ?? 0.6) + spin * 1.45 * dt;
        uav.spiralPitch = Math.max(-1.25, (uav.spiralPitch ?? -0.3) - 0.35 * dt);

        // Gently curve velocity into spiral arc around broken wing
        const cosA = Math.cos(spin * 0.42 * dt);
        const sinA = Math.sin(spin * 0.42 * dt);
        const vx = uav.spiralVelX ?? 12;
        const vz = uav.spiralVelZ ?? 0;
        uav.spiralVelX = vx * cosA - vz * sinA;
        uav.spiralVelZ = vx * sinA + vz * cosA;

        uav.x += uav.spiralVelX * dt;
        uav.y += uav.spiralVelY * dt;
        uav.z += uav.spiralVelZ * dt;

        // Continuous thick black smoke ribbon + fire sparks streaming behind the damaged UAV!
        uav.spiralSmokeTimer = (uav.spiralSmokeTimer ?? 0) - dt;
        if (uav.spiralSmokeTimer <= 0) {
          uav.spiralSmokeTimer = 0.045;
          spawnParticle(
            'blacksmoke',
            uav.x + (Math.random() - 0.5) * 0.8,
            uav.y,
            uav.z + (Math.random() - 0.5) * 0.8,
            (Math.random() - 0.5) * 1.5,
            2.2 + Math.random() * 1.8,
            (Math.random() - 0.5) * 1.5,
            2.1 + Math.random() * 0.8,
            3.2,
          );
          if (Math.random() < 0.55) {
            spawnParticle(
              'fire',
              uav.x,
              uav.y,
              uav.z,
              (Math.random() - 0.5) * 4,
              1 + Math.random() * 3,
              (Math.random() - 0.5) * 4,
              0.9,
              0.42,
            );
          }
        }

        const gY = sampleTerrainHeight(uav.x, uav.z, sectorNum, activeMapId);
        const grp = targetGroupRefs.current.get(uav.id);
        if (grp) {
          grp.position.set(uav.x, uav.y, uav.z);
          grp.rotation.set(uav.spiralPitch ?? -0.4, uav.rotY, uav.spiralRoll ?? 0.8);
        }

        // Secondary ground / tree impact explosion!
        if (uav.y <= gY + 1.0) {
          uav.y = gY + 0.9;
          uav.crashed = true;
          uav.crashingSpiral = false;
          triggerExplosionVfx(uav.x, gY + 1.2, uav.z, true);
          fpvAudio.playExplosion(true);
          pushPooledCrater(uav.x, gY + 0.16, uav.z, 7.2);
          wrecksRef.current.push({x: uav.x, y: gY + 1.0, z: uav.z, timer: 0});
          if (wrecksRef.current.length > 18) wrecksRef.current.shift();
          if (activeMapId === 'forest') {
            snapNearbyTrees(uav.x, uav.z, 10);
          } else {
            spawnWallSlabsAndBreach(uav.x, gY + 2.0, uav.z, 10);
          }
        }
      }
    }

    // Update supersonic 5.56mm M4A1 player tracer bullets (hits infantry, drones, fuel drums, ammo crates, lights, vehicles & trees!)
    const blMesh = bulletsMeshRef.current;
    if (blMesh && !isPaused) {
      const bullets = bulletsRef.current;
      let propsDirty = false;
      for (let i = 0; i < MAX_BULLETS; i++) {
        const b = bullets[i];
        if (!b.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          blMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const prevX = b.x;
        const prevY = b.y;
        const prevZ = b.z;
        b.life += rawDt;
        b.vy -= 4.5 * rawDt; // subtle realistic ballistic drop
        b.x += b.vx * rawDt;
        b.y += b.vy * rawDt;
        b.z += b.vz * rawDt;

        let hit = b.life > 1.4 || b.y <= sampleTerrainHeight(b.x, b.z, sectorNum) + 0.05;

        // 1) Interactive Fuel Drums, Ammo Crates & Destructible Floodlights
        if (!hit) {
          const iProps = interactivePropsRef.current;
          for (let pi = 0; pi < iProps.length; pi++) {
            const pr = iProps[pi];
            if (pr.destroyed) continue;
            const hitY = pr.kind === 'floodlight' ? pr.y + 5.2 : pr.y + 0.9;
            const hitR = pr.kind === 'floodlight' ? 1.1 : 1.05;
            if (
              distPointToSegSq3D(
                pr.x,
                hitY,
                pr.z,
                prevX,
                prevY,
                prevZ,
                b.x,
                b.y,
                b.z,
              ) <= hitR * hitR
            ) {
              hit = true;
              pr.hp -= 1;
              propsDirty = true;
              for (let sp = 0; sp < 8; sp++) {
                spawnParticle(
                  'spark',
                  b.x,
                  hitY,
                  b.z,
                  (Math.random() - 0.5) * 12,
                  2 + Math.random() * 8,
                  (Math.random() - 0.5) * 12,
                  0.26,
                  0.32,
                );
              }
              if (pr.kind === 'floodlight') {
                pr.destroyed = true;
                fpvAudio.playGlassShatter();
                pushRadioChatter('Прожектор разбит — сектор затемнён.', 2.6);
              } else if (pr.kind === 'fuel_drum') {
                if (pr.hp > 0) {
                  pr.leaking = true;
                  fpvAudio.playBranchClip();
                } else {
                  pr.destroyed = true;
                  applyBlastAt(pr.x, pr.y + 1.0, pr.z, 12.5, true);
                }
              } else if (pr.kind === 'ammo_crate' && pr.hp <= 0) {
                pr.destroyed = true;
                applyBlastAt(pr.x, pr.y + 0.8, pr.z, 9.5, true);
              }
              break;
            }
          }
        }

        // 2) Enemy Infantry, Incoming FPV Drones, UAVs, Barrels & Vehicles
        if (!hit) {
          for (let ti = 0; ti < targetsRef.current.length; ti++) {
            const tg = targetsRef.current[ti];
            if (!tg.alive || tg.kind === 'netbarrier') continue;
            const ty =
              tg.kind === 'uav' || tg.kind === 'drone'
                ? tg.y
                : tg.kind === 'infantry'
                  ? tg.y + 1.0
                  : tg.y + 1.8;
            const hr =
              tg.kind === 'infantry'
                ? 0.85
                : tg.kind === 'drone'
                  ? 2.8
                  : tg.kind === 'uav'
                    ? 4.2
                    : tg.radius * 0.72;
            if (
              distPointToSegSq3D(
                tg.x,
                ty,
                tg.z,
                prevX,
                prevY,
                prevZ,
                b.x,
                b.y,
                b.z,
              ) <= hr * hr
            ) {
              hit = true;
              for (let sp = 0; sp < 7; sp++) {
                spawnParticle(
                  'spark',
                  b.x,
                  b.y,
                  b.z,
                  (Math.random() - 0.5) * 10,
                  2 + Math.random() * 6,
                  (Math.random() - 0.5) * 10,
                  0.24,
                  0.28,
                );
              }
              if (tg.kind === 'infantry') {
                tg.alive = false;
                tg.alerted = false;
                tg.muzzleFlash = 0;
                tg.lineSpeed = 0;
                markTargetWrecked(tg.id);
                d.kills++;
                setGameState((prev) => ({...prev, score: prev.score + 100}));
                fpvAudio.playBranchClip();
              } else if (tg.kind === 'barrel') {
                applyBlastAt(tg.x, tg.y + 1.2, tg.z, 13.5, true);
              } else if (tg.kind === 'uav') {
                tg.alive = false;
                triggerUavBreakup(tg, b.x, b.y, b.z);
                triggerExplosionVfx(b.x, b.y, b.z, false);
                fpvAudio.playExplosion(false);
                d.kills++;
                setGameState((prev) => ({...prev, score: prev.score + 500}));
              } else if (tg.kind === 'drone') {
                tg.alive = false;
                markTargetDead(tg.id);
                for (let di = 0; di < 3; di++) {
                  spawnDetachedPart(
                    'metal_plate',
                    tg.x,
                    tg.y,
                    tg.z,
                    (Math.random() - 0.5) * 14,
                    4 + Math.random() * 8,
                    (Math.random() - 0.5) * 14,
                    true,
                  );
                }
                triggerExplosionVfx(tg.x, tg.y, tg.z, true);
                fpvAudio.playExplosion(false);
                d.kills++;
                setGameState((prev) => ({...prev, score: prev.score + 500}));
              } else if (isArmoredVehicleKind(tg.kind)) {
                tg.smokeTimer = Math.max(tg.smokeTimer ?? 0, 5.0);
                if (!tg.immobilized && tg.kind === 'buggy') {
                  tg.immobilized = true;
                  tg.splineSpeed = 0;
                  dispatchEnemyArv(tg);
                }
              }
              break;
            }
          }
        }

        // 3) Solid City / Refinery Structures (exact Box3!)
        if (!hit && (activeMapId === 'city' || activeMapId === 'refinery')) {
          const blSolid = segmentHitsSolidColliders(prevX, prevY, prevZ, b.x, b.y, b.z);
          if (blSolid) {
            hit = true;
            spawnParticle('dust', blSolid.point.x, blSolid.point.y, blSolid.point.z, 0, 2.2, 0, 0.75, 0.6);
            spawnParticle('spark', blSolid.point.x, blSolid.point.y, blSolid.point.z, (Math.random() - 0.5) * 6, 3, (Math.random() - 0.5) * 6, 0.25, 0.3);
          }
        }

        // 4) Tree trunks & branches (sparks + wood chips!)
        if (!hit) {
          for (let tri = 0; tri < layout.treeTrunks.length; tri++) {
            const tr = layout.treeTrunks[tri];
            if (Math.abs(b.x - tr.x) > 4 || Math.abs(b.z - tr.z) > 4) continue;
            if (b.y > tr.y + tr.height || b.y < tr.y) continue;
            const dSq = (b.x - tr.x) * (b.x - tr.x) + (b.z - tr.z) * (b.z - tr.z);
            if (dSq <= (tr.radius * 1.15) * (tr.radius * 1.15)) {
              hit = true;
              spawnParticle('dust', b.x, b.y, b.z, 0, 2, 0, 0.55, 0.45);
              break;
            }
          }
        }

        if (hit) {
          b.active = false;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          blMesh.setMatrixAt(i, _dummy.matrix);
        } else {
          _dummy.position.set(b.x, b.y, b.z);
          _dummy.lookAt(b.x + b.vx, b.y + b.vy, b.z + b.vz);
          _dummy.scale.set(0.06, 0.06, 2.4);
          _dummy.updateMatrix();
          blMesh.setMatrixAt(i, _dummy.matrix);
        }
      }
      blMesh.instanceMatrix.needsUpdate = true;
      if (propsDirty) {
        setInteractivePropsState(interactivePropsRef.current.map((p) => ({...p})));
      }
    }

    // Update glowing yellow/red convoy escort tracer rounds
    const trMesh = tracersMeshRef.current;
    if (trMesh && !isPaused) {
      const tracers = tracersRef.current;
      for (let i = 0; i < MAX_TRACERS; i++) {
        const tr = tracers[i];
        if (!tr.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          trMesh.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        tr.life += dt;
        tr.x += tr.vx * dt;
        tr.y += tr.vy * dt;
        tr.z += tr.vz * dt;
        const gH = sampleTerrainHeight(tr.x, tr.z, sectorNum, activeMapId);
        let expired = tr.life >= tr.maxLife || tr.y <= gH + 0.1;

        if (!expired && status === 'PLAYING' && d.droneState === 'flying' && !d.landed) {
          const hitDist = Math.hypot(tr.x - d.x, tr.y - d.y, tr.z - d.z);
          if (hitDist < 2.2) {
            expired = true;
            d.hitFlash = Math.max(d.hitFlash, 0.45);
            d.shake = Math.min(1.0, d.shake + 0.32);
            d.underFireTimer = 1.25;
            d.hull = Math.max(0, d.hull - 16);
            fpvAudio.playTracerCrack();
            // Inflict damage to a random intact motor on tracer hit
            if (d.motorDamageCooldown <= 0) {
              const intactIdx = d.damagedMotors
                .map((dmg, idx) => (dmg ? -1 : idx))
                .filter((idx) => idx >= 0);
              if (intactIdx.length > 0) {
                const chosen = intactIdx[Math.floor(Math.random() * intactIdx.length)];
                d.damagedMotors[chosen] = true;
                d.motorDamageCooldown = 0.55;
                d.lastEvent = `МОТОР ${chosen + 1} ПОВР. (ТРАССЕР!)`;
                d.lastEventTimer = 1.8;
              }
            }
            if (d.hull <= 0) {
              detonate('СБИТ ОГНЁМ СОПРОВОЖДЕНИЯ');
            }
          }
        }

        if (expired) {
          tr.active = false;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          trMesh.setMatrixAt(i, _dummy.matrix);
        } else {
          _dummy.position.set(tr.x, tr.y, tr.z);
          _dummy.lookAt(tr.x + tr.vx, tr.y + tr.vy, tr.z + tr.vz);
          _dummy.scale.set(0.18, 0.18, 4.2);
          _dummy.updateMatrix();
          trMesh.setMatrixAt(i, _dummy.matrix);
          if (tr.isRed) _colorTmp.setRGB(1.0, 0.22, 0.12);
          else _colorTmp.setRGB(1.0, 0.88, 0.22);
          trMesh.setColorAt(i, _colorTmp);
        }
      }
      trMesh.instanceMatrix.needsUpdate = true;
      if (trMesh.instanceColor) trMesh.instanceColor.needsUpdate = true;
    }

    if (shockwaveRef.current && !isPaused) {
      const sw = shockwaveRefState.current;
      if (sw.active) {
        sw.age += dt;
        const k = sw.age / sw.duration;
        if (k >= 1) {
          sw.active = false;
          shockwaveRef.current.visible = false;
        } else {
          shockwaveRef.current.visible = true;
          shockwaveRef.current.position.set(sw.x, sw.y, sw.z);
          const r = 1 + k * sw.maxRadius;
          shockwaveRef.current.scale.set(r, r, 1);
          (shockwaveRef.current.material as THREE.MeshBasicMaterial).opacity =
            (1 - k) * 0.85;
        }
      } else {
        shockwaveRef.current.visible = false;
      }
    }

    if (
      flashLightRef.current &&
      flashLightRef.current.intensity > 0 &&
      !isPaused
    ) {
      flashLightRef.current.intensity = Math.max(
        0,
        flashLightRef.current.intensity - dt * 240,
      );
    }

    // Moving convoys, ARV towing logic, mud skid marks, AI reconnaissance UAVs, Interceptor Drone & Infantry AI
    let anyInfantryBlocking = false;
    let nearestInfantryDist = 999;
    const anyInterceptorLocked = false;
    const closestInterceptorDist = 999;
    let activeTowCableShown = false;
    let anyArvAlive = false;
    let arvStatusLabel = '';

    // Campaign Mission 4 escape countdown timer & live mission objective check
    if (isCampaign && !isPaused && status === 'PLAYING' && d.missionStatus === 'active') {
      if (activeMission.timeLimitSec > 0) {
        d.missionTimeLeft = Math.max(0, d.missionTimeLeft - dt);
        if (d.missionTimeLeft <= 0) {
          d.missionStatus = 'failed';
          d.lastEvent = 'ВРЕМЯ ВЫШЛО — ЦЕЛИ СКРЫЛИСЬ!';
          d.lastEventTimer = 3.0;
          gameAudio.playErrorBuzz();
        }
      }
      if (activeMission.id === 'm1') {
        const left = targetsRef.current.filter((t) => t.alive && t.missionTag === 'lead_fuel').length;
        d.missionProgress = left === 0 ? 'ВЫПОЛНЕНО' : '0/1';
        if (left === 0) d.missionStatus = 'completed';
      } else if (activeMission.id === 'm2') {
        const left = targetsRef.current.filter((t) => t.alive && t.missionTag === 'ew_truck').length;
        d.missionProgress = left === 0 ? 'ВЫПОЛНЕНО' : '0/1';
        if (left === 0) d.missionStatus = 'completed';
      } else if (activeMission.id === 'm3') {
        const totalT = targetsRef.current.filter((t) => t.missionTag === 'transformer').length;
        const leftT = targetsRef.current.filter((t) => t.alive && t.missionTag === 'transformer').length;
        d.missionProgress = `${totalT - leftT}/${totalT}`;
        if (totalT > 0 && leftT === 0) d.missionStatus = 'completed';
      } else if (activeMission.id === 'm4') {
        const totalA = targetsRef.current.filter(
          (t) => t.missionTag === 'sky_uav' || t.missionTag === 'patrol_drone',
        ).length;
        const leftA = targetsRef.current.filter(
          (t) =>
            t.alive &&
            (t.missionTag === 'sky_uav' || t.missionTag === 'patrol_drone'),
        ).length;
        d.missionProgress = `${totalA - leftA}/${totalA}`;
        if (totalA > 0 && leftA === 0) d.missionStatus = 'completed';
      } else if (activeMission.id === 'm5') {
        const totalC = targetsRef.current.filter((t) => t.missionTag === 'convoy_armor').length;
        const leftC = targetsRef.current.filter((t) => t.alive && t.missionTag === 'convoy_armor').length;
        d.missionProgress = `${totalC - leftC}/${totalC}`;
        if (totalC > 0 && leftC === 0) d.missionStatus = 'completed';
      }
    }

    // --- TIMED ROAD SPAWNER: Every 30s spawn 1 or 2 random vehicles from the 5-vehicle pool! ---
    if (!isPaused && status === 'PLAYING') {
      roadSpawnTimerRef.current -= rawDt;
      if (roadSpawnTimerRef.current <= 0) {
        roadSpawnTimerRef.current = 30.0;
        const spawnCount = Math.random() < 0.5 ? 1 : 2;
        const newUnits: TargetEntity[] = [];
        const addAlive: Record<number, boolean> = {};
        const addCage: Record<number, boolean> = {};
        const activeRoadCount = targetsRef.current.filter(
          (tg) => tg.alive && tg.splineT !== undefined && tg.despawnAtEnd,
        ).length;
        if (activeRoadCount < 12) {
          for (let si = 0; si < spawnCount; si++) {
            const newId = nextWaveIdRef.current++;
            const kind =
              ROAD_VEHICLE_KINDS[Math.floor(Math.random() * ROAD_VEHICLE_KINDS.length)];
            const unit = createRoadArmoredVehicle(
              newId,
              kind,
              sectorNum,
              0.005 + si * 0.022,
              mapSettings.copeCagesEnabled,
              false,
              activeMapId,
            );
            newUnits.push(unit);
            addAlive[unit.id] = true;
            if (unit.hasCopeCage) addCage[unit.id] = true;
          }
          targetsRef.current = [...targetsRef.current, ...newUnits];
          setRenderedTargets((prev) => [...prev, ...newUnits]);
          setAliveMask((prev) => ({...prev, ...addAlive}));
          if (Object.keys(addCage).length > 0) {
            setCageMask((prev) => ({...prev, ...addCage}));
          }
        }
      }

      // --- CONTINUOUS ARMY RESPAWN: When any 2-man infantry patrol is eliminated, spawn fresh pair from north after 25s! ---
      const timers = patrolRespawnTimersRef.current;
      const spawnedPairs: TargetEntity[] = [];
      const addPairAlive: Record<number, boolean> = {};
      for (let pi = 0; pi < PATROL_PAIR_ROAD_TS.length; pi++) {
        const pairId = pi + 1;
        const anyAlive = targetsRef.current.some(
          (tg) => tg.alive && tg.kind === 'infantry' && tg.pairId === pairId,
        );
        if (anyAlive) {
          delete timers[pairId];
          continue;
        }
        if (timers[pairId] === undefined) {
          timers[pairId] = 25.0;
        } else {
          timers[pairId] -= rawDt;
          if (timers[pairId] <= 0) {
            delete timers[pairId];
            const pairMembers = createInfantryPatrolPair(
              pairId,
              nextWaveIdRef.current,
              sectorNum,
              true,
              activeMapId,
            );
            nextWaveIdRef.current += pairMembers.length;
            spawnedPairs.push(...pairMembers);
            for (const m of pairMembers) addPairAlive[m.id] = true;
          }
        }
      }
      if (spawnedPairs.length > 0) {
        targetsRef.current = [...targetsRef.current, ...spawnedPairs];
        setRenderedTargets((prev) => [...prev, ...spawnedPairs]);
        setAliveMask((prev) => ({...prev, ...addPairAlive}));
        pushRadioChatter('Разведка: Новая пара пехоты вышла с северного рубежа!', 4.2);
      }
    }

    if (!isPaused) {
      for (const target of targetsRef.current) {
        if (!target.alive) continue;

        // --- ENEMY ARMORED RECOVERY VEHICLE (ARV) DYNAMIC TOW LOGIC ---
        if (target.kind === 'arv') {
          anyArvAlive = true;
          const towTgt = targetsRef.current.find(
            (t) => t.id === target.towTargetId && t.alive,
          );
          if (!towTgt) {
            target.arvState = 'escaped';
            arvStatusLabel = 'БРЭМ: ОТХОД';
          }
          if (target.arvState === 'approach' && towTgt && target.splineT !== undefined) {
            arvStatusLabel = 'БРЭМ: ПОДХОД К ЦЕЛИ';
            const tgtT = towTgt.splineT ?? 0.5;
            const diffT = tgtT - target.splineT;
            const stepDir = diffT >= 0 ? 1 : -1;
            const dtT = (17.5 / Math.max(1, totalRoadLen)) * dt * stepDir;
            target.splineT = Math.max(0.02, Math.min(0.98, target.splineT + dtT));
            const sp = sampleRoadSpline(target.splineT, sectorNum, activeMapId);
            target.x = sp.x;
            target.z = sp.z;
            target.y = sampleTerrainHeight(sp.x, sp.z, sectorNum, activeMapId) + 0.09;
            target.rotY = stepDir > 0 ? sp.rotY : sp.rotY + Math.PI;
            const grp = targetGroupRefs.current.get(target.id);
            if (grp) {
              grp.position.set(target.x, target.y, target.z);
              grp.rotation.y = target.rotY;
            }
            if (Math.hypot(target.x - towTgt.x, target.z - towTgt.z) < 11.5) {
              target.arvState = 'attaching';
              target.arvAttachTimer = 2.5;
              pushRadioChatter(
                'Командование: Вражеская БРЭМ подошла к подбитой машине — крепит буксировочный трос!',
                5.0,
              );
            }
          } else if (target.arvState === 'attaching' && towTgt) {
            arvStatusLabel = 'БРЭМ: КРЕПИТ ТРОС';
            target.arvAttachTimer = (target.arvAttachTimer ?? 2.5) - dt;
            if ((target.arvAttachTimer ?? 0) <= 0) {
              target.arvState = 'towing';
              towTgt.beingTowedBy = target.id;
            }
          } else if (target.arvState === 'towing' && towTgt && target.splineT !== undefined) {
            arvStatusLabel = 'БРЭМ: БУКСИРОВКА!';
            // Pull immobilized vehicle slowly northward toward safety (t = 0.96)
            const dtT = (10.5 / Math.max(1, totalRoadLen)) * dt;
            target.splineT = Math.min(0.97, target.splineT + dtT);
            const sp = sampleRoadSpline(target.splineT, sectorNum, activeMapId);
            target.x = sp.x;
            target.z = sp.z;
            target.y = sampleTerrainHeight(sp.x, sp.z, sectorNum, activeMapId) + 0.09;
            target.rotY = sp.rotY;
            const grp = targetGroupRefs.current.get(target.id);
            if (grp) {
              grp.position.set(target.x, target.y, target.z);
              grp.rotation.y = target.rotY;
            }
            // Drag damaged vehicle behind the ARV along the spline
            const towedT = Math.max(0.02, target.splineT - 0.006);
            const tsp = sampleRoadSpline(towedT, sectorNum, activeMapId);
            towTgt.splineT = towedT;
            towTgt.x = tsp.x;
            towTgt.z = tsp.z;
            towTgt.y = sampleTerrainHeight(tsp.x, tsp.z, sectorNum) + 0.09;
            towTgt.rotY = tsp.rotY;
            const tGrp = targetGroupRefs.current.get(towTgt.id);
            if (tGrp) {
              tGrp.position.set(towTgt.x, towTgt.y, towTgt.z);
              tGrp.rotation.y = towTgt.rotY;
            }
            // Render visible steel tow cable connecting ARV winch to towed vehicle!
            const attr = towCableGeo.attributes.position as THREE.BufferAttribute;
            const arr = attr.array as Float32Array;
            arr[0] = target.x;
            arr[1] = target.y + 1.9;
            arr[2] = target.z;
            arr[3] = towTgt.x;
            arr[4] = towTgt.y + 1.6;
            arr[5] = towTgt.z;
            attr.needsUpdate = true;
            activeTowCableShown = true;

            if (target.splineT >= 0.96) {
              target.alive = false;
              towTgt.alive = false;
              markTargetDead(target.id);
              markTargetDead(towTgt.id);
              pushRadioChatter('Командование: Противник эвакуировал подбитую технику.', 5.0);
            }
          }
          // Persistent mud skid marks behind ARV
          if (activeBiome !== 'winter') {
            target.mudTrackTimer = (target.mudTrackTimer ?? 0) - dt;
            if (target.mudTrackTimer <= 0) {
              target.mudTrackTimer = 0.24;
              pushMudSkid(target.x, target.y, target.z, target.rotY);
            }
          }
          continue;
        }

        // Tactical Convoy AI: safe spacing along spline + evade acceleration + off-center forest edge maneuver + thermosmoke!
        if (target.splineT !== undefined && target.splineSpeed && !target.immobilized) {
          if ((target.muzzleFlash ?? 0) > 0) {
            target.muzzleFlash = Math.max(0, (target.muzzleFlash ?? 0) - dt);
          }

          const dir = target.splineDir ?? 1;
          // Maintain safe arc-length spacing behind convoy vehicles moving in the same direction
          let paceMult = 1.0;
          for (let oi = 0; oi < targetsRef.current.length; oi++) {
            const other = targetsRef.current[oi];
            if (
              other.id === target.id ||
              !other.alive ||
              other.splineT === undefined ||
              (other.splineDir ?? 1) !== dir
            ) {
              continue;
            }
            const tGap = (other.splineT - target.splineT) * dir;
            if (tGap > 0 && tGap < 0.016) {
              paceMult = 0.25; // yield smoothly to keep safe spacing
              break;
            } else if (tGap > 0 && tGap < 0.026) {
              paceMult = 0.72;
            }
          }

          // When alerted by an explosion or hit nearby, surviving convoy ACCELERATES & steers off-center toward forest edge!
          const isEvading = (target.evadeTimer ?? 0) > 0;
          if (isEvading) {
            target.evadeTimer = Math.max(0, (target.evadeTimer ?? 0) - dt);
            paceMult *= 1.48;
          }
          const targetOffset = isEvading ? (target.evadeSide ?? 1) * 5.0 : 0;
          target.evadeOffset = approach(target.evadeOffset ?? 0, targetOffset, 2.2, dt);

          const isHalted = (target.pausedTimer ?? 0) > 0;
          if (isHalted) {
            target.pausedTimer = Math.max(0, (target.pausedTimer ?? 0) - dt);
          } else {
            const dtT =
              ((target.splineSpeed * paceMult) / Math.max(1, totalRoadLen)) *
              dt *
              dir;
            let nextT = target.splineT + dtT;
            // Despawn cleanly when reaching the end of the winding muddy road curve!
            if (target.despawnAtEnd && (nextT >= 0.99 || nextT <= 0.001)) {
              target.alive = false;
              markTargetDead(target.id);
              continue;
            }
            if (nextT > 0.99) nextT = 0.01;
            else if (nextT < 0.01) nextT = 0.99;
            target.splineT = nextT;
            const sp = sampleRoadSpline(nextT, sectorNum, activeMapId);
            const off = activeMapId === 'city' ? Math.max(-3.8, Math.min(3.8, target.evadeOffset ?? 0)) : (target.evadeOffset ?? 0);
            target.x = sp.x + sp.nx * off;
            target.z = sp.z + sp.nz * off;
            target.y = sampleTerrainHeight(target.x, target.z, sectorNum, activeMapId) + 0.09;
            target.rotY = dir > 0 ? sp.rotY : sp.rotY + Math.PI;
            const grp = targetGroupRefs.current.get(target.id);
            if (grp) {
              grp.position.set(target.x, target.y, target.z);
              grp.rotation.y = target.rotY;
            }
            // Soft transparent radial dust trail kicked up behind both rear wheels (1.2s expand & fade)!
            if (isArmoredVehicleKind(target.kind)) {
              target.contrailTimer = (target.contrailTimer ?? 0) - dt;
              if (target.contrailTimer <= 0) {
                target.contrailTimer = isEvading
                  ? 0.08 + Math.random() * 0.04
                  : target.kind === 'buggy'
                    ? 0.11 + Math.random() * 0.06
                    : 0.15 + Math.random() * 0.09;
                const backX = Math.sin(target.rotY) * (target.kind === 'buggy' ? 2.5 : 3.7);
                const backZ = Math.cos(target.rotY) * (target.kind === 'buggy' ? 2.5 : 3.7);
                const rightX = Math.cos(target.rotY);
                const rightZ = -Math.sin(target.rotY);
                const wheelTrack = target.kind === 'buggy' ? 1.15 : 1.45;
                const side = Math.random() < 0.5 ? -1 : 1;
                const baseSize = target.kind === 'buggy' ? 1.35 : 1.85;
                spawnDustPuff(
                  target.x + backX + rightX * wheelTrack * side + (Math.random() - 0.5) * 0.6,
                  target.y + 0.55 + Math.random() * 0.35,
                  target.z + backZ + rightZ * wheelTrack * side + (Math.random() - 0.5) * 0.6,
                  rightX * side * (0.45 + Math.random() * 0.55) + (Math.random() - 0.5) * 0.7,
                  0.75 + Math.random() * 0.55,
                  rightZ * side * (0.45 + Math.random() * 0.55) + (Math.random() - 0.5) * 0.7,
                  baseSize * (0.85 + Math.random() * 0.25),
                  baseSize * (2.35 + Math.random() * 0.55),
                  SMOKE_MAX_LIFE_SEC,
                  ROAD_DUST_COLOR,
                );
                // Kick up dark flying mud clumps in summer/industrial muddy road ruts!
                if (activeBiome !== 'winter') {
                  spawnParticle(
                    'mud',
                    target.x + Math.sin(target.rotY) * 3.2 + (Math.random() - 0.5) * 2.4,
                    target.y + 0.35,
                    target.z + Math.cos(target.rotY) * 3.2 + (Math.random() - 0.5) * 2.4,
                    (Math.random() - 0.5) * 4.5,
                    4.2 + Math.random() * 3.8,
                    (Math.random() - 0.5) * 4.5,
                    0.42 + Math.random() * 0.25,
                    0.85,
                  );
                }
              }
              // Persistent dark dual mud tire tracks / skid marks stamped behind moving convoy vehicles
              if (activeBiome !== 'winter') {
                target.mudTrackTimer = (target.mudTrackTimer ?? 0) - dt;
                if (target.mudTrackTimer <= 0) {
                  target.mudTrackTimer = target.kind === 'buggy' ? 0.2 : 0.26;
                  pushMudSkid(target.x, target.y, target.z, target.rotY);
                }
              }
            }
          }

          // Deploy soft semi-transparent dark-grey tactical smoke screen (#3a3a3a, opacity 0.22, 2.0s fade) when alerted/hit!
          if ((target.smokeTimer ?? 0) > 0) {
            target.smokeTimer = Math.max(0, (target.smokeTimer ?? 0) - dt);
            target.contrailTimer = (target.contrailTimer ?? 0) - dt;
            if (target.contrailTimer <= 0) {
              target.contrailTimer = 0.11 + Math.random() * 0.06;
              const sideAngle = target.rotY + (Math.random() - 0.5) * 2.4;
              smokeSprites.spawn({
                x: target.x + Math.sin(sideAngle) * (2.2 + Math.random() * 3.2),
                y: target.y + 1.25,
                z: target.z + Math.cos(sideAngle) * (2.2 + Math.random() * 3.2),
                vx: Math.sin(sideAngle) * (1.2 + Math.random() * 1.4),
                vy: 1.15 + Math.random() * 0.9,
                vz: Math.cos(sideAngle) * (1.2 + Math.random() * 1.4),
                startScale: 2.2 + Math.random() * 0.9,
                endScale: 5.8 + Math.random() * 1.6,
                color: TACTICAL_SMOKE_COLOR,
                opacity: SMOKE_MAX_OPACITY,
                maxLife: SMOKE_MAX_LIFE_SEC,
              });
            }
          }

          // Active Vehicle Defense: MBT, BTR, IFV & Recon MRAP detect low-stealth drones
          // flying above tree height (altitude > 18) within 250 units, rotate turret & fire tracer bursts!
          if (
            (target.kind === 'buggy' ||
              target.kind === 'apc' ||
              target.kind === 'btr' ||
              target.kind === 'ifv') &&
            status === 'PLAYING' &&
            d.droneState === 'flying' &&
            !d.landed
          ) {
          const droneGroundY = sampleTerrainHeight(d.x, d.z, sectorNum, activeMapId);
            const droneAlt = d.y - droneGroundY;
            const vehDist = Math.hypot(d.x - target.x, d.y - target.y, d.z - target.z);
            const shouldFire = droneAlt > 18 && vehDist < 250;
            target.alerted = shouldFire;
            if (shouldFire) {
              // Smoothly rotate turret toward target drone (-Z forward convention)
              const desiredYaw = Math.atan2(-(d.x - target.x), -(d.z - target.z));
              const curYaw = target.turretYaw ?? target.rotY;
              const diff =
                THREE.MathUtils.euclideanModulo(
                  desiredYaw - curYaw + Math.PI,
                  Math.PI * 2,
                ) - Math.PI;
              target.turretYaw =
                curYaw + THREE.MathUtils.clamp(diff, -2.8 * dt, 2.8 * dt);

              d.underFireTimer = Math.max(d.underFireTimer, 0.8);
              target.fireCooldown = (target.fireCooldown ?? 0.35) - dt;
              if ((target.fireCooldown ?? 0) <= 0) {
                const gunY =
                  target.kind === 'apc'
                    ? target.y + 3.05
                    : target.kind === 'btr'
                      ? target.y + 2.75
                      : target.kind === 'ifv'
                        ? target.y + 2.25
                        : target.y + 2.85;
                target.muzzleFlash = 0.085;
                const tracers = tracersRef.current;
                for (let li = 0; li < MAX_TRACERS; li++) {
                  const tr = tracers[li];
                  if (tr.active) continue;
                  const spread = target.kind === 'buggy' ? 4.2 : 5.0;
                  const dx = d.x - target.x + (Math.random() - 0.5) * spread;
                  const dy = d.y - gunY + (Math.random() - 0.5) * spread * 0.55;
                  const dz = d.z - target.z + (Math.random() - 0.5) * spread;
                  const len = Math.max(0.1, Math.hypot(dx, dy, dz));
                  const tSpd = 175;
                  tr.active = true;
                  tr.x = target.x;
                  tr.y = gunY;
                  tr.z = target.z;
                  tr.vx = (dx / len) * tSpd;
                  tr.vy = (dy / len) * tSpd;
                  tr.vz = (dz / len) * tSpd;
                  tr.life = 0;
                  tr.maxLife = 1.9;
                  tr.isRed = Math.random() > 0.45;
                  break;
                }
                if (vehDist < 230) fpvAudio.playTracerCrack();
                const bLeft =
                  (target.burstLeft ?? 0) > 0 ? (target.burstLeft ?? 0) - 1 : 3;
                target.burstLeft = bLeft;
                target.fireCooldown = bLeft > 0 ? 0.13 : 0.78;
              }
            } else {
              // Return turret gradually to forward heading when idle
              const curYaw = target.turretYaw ?? target.rotY;
              const diff =
                THREE.MathUtils.euclideanModulo(
                  target.rotY - curYaw + Math.PI,
                  Math.PI * 2,
                ) - Math.PI;
              target.turretYaw =
                curYaw + THREE.MathUtils.clamp(diff, -0.9 * dt, 0.9 * dt);
            }
          }
          continue;
        }

        if (target.patrolRadius && target.patrolSpeed) {
          target.patrolAngle = (target.patrolAngle ?? 0) + target.patrolSpeed * dt;
          const cx = target.patrolCenterX ?? 0;
          const cz = target.patrolCenterZ ?? 0;
          const er = target.ellipseRatio ?? 1.0;
          target.x = cx + Math.cos(target.patrolAngle) * target.patrolRadius;
          target.z =
            cz + Math.sin(target.patrolAngle) * target.patrolRadius * er;
          const dir = target.patrolSpeed >= 0 ? 1 : -1;
          const tx = -Math.sin(target.patrolAngle) * dir;
          const tz = Math.cos(target.patrolAngle) * er * dir;
          target.rotY = Math.atan2(-tx, -tz);
          if (target.kind === 'drone') {
            target.y = 28 + Math.sin(t * 2.1 + (target.bobPhase ?? 0)) * 2.4;
          } else if (target.kind === 'uav') {
            target.y =
              (target.baseAltitude ?? 120) +
              Math.sin(t * 0.55 + (target.bobPhase ?? 0)) * 2.5;
            // Subtle contrail puff behind high-altitude fixed-wing UAV
            target.contrailTimer = (target.contrailTimer ?? 0) - dt;
            if (target.contrailTimer <= 0) {
              target.contrailTimer = 0.22;
              spawnParticle(
                'contrail',
                target.x + Math.sin(target.rotY) * 3.6,
                target.y,
                target.z + Math.cos(target.rotY) * 3.6,
                0,
                0,
                0,
                0.75,
                1.8,
              );
            }
          } else {
            target.y = sampleTerrainHeight(target.x, target.z, sectorNum);
          }
          const grp = targetGroupRefs.current.get(target.id);
          if (grp) {
            grp.position.set(target.x, target.y, target.z);
            grp.rotation.y = target.rotY;
            if (target.kind === 'uav') {
              grp.rotation.z = target.patrolSpeed >= 0 ? 0.26 : -0.26;
            }
          }
        }

        if (
          target.lineAxis &&
          target.lineStart !== undefined &&
          target.lineEnd !== undefined &&
          target.lineSpeed
        ) {
          if (target.kind !== 'infantry' || !target.alerted) {
            const dir = target.lineDir ?? 1;
            const posVal =
              (target.lineAxis === 'x' ? target.x : target.z) +
              dir * target.lineSpeed * dt;
            if (posVal >= target.lineEnd) target.lineDir = -1;
            else if (posVal <= target.lineStart) target.lineDir = 1;
            if (target.lineAxis === 'x') {
              target.x = Math.max(
                target.lineStart,
                Math.min(target.lineEnd, posVal),
              );
              target.z = target.lineFixed ?? target.z;
              target.rotY = (target.lineDir ?? 1) > 0 ? -Math.PI / 2 : Math.PI / 2;
            } else {
              target.z = Math.max(
                target.lineStart,
                Math.min(target.lineEnd, posVal),
              );
              target.x = target.lineFixed ?? target.x;
              target.rotY = (target.lineDir ?? 1) > 0 ? Math.PI : 0;
            }
            target.y =
              activeMapId === 'city'
                ? 0.14
                : sampleTerrainHeight(target.x, target.z, sectorNum, activeMapId);
          }
          const grp = targetGroupRefs.current.get(target.id);
          if (grp) {
            grp.position.set(target.x, target.y, target.z);
            grp.rotation.y = target.rotY;
          }
          // Soft transparent road dust trail behind moving highway trucks & APCs
          if (target.kind === 'truck' || target.kind === 'apc') {
            target.contrailTimer = (target.contrailTimer ?? 0) - dt;
            if (target.contrailTimer <= 0) {
              target.contrailTimer = 0.24 + Math.random() * 0.14;
              spawnDustPuff(
                target.x + Math.sin(target.rotY) * 3.8 + (Math.random() - 0.5) * 1.6,
                target.y + 0.55,
                target.z + Math.cos(target.rotY) * 3.8 + (Math.random() - 0.5) * 1.6,
                (Math.random() - 0.5) * 0.8,
                0.75 + Math.random() * 0.55,
                (Math.random() - 0.5) * 0.8,
                1.65,
                4.2,
                SMOKE_MAX_LIFE_SEC,
                ROAD_DUST_COLOR,
              );
            }
          }
        }

        // Enemy Line Infantry & Scoped Marksman / Thermal Spotter AI:
        // - Vision strictly blocked by terrain hills, trees, bushes, solid obstacles & trench walls
        // - 450m daytime sniper optics & 400m Night/Sunset/Fog thermal scopes ONLY target the on-foot player soldier!
        // - Crouching (C) in forest foliage or trenches cuts detection range by 70%
        // - Scope glint warning flash at > 180 units + 2.0-second human reaction delay before firing
        // - Heavy bullet spread (±22% vs foot player, ±15% vs slow close drones) & burst cooldowns
        // - Landed Ambush Mode (A/L) cools motors -> invisible to optics & thermal; fast dive (>= 35) ignored!
        // - PANIC & COVER when active FPV drone dives within 90 units: stops ALL fire, ducks into trench or scatters!
        if (target.kind === 'infantry') {
          if ((target.muzzleFlash ?? 0) > 0) {
            target.muzzleFlash = Math.max(0, (target.muzzleFlash ?? 0) - dt);
          }
          if ((target.scopeGlintTimer ?? 0) > 0) {
            target.scopeGlintTimer = Math.max(0, (target.scopeGlintTimer ?? 0) - dt);
          }

          const infNow = infantryRef.current;
          const isLowLight =
            mapSettings.timeOfDay === 'night' ||
            mapSettings.timeOfDay === 'sunset' ||
            mapSettings.weather === 'fog';
          const eyeY = target.y + 1.62; // Realistic human eye height (1.80m soldier!)
          const distToDrone = Math.hypot(target.x - d.x, eyeY - d.y, target.z - d.z);
          const distToFoot = Math.hypot(target.x - infNow.x, eyeY - infNow.y, target.z - infNow.z);
          if (distToDrone < nearestInfantryDist) {
            nearestInfantryDist = distToDrone;
          }
          if (distToDrone < 35) {
            const blocked = isInfantryLosBlocked(
              target.x,
              eyeY,
              target.z,
              d.x,
              d.y,
              d.z,
              sectorNum,
              layout.obstacles,
              layout.treeTrunks,
              layout.shrubs,
              layout.trenches,
              layout.town?.buildings ?? [],
              activeMapId,
            );
            if (blocked) anyInfantryBlocking = true;
          }

          // --- 1) PANIC & COVER BEHAVIOR when an active FPV drone dives within 90 units! ---
          const activeDroneDivingClose =
            status === 'PLAYING' &&
            infNow.mode === 'fpv' &&
            !d.landed &&
            !d.motorCut &&
            distToDrone < 90;

          if (activeDroneDivingClose) {
            target.panicDuck = true;
            target.alerted = false;
            target.spotReactionTimer = 0; // reset reaction so soldier stops firing immediately
            target.scopeGlintTimer = 0;
            target.muzzleFlash = 0;

            // Trench soldiers crouch/duck deep inside their trench; field soldiers scatter away!
            if (!target.inTrench) {
              const awayX = target.x - d.x;
              const awayZ = target.z - d.z;
              const len = Math.max(0.1, Math.hypot(awayX, awayZ));
              target.x += (awayX / len) * 5.8 * dt;
              target.z += (awayZ / len) * 5.8 * dt;
              target.y =
                activeMapId === 'city'
                  ? 0.14
                  : sampleTerrainHeight(target.x, target.z, sectorNum, activeMapId);
              target.rotY = Math.atan2(-(awayX / len), -(awayZ / len));
            }
            const grp = targetGroupRefs.current.get(target.id);
            if (grp) {
              grp.position.set(target.x, target.y, target.z);
              grp.rotation.y = target.rotY;
            }
            continue;
          } else {
            target.panicDuck = false;
          }

          // --- 2) ON-FOOT PLAYER DETECTION (ONLY target of 450m sniper optics & 400m thermal scopes!) ---
          const inConcealment =
            infNow.mode === 'infantry' &&
            isPointInFoliageOrTrench(
              infNow.x,
              infNow.z,
              layout.shrubs,
              layout.treeTrunks,
              layout.trenches,
            );
          let footDetectRange = isLowLight ? 70 : 105;
          if (!isLowLight && target.hasOptic) {
            footDetectRange = 450;
          } else if (isLowLight && target.hasThermalScope) {
            footDetectRange = 400;
          }
          // Crouching (C) / Prone inside forest foliage or trenches cuts detection range by 70%!
          if (infNow.stance === 'prone') {
            footDetectRange *= inConcealment ? 0.22 : 0.3;
          } else if (infNow.stance === 'crouch') {
            footDetectRange *= inConcealment ? 0.3 : 0.65;
          }

          const footLosBlocked =
            infNow.mode === 'infantry' &&
            distToFoot <= footDetectRange &&
            isInfantryLosBlocked(
              target.x,
              eyeY,
              target.z,
              infNow.x,
              infNow.y - 0.12,
              infNow.z,
              sectorNum,
              layout.obstacles,
              layout.treeTrunks,
              layout.shrubs,
              layout.trenches,
              layout.town?.buildings ?? [],
              activeMapId,
            );
          const spottedFoot =
            status === 'PLAYING' &&
            infNow.mode === 'infantry' &&
            distToFoot <= footDetectRange &&
            !footLosBlocked;

          // --- 3) SHORT-RANGE, SLOW-DRONE ONLY ANTI-DRONE FIRE (NO sniping, IGNORE landed ambush & fast dives!) ---
          const droneSlowClose =
            status === 'PLAYING' &&
            infNow.mode === 'fpv' &&
            !d.landed &&
            !d.motorCut &&
            d.speed < 35 &&
            distToDrone >= 90 &&
            distToDrone < 110;
          const droneLosBlocked =
            droneSlowClose &&
            isInfantryLosBlocked(
              target.x,
              eyeY,
              target.z,
              d.x,
              d.y,
              d.z,
              sectorNum,
              layout.obstacles,
              layout.treeTrunks,
              layout.shrubs,
              layout.trenches,
              layout.town?.buildings ?? [],
              activeMapId,
            );
          const spottedSlowDrone = droneSlowClose && !droneLosBlocked;

          if (spottedFoot || spottedSlowDrone) {
            const tx = spottedFoot ? infNow.x : d.x;
            const ty = spottedFoot ? infNow.y - 0.2 : d.y;
            const tz = spottedFoot ? infNow.z : d.z;
            const aimDist = spottedFoot ? distToFoot : distToDrone;

            target.alerted = true;
            target.rotY = Math.atan2(-(tx - target.x), -(tz - target.z));
            const grp = targetGroupRefs.current.get(target.id);
            if (grp) grp.rotation.y = target.rotY;

            // Advance 2.0-second human reaction delay before opening fire!
            const prevReact = target.spotReactionTimer ?? 0;
            target.spotReactionTimer = Math.min(3.0, prevReact + dt);

            // Scope glint warning flash when a long-range scoped enemy spots the on-foot player (> 180 units)
            if (
              spottedFoot &&
              target.hasOptic &&
              aimDist > 180 &&
              prevReact < 2.0
            ) {
              target.scopeGlintTimer = 0.22;
            }

            if ((target.spotReactionTimer ?? 0) >= 2.0) {
              target.fireCooldown = (target.fireCooldown ?? 1.2) - dt;
              if ((target.fireCooldown ?? 0) <= 0) {
                target.muzzleFlash = 0.09;
                const tracers = tracersRef.current;
                for (let li = 0; li < MAX_TRACERS; li++) {
                  const tr = tracers[li];
                  if (tr.active) continue;
                  // Heavy realistic bullet spread: ±22% vs on-foot player, ±15% vs small aerial drones!
                  const spreadPct = spottedFoot ? 0.22 : 0.15;
                  const spreadWorld = Math.max(2.6, aimDist * spreadPct * 2.0);
                  const dx = tx - target.x + (Math.random() - 0.5) * spreadWorld;
                  const dy = ty - eyeY + (Math.random() - 0.5) * spreadWorld * 0.55;
                  const dz = tz - target.z + (Math.random() - 0.5) * spreadWorld;
                  const len = Math.max(0.1, Math.hypot(dx, dy, dz));
                  tr.active = true;
                  tr.x = target.x;
                  tr.y = eyeY - 0.08;
                  tr.z = target.z;
                  tr.vx = (dx / len) * 140;
                  tr.vy = (dy / len) * 140;
                  tr.vz = (dz / len) * 140;
                  tr.life = 0;
                  tr.maxLife = 2.6;
                  tr.isRed = true;
                  break;
                }
                if (spottedFoot) {
                  infNow.operatorUnderFireTimer = 1.1;
                  // Fair ground combat: crouching/cover significantly cuts glancing hit probability!
                  const baseHitChance =
                    infNow.stance === 'prone'
                      ? 0.04
                      : infNow.stance === 'crouch'
                        ? 0.08
                        : 0.14;
                  const distFactor = Math.max(0.35, 1.0 - distToFoot / 380);
                  if (Math.random() < baseHitChance * distFactor) {
                    // Glancing hits (3–4 HP) so player takes multiple hits before retreating
                    const dmg = infNow.stance === 'stand' ? 4 : 3;
                    infNow.hp = Math.max(5, infNow.hp - dmg);
                    d.hitFlash = Math.max(d.hitFlash, 0.28);
                  }
                }
                fpvAudio.playTracerCrack();
                // Slower burst cadence & longer cooldowns so line infantry suppress rather than laser-beam
                const bLeft =
                  (target.burstLeft ?? 0) > 0 ? (target.burstLeft ?? 0) - 1 : 2;
                target.burstLeft = bLeft;
                target.fireCooldown =
                  bLeft > 0
                    ? 0.34 + Math.random() * 0.22
                    : 1.45 + Math.random() * 0.85;
              }
            }
          } else {
            target.alerted = false;
            target.spotReactionTimer = Math.max(0, (target.spotReactionTimer ?? 0) - dt * 1.6);
          }
        }
      }
    }

    towCableObj.visible = activeTowCableShown;
    d.enemyDroneLock = anyInterceptorLocked;
    d.enemyDroneDist = closestInterceptorDist < 900 ? Math.round(closestInterceptorDist) : 0;
    if (d.enemyDroneLock && status === 'PLAYING' && !isPaused) {
      d.enemyLockWarnTimer = (d.enemyLockWarnTimer ?? 0) - rawDt;
      if ((d.enemyLockWarnTimer ?? 0) <= 0) {
        d.enemyLockWarnTimer = 1.1;
        gameAudio.playErrorBuzz();
      }
    }

    // Check if landed inside concealment shrubs or on rooftop
    let nearBush = false;
    if (d.landed) {
      for (let i = 0; i < layout.shrubs.length; i++) {
        const sh = layout.shrubs[i];
        if ((sh.x - d.x) * (sh.x - d.x) + (sh.z - d.z) * (sh.z - d.z) < 24) {
          nearBush = true;
          break;
        }
      }
    }
    d.hiddenInCover =
      d.landed &&
      (d.onRooftop || anyInfantryBlocking || nearBush || nearestInfantryDist > 26);

    const baseFovCfg = Math.max(90, Math.min(130, tuning.cameraFov));
    const aspect = size.width / Math.max(1, size.height);
    const portraitBaseFov =
      aspect < 1
        ? Math.min(128, baseFovCfg / Math.pow(Math.max(aspect, 0.55), 0.14))
        : baseFovCfg;

    if (status !== 'PLAYING') {
      if (frameGroupRef.current) frameGroupRef.current.visible = false;
      if (thirdPersonDroneRef.current) thirdPersonDroneRef.current.visible = false;
      if (operatorGcsRef.current) operatorGcsRef.current.visible = false;
      // Live moody dusk MenuHeroScene owns the breathing camera on START screen!
      if (status === 'START') return;
      // Gentle aerial sweep on VICTORY / LEVEL_COMPLETE / GAME_OVER overlays
      if (activeMapId === 'city') {
        const ang = t * 0.11;
        const camR = 135 + Math.sin(t * 0.14) * 18;
        camera.position.set(
          Math.sin(ang) * camR * 0.72,
          56 + Math.sin(t * 0.16) * 8,
          175 + Math.cos(ang) * 48,
        );
        camera.lookAt(0, 10, -25);
      } else if (activeMapId === 'refinery') {
        const ang = t * 0.12;
        camera.position.set(
          Math.sin(ang) * 145,
          62 + Math.sin(t * 0.15) * 8,
          200 + Math.cos(ang) * 55,
        );
        camera.lookAt(0, 14, -30);
      } else {
        const camPt = sampleRoadSpline(0.24, sectorNum, 'forest');
        const lookPt = sampleRoadSpline(0.46, sectorNum, 'forest');
        const swaySide = -6 + Math.sin(t * 0.16) * 14;
        camera.position.set(
          camPt.x + camPt.nx * swaySide,
          30 + Math.sin(t * 0.18) * 4,
          camPt.z + camPt.nz * swaySide,
        );
        camera.lookAt(lookPt.x, 3, lookPt.z);
      }
      if (
        camera instanceof THREE.PerspectiveCamera &&
        Math.abs(camera.fov - portraitBaseFov) > 0.2
      ) {
        camera.fov = portraitBaseFov;
        camera.updateProjectionMatrix();
      }
      return;
    }

    if (isPaused) {
      // Discard edge-triggered taps fired while paused so closing menu won't trigger landing/drop
      if (inputRef.current) {
        inputRef.current.landTrigger = 0;
        inputRef.current.boostTrigger = 0;
        inputRef.current.ambushATrigger = 0;
        inputRef.current.dropTrigger = 0;
      }
      if (touchRef.current?.taps) {
        touchRef.current.taps.land = 0;
        touchRef.current.taps.boost = 0;
        touchRef.current.taps.drop = 0;
      }
      return;
    }

    if (d.lastEventTimer > 0) d.lastEventTimer = Math.max(0, d.lastEventTimer - dt);
    if (d.motorDamageCooldown > 0) d.motorDamageCooldown = Math.max(0, d.motorDamageCooldown - dt);
    if (d.landLockTimer > 0) d.landLockTimer = Math.max(0, d.landLockTimer - dt);
    if (d.takeoffGraceTimer > 0) d.takeoffGraceTimer = Math.max(0, d.takeoffGraceTimer - dt);
    if (d.underFireTimer > 0) d.underFireTimer = Math.max(0, d.underFireTimer - dt);
    if (d.hitFlash > 0) d.hitFlash = Math.max(0, d.hitFlash - dt * 2.6);
    if (d.ambushBonusTimer > 0) {
      d.ambushBonusTimer = Math.max(0, d.ambushBonusTimer - dt);
    }

    if (d.outcomePending) {
      d.outcomeTimer -= dt;
      if (d.outcomeTimer <= 0) {
        const pending = d.outcomePending;
        d.outcomePending = '';
        setGameState((prev) => ({
          ...prev,
          status: pending === 'victory' ? 'VICTORY' : 'LEVEL_COMPLETE',
        }));
        return;
      }
    }

    if (d.hitStop > 0) {
      d.hitStop = Math.max(0, d.hitStop - dt);
      return;
    }

    // Periodic enemy warning mortar near operator's portable mast while flying FPV long sorties
    if (
      status === 'PLAYING' &&
      !isPaused &&
      infantryRef.current.mode === 'fpv' &&
      infantryRef.current.backpackDeployed
    ) {
      const inf = infantryRef.current;
      inf.operatorMortarTimer -= rawDt;
      if (inf.operatorMortarTimer <= 0) {
        inf.operatorMortarTimer = 34 + Math.random() * 14;
        const sh = shellsRef.current.find((s) => !s.active);
        if (sh) {
          const ox = inf.backpackX + (Math.random() - 0.5) * 32;
          const oz = inf.backpackZ + (Math.random() - 0.5) * 32;
          const oy = sampleTerrainHeight(ox, oz, sectorNum);
          sh.active = true;
          sh.delay = 0.2;
          sh.whistled = false;
          sh.x = ox + 15;
          sh.y = oy + 210;
          sh.z = oz + 90;
          sh.tx = ox;
          sh.ty = oy;
          sh.tz = oz;
          sh.vx = -15 / 1.45;
          sh.vy = -210 / 1.45;
          sh.vz = -90 / 1.45;
        }
        pushRadioChatter(
          'Командование: Прилёт мины рядом с вашей мачтой! Снимите очки [G] и смените позицию!',
          6.0,
        );
      }
    }

    // --- PART 9: FIRST-PERSON INFANTRY MODE & BACKPACK DRONE ASSEMBLY SEQUENCE ---
    if (infantryRef.current.mode === 'infantry' || infantryRef.current.mode === 'assembly') {
      const inf = infantryRef.current;
      const input = inputRef.current;
      const actions = input.actions;
      const ptr = input.pointer;
      const touch = touchRef.current;

      if (frameGroupRef.current) frameGroupRef.current.visible = false;
      if (thirdPersonDroneRef.current) thirdPersonDroneRef.current.visible = false;
      if (operatorGcsRef.current) operatorGcsRef.current.visible = false;

      if (inf.mode === 'assembly') {
        if (m4RigRef.current) m4RigRef.current.visible = false;
        if (backpackRigRef.current) backpackRigRef.current.visible = false;

        // Allow impatient skip via Space or E
        if (input.jumpTrigger > 0 || input.interactTrigger > 0) {
          input.jumpTrigger = 0;
          input.interactTrigger = 0;
          inf.assemblyProgress = Math.max(inf.assemblyProgress, 0.88);
        }

        inf.assemblyProgress = Math.min(
          1.0,
          inf.assemblyProgress + rawDt / ASSEMBLY_DURATION_SEC,
        );
        assemblyProgressRef.current = inf.assemblyProgress;
        const stageIdx =
          inf.assemblyProgress < 0.28
            ? 0
            : inf.assemblyProgress < 0.56
              ? 1
              : inf.assemblyProgress < 0.84
                ? 2
                : 3;
        if (stageIdx !== inf.lastAssemblyStage) {
          inf.lastAssemblyStage = stageIdx;
          fpvAudio.playAssemblyClick(stageIdx);
        }

        // Crisp close-up cinematic framing of backpack, folding tripod mast, generator & assembling drone!
        const camBackX = -Math.sin(inf.backpackRotY) * -1.45;
        const camBackZ = -Math.cos(inf.backpackRotY) * -1.45;
        const targetCamX = inf.backpackX + camBackX;
        const targetCamZ = inf.backpackZ + camBackZ;
        const targetCamY = inf.backpackY + (stageIdx === 3 ? 0.92 : 1.52);
        camera.position.lerp(
          _vecA.set(targetCamX, targetCamY, targetCamZ),
          Math.min(1, rawDt * 8.0),
        );
        camera.lookAt(inf.backpackX, inf.backpackY + 0.55, inf.backpackZ);

        if (inf.assemblyProgress >= 1.0) {
          // Infinite fresh drone supply: assemble exact chosen build (Kamikaze / Bomber / Fiber-Optic)
          // right on top of the operator's deployed tripod antenna station, preserving soldier cover & posture!
          const buildPreset =
            BACKPACK_DRONE_BUILDS.find((b) => b.id === backpackBuild) ??
            BACKPACK_DRONE_BUILDS[0];
          onActiveLoadoutSync?.(
            buildPreset.payload,
            buildPreset.warhead,
            buildPreset.battery,
            buildPreset.linkMode,
          );
          // Refresh squad slot so HUD never blocks or runs out of drones
          const slotIdx = activeSquadSlotRef.current;
          const sd = squadRef.current[slotIdx];
          if (sd) {
            sd.status = 'active';
            sd.payload = buildPreset.payload;
            sd.warhead = buildPreset.warhead;
            sd.batteryId = buildPreset.battery;
            sd.battery = 100;
            sd.batteryVoltage = 25.2;
            sd.hull = 100;
            sd.ammoDrops = MAX_AMMO_DROPS;
            sd.damagedMotors = [false, false, false, false];
            sd.fiberCableLengthM = 0;
            sd.fiberCut = false;
          }
          spawnDrone(false);
          d.x = inf.backpackX;
          d.z = inf.backpackZ;
          d.y = inf.backpackY + 4.8;
          d.yaw = inf.backpackRotY;
          d.pitch = -0.18;
          d.vx = -Math.sin(inf.backpackRotY) * 14;
          d.vz = -Math.cos(inf.backpackRotY) * 14;
          d.vy = 8.5;
          d.landed = false;
          d.motorCut = false;
          d.droneState = 'flying';
          d.battery = 100;
          d.batteryVoltage = 25.2;
          d.batteryRestVoltage = 25.2;
          d.batterySagV = 0;
          d.hull = 100;
          d.ammoDrops = MAX_AMMO_DROPS;
          d.damagedMotors = [false, false, false, false];
          d.fiberCableLengthM = 0;
          d.fiberCut = false;
          fiberPtsRef.current = [inf.backpackX, inf.backpackY + 1.0, inf.backpackZ];
          landedFlagRef.current = false;

          // Keep physical soldier body visibly anchored in exact saved cover spot & stance!
          const bodyGroundY =
            activeMapId === 'city'
              ? 0.14
              : sampleTerrainHeight(inf.x, inf.z, sectorNum, activeMapId);
          setOperatorBodyState({
            visible: true,
            x: inf.x,
            y: bodyGroundY,
            z: inf.z,
            rotY: inf.yaw,
            stance: inf.stance,
          });
          inf.mode = 'fpv';
          inf.lastAssemblyStage = -1;
          inf.dronesLaunchedCount += 1;
          inf.stashedDroneInWorld = false;
          gameAudio.playPowerupChime();
          pushRadioChatter(
            `Оператор: ${buildPreset.name} собран — вылет #${inf.dronesLaunchedCount}!`,
            3.2,
          );
        }
      } else {
        // --- ACTIVE ON-FOOT FIRST-PERSON INFANTRY MODE ---
        inf.fireCooldown = Math.max(0, inf.fireCooldown - rawDt);
        inf.recoil = Math.max(0, inf.recoil - rawDt * 6.5);
        inf.muzzleFlash = Math.max(0, inf.muzzleFlash - rawDt * 18.0);
        inf.operatorUnderFireTimer = Math.max(0, inf.operatorUnderFireTimer - rawDt);
        // Gentle fair-combat HP recovery when safely out of enemy line of fire
        if (inf.operatorUnderFireTimer <= 0 && inf.hp < inf.maxHp) {
          inf.hp = Math.min(inf.maxHp, inf.hp + rawDt * 4.5);
        }
        if (inf.sortieToastTimer > 0) {
          inf.sortieToastTimer = Math.max(0, inf.sortieToastTimer - rawDt);
          if (inf.sortieToastTimer <= 0) inf.sortieToast = null;
        }

        // Reload M4A1 timer
        if (inf.reloading) {
          inf.reloadTimer -= rawDt;
          if (inf.reloadTimer <= 0) {
            inf.reloading = false;
            inf.m4Ammo = inf.m4MaxAmmo;
          }
        } else if (input.reloadTrigger > 0 && inf.slot === 2 && inf.m4Ammo < inf.m4MaxAmmo) {
          input.reloadTrigger = 0;
          inf.reloading = true;
          inf.reloadTimer = 1.45;
          fpvAudio.playM4Reload();
        } else {
          input.reloadTrigger = 0;
        }

        // Cycle C key stance: stand -> crouch -> prone -> stand
        if (input.classTrigger > 0) {
          input.classTrigger = 0;
          inf.stance =
            inf.stance === 'stand'
              ? 'crouch'
              : inf.stance === 'crouch'
                ? 'prone'
                : 'stand';
          gameAudio.playCrispClick();
        }

        // Look & M4A1 Aiming control:
        // When holding M4A1 (slot 2), the mouse IS the direct 1:1 crosshair/aim (both with Pointer Lock and unlocked inside iframes!).
        const adsSensMult = inf.slot === 2 && ptr.rightDown ? 0.58 : 1.0;
        if (ptr.locked) {
          inf.yaw -= ptr.dx * 0.0024 * adsSensMult;
          inf.pitch = THREE.MathUtils.clamp(
            inf.pitch - ptr.dy * 0.0022 * adsSensMult,
            -1.3,
            1.25,
          );
          ptr.dx = 0;
          ptr.dy = 0;
          ptr.freeDx = 0;
          ptr.freeDy = 0;
        } else if (inf.slot === 2 && !touch.usingTouch) {
          if (Math.abs(ptr.freeDx) > 0 || Math.abs(ptr.freeDy) > 0) {
            inf.yaw -= ptr.freeDx * 0.0042 * adsSensMult;
            inf.pitch = THREE.MathUtils.clamp(
              inf.pitch - ptr.freeDy * 0.0036 * adsSensMult,
              -1.3,
              1.25,
            );
            ptr.freeDx = 0;
            ptr.freeDy = 0;
          }
          // Gentle edge turn only at the outermost 12% of screen so 360° aiming works even if Pointer Lock is blocked
          if (ptr.active && Math.abs(ptr.nx) > 0.88) {
            const edgeDir = Math.sign(ptr.nx);
            const edgeAmt = (Math.abs(ptr.nx) - 0.88) / 0.12;
            inf.yaw -= edgeDir * edgeAmt * 1.9 * adsSensMult * rawDt;
          }
        } else if (ptr.active && !touch.usingTouch) {
          ptr.freeDx = 0;
          ptr.freeDy = 0;
          inf.yaw -= shapeAxis(ptr.nx, 0.14, 1.2) * 1.65 * rawDt;
          inf.pitch = THREE.MathUtils.clamp(
            inf.pitch + shapeAxis(ptr.ny, 0.14, 1.2) * 1.05 * rawDt,
            -1.15,
            1.15,
          );
        } else {
          ptr.freeDx = 0;
          ptr.freeDy = 0;
        }
        if (actions.yawLeft) inf.yaw += 1.8 * rawDt;

        // WASD walk/sprint + Touch stick movement + Space Jump
        const moveFwd =
          (actions.up ? 1 : 0) -
          (actions.down ? 1 : 0) +
          (touch.stickActive ? -touch.stickY : 0);
        const moveRight =
          (actions.right ? 1 : 0) -
          (actions.left ? 1 : 0) +
          (touch.stickActive ? touch.stickX : 0);
        const sprinting = actions.throttleUp && inf.stance === 'stand' && moveFwd > 0.2;
        const moveSpeed =
          inf.stance === 'prone'
            ? 2.2
            : inf.stance === 'crouch'
              ? 4.0
              : sprinting
                ? 11.2
                : 6.4;
        const isMoving = Math.hypot(moveFwd, moveRight) > 0.12;
        if (isMoving) {
          const fx = -Math.sin(inf.yaw);
          const fz = -Math.cos(inf.yaw);
          const rx = Math.cos(inf.yaw);
          const rz = -Math.sin(inf.yaw);
          const len = Math.max(1, Math.hypot(moveFwd, moveRight));
          inf.x += ((fx * moveFwd + rx * moveRight) / len) * moveSpeed * rawDt;
          inf.z += ((fz * moveFwd + rz * moveRight) / len) * moveSpeed * rawDt;
          inf.bobPhase += rawDt * (sprinting ? 13.5 : 8.5);
          inf.stepTimer -= rawDt;
          if (inf.stepTimer <= 0 && inf.grounded) {
            inf.stepTimer = sprinting ? 0.3 : 0.46;
            fpvAudio.playFootstep(sprinting);
          }
        }

        // Clamp within arena, solid building Box3 wall push-out & jump physics
        const maxR = getConfig('arenaRadius') - 20;
        const hd = Math.hypot(inf.x, inf.z);
        if (hd > maxR) {
          inf.x *= maxR / hd;
          inf.z *= maxR / hd;
        }
        const eyeH =
          inf.stance === 'prone' ? 0.55 : inf.stance === 'crouch' ? 1.1 : 1.72;
        if (activeMapId === 'city' || activeMapId === 'refinery') {
          resolveInfantrySolidCollision(inf, inf.y - eyeH, inf.y + 0.15, 0.58);
        }
        const groundY =
          activeMapId === 'city'
            ? 0.14
            : sampleTerrainHeight(inf.x, inf.z, sectorNum, activeMapId);
        if (input.jumpTrigger > 0 && inf.grounded) {
          input.jumpTrigger = 0;
          inf.vy = 6.8;
          inf.grounded = false;
        } else {
          input.jumpTrigger = 0;
        }
        inf.vy -= 19.6 * rawDt;
        inf.y += inf.vy * rawDt;
        if (inf.y <= groundY + eyeH) {
          inf.y = groundY + eyeH;
          inf.vy = 0;
          inf.grounded = true;
        }

        // Walk near any intact ammo crate to resupply M4A1 magazine & patch health!
        for (let pi = 0; pi < interactivePropsRef.current.length; pi++) {
          const pr = interactivePropsRef.current[pi];
          if (pr.destroyed || pr.kind !== 'ammo_crate') continue;
          if (Math.hypot(inf.x - pr.x, inf.z - pr.z) < 2.8) {
            if (inf.m4Ammo < inf.m4MaxAmmo || inf.hp < inf.maxHp) {
              inf.m4Ammo = inf.m4MaxAmmo;
              inf.hp = inf.maxHp;
              gameAudio.playPowerupChime();
              pushRadioChatter('Боезапас M4A1 пополнен из ящика!', 2.4);
            }
          }
        }

        // Slot 1: Open Tactical Drone Backpack & Run 3D Assembly Sequence (E or Left Click)
        const firedClick = input.fireTrigger > 0;
        input.fireTrigger = 0;
        const pressedInteract = input.interactTrigger > 0;
        input.interactTrigger = 0;
        if (inf.slot === 1 && (pressedInteract || firedClick)) {
          startBackpackAssembly(false);
        } else if (
          pressedInteract &&
          Math.hypot(inf.x - inf.backpackX, inf.z - inf.backpackZ) < 5.0
        ) {
          startBackpackAssembly(inf.stashedDroneInWorld);
        }

        // Slot 2: Ensure mouse aim captures cleanly on canvas click & fire M4A1 Carbine (5.56mm tracer rounds!)
        if (inf.slot === 2 && firedClick && !ptr.locked && !touch.usingTouch) {
          requestM4PointerLock();
        }
        const wantsFire =
          inf.slot === 2 &&
          !inf.reloading &&
          (ptr.down || firedClick) &&
          inf.fireCooldown <= 0;
        if (wantsFire) {
          if (inf.m4Ammo <= 0) {
            inf.reloading = true;
            inf.reloadTimer = 1.45;
            fpvAudio.playM4Reload();
          } else {
            inf.m4Ammo -= 1;
            inf.fireCooldown = 0.098;
            inf.recoil = Math.min(1.0, inf.recoil + 0.55);
            inf.muzzleFlash = 1.0;
            inf.shellEject += 1;
            inf.pitch = Math.min(1.25, inf.pitch + 0.012);
            fpvAudio.playM4Shot();

            // Spawn supersonic 5.56mm tracer bullet from muzzle along camera aim ray
            const bl = bulletsRef.current.find((b) => !b.active);
            if (bl) {
              camera.getWorldDirection(_vecForward);
              const spread = ptr.rightDown ? 0.004 : 0.016;
              bl.active = true;
              bl.x = inf.x + _vecForward.x * 0.9;
              bl.y = inf.y - 0.08 + _vecForward.y * 0.9;
              bl.z = inf.z + _vecForward.z * 0.9;
              const spd = 290;
              bl.vx = (_vecForward.x + (Math.random() - 0.5) * spread) * spd;
              bl.vy = (_vecForward.y + (Math.random() - 0.5) * spread) * spd;
              bl.vz = (_vecForward.z + (Math.random() - 0.5) * spread) * spd;
              bl.life = 0;
            }
          }
        }

        // Update camera & attached 3D weapon/backpack viewmodel rigs
        _euler.set(inf.pitch, inf.yaw, 0, 'YXZ');
        camera.position.set(inf.x, inf.y, inf.z);
        camera.quaternion.setFromEuler(_euler);
        if (camera instanceof THREE.PerspectiveCamera) {
          const adsFov = inf.slot === 2 && ptr.rightDown ? 54 : 78;
          if (Math.abs(camera.fov - adsFov) > 0.25) {
            camera.fov = approach(camera.fov, adsFov, 14, rawDt);
            camera.updateProjectionMatrix();
          }
        }

        infantryVisualRef.current.active = true;
        infantryVisualRef.current.slot = inf.slot;
        infantryVisualRef.current.recoil = inf.recoil;
        infantryVisualRef.current.muzzleFlash = inf.muzzleFlash;
        infantryVisualRef.current.bobPhase = inf.bobPhase;
        infantryVisualRef.current.moving = isMoving;
        infantryVisualRef.current.crouching = inf.stance !== 'stand';
        infantryVisualRef.current.aimingDownSights = inf.slot === 2 && ptr.rightDown;
        infantryVisualRef.current.shellEject = inf.shellEject;

        if (m4RigRef.current) {
          m4RigRef.current.visible = inf.slot === 2;
          m4RigRef.current.position.copy(camera.position);
          m4RigRef.current.quaternion.copy(camera.quaternion);
        }
        if (backpackRigRef.current) {
          backpackRigRef.current.visible = inf.slot === 1;
          backpackRigRef.current.position.copy(camera.position);
          backpackRigRef.current.quaternion.copy(camera.quaternion);
        }
      }

      // Emit throttled infantry/assembly telemetry to App.tsx
      d.hudTimer += rawDt;
      if (d.hudTimer >= 0.06) {
        d.hudTimer = 0;
        const bpDist = Math.round(
          Math.hypot(inf.x - inf.backpackX, inf.z - inf.backpackZ),
        );
        const stageLabel =
          inf.assemblyProgress < 0.28
            ? '1/4 · Установка 4 пропеллеров'
            : inf.assemblyProgress < 0.56
              ? '2/4 · Крепление LiPo 6S'
              : inf.assemblyProgress < 0.84
                ? '3/4 · Взведение БЧ (чека)'
                : '4/4 · Надевание FPV-очков';
        onTelemetry({
          speedKmh: 0,
          verticalSpeed: 0,
          altitude: 0,
          distanceFromPad: bpDist,
          cameraTiltDeg: 0,
          battery: 100,
          batteryVoltage: 25.2,
          batteryRestVoltage: 25.2,
          batterySagV: 0,
          batteryMahUsed: 0,
          batteryMahMax: 3200,
          currentDrawA: 0.2,
          propwashLevel: 0,
          groundEffectActive: false,
          homeAngleDeg: 0,
          ammoDrops: d.ammoDrops,
          maxAmmoDrops: MAX_AMMO_DROPS,
          ambushStreak: d.ambushStreak,
          bestAmbushStreak: d.bestAmbushStreak,
          hull: 100,
          signal: 100,
          linkQuality: 100,
          losBlocked: false,
          losObstacle: 'none',
          videoInterference: 0,
          lowSignalTree: false,
          jammed: false,
          ewActive: false,
          ewStrength: 0,
          ewCleared: d.ewCleared,
          ewTruckCount: d.ewTruckCount,
          gyroDriftDeg: 0,
          enemyDroneLock: false,
          enemyDroneDist: 0,
          missionStatus: d.missionStatus,
          missionProgress: d.missionProgress,
          missionObjectiveText: isCampaign ? activeMission.objectiveShort : '',
          missionTimeLeft: Math.round(d.missionTimeLeft),
          boostCharge: 100,
          boosting: false,
          dronesLeft: -1,
          dronesLost: d.dronesLost,
          kills: d.kills,
          wave: d.wave,
          targetsLeft: targetsRef.current.filter((tg) => tg.required && tg.alive).length,
          targetsTotal: targetsRef.current.filter((tg) => tg.required).length,
          infantryLeft: targetsRef.current.filter((tg) => tg.kind === 'infantry' && tg.alive).length,
          uavsLeft: targetsRef.current.filter((tg) => tg.kind === 'uav' && tg.alive).length,
          combo: d.combo,
          nearTargetDist: 0,
          lockedOn: false,
          pointerLocked: Boolean(ptr.locked),
          landed: false,
          descending: false,
          onRooftop: false,
          motorCut: true,
          canLand: false,
          ambushActive: false,
          underFire: inf.operatorUnderFireTimer > 0,
          hitFlash: d.hitFlash,
          hiddenInCover: inf.stance === 'prone',
          flightMode: loadout.flightMode,
          visionMode,
          thirdPerson: false,
          operatorView: false,
          freeCam: false,
          slowMo: false,
          rthActive: false,
          batteryFailsafe: false,
          damagedMotors: [false, false, false, false],
          warhead: loadout.warhead,
          linkMode: loadout.linkMode,
          fiberCableLengthM: 0,
          fiberCableMaxM: FIBER_MAX_LENGTH_M,
          fiberCut: false,
          relayActive: false,
          relayDistM: 0,
          irLaserActive: d.irLaserActive,
          irRangeDistM: 0,
          sandboxCount: sandboxCountRef.current,
          cvLocked: false,
          cvTargetLabel: '',
          cvTargetDistM: 0,
          cvScreenX: 50,
          cvScreenY: 50,
          cvBoxSizePct: 8,
          cvInFront: false,
          cvEwAssist: false,
          activeSquadSlot: activeSquadSlotRef.current,
          squadSlots: squadRef.current.map((sd) => ({
            slot: sd.slot,
            roleShort: sd.roleShort,
            warheadShort:
              WARHEAD_PRESETS.find((w) => w.id === sd.warhead)?.shortLabel ?? 'БЧ',
            status: sd.status,
            battery: Math.round(sd.battery),
            ammoDrops: sd.ammoDrops,
            damagedCount: 0,
          })),
          artilleryActive: false,
          artilleryProgress: 0,
          artilleryTargetLabel: '',
          artilleryCooldownSec: 0,
          artilleryIncoming: d.artilleryIncoming,
          artilleryCanUse: false,
          waterSplashLevel: 0,
          arvActive: anyArvAlive,
          arvStateLabel: arvStatusLabel,
          radioSubtitle: d.radioSubtitle,
          radioContract: d.contract ? {...d.contract} : null,
          playerMode: inf.mode,
          infantrySlot: inf.slot,
          infantryStance: inf.stance,
          infantryHp: Math.round(inf.hp),
          infantryMaxHp: inf.maxHp,
          m4Ammo: inf.m4Ammo,
          m4MaxAmmo: inf.m4MaxAmmo,
          m4Reloading: inf.reloading,
          assemblyProgress: Math.round(inf.assemblyProgress * 100) / 100,
          assemblyStageLabel: stageLabel,
          backpackDeployed: inf.backpackDeployed,
          backpackDistM: bpDist,
          operatorUnderFire: inf.operatorUnderFireTimer > 0,
          canInteractBackpack: inf.slot === 1 || bpDist < 5.0,
          backpackBuild,
          dronesLaunchedCount: inf.dronesLaunchedCount,
          sortieToast: inf.sortieToast,
          motorRpmNorm: 0,
          dropReticleLocked: false,
          gatesPassed: Object.keys(gatesPassedRef.current).length,
          gatesTotal: mapSettings.gatesEnabled ? layout.gates.length : 0,
          entangled: false,
          lastEvent: d.lastEventTimer > 0 ? d.lastEvent : '',
          markers: [],
          radarBlips: [],
          droneState: 'flying',
          replayProgress: 0,
          replayCamMode: 'chase',
          replayPaused: false,
          replaySpeed: 0.5,
          hasReplay: false,
          blackboxPath: [],
          summary: null,
          countdownText: '',
          pitchDeg: Math.round(THREE.MathUtils.radToDeg(inf.pitch)),
          rollDeg: 0,
          headingDeg: Math.round((((-THREE.MathUtils.radToDeg(inf.yaw)) % 360) + 360) % 360),
          throttlePct: 0,
        });
      }
      return;
    }

    // Hide on-foot viewmodel rigs while flying FPV drone!
    if (m4RigRef.current) m4RigRef.current.visible = false;
    if (backpackRigRef.current) backpackRigRef.current.visible = false;

    if (d.droneState === 'entangled') {
      // Entangled inside anti-drone wireframe net: motors cut, sparks fly, drone drops without destroying target!
      if (operatorGcsRef.current) operatorGcsRef.current.visible = false;
      d.entangleTimer -= dt;
      d.shake = Math.max(0.2, d.shake - dt * 0.8);
      d.vx *= 1 - 4.0 * dt;
      d.vz *= 1 - 4.0 * dt;
      d.vy -= 18.0 * dt;
      d.roll += 4.2 * dt;
      d.pitch -= 2.2 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const gh = sampleTerrainHeight(d.x, d.z, sectorNum, activeMapId);
      if (d.y <= gh + 0.65) {
        d.y = gh + 0.65;
        d.vy = 0;
        d.vx = 0;
        d.vz = 0;
      }
      if (Math.random() < 0.35) {
        spawnParticle(
          'spark',
          d.x + (Math.random() - 0.5) * 0.8,
          d.y + (Math.random() - 0.5) * 0.6,
          d.z + (Math.random() - 0.5) * 0.8,
          (Math.random() - 0.5) * 6,
          2 + Math.random() * 5,
          (Math.random() - 0.5) * 6,
          0.32,
          0.35,
        );
      }
      const sx = (Math.random() - 0.5) * d.shake * 0.7;
      const sy = (Math.random() - 0.5) * d.shake * 0.7;
      camera.position.set(d.x + sx, d.y + sy, d.z);
      _euler.set(d.pitch, d.yaw, d.roll, 'YXZ');
      camera.quaternion.setFromEuler(_euler);
      if (frameGroupRef.current) {
        frameGroupRef.current.visible = true;
        frameGroupRef.current.position.copy(camera.position);
        frameGroupRef.current.quaternion.copy(camera.quaternion);
      }
      if (d.entangleTimer <= 0) {
        d.entangled = false;
        d.dronesLost += 1;
        d.cvLockedTargetId = -1;
        d.cvInFront = false;
        const curSlot = squadRef.current[activeSquadSlotRef.current];
        if (curSlot) curSlot.status = 'entangled';
        syncParkedDrones();
        const netSummary: SortieSummary = {
          outcome: 'entangled',
          hitType: 'net_entangle',
          hitLocationLabel: 'Запутывание в сетке',
          title: 'Запутывание в сетке',
          detail: '',
          scoreAdded: 0,
          killsInSortie: Math.max(0, d.kills - d.sortieKillsStart),
          impactSpeedKmh: Math.round(d.speed * 3.6),
          distanceFromStart: Math.round(
            Math.hypot(d.x - launchCoords.x, d.z - launchCoords.z),
          ),
          distanceFlownM: Math.round(d.distanceFlownM),
          ambushTimeSec: Math.round(d.ambushTimeSec * 10) / 10,
          flightDurationSec: Math.round(d.flightDurationSec * 10) / 10,
        };
        d.summary = netSummary;
        infantryRef.current.pendingToast = {
          outcome: 'entangled',
          label: 'Запутывание в сетке',
          scoreAdded: 0,
          killsInSortie: 0,
        };
        onSortieComplete?.(netSummary);
        // Play exact 1.5s SIGNAL LOST static glitch, then auto-return to soldier body on the ground!
        d.hitFlash = 0;
        d.shake = 0;
        d.signalLostTimer = 1.5;
        d.droneState = 'signal_lost';
        fpvAudio.playStaticBurst(1.5);
      }
    } else if (d.droneState === 'impact') {
      d.impactTimer -= rawDt;
      if (frameGroupRef.current) frameGroupRef.current.visible = false;
      if (thirdPersonDroneRef.current) thirdPersonDroneRef.current.visible = false;
      if (operatorGcsRef.current) operatorGcsRef.current.visible = false;
      d.shake = Math.max(0, d.shake - rawDt * 2.5);
      const sx = (Math.random() - 0.5) * d.shake * 1.2;
      const sy = (Math.random() - 0.5) * d.shake * 1.2;
      const pullX = d.x + Math.sin(d.yaw) * 16 + sx;
      const pullZ = d.z + Math.cos(d.yaw) * 16;
      const pullY = Math.max(
        sampleTerrainHeight(pullX, pullZ, sectorNum) + 4.5,
        d.y + 8.5 + sy,
      );
      camera.position.lerp(_vecA.set(pullX, pullY, pullZ), Math.min(1, rawDt * 5.0));
      camera.lookAt(d.x, d.y + 1, d.z);
      if (!d.outcomePending && d.impactTimer <= 0) {
        // Play exact 1.5s SIGNAL LOST static glitch, then auto-return to soldier body on the ground!
        d.hitFlash = 0;
        d.shake = 0;
        d.signalLostTimer = 1.5;
        d.droneState = 'signal_lost';
        fpvAudio.playStaticBurst(1.5);
      }
    } else if (d.droneState === 'replay') {
      // High-craft, timestamp-interpolated slow-motion kill-cam replay with toggleable Chase / FPV camera!
      if (operatorGcsRef.current) operatorGcsRef.current.visible = false;
      const r = replayDataRef.current;
      if (r.skipGuard > 0) r.skipGuard = Math.max(0, r.skipGuard - rawDt);

      // Allow pressing T during replay to toggle between external chase cam and FPV nose cam
      if (inputRef.current && inputRef.current.thirdPersonTrigger > 0) {
        inputRef.current.thirdPersonTrigger = 0;
        r.camMode = r.camMode === 'chase' ? 'fpv' : 'chase';
        r.pullInitialized = false;
      }

      const samples = r.samples;
      const total = samples.length;
      if (total < 2) {
        restoreTargetsAfterReplay();
        d.droneState = 'summary';
      } else {
        if (!r.paused) {
          r.elapsed += rawDt * r.speed;
        }
        const totalReplayTime = r.durationSec + REPLAY_TAIL_SEC;
        d.replayProgress = THREE.MathUtils.clamp(
          r.elapsed / Math.max(0.01, totalReplayTime),
          0,
          1,
        );

        if (r.elapsed < r.durationSec) {
          // Sample exact timestamp along flight curve (frame-rate independent!)
          const targetT = r.startTime + r.elapsed;
          let i1 = 1;
          while (i1 < total - 1 && samples[i1].t < targetT) {
            i1++;
          }
          const i0 = Math.max(0, i1 - 1);
          const a = samples[i0];
          const b = samples[i1];
          const span = Math.max(1e-5, b.t - a.t);
          const frac = THREE.MathUtils.clamp((targetT - a.t) / span, 0, 1);

          const rx = a.x + (b.x - a.x) * frac;
          const ry = a.y + (b.y - a.y) * frac;
          const rz = a.z + (b.z - a.z) * frac;
          const rPitch = lerpAngleRad(a.pitch, b.pitch, frac);
          const rYaw = lerpAngleRad(a.yaw, b.yaw, frac);
          const rRoll = lerpAngleRad(a.roll, b.roll, frac);
          const rTilt = a.tiltDeg + (b.tiltDeg - a.tiltDeg) * frac;
          const rFov = a.fov + (b.fov - a.fov) * frac;
          const rRpm = a.rpmNorm + (b.rpmNorm - a.rpmNorm) * frac;

          // Restore moving target positions synchronously along their frozen tracks!
          r.targetTracks.forEach((frames, id) => {
            const grp = targetGroupRefs.current.get(id);
            if (!grp || frames.length === 0) return;
            let fi1 = 0;
            while (fi1 < frames.length - 1 && frames[fi1].t < targetT) {
              fi1++;
            }
            const fi0 = Math.max(0, fi1 - 1);
            const ta = frames[fi0];
            const tb = frames[fi1];
            const tSpan = Math.max(1e-5, tb.t - ta.t);
            const tf = THREE.MathUtils.clamp((targetT - ta.t) / tSpan, 0, 1);
            grp.position.set(
              ta.x + (tb.x - ta.x) * tf,
              ta.y + (tb.y - ta.y) * tf,
              ta.z + (tb.z - ta.z) * tf,
            );
            grp.rotation.y = lerpAngleRad(ta.rotY, tb.rotY, tf);
          });

          // Drive live RPM visual ref for spinning props during slow-mo replay
          droneVisualRef.current.rpmNorm = r.paused ? 0 : Math.max(0.25, rRpm);
          droneVisualRef.current.cameraTiltDeg = rTilt;
          droneVisualRef.current.propwash = 0;

          if (r.camMode === 'chase') {
            // Cinematic 3rd-person tracking camera showing the full detailed quadcopter & warhead diving into the target!
            if (frameGroupRef.current) frameGroupRef.current.visible = false;
            if (thirdPersonDroneRef.current) {
              thirdPersonDroneRef.current.visible = true;
              thirdPersonDroneRef.current.position.set(rx, ry, rz);
              _euler.set(rPitch, rYaw, rRoll, 'YXZ');
              thirdPersonDroneRef.current.quaternion.setFromEuler(_euler);
            }
            const backDist = 6.2;
            const sideOffset = 2.4;
            const camX =
              rx + Math.sin(rYaw) * backDist + Math.cos(rYaw) * sideOffset;
            const camZ =
              rz + Math.cos(rYaw) * backDist - Math.sin(rYaw) * sideOffset;
            const minCamY = sampleTerrainHeight(camX, camZ, sectorNum) + 1.8;
            const camY = Math.max(minCamY, ry + 2.35);
            if (!r.pullInitialized) {
              r.pullInitialized = true;
              camera.position.set(camX, camY, camZ);
            } else {
              camera.position.lerp(
                _vecA.set(camX, camY, camZ),
                Math.min(1, rawDt * 11),
              );
            }
            camera.lookAt(
              rx - Math.sin(rYaw) * 2.0,
              ry + Math.sin(rPitch) * 1.2,
              rz - Math.cos(rYaw) * 2.0,
            );
            if (camera instanceof THREE.PerspectiveCamera) {
              const chaseFov = 72;
              if (Math.abs(camera.fov - chaseFov) > 0.2) {
                camera.fov = approach(camera.fov, chaseFov, 10, rawDt);
                camera.updateProjectionMatrix();
              }
            }
          } else {
            // Crisp smooth FPV nose feed with shortest-angle interpolation & zero ghost 3rd-person mesh
            if (thirdPersonDroneRef.current) {
              thirdPersonDroneRef.current.visible = false;
            }
            camera.position.set(rx, ry, rz);
            const tiltRad = THREE.MathUtils.degToRad(rTilt - 18);
            _euler.set(rPitch + tiltRad, rYaw, rRoll, 'YXZ');
            camera.quaternion.setFromEuler(_euler);
            if (camera instanceof THREE.PerspectiveCamera) {
              camera.fov = rFov;
              camera.updateProjectionMatrix();
            }
            if (frameGroupRef.current) {
              frameGroupRef.current.visible = true;
              frameGroupRef.current.position.copy(camera.position);
              frameGroupRef.current.quaternion.copy(camera.quaternion);
            }
          }
        } else {
          // Crossed exact moment of impact! Restore wrecked targets, play explosion VFX + audio, orbit hero shot
          if (!r.exploded) {
            r.exploded = true;
            if (r.intactShown) {
              r.intactShown = false;
              setReplayIntactIds({});
            }
            if (r.hasExplosion) {
              triggerExplosionVfx(r.impactX, r.impactY, r.impactZ, true);
              fpvAudio.playExplosion(true);
              d.hitFlash = 0.72;
              d.shake = 0.58 * getConfig('screenShakeIntensity');
            } else {
              fpvAudio.playNetSnap();
            }
          }
          if (!r.paused) {
            r.tailTimer = r.elapsed - r.durationSec;
            r.orbitAngle += rawDt * (r.speed * 0.72);
          }
          d.shake = Math.max(0, d.shake - rawDt * 1.4);
          if (frameGroupRef.current) frameGroupRef.current.visible = false;
          if (thirdPersonDroneRef.current) thirdPersonDroneRef.current.visible = false;

          const orbitDist = 20 + Math.min(8, r.tailTimer * 4.5);
          const sx = (Math.random() - 0.5) * d.shake * 0.65;
          const sy = (Math.random() - 0.5) * d.shake * 0.65;
          const desiredX = r.impactX + Math.sin(r.orbitAngle) * orbitDist + sx;
          const desiredZ = r.impactZ + Math.cos(r.orbitAngle) * orbitDist;
          const groundUnderCam = sampleTerrainHeight(desiredX, desiredZ, sectorNum);
          const desiredY = Math.max(groundUnderCam + 5.0, r.impactY + 11.5 + sy);
          camera.position.lerp(
            _vecA.set(desiredX, desiredY, desiredZ),
            Math.min(1, rawDt * 4.2),
          );
          camera.lookAt(r.impactX, r.impactY + 1.2, r.impactZ);
          if (camera instanceof THREE.PerspectiveCamera) {
            camera.fov = approach(camera.fov, 76, 5, rawDt);
            camera.updateProjectionMatrix();
          }
          if (r.tailTimer >= REPLAY_TAIL_SEC) {
            restoreTargetsAfterReplay();
            d.signalLostTimer = 0.72;
            d.droneState = 'signal_lost';
            fpvAudio.playStaticBurst(0.75);
          }
        }
      }

      // Guard against instant-skip when player was holding Space during impact!
      if (r.skipGuard <= 0 && inputRef.current?.actions?.confirm) {
        inputRef.current.actions.confirm = false;
        restoreTargetsAfterReplay();
        fpvAudio.unlock();
        spawnDrone(true);
      }
    } else if (d.droneState === 'signal_lost') {
      d.signalLostTimer -= rawDt;
      if (frameGroupRef.current) frameGroupRef.current.visible = false;
      if (thirdPersonDroneRef.current) thirdPersonDroneRef.current.visible = false;
      if (operatorGcsRef.current) operatorGcsRef.current.visible = false;
      if (d.signalLostTimer <= 0) {
        // Automatically return camera straight back to the player's first-person soldier body
        // preserving exact saved cover position, yaw/pitch & stance (crouch/prone/stand)!
        const inf = infantryRef.current;
        restoreTargetsAfterReplay();
        d.droneState = 'flying';
        d.hitFlash = 0;
        d.shake = 0;
        d.entangled = false;
        d.slowMoTimer = 0;
        d.operatorView = false;
        d.thirdPerson = false;
        d.freeCam = false;
        d.rthActive = false;
        d.cvLockedTargetId = -1;
        d.cvInFront = false;
        fiberLineGeo.setDrawRange(0, 0);
        inf.mode = 'infantry';
        inf.slot = 1; // ready to press E/click for another fresh drone OR press 2 for M4A1
        inf.sortieToast = inf.pendingToast;
        inf.sortieToastTimer = inf.pendingToast ? 6.0 : 0;
        inf.pendingToast = null;
        inf.stashedDroneInWorld = false;
        inf.fireCooldown = 0.25;
        setOperatorBodyState((prev) => (prev.visible ? {...prev, visible: false} : prev));
        if (inputRef.current) {
          inputRef.current.fireTrigger = 0;
          inputRef.current.interactTrigger = 0;
          inputRef.current.dropTrigger = 0;
          inputRef.current.pointer.freeDx = 0;
          inputRef.current.pointer.freeDy = 0;
        }
        releasePointerLock();
        _euler.set(inf.pitch, inf.yaw, 0, 'YXZ');
        camera.position.set(inf.x, inf.y, inf.z);
        camera.quaternion.setFromEuler(_euler);
        if (camera instanceof THREE.PerspectiveCamera) {
          camera.fov = 78;
          camera.updateProjectionMatrix();
        }
      }
    } else if (d.droneState === 'summary') {
      if (frameGroupRef.current) frameGroupRef.current.visible = false;
      if (thirdPersonDroneRef.current) thirdPersonDroneRef.current.visible = false;
      if (operatorGcsRef.current) operatorGcsRef.current.visible = false;
      if (inputRef.current?.actions?.confirm) {
        inputRef.current.actions.confirm = false;
        fpvAudio.unlock();
        spawnDrone(true);
      }
    } else if (d.freeCam) {
      // Observer / Free-Cam Mode (Tab): drone hovers in place, camera flies freely across the forest!
      if (frameGroupRef.current) frameGroupRef.current.visible = false;
      if (operatorGcsRef.current) operatorGcsRef.current.visible = false;
      const input = inputRef.current;
      const actions = input.actions;
      const ptr = input.pointer;
      if (ptr.locked) {
        d.freeCamYaw -= ptr.dx * 0.0024;
        d.freeCamPitch = THREE.MathUtils.clamp(
          d.freeCamPitch - ptr.dy * 0.0022,
          -1.45,
          1.2,
        );
        ptr.dx = 0;
        ptr.dy = 0;
      } else if (ptr.active && !touchRef.current.usingTouch) {
        d.freeCamYaw -= shapeAxis(ptr.nx, 0.08, 1.3) * 1.9 * rawDt;
        d.freeCamPitch = THREE.MathUtils.clamp(
          d.freeCamPitch + shapeAxis(ptr.ny, 0.08, 1.3) * 1.4 * rawDt,
          -1.4,
          1.1,
        );
      }
      if (actions.yawLeft) d.freeCamYaw += 1.6 * rawDt;
      if (actions.yawRight) d.freeCamYaw -= 1.6 * rawDt;
      const fSpeed = (actions.throttleUp ? 120 : 58) * rawDt;
      _euler.set(d.freeCamPitch, d.freeCamYaw, 0, 'YXZ');
      _vecForward.set(0, 0, -1).applyEuler(_euler).normalize();
      _vecRight.set(1, 0, 0).applyEuler(_euler).normalize();
      if (actions.up) {
        d.freeCamX += _vecForward.x * fSpeed;
        d.freeCamY += _vecForward.y * fSpeed;
        d.freeCamZ += _vecForward.z * fSpeed;
      }
      if (actions.down) {
        d.freeCamX -= _vecForward.x * fSpeed;
        d.freeCamY -= _vecForward.y * fSpeed;
        d.freeCamZ -= _vecForward.z * fSpeed;
      }
      if (actions.right) {
        d.freeCamX += _vecRight.x * fSpeed;
        d.freeCamZ += _vecRight.z * fSpeed;
      }
      if (actions.left) {
        d.freeCamX -= _vecRight.x * fSpeed;
        d.freeCamZ -= _vecRight.z * fSpeed;
      }
      if (actions.confirm) d.freeCamY += fSpeed * 0.7;
      if (actions.throttleDown) d.freeCamY -= fSpeed * 0.7;
      const gY = sampleTerrainHeight(d.freeCamX, d.freeCamZ, sectorNum, activeMapId);
      d.freeCamY = Math.max(gY + 2.5, Math.min(260, d.freeCamY));
      camera.position.set(d.freeCamX, d.freeCamY, d.freeCamZ);
      camera.quaternion.setFromEuler(_euler);
    } else {
      if (frameGroupRef.current) frameGroupRef.current.visible = true;

      const input = inputRef.current;
      const touch = touchRef.current;
      const actions = input.actions;
      const ptr = input.pointer;

      let wheelThrottleUp = false;
      if (Math.abs(ptr.wheelDelta) > 0.01) {
        const deltaT = -ptr.wheelDelta * 0.0009;
        if (deltaT > 0.01) wheelThrottleUp = true;
        d.throttle = THREE.MathUtils.clamp(d.throttle + deltaT, 0.0, 1.0);
        ptr.wheelDelta = 0;
      }

      // Consume edge-triggered F (context-sensitive: IR laser in NVG, landing in Day/FLIR), L (always land) & boost taps
      let landTriggered = false;
      if (input.keyFTrigger > 0) {
        input.keyFTrigger = 0;
        input.landTrigger = 0;
        if (visionMode === 'nvg') {
          d.irLaserActive = !d.irLaserActive;
          gameAudio.playCrispClick();
        } else {
          landTriggered = true;
        }
      }
      if (input.keyLTrigger > 0) {
        input.keyLTrigger = 0;
        input.landTrigger = 0;
        landTriggered = true;
      }
      if (input.landTrigger > 0) {
        landTriggered = true;
        input.landTrigger = 0;
      }
      if ((touch.taps.land ?? 0) > 0) {
        landTriggered = true;
        touch.taps.land = 0;
      }
      let ambushATapped = false;
      if (input.ambushATrigger > 0) {
        ambushATapped = true;
        input.ambushATrigger = 0;
      }

      let boostTriggered = false;
      if (input.boostTrigger > 0) {
        boostTriggered = true;
        input.boostTrigger = 0;
      }
      if ((touch.taps.boost ?? 0) > 0) {
        boostTriggered = true;
        touch.taps.boost = 0;
      }

      let dropTriggered = false;
      if (input.dropTrigger > 0) {
        dropTriggered = true;
        input.dropTrigger = 0;
      }
      if ((touch.taps.drop ?? 0) > 0) {
        dropTriggered = true;
        touch.taps.drop = 0;
      }

      if (d.droneState === 'countdown') {
        d.countdownTimer -= dt;
        dropTriggered = false;
        const earlyAct =
          landTriggered ||
          touch.stickActive ||
          actions.left ||
          actions.right ||
          actions.confirm ||
          actions.throttleUp ||
          actions.boost ||
          boostTriggered;
        if (d.countdownTimer <= 0 || (d.countdownTimer < 0.85 && earlyAct) || landTriggered) {
          d.droneState = 'flying';
          gameAudio.playConfirmSelect();
        }
      }

      if (d.droneState === 'flying') {
        d.armingTimer = Math.max(0, d.armingTimer - dt);

        const surface = sampleLandingSurface(
          d.x,
          d.y,
          d.z,
          sectorNum,
          layout.town?.buildings ?? [],
          activeMapId,
        );
        const LANDED_EYE_H = 1.45;
        const agl = d.y - surface.y;
        const climbHeld = Boolean(actions.confirm || touch.held.climb);
        const throttleUpHeld = Boolean(actions.throttleUp);

        const launchFromSurface = (withBoost: boolean) => {
          d.landed = false;
          d.descending = false;
          d.motorCut = false;
          d.onRooftop = false;
          landedFlagRef.current = false;
          d.y = Math.max(d.y, surface.y + 4.8);
          d.vy = 16.0;
          d.vx = -Math.sin(d.yaw) * 6.0;
          d.vz = -Math.cos(d.yaw) * 6.0;
          d.pitch = Math.max(d.pitch, 0.04);
          d.roll = 0;
          d.yawVel = 0;
          d.pitchVel = 0;
          d.rollVel = 0;
          d.throttle = Math.max(0.64, d.throttle);
          d.ambushBonusTimer = 4.5;
          d.takeoffGraceTimer = 0.75;
          d.landLockTimer = 0.25;
          if (withBoost && d.boostCooldown <= 0) {
            d.boostTime = getConfig('boostSeconds');
            d.boostCooldown = getConfig('boostCooldownSeconds');
            gameAudio.playPowerupChime();
          } else {
            gameAudio.playConfirmSelect();
          }
          d.lastEvent = 'ВЗЛЁТ ИЗ ЗАСАДЫ!';
          d.lastEventTimer = 1.3;
        };

        // Ambush Landing via A key ONLY while airborne, near ground, and throttle is zero
        if (
          !d.landed &&
          !d.descending &&
          d.takeoffGraceTimer <= 0 &&
          ambushATapped &&
          d.throttle <= 0.04 &&
          agl < 2.2
        ) {
          landTriggered = true;
        }

        // Handle explicit F / L / A (at zero throttle) / touch button toggle
        let justToggledLand = false;
        if (landTriggered) {
          justToggledLand = true;
          if (d.landed) {
            launchFromSurface(false);
          } else if (d.descending) {
            // Pressing F again while descending cancels landing and resumes flight
            d.descending = false;
            d.throttle = Math.max(0.62, d.throttle);
            d.vy = Math.max(d.vy, 6);
            d.takeoffGraceTimer = 0.4;
            gameAudio.playConfirmSelect();
            d.lastEvent = 'ПОСАДКА ОТМЕНЕНА';
            d.lastEventTimer = 1.0;
          } else if (agl <= 4.5) {
            // Close to ground/rooftop: immediate soft touchdown & cut motors
            d.landed = true;
            d.descending = false;
            d.motorCut = true;
            d.onRooftop = surface.isRooftop;
            landedFlagRef.current = true;
            d.y = surface.y + LANDED_EYE_H;
            d.vx = 0;
            d.vy = 0;
            d.vz = 0;
            d.speed = 0;
            d.roll = 0;
            d.pitch = -0.02;
            d.yawVel = 0;
            d.pitchVel = 0;
            d.rollVel = 0;
            d.landLockTimer = 0.2;
            gameAudio.playJumpLandingThud();
            d.lastEvent = surface.isRooftop
              ? 'НА КРЫШЕ · МОТОРЫ ВЫКЛ.'
              : 'ПОСАДКА · МОТОРЫ ВЫКЛ.';
            d.lastEventTimer = 2.0;
          } else {
            // High in the air: engage smooth, safe auto-descent landing mode!
            d.descending = true;
            d.boostTime = 0;
            gameAudio.playCrispClick();
            d.lastEvent = 'АВТОПОСАДКА · СНИЖЕНИЕ...';
            d.lastEventTimer = 1.8;
          }
        }

        // Steering rates modulated by Loadout AND saved FPV Tuning Rates!
        const isAcro = loadout.flightMode === 'acro';
        const rateScale = loadout.rateScale * tuning.rates;
        const mouseSens = getConfig('mouseSensitivity') * rateScale;
        const mouseDead = getConfig('mouseDeadZone');
        const invertY = (loadout.invertY || getConfig('invertMouseY')) ? -1 : 1;

        let targetYawInput = 0;
        let targetPitchInput = 0;
        let targetRollInput = 0;

        // Acro keyboard mapping: W/S = Pitch, A/D = Roll, Q/E = Yaw, Shift/Ctrl = Throttle
        const kbPitch = (actions.down ? 1 : 0) - (actions.up ? 1 : 0); // W pitches nose down to dive, S pitches up
        const kbRoll = (actions.right ? 1 : 0) - (actions.left ? 1 : 0); // D rolls right, A rolls left
        const kbYaw = (actions.yawRight ? 1 : 0) - (actions.yawLeft ? 1 : 0); // E yaws right, Q yaws left

        if (kbPitch !== 0) targetPitchInput = kbPitch * rateScale;
        if (kbRoll !== 0) {
          targetRollInput = kbRoll * rateScale;
          // Coordinate slight turn with roll bank for responsive feel even without Q/E
          targetYawInput += kbRoll * 0.65 * rateScale;
        }
        if (kbYaw !== 0) targetYawInput += kbYaw * rateScale;

        if (actions.throttleUp) d.throttle = Math.min(1.0, d.throttle + dt * 0.72);
        if (actions.throttleDown) d.throttle = Math.max(0.0, d.throttle - dt * 0.85);

        // Dynamic FPV Camera Tilt Angle Adjustment (ArrowUp / ArrowDown) before or during flight!
        if (actions.tiltUp) {
          d.cameraTiltDeg = THREE.MathUtils.clamp(d.cameraTiltDeg + 38 * dt, -20, 55);
        }
        if (actions.tiltDown) {
          d.cameraTiltDeg = THREE.MathUtils.clamp(d.cameraTiltDeg - 38 * dt, -20, 55);
        }

        if (ptr.locked) {
          if (Math.abs(ptr.dx) > 0 || Math.abs(ptr.dy) > 0) {
            d.yaw -= ptr.dx * 0.0024 * mouseSens;
            d.pitch = THREE.MathUtils.clamp(
              d.pitch - ptr.dy * 0.0022 * mouseSens * invertY,
              d.landed ? -0.32 : -1.25,
              1.05,
            );
            targetYawInput = THREE.MathUtils.clamp(ptr.dx * 0.045 * rateScale, -1.3, 1.3);
            ptr.dx = 0;
            ptr.dy = 0;
          }
        } else if (ptr.active && !touch.usingTouch) {
          const mx = shapeAxis(ptr.nx, mouseDead, 1.35) * mouseSens;
          const my = shapeAxis(ptr.ny, mouseDead, 1.35) * mouseSens * invertY;
          targetYawInput = THREE.MathUtils.clamp(targetYawInput + mx, -1.35, 1.35);
          targetPitchInput = THREE.MathUtils.clamp(my, -1.25, 1.25);
        }

        if (touch.stickActive) {
          const shaped = shapeStick(
            touch.stickX,
            touch.stickY,
            getConfig('touchDeadZone'),
            getConfig('touchSteerExpo'),
          );
          targetYawInput = THREE.MathUtils.clamp(shaped.x * 1.2 * rateScale, -1.25, 1.25);
          targetPitchInput = THREE.MathUtils.clamp(-shaped.y * 1.15 * rateScale, -1.15, 1.15);
        }

        // Optical Target Lock / Terminal Guidance (X key):
        // Onboard Computer Vision assists dive alignment even inside heavy EW jamming zones!
        d.cvEwAssist = false;
        if (
          d.cvLockedTargetId >= 0 &&
          !d.landed &&
          !d.descending &&
          !d.rthActive &&
          !d.batteryFailsafe
        ) {
          const lockTgt = targetsRef.current.find(
            (tg) => tg.id === d.cvLockedTargetId && tg.alive,
          );
          if (!lockTgt) {
            d.cvLockedTargetId = -1;
            d.cvTargetLabel = '';
            d.cvInFront = false;
          } else {
            const ty =
              lockTgt.kind === 'uav' || lockTgt.kind === 'drone'
                ? lockTgt.y
                : lockTgt.y + 2.0;
            const ldx = lockTgt.x - d.x;
            const ldy = ty - d.y;
            const ldz = lockTgt.z - d.z;
            const lDist = Math.hypot(ldx, ldy, ldz);
            if (lDist > 420) {
              d.cvLockedTargetId = -1;
              d.cvTargetLabel = '';
              d.cvInFront = false;
            } else {
              d.cvTargetDistM = Math.round(lDist);
              d.cvTargetLabel = TARGET_LABELS_RU[lockTgt.kind];
              d.cvEwAssist = d.ewActive || loadout.linkMode === 'fiber';
              // Slight manual lag under heavy EW radio jamming (CV terminal guidance compensates!)
              const desiredYaw = Math.atan2(-ldx, -ldz);
              const hDist = Math.max(0.1, Math.hypot(ldx, ldz));
              const desiredPitch = THREE.MathUtils.clamp(
                Math.atan2(ldy, hDist),
                -1.15,
                0.85,
              );
              const yawDiff =
                THREE.MathUtils.euclideanModulo(
                  desiredYaw - d.yaw + Math.PI,
                  Math.PI * 2,
                ) - Math.PI;
              const pitchDiff = desiredPitch - d.pitch;
              const manualOverride =
                Math.abs(kbPitch) > 0 || Math.abs(kbRoll) > 0 || Math.abs(kbYaw) > 0;
              const guidanceStrength = manualOverride ? 0.35 : d.ewActive ? 1.0 : 0.78;
              d.yaw += THREE.MathUtils.clamp(
                yawDiff * 3.4 * guidanceStrength * dt,
                -2.6 * dt,
                2.6 * dt,
              );
              d.pitch = THREE.MathUtils.clamp(
                d.pitch +
                  THREE.MathUtils.clamp(
                    pitchDiff * 3.2 * guidanceStrength * dt,
                    -2.1 * dt,
                    2.1 * dt,
                  ),
                -1.22,
                0.92,
              );
              targetYawInput += THREE.MathUtils.clamp(-yawDiff * 0.6 * guidanceStrength, -0.5, 0.5);
              targetPitchInput += THREE.MathUtils.clamp(pitchDiff * 0.45 * guidanceStrength, -0.4, 0.4);
            }
          }
        }

        // Feed live stick inputs to 4-motor differential spatial audio mixer & GCS transmitter gimbals
        d.lastPitchInput = THREE.MathUtils.clamp(targetPitchInput, -1, 1);
        d.lastRollInput = THREE.MathUtils.clamp(targetRollInput, -1, 1);
        d.lastYawInput = THREE.MathUtils.clamp(targetYawInput, -1, 1);

        // Track live sortie flight & ambush metrics for Post-Mission BDA
        d.flightDurationSec += rawDt;
        if (d.landed) {
          d.ambushTimeSec += rawDt;
        }

        // Manual stick input cancels GPS Return-to-Home so pilot always stays in control
        if (
          d.rthActive &&
          (Math.abs(kbPitch) > 0 ||
            Math.abs(kbRoll) > 0 ||
            Math.abs(kbYaw) > 0 ||
            touch.stickActive)
        ) {
          d.rthActive = false;
          d.lastEvent = 'GPS ВОЗВРАТ ПРЕРВАН ПИЛОТОМ';
          d.lastEventTimer = 1.2;
        }

        // Compute asymmetric motor damage drift (M1=FL, M2=FR, M3=RL, M4=RR)
        const mFL = d.damagedMotors[0] ? 1 : 0;
        const mFR = d.damagedMotors[1] ? 1 : 0;
        const mRL = d.damagedMotors[2] ? 1 : 0;
        const mRR = d.damagedMotors[3] ? 1 : 0;
        const damagedMotorCount = mFL + mFR + mRL + mRR;
        const motorRollDrift = (mFR + mRR - (mFL + mRL)) * 0.14;
        const motorPitchDrift = (mFL + mFR - (mRL + mRR)) * 0.09;
        const motorYawDrift = (mFL + mRR - (mFR + mRL)) * 0.18;

        const steerRate =
          Math.abs(targetYawInput) < 0.02
            ? getConfig('steerReturnRate')
            : getConfig('steerRate');
        d.yawVel = approach(
          d.yawVel,
          (targetYawInput + (d.landed ? 0 : motorYawDrift)) *
            getConfig('yawTurnRate'),
          steerRate,
          dt,
        );
        d.pitchVel = approach(
          d.pitchVel,
          (targetPitchInput + (d.landed ? 0 : motorPitchDrift)) *
            getConfig('pitchTurnRate'),
          steerRate,
          dt,
        );
        d.rollVel = approach(
          d.rollVel,
          (targetRollInput + (d.landed ? 0 : motorRollDrift)) * 2.2,
          steerRate,
          dt,
        );
        d.yaw -= d.yawVel * dt;

        d.boostCooldown = Math.max(0, d.boostCooldown - dt);
        d.boostTime = Math.max(0, d.boostTime - dt);

        if (d.landed) {
          // Resting cleanly on ground / bridge / rooftop — motors cut, camera stays live!
          d.y = surface.y + LANDED_EYE_H;
          d.speed = 0;
          d.vx = 0;
          d.vy = 0;
          d.vz = 0;
          d.propwashLevel = 0;
          d.groundEffectActive = true;
          d.motorRpmNorm = 0;
          d.roll = approach(d.roll, 0, 10, dt);
          if (!ptr.locked) {
            if (Math.abs(targetPitchInput) > 0.01) {
              d.pitch = THREE.MathUtils.clamp(
                d.pitch + d.pitchVel * dt * 0.78,
                -0.32,
                0.92,
              );
            } else {
              d.pitch = approach(d.pitch, -0.02, 2.0, dt);
            }
          }
          // Ambush Mode (A/L): minimal 0.2A idle draw & gradual 6S LiPo voltage recovery!
          d.battery = Math.max(0, d.battery - 0.03 * dt);
          d.currentDrawA = 0.2;
          const soc = Math.max(0, Math.min(1, d.battery / 100));
          d.batteryRestVoltage = 19.8 + 5.4 * (0.28 * soc + 0.72 * Math.sqrt(soc));
          d.batteryVoltage = approach(d.batteryVoltage, d.batteryRestVoltage, 1.35, dt);
          d.batterySagV = Math.max(0, d.batteryRestVoltage - d.batteryVoltage);

          // Allow clean takeoff via Space, Shift (held or tap), or scrolling throttle up!
          const wantsTakeoff =
            climbHeld ||
            boostTriggered ||
            throttleUpHeld ||
            (wheelThrottleUp && d.throttle > 0.18);
          if (!justToggledLand && d.landLockTimer <= 0 && wantsTakeoff) {
            launchFromSurface(boostTriggered);
          }
        } else if (d.descending) {
          // Smooth safe vertical auto-descent onto road, forest floor, or rooftop!
          if (climbHeld || boostTriggered || throttleUpHeld) {
            // Player cancelled auto-landing by hitting Space / Shift / Boost
            d.descending = false;
            d.throttle = Math.max(0.64, d.throttle);
            d.vy = 10;
            d.takeoffGraceTimer = 0.4;
            d.lastEvent = 'ПОСАДКА ОТМЕНЕНА';
            d.lastEventTimer = 1.0;
          } else {
            d.roll = approach(d.roll, 0, 8, dt);
            d.pitch = approach(d.pitch, -0.04, 6, dt);
            // Firmly brake horizontal drift & descend cleanly (zero sliding!)
            d.vx = approach(d.vx, 0, 6.5, dt);
            d.vz = approach(d.vz, 0, 6.5, dt);
            const targetVy = agl > 20 ? -24 : agl > 8 ? -14 : -6.5;
            d.vy = approach(d.vy, targetVy, 6.5, dt);
            d.x += d.vx * dt;
            d.y += d.vy * dt;
            d.z += d.vz * dt;
            d.speed = Math.hypot(d.vx, d.vy, d.vz);
            d.battery = Math.max(0, d.battery - 0.5 * dt);

            if (d.y <= surface.y + LANDED_EYE_H + 0.15) {
              d.landed = true;
              d.descending = false;
              d.motorCut = true;
              d.onRooftop = surface.isRooftop;
              landedFlagRef.current = true;
              d.y = surface.y + LANDED_EYE_H;
              d.vx = 0;
              d.vy = 0;
              d.vz = 0;
              d.speed = 0;
              d.roll = 0;
              d.pitch = -0.02;
              d.landLockTimer = 0.2;
              gameAudio.playJumpLandingThud();
              d.lastEvent = surface.isRooftop
                ? 'НА КРЫШЕ · МОТОРЫ ВЫКЛ.'
                : 'ПОСАДКА · МОТОРЫ ВЫКЛ.';
              d.lastEventTimer = 2.0;
            }
          }
        } else if (d.rthActive) {
          // --- GPS Return-to-Home Autopilot Glide toward Launch Pad (H key) ---
          const toHx = padPos.x - d.x;
          const toHz = padPos.z - d.z;
          const hDist = Math.hypot(toHx, toHz);
          const homeYaw = Math.atan2(-toHx, -toHz);
          const yawDiff =
            THREE.MathUtils.euclideanModulo(
              homeYaw - d.yaw + Math.PI,
              Math.PI * 2,
            ) - Math.PI;
          d.yaw += THREE.MathUtils.clamp(yawDiff, -2.1 * dt, 2.1 * dt);
          d.roll = approach(
            d.roll,
            THREE.MathUtils.clamp(-yawDiff * 0.45, -0.55, 0.55),
            6,
            dt,
          );
          const padGroundY = sampleTerrainHeight(padPos.x, padPos.z, sectorNum, activeMapId);
          const targetAltY =
            hDist > 75
              ? Math.max(surface.y + 28, padGroundY + 34)
              : padGroundY + 14;
          const altErr = targetAltY - d.y;
          d.pitch = approach(d.pitch, -0.14, 4, dt);
          const autoSpeed = hDist > 60 ? 34 : 18;
          d.vx = approach(d.vx, -Math.sin(d.yaw) * autoSpeed, 4.0, dt);
          d.vz = approach(d.vz, -Math.cos(d.yaw) * autoSpeed, 4.0, dt);
          d.vy = approach(
            d.vy,
            THREE.MathUtils.clamp(altErr * 1.4, -10, 12),
            4.5,
            dt,
          );
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.z += d.vz * dt;
          d.speed = Math.hypot(d.vx, d.vy, d.vz);
          d.battery = Math.max(0, d.battery - 0.85 * dt);
          d.currentDrawA = 28;
          if (hDist < 22) {
            d.rthActive = false;
            d.ammoDrops = MAX_AMMO_DROPS;
            d.battery = Math.min(100, d.battery + 45);
            d.hull = 100;
            d.damagedMotors = [false, false, false, false];
            gameAudio.playPowerupChime();
            d.lastEvent = 'БАЗА ДОСТИГНУТА · РЕМОНТ И БК';
            d.lastEventTimer = 2.4;
          }
        } else {
          // --- Realistic Acro-Mode vs Stabilized Angle Flight Physics ---
          if (!ptr.locked) {
            if (isAcro) {
              d.pitch = THREE.MathUtils.clamp(
                d.pitch + d.pitchVel * dt,
                -1.28,
                1.02,
              );
            } else if (Math.abs(targetPitchInput) > 0.01) {
              d.pitch = THREE.MathUtils.clamp(
                d.pitch + d.pitchVel * dt,
                -1.15,
                0.88,
              );
            } else {
              d.pitch = approach(d.pitch, -0.05, 2.4, dt);
            }
          }
          if (isAcro && Math.abs(kbRoll) > 0.01) {
            d.roll = THREE.MathUtils.clamp(d.roll - d.rollVel * dt, -1.15, 1.15);
          } else {
            const desiredRoll = THREE.MathUtils.clamp(
              -d.yawVel * (isAcro ? 0.42 : 0.34),
              -0.85,
              0.85,
            );
            d.roll = approach(d.roll, desiredRoll, isAcro ? 7.5 : 9.5, dt);
          }

          if (!d.batteryFailsafe && boostTriggered && d.boostCooldown <= 0) {
            d.boostTime = getConfig('boostSeconds');
            d.boostCooldown = getConfig('boostCooldownSeconds');
            gameAudio.playPowerupChime();
          }
          const boosting =
            !d.batteryFailsafe &&
            (d.boostTime > 0 || (actions.boost && d.battery > 8));

          const g = 9.81;
          const fiberSpoolFactor = loadout.linkMode === 'fiber' ? 0.91 : 1.0;
          const damageThrustFactor = Math.max(0.62, 1 - damagedMotorCount * 0.09);
          const twr =
            3.85 *
            payloadPreset.twrMultiplier *
            batteryPreset.twrBonus *
            fiberSpoolFactor *
            damageThrustFactor;
          const rawThrottle = d.batteryFailsafe
            ? 0
            : touch.usingTouch && getConfig('autoAccelerateOnTouch')
              ? Math.max(0.72, d.throttle)
              : d.throttle;
          // Throttle Curve (Expo) from FPV Tuning Menu (linear when 0, curved response when higher)
          const expoAmt = Math.max(0, Math.min(1, tuning.throttleExpo));
          const effectiveThrottle =
            rawThrottle * (1 - expoAmt) + Math.pow(rawThrottle, 1.85) * expoAmt;
          const boostMult = boosting ? getConfig('boostSpeedMultiplier') : 1.0;

          _euler.set(d.pitch, d.yaw, d.roll, 'YXZ');
          _vecForward.set(0, 0, -1).applyEuler(_euler).normalize();
          _vecUp.set(0, 1, 0).applyEuler(_euler).normalize();

          _vecThrust
            .copy(_vecForward)
            .multiplyScalar(0.9)
            .addScaledVector(_vecUp, 0.25)
            .normalize();
          const thrustMag = g * twr * effectiveThrottle * boostMult;

          if (d.batteryFailsafe) {
            // Smooth Battery Fail-Safe autorotation/glide (motors lose power smoothly instead of freezing!)
            d.vx += (-Math.sin(d.yaw) * 4.0 - d.vx * 0.55) * dt;
            d.vz += (-Math.cos(d.yaw) * 4.0 - d.vz * 0.55) * dt;
            d.vy = approach(d.vy, Math.min(-5.8, -6.5 + d.pitch * 3.5), 1.8, dt);
            d.throttle = approach(d.throttle, 0, 3.0, dt);
          } else {
            d.vx += _vecThrust.x * thrustMag * dt;
            d.vy += (_vecThrust.y * thrustMag - g * 0.72 + (climbHeld ? 26 : 0)) * dt;
            d.vz += _vecThrust.z * thrustMag * dt;
          }

          // Anti-slide flight grip: decompose horizontal velocity into forward & lateral components
          const sinY = Math.sin(d.yaw);
          const cosY = Math.cos(d.yaw);
          const fx = -sinY;
          const fz = -cosY;
          const rx = cosY;
          const rz = -sinY;

          let vFwd = d.vx * fx + d.vz * fz;
          let vLat = d.vx * rx + d.vz * rz;

          // Crisp lateral damping kills icy side-slipping; moderate forward drag allows 95-150+ km/h!
          const lateralGrip = isAcro ? 7.2 : 10.5;
          const forwardDrag =
            effectiveThrottle < 0.16
              ? 4.2
              : isAcro
                ? 0.85
                : 1.0;
          const verticalDrag = isAcro ? 2.1 : 2.9;

          vLat *= Math.exp(-lateralGrip * dt);
          vFwd *= Math.exp(-forwardDrag * dt);
          d.vy *= Math.exp(-verticalDrag * dt);

          // Tiny deadzone clamp so velocity settles strictly to zero instead of creeping
          if (Math.abs(vLat) < 0.05) vLat = 0;
          if (effectiveThrottle < 0.08 && Math.abs(vFwd) < 0.15) vFwd = 0;

          d.vx = fx * vFwd + rx * vLat;
          d.vz = fz * vFwd + rz * vLat;

          const maxSpd =
            (boosting ? 68 : 48) * Math.max(0.88, payloadPreset.twrMultiplier);
          const curSpd = Math.hypot(d.vx, d.vy, d.vz);
          if (curSpd > maxSpd) {
            const k = maxSpd / curSpd;
            d.vx *= k;
            d.vy *= k;
            d.vz *= k;
          }
          d.speed = Math.hypot(d.vx, d.vy, d.vz);

          const prevX = d.x;
          const prevY = d.y;
          const prevZ = d.z;
          d.x += d.vx * dt;
          d.y += d.vy * dt;
          d.z += d.vz * dt;
          d.distanceFlownM += Math.hypot(d.x - prevX, d.y - prevY, d.z - prevZ);

          // Store step start on temporary vectors for swept collision checks below
          _vecA.set(prevX, prevY, prevZ);

          const arenaR = getConfig('arenaRadius');
          const horizDist = Math.hypot(d.x, d.z);
          if (horizDist > arenaR) {
            const k = arenaR / horizDist;
            d.x *= k;
            d.z *= k;
            d.vx *= -0.25;
            d.vz *= -0.25;
            const toCenterYaw = Math.atan2(d.x, d.z);
            const diff =
              THREE.MathUtils.euclideanModulo(
                toCenterYaw - d.yaw + Math.PI,
                Math.PI * 2,
              ) - Math.PI;
            d.yaw += diff * dt * 2.2;
          }
          const maxAlt = getConfig('maxAltitude');
          if (d.y > maxAlt) {
            d.y = maxAlt;
            d.vy = Math.min(d.vy, 0);
          }

          const drainRate =
            getConfig('batteryDrainPerSec') *
            batteryPreset.drainMultiplier *
            payloadPreset.weightMultiplier *
            (boosting ? 1.85 : d.throttle < 0.2 ? 0.55 : 1.0) *
            (assistOnRef.current ? 0.8 : 1.0);
          d.battery = Math.max(0, d.battery - drainRate * dt);
          d.currentDrawA = Math.round(
            12 +
              d.throttle * 48 * payloadPreset.weightMultiplier +
              (boosting ? 38 : 0),
          );

          // Automatic rearm, recharge & motor repair when returning to launch pad zone!
          const hasDamaged = damagedMotorCount > 0 || d.hull < 100;
          if (
            (d.ammoDrops < MAX_AMMO_DROPS || hasDamaged || d.batteryFailsafe) &&
            Math.hypot(d.x - padPos.x, d.z - padPos.z) < 28 &&
            agl < 32
          ) {
            d.ammoDrops = MAX_AMMO_DROPS;
            d.battery = Math.min(100, Math.max(45, d.battery + 45));
            d.batteryFailsafe = false;
            d.hull = 100;
            d.damagedMotors = [false, false, false, false];
            gameAudio.playPowerupChime();
            d.lastEvent = hasDamaged
              ? 'РЕМОНТ МОТОРОВ И ПОПОЛНЕНИЕ БК!'
              : `БОЕКОМПЛЕКТ ПОПОЛНЕН (${MAX_AMMO_DROPS}/${MAX_AMMO_DROPS})`;
            d.lastEventTimer = 2.2;
          }

          // Bomber Drop Mode (Space or G in flight releases gravity munition straight down!)
          if (dropTriggered && d.ammoDrops > 0 && d.armingTimer <= 0.45) {
            const bombs = bombsRef.current;
            for (let bi = 0; bi < bombs.length; bi++) {
              if (!bombs[bi].active) {
                bombs[bi].active = true;
                bombs[bi].x = d.x;
                bombs[bi].y = d.y - 0.85;
                bombs[bi].z = d.z;
                bombs[bi].vx = d.vx * 0.65;
                bombs[bi].vy = Math.min(0, d.vy) - 2.0;
                bombs[bi].vz = d.vz * 0.65;
                bombs[bi].age = 0;
                d.ammoDrops -= 1;
                gameAudio.playCrispClick();
                d.lastEvent =
                  d.ammoDrops > 0
                    ? `СБРОС! ОСТАЛОСЬ: ${d.ammoDrops}`
                    : 'СБРОС! БОЕКОМПЛЕКТ ПУСТ — НА БАЗУ';
                d.lastEventTimer = 1.6;
                break;
              }
            }
          }
        }

        // --- Fiber-Optic Spool Mode vs. Radio VTX (+ Relay UAV) Signal Physics ---
        const padDist = Math.hypot(d.x - padPos.x, d.z - padPos.z);
        const isFiberMode = loadout.linkMode === 'fiber';

        if (isFiberMode) {
          // Record thin shimmering physical fiber cable trail back to launch point
          const pts = fiberPtsRef.current;
          const nPts = Math.floor(pts.length / 3);
          if (nPts === 0) {
            pts.push(launchCoords.x, sampleTerrainHeight(launchCoords.x, launchCoords.z, sectorNum) + 1.0, launchCoords.z);
          } else {
            const lx = pts[pts.length - 3];
            const ly = pts[pts.length - 2];
            const lz = pts[pts.length - 1];
            const segD = Math.hypot(d.x - lx, d.y - ly, d.z - lz);
            if (!d.fiberCut && segD >= 8.0) {
              d.fiberCableLengthM += segD;
              if (nPts >= MAX_FIBER_PTS - 1) {
                pts.splice(3, 3); // keep origin anchored to launch point
              }
              pts.push(d.x, Math.max(sampleTerrainHeight(d.x, d.z, sectorNum) + 0.6, d.y - 0.35), d.z);
            }
          }
          // Update dynamic THREE.Line buffer
          const attr = fiberLineGeo.attributes.position as THREE.BufferAttribute;
          const arr = attr.array as Float32Array;
          const countNow = Math.min(MAX_FIBER_PTS - 1, Math.floor(pts.length / 3));
          for (let i = 0; i < countNow; i++) {
            arr[i * 3 + 0] = pts[i * 3 + 0];
            arr[i * 3 + 1] = pts[i * 3 + 1];
            arr[i * 3 + 2] = pts[i * 3 + 2];
          }
          if (!d.fiberCut) {
            arr[countNow * 3 + 0] = d.x;
            arr[countNow * 3 + 1] = d.y - 0.25;
            arr[countNow * 3 + 2] = d.z;
            fiberLineGeo.setDrawRange(0, countNow + 1);
          } else {
            fiberLineGeo.setDrawRange(0, countNow);
          }
          attr.needsUpdate = true;

          // Fiber cable tension snap beyond max spool length (1200 units)
          if (!d.fiberCut && d.fiberCableLengthM > FIBER_MAX_LENGTH_M) {
            d.fiberCut = true;
            fpvAudio.playNetSnap();
            d.lastEvent = 'ОБРЫВ ОПТОВОЛОКНА!';
            d.lastEventTimer = 2.4;
          }

          if (!d.fiberCut) {
            // 100% immunity to terrain signal loss & EW Jamming!
            d.losBlocked = false;
            d.losObstacle = 'none';
            d.lowSignalTree = false;
            d.ewActive = false;
            d.ewStrength = 0;
            d.jammed = false;
            d.gyroDriftDeg = 0;
            d.signal = 100;
            d.linkQuality = 100;
            d.videoInterference = 0;
          } else {
            d.signal = approach(d.signal, 0, 12, dt);
            d.linkQuality = Math.round(d.signal);
            d.videoInterference = 1.0;
            if (d.signal <= 2) detonate('ПОТЕРЯ РАДИОСИГНАЛА');
          }
        } else {
          fiberLineGeo.setDrawRange(0, 0);
          // --- Real-Time Radio VTX Line-of-Sight (Portable Tripod Mast + optional High-Altitude Relay UAV!) ---
          const infNow = infantryRef.current;
          const mastBaseX = infNow.backpackDeployed ? infNow.backpackX : padPos.x;
          const mastBaseZ = infNow.backpackDeployed ? infNow.backpackZ : padPos.z;
          const padGroundY = sampleTerrainHeight(mastBaseX, mastBaseZ, sectorNum);
          const homeAntY = padGroundY + (infNow.backpackDeployed ? 22.0 : 28.0);
          const anchorX = d.relayActive ? d.relayX : mastBaseX;
          const anchorY = d.relayActive ? RELAY_ALTITUDE : homeAntY;
          const anchorZ = d.relayActive ? d.relayZ : mastBaseZ;
          const padDist3D = Math.hypot(
            d.x - anchorX,
            d.y - anchorY,
            d.z - anchorZ,
          );
          const effectiveRangeM = d.relayActive ? 1500 : 1000;

          d.losCheckTimer -= dt;
          if (d.losCheckTimer <= 0) {
            d.losCheckTimer = 0.12;
            let blockedType: 'none' | 'terrain' | 'trees' | 'building' | 'range' = 'none';
            let blocked = false;
            let losPenalty = 0;

            if (padDist3D > 12) {
              _losOrigin.set(d.x, d.y, d.z);
              _losDir
                .set(anchorX - d.x, anchorY - d.y, anchorZ - d.z)
                .divideScalar(padDist3D);
              _raycaster.set(_losOrigin, _losDir);
              _raycaster.near = 2.0;
              _raycaster.far = Math.max(2.5, padDist3D - 3.0);

              if (terrainMeshRef.current) {
                const terrainHits = _raycaster.intersectObject(terrainMeshRef.current, false);
                if (terrainHits.length > 0) {
                  blocked = true;
                  blockedType = 'terrain';
                  losPenalty = Math.max(losPenalty, d.relayActive ? 14 : 42);
                }
              }

              if (losGroupRef.current) {
                const bHits = _raycaster.intersectObject(losGroupRef.current, true);
                if (bHits.length > 0) {
                  blocked = true;
                  if (blockedType === 'none') blockedType = 'building';
                  losPenalty = Math.max(losPenalty, d.relayActive ? 12 : 34);
                }
              }

              let treeHits = 0;
              for (let ti = 0; ti < layout.treeTrunks.length; ti++) {
                const tr = layout.treeTrunks[ti];
                const vx = tr.x - d.x;
                const vz = tr.z - d.z;
                const proj = vx * _losDir.x + vz * _losDir.z;
                if (proj <= 3 || proj >= padDist3D - 8) continue;
                const rayX = d.x + _losDir.x * proj;
                const rayY = d.y + _losDir.y * proj;
                const rayZ = d.z + _losDir.z * proj;
                if (rayY > tr.y + tr.height * 0.92 || rayY < tr.y) continue;
                const dSq = (rayX - tr.x) * (rayX - tr.x) + (rayZ - tr.z) * (rayZ - tr.z);
                const canopyR = tr.radius * 3.1;
                if (dSq < canopyR * canopyR) {
                  treeHits++;
                  if (treeHits >= 4) break;
                }
              }
              if (treeHits >= 2) {
                d.lowSignalTree = true;
                blocked = true;
                if (blockedType === 'none') blockedType = 'trees';
                losPenalty = Math.max(
                  losPenalty,
                  Math.min(d.relayActive ? 12 : 36, treeHits * (d.relayActive ? 3.5 : 8.5)),
                );
              } else {
                d.lowSignalTree = false;
              }
            } else {
              d.lowSignalTree = false;
            }

            if (padDist > effectiveRangeM) {
              blocked = true;
              blockedType = 'range';
              losPenalty = Math.max(losPenalty, (padDist - effectiveRangeM) * 0.22);
            }

            d.losBlocked = blocked;
            d.losObstacle = blockedType;
            (d as unknown as {_losPen: number})._losPen = losPenalty;
          }

          const cachedLosPenalty = ((d as unknown as {_losPen?: number})._losPen ?? 0);
          let sig = 100 - Math.max(0, (padDist - (d.relayActive ? 820 : 520)) * 0.045);
          if (padDist > effectiveRangeM) {
            sig -= (padDist - effectiveRangeM) * 0.16;
          }
          sig -= cachedLosPenalty * (assistOnRef.current ? 0.6 : 1.0);

          let ewAliveCount = 0;
          for (let i = 0; i < targetsRef.current.length; i++) {
            if (targetsRef.current[i].alive && targetsRef.current[i].hasEwJammer) {
              ewAliveCount++;
            }
          }
          d.ewTruckCount = ewAliveCount;
          const mapEwActive = !d.ewCleared && ewAliveCount > 0;

          let maxEw = 0;
          if (mapEwActive) {
            for (let i = 0; i < targetsRef.current.length; i++) {
              const tgt = targetsRef.current[i];
              if (!tgt.alive || !tgt.hasEwJammer) continue;
              const range = tgt.ewRange ?? 180;
              const dx = d.x - tgt.x;
              const dz = d.z - tgt.z;
              const td = Math.hypot(dx, dz);
              if (td < range) {
                const relAngle = Math.atan2(dx, dz) - tgt.rotY;
                const lobeGain = 0.8 + Math.abs(Math.cos(relAngle)) * 0.35;
                maxEw = Math.max(maxEw, Math.min(1, (1 - td / range) * lobeGain));
              }
            }
            for (const j of layout.jammers) {
              const jd = Math.hypot(d.x - j.x, d.z - j.z);
              if (jd < j.range) {
                maxEw = Math.max(maxEw, (1 - jd / j.range) * 0.72);
              }
            }
          }
          d.ewStrength = maxEw;
          d.ewActive = mapEwActive && maxEw > 0.05;
          d.jammed = d.ewActive;
          if (d.ewActive) {
            sig -= maxEw * (assistOnRef.current ? 46 : 78);
            d.gyroDriftDeg =
              Math.sin(t * 7.6) * 34 * maxEw + Math.cos(t * 12.1) * 16 * maxEw;
          } else {
            d.gyroDriftDeg = approach(d.gyroDriftDeg, 0, 8, dt);
          }
          d.signal = THREE.MathUtils.clamp(approach(d.signal, sig, 5.5, dt), 0, 100);
          const targetLq = THREE.MathUtils.clamp(
            d.signal * 0.85 + (d.losBlocked ? -12 : 16) - maxEw * 24,
            0,
            100,
          );
          d.linkQuality = Math.round(approach(d.linkQuality, targetLq, 6, dt));
          d.videoInterference = THREE.MathUtils.clamp(
            Math.max(
              d.ewActive ? maxEw * 0.72 : 0,
              d.losBlocked ? 0.24 : 0,
              padDist > effectiveRangeM
                ? Math.min(0.85, (padDist - effectiveRangeM) / 380)
                : 0,
              Math.max(0, (56 - d.signal) / 56) * 0.92,
            ),
            0,
            1,
          );

          if (d.signal < 24 && !d.landed) {
            d.signalWarnTimer -= dt;
            if (d.signalWarnTimer <= 0) {
              gameAudio.playErrorBuzz();
              d.signalWarnTimer = 1.3;
            }
          }
          if (d.signal <= 2 && padDist > effectiveRangeM + 50) {
            detonate('ПОТЕРЯ РАДИОСИГНАЛА');
          }
        }

        // Battery Fail-Safe: smoothly enter autorotation/glide instead of exploding or freezing!
        if (d.battery <= 0 && !d.batteryFailsafe && !d.landed) {
          d.batteryFailsafe = true;
          d.rthActive = false;
          d.boostTime = 0;
          d.lastEvent = 'РАЗРЯД БАТАРЕИ · АВТОРОТАЦИЯ!';
          d.lastEventTimer = 2.6;
          gameAudio.playErrorBuzz();
        }

        // --- Cinematic 0.25x Pre-Impact Slow-Motion Zoom (1.5s) right before high-speed hit ---
        if (
          d.droneState === 'flying' &&
          !d.landed &&
          !d.descending &&
          d.speed > 16 &&
          d.slowMoTimer <= 0 &&
          d.slowMoCooldown <= 0
        ) {
          for (let i = 0; i < targetsRef.current.length; i++) {
            const tgt = targetsRef.current[i];
            if (!tgt.alive) continue;
            const ty = tgt.kind === 'uav' ? tgt.y : tgt.y + 2.2;
            const tx = tgt.x - d.x;
            const tdy = ty - d.y;
            const tz = tgt.z - d.z;
            const dist = Math.hypot(tx, tdy, tz);
            if (dist < 24 && dist > 1.2) {
              const closing = (tx * d.vx + tdy * d.vy + tz * d.vz) / dist;
              if (closing > 12 && dist / closing <= 0.55) {
                d.slowMoTimer = 1.5;
                d.slowMoCooldown = 3.8;
                break;
              }
            }
          }
        }

        // --- Impact-Only Detonation (speed > 1.0): Swept Target & Anti-Drone Net Collision ---
        const px0 = _vecA.x;
        const py0 = _vecA.y;
        const pz0 = _vecA.z;
        const currentVelMag = Math.hypot(d.vx, d.vy, d.vz);
        d.speed = currentVelMag;
        const holdingAmbushLandKey = Boolean(actions.land || touch.held.land);
        const holdingAmbushGroundKey = Boolean(
          holdingAmbushLandKey ||
            (actions.landAmbushA && (d.throttle <= 0.12 || currentVelMag <= 14.0)),
        );

        if (d.droneState === 'flying' && !d.landed && !d.descending) {
          for (const target of targetsRef.current) {
            if (!target.alive) continue;

            // --- Multi-Layered Anti-Drone Mesh Cage ("Cope Cage") Weak-Spot & Penetration Logic ---
            if (target.hasCopeCage && target.cageIntact) {
              const cageTopY =
                target.kind === 'truck'
                  ? target.y + 5.05
                  : target.kind === 'btr'
                    ? target.y + 4.15
                    : target.kind === 'ifv'
                      ? target.y + 3.85
                      : target.y + 4.75;
              const halfX = target.kind === 'truck' ? 2.1 : 2.4;
              const halfZ = target.kind === 'truck' ? 3.8 : 3.4;

              const crossedRoof =
                py0 >= cageTopY - 0.5 &&
                d.y <= cageTopY + 0.72 &&
                d.vy < -0.5;
              if (crossedRoof) {
                const cosT = Math.cos(-target.rotY);
                const sinT = Math.sin(-target.rotY);
                const lx = (d.x - target.x) * cosT - (d.z - target.z) * sinT;
                const lz = (d.x - target.x) * sinT + (d.z - target.z) * cosT;

                // Tactical Open Gaps: tanks & trucks have open rear overhang (engine deck / cargo entry)!
                const hasRearGap =
                  target.kind === 'apc' ||
                  target.kind === 'btr' ||
                  target.kind === 'ifv' ||
                  target.kind === 'truck';
                const effectiveMaxZ = hasRearGap ? halfZ * 0.44 : halfZ + 0.5;
                const insideMeshRoof =
                  Math.abs(lx) <= halfX + 0.45 &&
                  lz >= -halfZ - 0.4 &&
                  lz <= effectiveMaxZ;

                if (insideMeshRoof) {
                  // Perpendicular impact factor against horizontal mesh roof: 1.0 = vertical dive, 0.0 = grazing
                  const velMag = Math.max(0.1, Math.hypot(d.vx, d.vy, d.vz));
                  const perpFactor = Math.abs(d.vy) / velMag;
                  const canPierceNet =
                    warheadPreset.piercesNets && d.speed >= 22 && perpFactor >= 0.56;

                  if (canPierceNet) {
                    // High-velocity PG-7V HEAT perpendicular hit punches right through the cage!
                    target.cageIntact = false;
                    d.sortiePenetratedNet = true;
                    breakCage(target.id);
                    d.lastEvent = 'ПРОБИТИЕ СЕТКИ ПГ-7В!';
                    d.lastEventTimer = 1.4;
                    for (let sp = 0; sp < 16; sp++) {
                      spawnParticle(
                        'spark',
                        d.x,
                        cageTopY,
                        d.z,
                        (Math.random() - 0.5) * 18,
                        4 + Math.random() * 12,
                        (Math.random() - 0.5) * 18,
                        0.38,
                        0.45,
                      );
                    }
                    // Continue directly into hull hit check below!
                  } else {
                    // Shallow angle, low speed, or non-piercing warhead catches/entangles without detonating target!
                    const curFov =
                      camera instanceof THREE.PerspectiveCamera
                        ? camera.fov
                        : tuning.cameraFov;
                    captureReplaySnapshot(
                      d.x,
                      cageTopY,
                      d.z,
                      d.yaw,
                      d.pitch,
                      d.roll,
                      d.cameraTiltDeg,
                      curFov,
                      d.motorRpmNorm,
                      false,
                      [],
                    );
                    d.droneState = 'entangled';
                    d.entangled = true;
                    d.entangleTimer = 0.55;
                    d.motorCut = true;
                    d.vx *= 0.14;
                    d.vz *= 0.14;
                    d.vy = -1.6;
                    d.shake = 0.95;
                    d.combo = 0;
                    d.lastEvent =
                      perpFactor < 0.56
                        ? 'ЗАПУТАЛСЯ В СЕТКЕ (МАЛЫЙ УГОЛ)'
                        : d.speed < 22
                          ? 'ЗАПУТАЛСЯ В СЕТКЕ (МАЛАЯ СКОРОСТЬ)'
                          : 'ЗАПУТАЛСЯ В СЕТКЕ';
                    d.lastEventTimer = 1.6;
                    fpvAudio.playNetSnap();
                    for (let sp = 0; sp < 14; sp++) {
                      spawnParticle(
                        'spark',
                        d.x,
                        cageTopY,
                        d.z,
                        (Math.random() - 0.5) * 12,
                        2 + Math.random() * 8,
                        (Math.random() - 0.5) * 12,
                        0.35,
                        0.4,
                      );
                    }
                    break;
                  }
                }
              }
            }

            // Swept & real THREE.Box3 hit test matched to each target's exact 3D silhouette
            let hitTarget = false;
            if (target.kind === 'uav') {
              // Real THREE.Box3 hitbox computed directly from the flying UAV group!
              const uGrp = targetGroupRefs.current.get(target.id);
              if (uGrp) {
                uGrp.updateWorldMatrix(true, true);
                _uavHitBox.setFromObject(uGrp);
                _uavHitBox.expandByScalar(1.2);
                _droneSphere.center.set(d.x, d.y, d.z);
                _droneSphere.radius = 1.05;
                hitTarget =
                  _uavHitBox.containsPoint(_droneSphere.center) ||
                  _uavHitBox.intersectsSphere(_droneSphere);
              }
              if (!hitTarget) {
                hitTarget = segmentHitsOrientedBox(
                  px0,
                  py0,
                  pz0,
                  d.x,
                  d.y,
                  d.z,
                  target.x,
                  target.y - 1.8,
                  target.z,
                  target.rotY,
                  6.8,
                  3.6,
                  4.0,
                  1.5,
                );
              }
            } else if (target.kind === 'drone') {
              const dSq = distPointToSegSq3D(
                target.x,
                target.y,
                target.z,
                px0,
                py0,
                pz0,
                d.x,
                d.y,
                d.z,
              );
              hitTarget = dSq <= (target.radius + 1.2) * (target.radius + 1.2);
            } else if (target.kind === 'truck') {
              hitTarget = segmentHitsOrientedBox(
                px0,
                py0,
                pz0,
                d.x,
                d.y,
                d.z,
                target.x,
                target.y,
                target.z,
                target.rotY,
                1.95,
                4.1,
                3.7,
                0.85,
              );
            } else if (
              target.kind === 'apc' ||
              target.kind === 'btr' ||
              target.kind === 'ifv' ||
              target.kind === 'sam_pantsir' ||
              target.kind === 'sam_patriot'
            ) {
              hitTarget = segmentHitsOrientedBox(
                px0,
                py0,
                pz0,
                d.x,
                d.y,
                d.z,
                target.x,
                target.y,
                target.z,
                target.rotY,
                target.kind === 'sam_patriot' ? 2.8 : target.kind === 'apc' ? 2.4 : 2.1,
                target.kind === 'sam_pantsir' || target.kind === 'sam_patriot' ? 4.4 : target.kind === 'ifv' ? 3.2 : 3.8,
                target.kind === 'sam_patriot' ? 4.8 : 4.2,
                0.85,
              );
            } else if (target.kind === 'buggy' || target.kind === 'jeep') {
              hitTarget = segmentHitsOrientedBox(
                px0,
                py0,
                pz0,
                d.x,
                d.y,
                d.z,
                target.x,
                target.y,
                target.z,
                target.rotY,
                target.kind === 'jeep' ? 1.35 : 1.5,
                target.kind === 'jeep' ? 2.25 : 2.5,
                target.kind === 'jeep' ? 2.15 : 2.25,
                0.85,
              );
            } else if (target.kind === 'motorcycle') {
              hitTarget = segmentHitsOrientedBox(
                px0,
                py0,
                pz0,
                d.x,
                d.y,
                d.z,
                target.x,
                target.y,
                target.z,
                target.rotY,
                1.15,
                1.75,
                1.45,
                0.85,
              );
            } else if (target.kind === 'netbarrier') {
              const hitNet = segmentHitsOrientedBox(
                px0,
                py0,
                pz0,
                d.x,
                d.y,
                d.z,
                target.x,
                target.y,
                target.z,
                target.rotY,
                6.4,
                8.4,
                0.65,
                0.55,
              );
              if (hitNet) {
                const curFov =
                  camera instanceof THREE.PerspectiveCamera
                    ? camera.fov
                    : tuning.cameraFov;
                captureReplaySnapshot(
                  d.x,
                  d.y,
                  d.z,
                  d.yaw,
                  d.pitch,
                  d.roll,
                  d.cameraTiltDeg,
                  curFov,
                  d.motorRpmNorm,
                  false,
                  [],
                );
                d.droneState = 'entangled';
                d.entangled = true;
                d.entangleTimer = 0.55;
                d.motorCut = true;
                d.vx *= 0.1;
                d.vz *= 0.1;
                d.vy = -1.8;
                d.shake = 0.9;
                fpvAudio.playNetSnap();
                break;
              }
            } else {
              // barrel / infantry (realistic human height = 1.80 units)
              const h = target.kind === 'barrel' ? 2.6 : 1.82;
              const r = target.kind === 'barrel' ? 2.2 : 0.95;
              hitTarget = segmentHitsCylinder(
                px0,
                py0,
                pz0,
                d.x,
                d.y,
                d.z,
                target.x,
                target.y,
                target.z,
                r,
                h,
              );
            }

            if (hitTarget) {
              const impactSpeed = Math.hypot(d.vx, d.vy, d.vz);
              if (
                impactSpeed > WARHEAD_DETONATION_SPEED_THRESHOLD &&
                !holdingAmbushLandKey
              ) {
                d.speed = impactSpeed;
                const bypassedCage = Boolean(
                  target.hasCopeCage && target.cageIntact,
                );
                detonate('ПРЯМОЕ ПОПАДАНИЕ', d.x, d.y, d.z, {
                  bypassedCage,
                  targetKind: target.kind,
                });
                break;
              }
            }
          }
        }

        // --- Ground / Rooftop Impact: Exact speed > 1.0 detonation threshold (safe touchdown <= 1.0 or holding A/L) ---
        if (
          d.droneState === 'flying' &&
          !d.landed &&
          !d.descending &&
          d.takeoffGraceTimer <= 0
        ) {
          const prevSurfaceY = sampleLandingSurface(
            px0,
            py0,
            pz0,
            sectorNum,
            layout.town?.buildings ?? [],
            activeMapId,
          ).y;
          const touchedSurface =
            agl <= 1.25 || (py0 > prevSurfaceY + 1.0 && d.y <= surface.y + 1.25);
          if (touchedSurface) {
            const impactSpeed = Math.hypot(d.vx, d.vy, d.vz);
            if (d.batteryFailsafe && d.vy > -12.5) {
              // Safe autorotation touchdown after battery depletion!
              d.landed = true;
              d.motorCut = true;
              d.onRooftop = surface.isRooftop;
              landedFlagRef.current = true;
              d.y = surface.y + LANDED_EYE_H;
              d.vx = 0;
              d.vy = 0;
              d.vz = 0;
              d.speed = 0;
              d.roll = 0;
              d.pitch = -0.02;
              gameAudio.playJumpLandingThud();
              d.lastEvent = 'АВТОРОТАЦИЯ ЗАВЕРШЕНА · БАТАРЕЯ 0%';
              d.lastEventTimer = 2.6;
            } else if (
              impactSpeed <= WARHEAD_DETONATION_SPEED_THRESHOLD ||
              holdingAmbushGroundKey
            ) {
              // Gentle touchdown (speed <= 1.0) OR holding Ambush Landing key (A/L/F): land safely without breaking props or exploding!
              d.landed = true;
              d.descending = false;
              d.motorCut = true;
              d.onRooftop = surface.isRooftop;
              landedFlagRef.current = true;
              d.y = surface.y + LANDED_EYE_H;
              d.vx = 0;
              d.vy = 0;
              d.vz = 0;
              d.speed = 0;
              d.roll = 0;
              d.pitch = -0.02;
              d.yawVel = 0;
              d.pitchVel = 0;
              d.rollVel = 0;
              d.landLockTimer = 0.2;
              gameAudio.playJumpLandingThud();
              d.lastEvent = surface.isRooftop
                ? 'МЯГКАЯ ПОСАДКА НА КРЫШУ · МОТОРЫ ВЫКЛ.'
                : 'МЯГКАЯ ПОСАДКА · МОТОРЫ ВЫКЛ.';
              d.lastEventTimer = 2.0;
            } else {
              d.speed = impactSpeed;
              detonate('УДАР О ЗЕМЛЮ', d.x, surface.y + 0.7, d.z);
            }
          }
        }

        // --- Mandatory Solid THREE.Box3 Building, Wall, Roof, Barrier, Substation & Bridge Guardrail Collision ---
        if (
          d.droneState === 'flying' &&
          !d.landed &&
          d.takeoffGraceTimer <= 0 &&
          (cityBuildingColliders.length > 0 || solidColliders.length > 0)
        ) {
          _euler.set(d.pitch, d.yaw, d.roll, 'YXZ');
          _vecForward.set(0, 0, -1).applyEuler(_euler).normalize();
          _dronePosVec.set(d.x, d.y, d.z);
          _prevDroneVec.set(px0, py0, pz0);
          // Warhead nose point 0.95u directly in front of FPV frame
          _droneNoseVec.copy(_dronePosVec).addScaledVector(_vecForward, 0.95);
          _droneSphere.center.copy(_dronePosVec);
          _droneSphere.radius = 0.8;

          // Explicit direct sphere-vs-Box3 pass over EVERY persistent city building Box3 every frame!
          let solidHit = checkSolidCollidersHit(
            _dronePosVec,
            0.8,
            _droneNoseVec,
            _prevDroneVec,
            {ignoreRoofTouch: d.descending},
          );
          if (!solidHit && cityBuildingColliders.length > 0) {
            for (let bi = 0; bi < cityBuildingColliders.length; bi++) {
              const box = cityBuildingColliders[bi];
              const entry = cityBuildingColliderEntries[bi];
              if (!box.intersectsSphere(_droneSphere)) continue;
              if (d.descending && entry?.kind === 'building_wall' && py0 >= box.max.y - 0.5) {
                continue;
              }
              box.clampPoint(_dronePosVec, _vecB);
              solidHit = {
                entry: entry ?? {
                  id: -1,
                  box,
                  kind: 'building_wall',
                  scope: 'city',
                },
                point: _vecB.clone(),
                normal: _vecUp.set(0, 1, 0).clone(),
              };
              break;
            }
          }
          if (solidHit) {
            const impactSpeed = Math.hypot(d.vx, d.vy, d.vz);
            const hx = solidHit.point.x;
            const hy = solidHit.point.y;
            const hz = solidHit.point.z;
            d.x = hx;
            d.y = hy;
            d.z = hz;
            if (
              impactSpeed > WARHEAD_DETONATION_SPEED_THRESHOLD &&
              !holdingAmbushLandKey
            ) {
              // Preserve actual impact speed for BDA telemetry, then zero velocity right after detonation
              d.speed = impactSpeed;
              handleSolidBuildingHit(hx, hy, hz, getConfig('blastRadius') * 1.15, solidHit);
              const reasonRu =
                solidHit.entry.kind === 'barrier'
                  ? 'УДАР О БЕТОННЫЙ БАРЬЕР'
                  : solidHit.entry.kind === 'bridge_rail'
                    ? 'УДАР О МОСТОВОЕ ОГРАЖДЕНИЕ'
                    : solidHit.entry.kind === 'substation'
                      ? 'УДАР О ПОДСТАНЦИЮ'
                      : solidHit.entry.kind === 'refinery_tank'
                        ? 'УДАР О РЕЗЕРВУАР НПЗ'
                        : solidHit.entry.kind === 'refinery_tower'
                          ? 'УДАР О КОЛОННУ НПЗ'
                          : solidHit.entry.kind === 'parked_vehicle'
                            ? 'УДАР ОБ АВТОМОБИЛЬ'
                            : 'СТОЛКНОВЕНИЕ СО ЗДАНИЕМ';
              detonate(reasonRu, hx, hy, hz);
              d.vx = 0;
              d.vy = 0;
              d.vz = 0;
              d.speed = 0;
            } else {
              // Gentle contact (speed <= 1.0) or Ambush Landing key held: safe stop / rooftop touchdown without exploding!
              d.vx = 0;
              d.vy = 0;
              d.vz = 0;
              d.speed = 0;
              if (
                solidHit.entry.isRoof &&
                hy >= solidHit.entry.box.max.y - 0.6
              ) {
                d.landed = true;
                d.descending = false;
                d.motorCut = true;
                d.onRooftop = true;
                landedFlagRef.current = true;
                d.y = solidHit.entry.box.max.y + LANDED_EYE_H;
                d.roll = 0;
                d.pitch = -0.02;
                d.yawVel = 0;
                d.pitchVel = 0;
                d.rollVel = 0;
                d.landLockTimer = 0.2;
                gameAudio.playJumpLandingThud();
                d.lastEvent = 'МЯГКАЯ ПОСАДКА НА КРЫШУ · МОТОРЫ ВЫКЛ.';
                d.lastEventTimer = 2.0;
              } else {
                d.x += solidHit.normal.x * 0.85;
                d.y += solidHit.normal.y * 0.85;
                d.z += solidHit.normal.z * 0.85;
              }
            }
          }
        }

        // --- Natural Forest Obstacles (rocks & logs) ---
        if (
          d.droneState === 'flying' &&
          !d.landed &&
          !d.descending &&
          d.takeoffGraceTimer <= 0
        ) {
          for (let i = 0; i < layout.obstacles.length; i++) {
            const obs = layout.obstacles[i];
            if (obs.kind === 'rock') {
              if (
                segmentHitsCylinder(
                  px0,
                  py0,
                  pz0,
                  d.x,
                  d.y,
                  d.z,
                  obs.x,
                  obs.y,
                  obs.z,
                  obs.radius * 0.95 + 0.65,
                  obs.height + 0.4,
                )
              ) {
                const impactSpeed = Math.hypot(d.vx, d.vy, d.vz);
                if (
                  impactSpeed > WARHEAD_DETONATION_SPEED_THRESHOLD &&
                  !holdingAmbushLandKey
                ) {
                  d.speed = impactSpeed;
                  detonate('СТОЛКНОВЕНИЕ С КАМНЕМ');
                }
                break;
              }
              continue;
            }
            if (obs.kind === 'log') {
              if (
                segmentHitsCylinder(
                  px0,
                  py0,
                  pz0,
                  d.x,
                  d.y,
                  d.z,
                  obs.x,
                  obs.y,
                  obs.z,
                  2.4,
                  1.5,
                )
              ) {
                const impactSpeed = Math.hypot(d.vx, d.vy, d.vz);
                if (
                  impactSpeed > WARHEAD_DETONATION_SPEED_THRESHOLD &&
                  !holdingAmbushLandKey
                ) {
                  d.speed = impactSpeed;
                  detonate('УДАР О БРЕВНО');
                }
                break;
              }
              continue;
            }
            const bounds = getObstacleHitBounds(obs);
            if (
              segmentHitsOrientedBox(
                px0,
                py0,
                pz0,
                d.x,
                d.y,
                d.z,
                obs.x,
                obs.y,
                obs.z,
                obs.rotY,
                bounds.halfX,
                bounds.height,
                bounds.halfZ,
                0.75,
              )
            ) {
              const impactSpeed = Math.hypot(d.vx, d.vy, d.vz);
              if (
                impactSpeed > WARHEAD_DETONATION_SPEED_THRESHOLD &&
                !holdingAmbushLandKey
              ) {
                d.speed = impactSpeed;
                detonate('СТОЛКНОВЕНИЕ С УКРЫТИЕМ');
              }
              break;
            }
          }
        }

        // --- Jammer Towers (swept!) ---
        if (
          d.droneState === 'flying' &&
          !d.landed &&
          !d.descending &&
          d.takeoffGraceTimer <= 0
        ) {
          for (let i = 0; i < layout.jammers.length; i++) {
            const j = layout.jammers[i];
            const jy = sampleTerrainHeight(j.x, j.z, sectorNum);
            if (
              segmentHitsCylinder(
                px0,
                py0,
                pz0,
                d.x,
                d.y,
                d.z,
                j.x,
                jy,
                j.z,
                2.8,
                j.height + 1.5,
              )
            ) {
              detonate('УДАР О ВЫШКУ ГЛУШЕНИЯ');
              break;
            }
          }
        }

        // --- Interactive Training / Slalom Gates Pass-Through Detection ---
        if (
          mapSettings.gatesEnabled &&
          d.droneState === 'flying' &&
          !d.landed &&
          !d.descending
        ) {
          for (let gi = 0; gi < layout.gates.length; gi++) {
            const gate = layout.gates[gi];
            if (gatesPassedRef.current[gate.id]) continue;
            const gDist = Math.hypot(d.x - gate.x, d.y - gate.y, d.z - gate.z);
            if (gDist <= gate.radius + 0.9) {
              markGatePassed(gate.id);
              break;
            }
          }
        }

        // --- Forest Tree Trunks & Branch Clipping Physics (swept!) ---
        if (
          d.droneState === 'flying' &&
          !d.landed &&
          !d.descending &&
          d.takeoffGraceTimer <= 0
        ) {
          for (let i = 0; i < layout.treeTrunks.length; i++) {
            const tr = layout.treeTrunks[i];
            // Skip trunks of trees snapped/toppled by blasts so drones fly cleanly through the gap
            let isSnapped = false;
            for (let si = 0; si < topplingTreesRef.current.length; si++) {
              const tt = topplingTreesRef.current[si];
              if (Math.abs(tt.x - tr.x) < 0.5 && Math.abs(tt.z - tr.z) < 0.5) {
                isSnapped = true;
                break;
              }
            }
            if (isSnapped) continue;
            const outerR = tr.radius * 1.55 + 0.85;
            if (
              segmentHitsCylinder(
                px0,
                py0,
                pz0,
                d.x,
                d.y,
                d.z,
                tr.x,
                tr.y,
                tr.z,
                outerR,
                tr.height * 0.85,
              )
            ) {
              const distFromCenter = Math.hypot(d.x - tr.x, d.z - tr.z);
              const hitUpperBranches = d.y - tr.y > tr.height * 0.42;
              const hitInnerTrunk =
                distFromCenter < tr.radius * 0.72 + 0.35 && !hitUpperBranches;
              const allDamaged = d.damagedMotors.every(Boolean);

              if ((hitInnerTrunk && d.speed >= 28) || allDamaged) {
                detonate('СТОЛКНОВЕНИЕ С ДЕРЕВОМ');
              } else if (d.motorDamageCooldown <= 0) {
                // Clipping branches damages an individual motor & deflects slightly!
                const intactIdx = d.damagedMotors
                  .map((dmg, idx) => (dmg ? -1 : idx))
                  .filter((idx) => idx >= 0);
                if (intactIdx.length > 0) {
                  const chosen =
                    intactIdx[Math.floor(Math.random() * intactIdx.length)];
                  d.damagedMotors[chosen] = true;
                  d.motorDamageCooldown = 0.65;
                  d.shake = 0.65;
                  // Deflect drone cleanly outside branch radius
                  const pushLen = Math.max(0.1, distFromCenter);
                  const nx = (d.x - tr.x) / pushLen;
                  const nz = (d.z - tr.z) / pushLen;
                  d.x = tr.x + nx * (outerR + 0.45);
                  d.z = tr.z + nz * (outerR + 0.45);
                  d.vx = d.vx * 0.55 + nx * 8.0;
                  d.vz = d.vz * 0.55 + nz * 8.0;
                  d.roll += (Math.random() > 0.5 ? 1 : -1) * 0.32;
                  fpvAudio.playBranchClip();
                  spawnParticle(
                    'spark',
                    d.x,
                    d.y,
                    d.z,
                    (Math.random() - 0.5) * 6,
                    2 + Math.random() * 4,
                    (Math.random() - 0.5) * 6,
                    0.3,
                    0.32,
                  );
                  d.lastEvent = `МОТОР ${chosen + 1} ПОВР. (ВЕТКИ!)`;
                  d.lastEventTimer = 1.9;
                }
              }
              break;
            }
          }
        }

        // --- Instanced Forest Boulders Collision ---
        if (
          d.droneState === 'flying' &&
          !d.landed &&
          !d.descending &&
          d.takeoffGraceTimer <= 0
        ) {
          for (let i = 0; i < layout.boulders.length; i++) {
            const bd = layout.boulders[i];
            if (Math.abs(d.x - bd.x) > 8 || Math.abs(d.z - bd.z) > 8) continue;
            const br = bd.scale * 1.18 + 0.55;
            if (
              segmentHitsCylinder(
                px0,
                py0,
                pz0,
                d.x,
                d.y,
                d.z,
                bd.x,
                bd.y,
                bd.z,
                br,
                bd.scale * 1.45,
              )
            ) {
              if (d.speed >= 26) {
                detonate('СТОЛКНОВЕНИЕ С ВАЛУНОМ');
              } else if (d.motorDamageCooldown <= 0) {
                const intactIdx = d.damagedMotors
                  .map((dmg, idx) => (dmg ? -1 : idx))
                  .filter((idx) => idx >= 0);
                if (intactIdx.length > 0) {
                  const chosen =
                    intactIdx[Math.floor(Math.random() * intactIdx.length)];
                  d.damagedMotors[chosen] = true;
                  d.motorDamageCooldown = 0.65;
                  d.vy = Math.max(4.5, d.vy);
                  d.shake = 0.58;
                  fpvAudio.playBranchClip();
                  d.lastEvent = `МОТОР ${chosen + 1} ПОВР. (КАМЕНЬ!)`;
                  d.lastEventTimer = 1.9;
                }
              }
              break;
            }
          }
        }
      }

      // Position camera: either 1st-person FPV nose feed OR 3rd-person inspection orbit camera (T key)
      d.shake = Math.max(0, d.shake - dt * 2.5);
      if (d.thirdPerson) {
        if (frameGroupRef.current) frameGroupRef.current.visible = false;
        if (thirdPersonDroneRef.current) {
          thirdPersonDroneRef.current.visible = true;
          thirdPersonDroneRef.current.position.set(d.x, d.landed ? d.y - 0.95 : d.y, d.z);
          _euler.set(d.landed ? 0 : d.pitch, d.yaw, d.landed ? 0 : d.roll, 'YXZ');
          thirdPersonDroneRef.current.quaternion.setFromEuler(_euler);
        }
        if (d.landed) {
          if (inputRef.current.actions.yawLeft) d.orbitYawOffset += 1.7 * dt;
          if (inputRef.current.actions.yawRight) d.orbitYawOffset -= 1.7 * dt;
          if (inputRef.current.pointer.active && !touchRef.current.usingTouch) {
            d.orbitYawOffset = inputRef.current.pointer.nx * Math.PI * 0.95;
            d.orbitPitchOffset = THREE.MathUtils.clamp(
              0.25 - inputRef.current.pointer.ny * 0.45,
              0.08,
              0.85,
            );
          }
        } else {
          d.orbitYawOffset = approach(d.orbitYawOffset, 0, 3.5, dt);
          d.orbitPitchOffset = approach(d.orbitPitchOffset, 0.24, 3.5, dt);
        }
        const camYaw = d.yaw + d.orbitYawOffset;
        const camDist = d.landed ? 2.85 : 3.6;
        const droneVisualY = d.landed ? d.y - 0.85 : d.y;
        const desiredCamX = d.x + Math.sin(camYaw) * Math.cos(d.orbitPitchOffset) * camDist;
        const desiredCamZ = d.z + Math.cos(camYaw) * Math.cos(d.orbitPitchOffset) * camDist;
        const minCamGroundY = sampleTerrainHeight(desiredCamX, desiredCamZ, sectorNum) + 0.55;
        const desiredCamY = Math.max(
          minCamGroundY,
          droneVisualY + Math.sin(d.orbitPitchOffset) * camDist + (d.landed ? 0.25 : 0.65),
        );
        camera.position.lerp(_vecA.set(desiredCamX, desiredCamY, desiredCamZ), Math.min(1, dt * 12));
        camera.lookAt(d.x, droneVisualY, d.z);
      } else {
        if (thirdPersonDroneRef.current) thirdPersonDroneRef.current.visible = false;
        const dmgVibCount =
          (d.damagedMotors[0] ? 1 : 0) +
          (d.damagedMotors[1] ? 1 : 0) +
          (d.damagedMotors[2] ? 1 : 0) +
          (d.damagedMotors[3] ? 1 : 0);
        const vib = d.landed
          ? 0.003
          : d.droneState === 'flying'
            ? 0.03 + (d.speed / 110) * 0.055 + dmgVibCount * 0.052
            : 0.015;
        const vx = Math.sin(t * 53) * vib + (Math.random() - 0.5) * d.shake * 0.45;
        const vy = Math.cos(t * 47) * vib + (Math.random() - 0.5) * d.shake * 0.45;
        camera.position.set(d.x + vx, d.y + vy, d.z);
        const tiltRad = THREE.MathUtils.degToRad(d.cameraTiltDeg - 18);
        const ewRollJitter = d.ewActive
          ? THREE.MathUtils.degToRad(d.gyroDriftDeg * 0.25)
          : 0;
        _euler.set(d.pitch + tiltRad, d.yaw, d.roll + ewRollJitter, 'YXZ');
        camera.quaternion.setFromEuler(_euler);

        if (frameGroupRef.current) {
          frameGroupRef.current.visible = true;
          frameGroupRef.current.position.copy(camera.position);
          frameGroupRef.current.quaternion.copy(camera.quaternion);
        }
      }

      // Position 3D Operator Ground Control Station (GCS) cockpit around the live FPV monitor aperture (O key)
      const showOperatorGcs =
        d.operatorView &&
        !d.thirdPerson &&
        !d.freeCam &&
        d.droneState === 'flying' &&
        status === 'PLAYING';
      if (operatorGcsRef.current) {
        operatorGcsRef.current.visible = showOperatorGcs;
        if (showOperatorGcs) {
          operatorGcsRef.current.position.copy(camera.position);
          operatorGcsRef.current.quaternion.copy(camera.quaternion);
          // Hide nose warhead pod inside GCS cockpit so the ruggedized monitor aperture stays razor-clear
          if (frameGroupRef.current) frameGroupRef.current.visible = false;
        }
      }

      // Sync live visual ref driving 3rd-person RPM blur discs, camera tilt, GCS transmitter gimbals & LEDs
      droneVisualRef.current.rpmNorm = d.landed ? 0 : d.motorRpmNorm;
      droneVisualRef.current.cameraTiltDeg = d.cameraTiltDeg;
      droneVisualRef.current.ammoDrops = d.ammoDrops;
      droneVisualRef.current.damagedMotors = d.damagedMotors;
      droneVisualRef.current.propwash = d.propwashLevel;
      droneVisualRef.current.pitchInput = d.lastPitchInput;
      droneVisualRef.current.rollInput = d.lastRollInput;
      droneVisualRef.current.yawInput = d.lastYawInput;
      droneVisualRef.current.throttle = d.landed ? 0 : d.throttle;
      droneVisualRef.current.signal = d.signal;
      droneVisualRef.current.ewActive = d.ewActive;

      // Night-Ops IR Illuminator & Laser Pointer (strictly visible ONLY through NVG night-vision optics!)
      const showIr =
        visionMode === 'nvg' &&
        d.irLaserActive &&
        d.droneState === 'flying' &&
        !d.freeCam;
      irBeamObj.visible = showIr;
      if (irConeRef.current) irConeRef.current.visible = showIr;
      if (showIr) {
        camera.getWorldDirection(_vecForward);
        _losOrigin.set(d.x, d.y - 0.18, d.z);
        _raycaster.set(_losOrigin, _vecForward);
        _raycaster.near = 0.8;
        _raycaster.far = 260;
        let hitDist = 260;
        if (terrainMeshRef.current) {
          const th = _raycaster.intersectObject(terrainMeshRef.current, false);
          if (th.length > 0 && th[0].distance < hitDist) hitDist = th[0].distance;
        }
        if (losGroupRef.current) {
          const bh = _raycaster.intersectObject(losGroupRef.current, true);
          if (bh.length > 0 && bh[0].distance < hitDist) hitDist = bh[0].distance;
        }
        // Check nearest forward target/net distance too
        for (let ti = 0; ti < targetsRef.current.length; ti++) {
          const tg = targetsRef.current[ti];
          if (!tg.alive) continue;
          const dx = tg.x - d.x;
          const dy = tg.y + 2.2 - d.y;
          const dz = tg.z - d.z;
          const proj = dx * _vecForward.x + dy * _vecForward.y + dz * _vecForward.z;
          if (proj <= 1 || proj >= hitDist) continue;
          const perpSq = dx * dx + dy * dy + dz * dz - proj * proj;
          const rad = tg.radius + 1.2;
          if (perpSq <= rad * rad) hitDist = proj;
        }
        d.irRangeDistM = Math.round(hitDist);
        const ex = d.x + _vecForward.x * hitDist;
        const ey = d.y - 0.18 + _vecForward.y * hitDist;
        const ez = d.z + _vecForward.z * hitDist;
        const attr = irBeamGeo.attributes.position as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        arr[0] = d.x;
        arr[1] = d.y - 0.18;
        arr[2] = d.z;
        arr[3] = ex;
        arr[4] = ey;
        arr[5] = ez;
        attr.needsUpdate = true;
        if (irDotRef.current) {
          irDotRef.current.visible = hitDist < 258;
          irDotRef.current.position.set(ex, ey, ez);
        }
        if (irConeRef.current) {
          irConeRef.current.position.set(
            d.x + _vecForward.x * 16,
            d.y - 0.18 + _vecForward.y * 16,
            d.z + _vecForward.z * 16,
          );
          irConeRef.current.lookAt(ex, ey, ez);
          irConeRef.current.rotateX(Math.PI / 2);
        }
      } else {
        d.irRangeDistM = 0;
        if (irDotRef.current) irDotRef.current.visible = false;
      }

      // --- Interactive Water Splash on FPV Camera Lens from wet muddy road puddles (Map 1 ONLY) ---
      if (
        activeMapId === 'forest' &&
        d.droneState === 'flying' &&
        !d.landed &&
        activeBiome !== 'winter'
      ) {
        const rDist = distanceToRoadSpline(d.x, d.z, sectorNum, 'forest');
        const gHere = sampleTerrainHeight(d.x, d.z, sectorNum, 'forest');
        const lowPuddle =
          rDist < ROAD_HALF_WIDTH - 0.8 &&
          d.y - gHere < 3.2 &&
          Math.abs(d.speed) > 10;
        if (lowPuddle && d.waterSplashCooldown <= 0) {
          d.waterSplashLevel = Math.min(1.0, d.waterSplashLevel + 0.72);
          d.waterSplashCooldown = 0.65;
          fpvAudio.playWaterSplash();
          for (let wi = 0; wi < 12; wi++) {
            spawnParticle(
              'water',
              d.x + (Math.random() - 0.5) * 3.0,
              gHere + 0.3,
              d.z + (Math.random() - 0.5) * 3.0,
              (Math.random() - 0.5) * 6,
              3.5 + Math.random() * 4.5,
              (Math.random() - 0.5) * 6,
              0.38,
              0.65,
            );
          }
        }
      }
      if (d.waterSplashLevel > 0) {
        // Airspeed rapidly blows droplets off the 14mm FPV lens!
        const clearRate = 0.14 + Math.min(0.65, (d.speed * 3.6) / 140);
        d.waterSplashLevel = Math.max(0, d.waterSplashLevel - clearRate * rawDt);
      }

      // --- Reconnaissance Laser Designator & Allied Artillery Fire Support (hold B for 3.0s) ---
      const canDesignateArty =
        activeSquadSlotRef.current === 0 || loadout.warhead === 'bomber';
      const holdingB = Boolean(inputRef.current?.actions?.designateArtillery);
      const designatingNow =
        status === 'PLAYING' &&
        d.droneState === 'flying' &&
        !d.freeCam &&
        canDesignateArty &&
        holdingB &&
        d.artilleryCooldown <= 0;

      artyBeamObj.visible = designatingNow;
      if (designatingNow) {
        camera.getWorldDirection(_vecForward);
        let aimX = d.x + _vecForward.x * 420;
        let aimY = Math.max(0, sampleTerrainHeight(aimX, d.z + _vecForward.z * 420, sectorNum));
        let aimZ = d.z + _vecForward.z * 420;
        let aimLabel = '';
        let bestDot = 0.94;

        // First raycast terrain for exact surface intersection
        _losOrigin.set(d.x, d.y, d.z);
        _raycaster.set(_losOrigin, _vecForward);
        _raycaster.near = 2.0;
        _raycaster.far = 750;
        if (terrainMeshRef.current) {
          const th = _raycaster.intersectObject(terrainMeshRef.current, false);
          if (th.length > 0) {
            aimX = th[0].point.x;
            aimY = th[0].point.y;
            aimZ = th[0].point.z;
          }
        }
        // Snap onto any enemy vehicle, bridge, or bunker inside crosshair cone!
        for (let ti = 0; ti < targetsRef.current.length; ti++) {
          const tg = targetsRef.current[ti];
          if (!tg.alive || tg.kind === 'uav' || tg.kind === 'drone') continue;
          const dx = tg.x - d.x;
          const dy = tg.y + 2.0 - d.y;
          const dz = tg.z - d.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < 10 || dist > 650) continue;
          const dot = (dx * _vecForward.x + dy * _vecForward.y + dz * _vecForward.z) / dist;
          if (dot > bestDot) {
            bestDot = dot;
            aimX = tg.x;
            aimY = tg.y + 2.0;
            aimZ = tg.z;
            aimLabel = TARGET_LABELS_RU[tg.kind];
          }
        }

        const attr = artyBeamGeo.attributes.position as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        arr[0] = d.x;
        arr[1] = d.y - 0.14;
        arr[2] = d.z;
        arr[3] = aimX;
        arr[4] = aimY;
        arr[5] = aimZ;
        attr.needsUpdate = true;
        if (artyDotRef.current) {
          artyDotRef.current.visible = true;
          artyDotRef.current.position.set(aimX, aimY + 0.6, aimZ);
        }

        d.artilleryActive = true;
        d.artilleryTargetLabel = aimLabel || 'Сектор';
        d.artilleryProgress = Math.min(1, d.artilleryProgress + rawDt / ARTILLERY_HOLD_SEC);
        d.artilleryTickTimer -= rawDt;
        if (d.artilleryTickTimer <= 0) {
          d.artilleryTickTimer = 0.28 - d.artilleryProgress * 0.14;
          fpvAudio.playLaserLockTick(d.artilleryProgress);
        }
        if (d.artilleryProgress >= 1) {
          launchArtilleryBarrage(aimX, aimY, aimZ, d.artilleryTargetLabel);
          if (artyDotRef.current) artyDotRef.current.visible = false;
        }
      } else {
        d.artilleryActive = false;
        d.artilleryProgress = Math.max(0, d.artilleryProgress - rawDt * 1.6);
        if (artyDotRef.current) artyDotRef.current.visible = false;
      }

      // Numerical Predictive 3D Ballistic Drop Ring (matches gravity + air drag + vehicle/terrain height!)
      if (dropReticleRef.current) {
        if (d.droneState === 'flying' && !d.landed && !d.descending && d.ammoDrops > 0) {
          let sx = d.x;
          let sy = d.y - 0.85;
          let sz = d.z;
          let svx = d.vx * 0.65;
          let svy = Math.min(0, d.vy) - 2.0;
          let svz = d.vz * 0.65;
          const stepDt = 0.08;
          let lockedTarget = false;
          let impactY = sampleTerrainHeight(sx, sz, sectorNum);

          for (let step = 0; step < 55; step++) {
            const spd = Math.hypot(svx, svy, svz);
            const drag = BOMB_DRAG_COEFF * spd;
            svx -= svx * drag * stepDt;
            svz -= svz * drag * stepDt;
            svy -= (BOMB_GRAVITY + svy * drag) * stepDt;
            sx += svx * stepDt;
            sy += svy * stepDt;
            sz += svz * stepDt;

            const gh = sampleTerrainHeight(sx, sz, sectorNum);
            let hitVehicleY = -999;
            for (let ti = 0; ti < targetsRef.current.length; ti++) {
              const tg = targetsRef.current[ti];
              if (!tg.alive || tg.kind === 'uav') continue;
              const hDist = Math.hypot(sx - tg.x, sz - tg.z);
              if (hDist <= tg.radius + 1.4 && sy <= tg.y + 4.4) {
                hitVehicleY = Math.max(hitVehicleY, tg.y + 3.2);
                lockedTarget = true;
              }
            }
            if (hitVehicleY > -900) {
              impactY = hitVehicleY;
              break;
            }
            if (sy <= gh + 0.35) {
              impactY = gh;
              break;
            }
          }
          d.dropReticleLocked = lockedTarget;
          dropReticleRef.current.visible = false;
          void impactY;
          if (dropReticleMatRef.current) {
            dropReticleMatRef.current.color.set('#f59e0b');
          }
        } else {
          d.dropReticleLocked = false;
          dropReticleRef.current.visible = false;
        }
      }

      if (camera instanceof THREE.PerspectiveCamera) {
        const speedNorm = THREE.MathUtils.clamp((d.speed - 14) / 36, 0, 1);
        const targetFov = d.operatorView
          ? aspect < 1
            ? 104
            : 96
          : d.slowMoTimer > 0
            ? Math.max(58, portraitBaseFov - 26)
            : d.landed
              ? portraitBaseFov - 6
              : portraitBaseFov +
                speedNorm *
                  getConfig('boostFovAdd') *
                  (d.boostTime > 0 ? 1.15 : 0.72);
        camera.fov = approach(camera.fov, targetFov, d.slowMoTimer > 0 ? 5.5 : 7, rawDt);
        camera.updateProjectionMatrix();
      }

      // Blackbox Flight Telemetry Recorder: log coordinates, throttle & speed every 0.25s throughout the sortie!
      if (d.droneState === 'flying') {
        blackboxTimerRef.current += rawDt;
        if (blackboxTimerRef.current >= 0.25) {
          blackboxTimerRef.current = 0;
          blackboxRef.current.push({
            x: Math.round(d.x * 10) / 10,
            y: Math.round(d.y * 10) / 10,
            z: Math.round(d.z * 10) / 10,
            throttle: Math.round(d.throttle * 100),
            speedKmh: Math.round(d.speed * 3.6),
            t: Math.round(d.flightDurationSec * 10) / 10,
          });
          if (blackboxRef.current.length > 420) {
            blackboxRef.current.shift();
          }
        }
      }

      // Record time-stamped pose & moving target tracks while actively airborne (skip stationary ambush frames!)
      if (d.droneState === 'flying' && !d.landed) {
        flightTimeRef.current += rawDt;
        const nowT = flightTimeRef.current;
        const hist = flightHistoryRef.current;
        hist.push({
          t: nowT,
          x: d.x,
          y: d.y,
          z: d.z,
          pitch: d.pitch,
          yaw: d.yaw,
          roll: d.roll,
          fov: camera instanceof THREE.PerspectiveCamera ? camera.fov : tuning.cameraFov,
          tiltDeg: d.cameraTiltDeg,
          rpmNorm: d.motorRpmNorm,
        });
        const cutoff = nowT - (REPLAY_WINDOW_SEC + 0.6);
        while (hist.length > MAX_REPLAY_SAMPLES || (hist.length > 2 && hist[0].t < cutoff)) {
          hist.shift();
        }

        // Snapshot moving targets (convoy vehicles & UAVs) so replay shows them moving smoothly before impact!
        const tHist = targetHistoryRef.current;
        for (let ti = 0; ti < targetsRef.current.length; ti++) {
          const tg = targetsRef.current[ti];
          if (!tg.alive) continue;
          const isMoving =
            tg.splineT !== undefined ||
            (tg.patrolRadius !== undefined && tg.patrolSpeed !== undefined) ||
            (tg.lineAxis !== undefined && tg.lineSpeed !== undefined);
          if (!isMoving) continue;
          let arr = tHist.get(tg.id);
          if (!arr) {
            arr = [];
            tHist.set(tg.id, arr);
          }
          arr.push({t: nowT, x: tg.x, y: tg.y, z: tg.z, rotY: tg.rotY});
          while (arr.length > MAX_REPLAY_SAMPLES || (arr.length > 2 && arr[0].t < cutoff)) {
            arr.shift();
          }
        }
      }
    }

    // Throttled OSD & mini-radar telemetry (~25 Hz during replay for silky progress bar, ~15 Hz in flight)
    d.hudTimer += rawDt;
    if (d.hudTimer >= (d.droneState === 'replay' ? 0.04 : 0.065)) {
      d.hudTimer = 0;
      const groundHere = sampleTerrainHeight(d.x, d.z, sectorNum, activeMapId);
      let nearTargetDist = 999;
      const markers: TargetMarker2D[] = [];
      const radarBlips: RadarBlip[] = [];
      let targetsLeft = 0;
      let targetsTotal = 0;
      let infantryLeft = 0;
      let uavsLeft = 0;

      camera.getWorldDirection(_vecForward);
      _vecRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
      _vecUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
      const cosY = Math.cos(d.yaw);
      const sinY = Math.sin(d.yaw);

      const pushRadar = (
        id: number,
        wx: number,
        wz: number,
        kind: RadarBlip['kind'],
        alerted?: boolean,
      ) => {
        const dx = wx - d.x;
        const dz = wz - d.z;
        const dist = Math.hypot(dx, dz);
        if (dist > RADAR_RANGE && kind !== 'pad') return;
        const rx = (dx * cosY - dz * sinY) / RADAR_RANGE;
        const ry = (dx * sinY + dz * cosY) / RADAR_RANGE;
        const len = Math.hypot(rx, ry);
        const clampK = len > 0.92 ? 0.92 / len : 1;
        radarBlips.push({id, x: rx * clampK, y: ry * clampK, kind, alerted});
      };

      pushRadar(9999, padPos.x, padPos.z, 'pad');
      for (const j of layout.jammers) {
        pushRadar(9000 + j.id, j.x, j.z, 'jammer');
      }

      const markerCandidates: Array<TargetMarker2D & {sortDist: number}> = [];
      for (const tgt of targetsRef.current) {
        if (tgt.required) targetsTotal++;
        if (!tgt.alive) continue;
        if (tgt.required) targetsLeft++;
        if (tgt.kind === 'infantry') infantryLeft++;
        if (tgt.kind === 'uav') uavsLeft++;

        pushRadar(tgt.id, tgt.x, tgt.z, tgt.kind, tgt.alerted);

        const dist = Math.hypot(tgt.x - d.x, tgt.y + 1.8 - d.y, tgt.z - d.z);
        if (tgt.required && dist < nearTargetDist) nearTargetDist = dist;

        if (tgt.kind === 'barrel' && dist > 85) continue;
        if (tgt.kind === 'infantry' && dist > 95) continue;
        if (dist > 380 && tgt.kind !== 'uav') continue;

        _vecB.set(tgt.x - d.x, tgt.y + 2.2 - d.y, tgt.z - d.z);
        const inFront = _vecB.dot(_vecForward) > 0;
        _projVec.set(tgt.x, tgt.y + 2.2, tgt.z).project(camera);

        let sx = (_projVec.x * 0.5 + 0.5) * 100;
        let sy = (-_projVec.y * 0.5 + 0.5) * 100;
        if (!inFront) {
          if (tgt.kind === 'infantry' || tgt.kind === 'barrel') continue;
          sx = _vecB.dot(_vecRight) >= 0 ? 95 : 5;
          sy = THREE.MathUtils.clamp(50 - _vecB.dot(_vecUp) * 1.5, 18, 86);
        } else {
          sx = THREE.MathUtils.clamp(sx, 5, 95);
          sy = THREE.MathUtils.clamp(sy, 14, 88);
        }

        markerCandidates.push({
          id: tgt.id,
          kind: tgt.kind,
          required: tgt.required,
          screenX: sx,
          screenY: sy,
          distance: Math.round(dist),
          inFront,
          locked:
            tgt.required &&
            dist <= getConfig('blastRadius') * payloadPreset.blastMultiplier * 1.45,
          hasCage: Boolean(tgt.hasCopeCage && tgt.cageIntact),
          sortDist: dist,
        });
      }

      markerCandidates.sort((a, b) => a.sortDist - b.sortDist);
      for (let i = 0; i < Math.min(11, markerCandidates.length); i++) {
        const c = markerCandidates[i];
        markers.push({
          id: c.id,
          kind: c.kind,
          required: c.required,
          screenX: c.screenX,
          screenY: c.screenY,
          distance: c.distance,
          inFront: c.inFront,
          locked: c.locked,
          hasCage: c.hasCage,
        });
      }

      const heading =
        (((-THREE.MathUtils.radToDeg(d.yaw)) % 360) + 360) % 360;
      const toHomeDx = padPos.x - d.x;
      const toHomeDz = padPos.z - d.z;
      const homeAbsYaw = Math.atan2(-toHomeDx, -toHomeDz);
      const relHomeRad =
        THREE.MathUtils.euclideanModulo(
          d.yaw - homeAbsYaw + Math.PI,
          Math.PI * 2,
        ) - Math.PI;
      const homeAngleDeg = Math.round(THREE.MathUtils.radToDeg(relHomeRad));
      const batteryMahMax =
        loadout.battery === 'endurance'
          ? 4500
          : loadout.battery === 'sprint'
            ? 2600
            : 3200;
      const batteryMahUsed = Math.round(
        batteryMahMax * (1 - d.battery / 100),
      );
      const boostPct =
        d.boostTime > 0
          ? 100
          : Math.round(
              (1 -
                Math.min(1, d.boostCooldown / getConfig('boostCooldownSeconds'))) *
                100,
            );

      // Project Optical Target Lock target into 2D screen space for the green [TARGET LOCKED] box
      let cvInFront = false;
      let cvScreenX = 50;
      let cvScreenY = 50;
      let cvBoxSizePct = 8;
      if (d.cvLockedTargetId >= 0) {
        const lt = targetsRef.current.find(
          (tg) => tg.id === d.cvLockedTargetId && tg.alive,
        );
        if (lt) {
          const ty = lt.kind === 'uav' || lt.kind === 'drone' ? lt.y : lt.y + 2.0;
          _vecB.set(lt.x - d.x, ty - d.y, lt.z - d.z);
          cvInFront = _vecB.dot(_vecForward) > 0;
          if (cvInFront) {
            _projVec.set(lt.x, ty, lt.z).project(camera);
            cvScreenX = THREE.MathUtils.clamp((_projVec.x * 0.5 + 0.5) * 100, 6, 94);
            cvScreenY = THREE.MathUtils.clamp((-_projVec.y * 0.5 + 0.5) * 100, 10, 90);
            const distNow = Math.max(8, _vecB.length());
            cvBoxSizePct = THREE.MathUtils.clamp(220 / distNow + 4.5, 5.5, 16);
          }
        }
      }
      d.cvInFront = cvInFront;
      d.cvScreenX = cvScreenX;
      d.cvScreenY = cvScreenY;
      d.cvBoxSizePct = cvBoxSizePct;

      const squadSlots: SquadSlotSummary[] = squadRef.current.map((sd) => {
        const activeThis = sd.slot === activeSquadSlotRef.current;
        const dmgs = activeThis ? d.damagedMotors : sd.damagedMotors;
        return {
          slot: sd.slot,
          roleShort: sd.roleShort,
          warheadShort:
            WARHEAD_PRESETS.find((w) => w.id === sd.warhead)?.shortLabel ?? 'БЧ',
          status: sd.status,
          battery: Math.round(activeThis ? d.battery : sd.battery),
          ammoDrops: activeThis ? d.ammoDrops : sd.ammoDrops,
          damagedCount:
            (dmgs[0] ? 1 : 0) +
            (dmgs[1] ? 1 : 0) +
            (dmgs[2] ? 1 : 0) +
            (dmgs[3] ? 1 : 0),
        };
      });

      onTelemetry({
        speedKmh: Math.round(d.speed * 3.6),
        verticalSpeed: Math.round(d.vy * 10) / 10,
        altitude: Math.max(0, Math.round(d.y - groundHere)),
        distanceFromPad: Math.round(Math.hypot(d.x - padPos.x, d.z - padPos.z)),
        cameraTiltDeg: Math.round(d.cameraTiltDeg),
        battery: Math.round(d.battery),
        batteryVoltage: Math.round(d.batteryVoltage * 10) / 10,
        batteryRestVoltage: Math.round(d.batteryRestVoltage * 10) / 10,
        batterySagV: Math.round(d.batterySagV * 10) / 10,
        batteryMahUsed,
        batteryMahMax,
        currentDrawA: d.landed ? 0.2 : d.currentDrawA,
        propwashLevel: Math.round(d.propwashLevel * 100) / 100,
        groundEffectActive: d.groundEffectActive,
        homeAngleDeg,
        ammoDrops: d.ammoDrops,
        maxAmmoDrops: MAX_AMMO_DROPS,
        ambushStreak: d.ambushStreak,
        bestAmbushStreak: d.bestAmbushStreak,
        hull: Math.round(d.hull),
        signal: Math.round(d.signal),
        linkQuality: Math.round(d.linkQuality),
        losBlocked: d.losBlocked,
        losObstacle: d.losObstacle,
        videoInterference: Math.round(d.videoInterference * 100) / 100,
        lowSignalTree: d.lowSignalTree,
        jammed: d.jammed,
        ewActive: d.ewActive,
        ewStrength: Math.round(d.ewStrength * 100) / 100,
        ewCleared: d.ewCleared,
        ewTruckCount: d.ewTruckCount,
        gyroDriftDeg: Math.round(d.gyroDriftDeg),
        enemyDroneLock: d.enemyDroneLock,
        enemyDroneDist: d.enemyDroneDist,
        missionStatus: d.missionStatus,
        missionProgress: d.missionProgress,
        missionObjectiveText: isCampaign ? activeMission.objectiveShort : '',
        missionTimeLeft: Math.round(d.missionTimeLeft),
        boostCharge: boostPct,
        boosting: d.boostTime > 0,
        dronesLeft: -1,
        dronesLost: d.dronesLost,
        kills: d.kills,
        wave: d.wave,
        targetsLeft,
        targetsTotal,
        infantryLeft,
        uavsLeft,
        combo: d.combo,
        nearTargetDist: nearTargetDist < 900 ? Math.round(nearTargetDist) : 0,
        lockedOn:
          nearTargetDist <=
          getConfig('blastRadius') *
            payloadPreset.blastMultiplier *
            (assistOnRef.current ? 1.5 : 1.28),
        pointerLocked: Boolean(inputRef.current?.pointer?.locked),
        landed: d.landed,
        descending: d.descending,
        onRooftop: d.onRooftop,
        motorCut: d.motorCut,
        canLand: !d.landed && !d.descending,
        ambushActive: d.ambushBonusTimer > 0,
        underFire: d.underFireTimer > 0,
        hitFlash: d.hitFlash,
        hiddenInCover: d.hiddenInCover,
        flightMode: loadout.flightMode,
        visionMode,
        thirdPerson: d.thirdPerson,
        operatorView: d.operatorView,
        freeCam: d.freeCam,
        slowMo: d.slowMoTimer > 0,
        rthActive: d.rthActive,
        batteryFailsafe: d.batteryFailsafe,
        damagedMotors: [...d.damagedMotors] as [boolean, boolean, boolean, boolean],
        warhead: loadout.warhead,
        linkMode: loadout.linkMode,
        fiberCableLengthM: Math.round(d.fiberCableLengthM),
        fiberCableMaxM: FIBER_MAX_LENGTH_M,
        fiberCut: d.fiberCut,
        relayActive: d.relayActive,
        relayDistM: d.relayActive
          ? Math.round(Math.hypot(d.x - d.relayX, d.z - d.relayZ))
          : 0,
        irLaserActive: d.irLaserActive,
        irRangeDistM: d.irRangeDistM,
        sandboxCount: sandboxCountRef.current,
        cvLocked: d.cvLockedTargetId >= 0,
        cvTargetLabel: d.cvTargetLabel,
        cvTargetDistM: d.cvTargetDistM,
        cvScreenX,
        cvScreenY,
        cvBoxSizePct,
        cvInFront,
        cvEwAssist: d.cvEwAssist,
        activeSquadSlot: activeSquadSlotRef.current,
        squadSlots,
        artilleryActive: d.artilleryActive,
        artilleryProgress: Math.round(d.artilleryProgress * 100) / 100,
        artilleryTargetLabel: d.artilleryTargetLabel,
        artilleryCooldownSec: Math.ceil(d.artilleryCooldown),
        artilleryIncoming: d.artilleryIncoming,
        artilleryCanUse:
          activeSquadSlotRef.current === 0 || loadout.warhead === 'bomber',
        waterSplashLevel: Math.round(d.waterSplashLevel * 100) / 100,
        arvActive: anyArvAlive,
        arvStateLabel: arvStatusLabel,
        radioSubtitle: d.radioSubtitle,
        radioContract: d.contract ? {...d.contract} : null,
        playerMode: infantryRef.current.mode,
        infantrySlot: infantryRef.current.slot,
        infantryStance: infantryRef.current.stance,
        infantryHp: Math.round(infantryRef.current.hp),
        infantryMaxHp: infantryRef.current.maxHp,
        m4Ammo: infantryRef.current.m4Ammo,
        m4MaxAmmo: infantryRef.current.m4MaxAmmo,
        m4Reloading: infantryRef.current.reloading,
        assemblyProgress: Math.round(infantryRef.current.assemblyProgress * 100) / 100,
        assemblyStageLabel: '',
        backpackDeployed: infantryRef.current.backpackDeployed,
        backpackDistM: Math.round(
          Math.hypot(
            infantryRef.current.x - infantryRef.current.backpackX,
            infantryRef.current.z - infantryRef.current.backpackZ,
          ),
        ),
        operatorUnderFire: infantryRef.current.operatorUnderFireTimer > 0,
        canInteractBackpack: false,
        backpackBuild,
        dronesLaunchedCount: infantryRef.current.dronesLaunchedCount,
        sortieToast: infantryRef.current.sortieToast,
        motorRpmNorm: Math.round(d.motorRpmNorm * 100) / 100,
        dropReticleLocked: d.dropReticleLocked,
        gatesPassed: Object.keys(gatesPassedRef.current).length,
        gatesTotal: mapSettings.gatesEnabled ? layout.gates.length : 0,
        entangled: d.entangled,
        lastEvent: d.lastEventTimer > 0 ? d.lastEvent : '',
        markers,
        radarBlips,
        droneState: d.droneState,
        replayProgress: d.replayProgress,
        replayCamMode: replayDataRef.current.camMode,
        replayPaused: replayDataRef.current.paused,
        replaySpeed: replayDataRef.current.speed,
        hasReplay: replayDataRef.current.samples.length >= 2,
        blackboxPath:
          d.droneState === 'summary' || d.droneState === 'replay'
            ? blackboxRef.current
            : [],
        summary: d.summary,
        countdownText:
          d.droneState === 'countdown'
            ? d.countdownTimer > 0.78
              ? '3'
              : d.countdownTimer > 0.38
                ? '2'
                : '1'
            : '',
        pitchDeg: Math.round(THREE.MathUtils.radToDeg(d.pitch)),
        rollDeg: Math.round(THREE.MathUtils.radToDeg(d.roll)),
        headingDeg: Math.round((heading + d.gyroDriftDeg + 360) % 360),
        throttlePct: Math.round(d.throttle * 100),
      });
    }
  });

  const fogScaleTotal = mapSettings.fogScale * todPreset.fogScale;
  const isRaining = mapSettings.weather === 'rain';
  const isDenseFog = mapSettings.weather === 'fog';
  const activeFogColor =
    visionMode === 'thermal'
      ? '#0a1018'
      : visionMode === 'nvg'
        ? '#112a1c'
        : isRaining
          ? '#7c8994'
          : isDenseFog
            ? '#98a5b0'
            : (todPreset.fogColorOverride ?? sectorTheme.fogColor);
  const activeSkyZenith = todPreset.skyZenithOverride ?? sectorTheme.skyZenith;
  const activeSkyHorizon = todPreset.skyHorizonOverride ?? sectorTheme.skyHorizon;
  const activeSunColor = todPreset.sunColorOverride ?? sectorTheme.sunColor;
  const activeHemiSky = todPreset.hemiSkyOverride ?? sectorTheme.hemiSkyColor;
  const activeHemiGround = todPreset.hemiGroundOverride ?? sectorTheme.hemiGroundColor;
  const nextGateId =
    layout.gates.find((g) => !gatesPassedMask[g.id])?.id ?? -1;

  if (gameState.status === 'START') {
    return (
      <group>
        <MenuHeroScene inputRef={inputRef} />
        {graphicsQuality !== 'low' && (
          <EffectComposer multisampling={0}>
            <Bloom
              mipmapBlur
              luminanceThreshold={0.78}
              intensity={0.48}
              radius={0.48}
            />
            <Vignette eskil={false} offset={0.22} darkness={0.56} />
            <Noise opacity={0.055} />
          </EffectComposer>
        )}
      </group>
    );
  }

  return (
    <group>
      <SkyDome
        zenith={activeSkyZenith}
        horizon={activeSkyHorizon}
        sunColor={activeSunColor}
        visionMode={visionMode}
        weather={mapSettings.weather}
      />
      <fogExp2
        attach="fog"
        args={[
          activeFogColor,
          visionMode === 'thermal'
            ? 0.0008 * mapSettings.fogScale
            : isDenseFog
              ? 0.0032 * mapSettings.fogScale
              : isRaining
                ? 0.0011 * fogScaleTotal
                : 0.0006 * fogScaleTotal,
        ]}
      />

      <ambientLight
        color={
          visionMode === 'nvg'
            ? '#86efac'
            : visionMode === 'thermal'
              ? '#334155'
              : isRaining
                ? '#c7d2dc'
                : sectorTheme.ambientColor
        }
        intensity={Math.max(
          1.5,
          sectorTheme.ambientIntensity *
            todPreset.ambientScale *
            (visionMode === 'nvg' ? 1.45 : isRaining ? 0.96 : 1.0),
        )}
      />
      <directionalLight
        ref={sunLightRef}
        color={
          visionMode === 'nvg'
            ? '#4ade80'
            : isRaining
              ? '#cbd5e1'
              : activeSunColor
        }
        intensity={Math.max(
          3.0,
          sectorTheme.sunIntensity *
            todPreset.sunScale *
            (visionMode === 'thermal' ? 0.6 : isRaining ? 0.85 : 1.0),
        )}
        position={sectorTheme.sunPos}
        castShadow={graphicsQuality !== 'low' && visionMode !== 'thermal' && !isDenseFog}
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={10}
        shadow-camera-far={1600}
        shadow-camera-left={-600}
        shadow-camera-right={600}
        shadow-camera-top={600}
        shadow-camera-bottom={-600}
        shadow-bias={-0.00035}
        shadow-normalBias={0.08}
      />
      {/* Cool opposite atmospheric rim/bounce directional fill light (no shadow cost) */}
      <directionalLight
        color={visionMode === 'nvg' ? '#34d399' : '#9dc0e6'}
        intensity={visionMode === 'thermal' ? 0.25 : 0.72}
        position={[-sectorTheme.sunPos[0] * 0.7, 72, -sectorTheme.sunPos[2] * 0.7]}
        castShadow={false}
      />
      <hemisphereLight
        color={
          visionMode === 'nvg'
            ? '#4ade80'
            : isRaining
              ? '#8fa0ad'
              : activeHemiSky
        }
        groundColor={
          visionMode === 'thermal'
            ? '#0f172a'
            : visionMode === 'nvg'
              ? '#064e3b'
              : activeHemiGround
        }
        intensity={sectorTheme.hemiIntensity}
      />

      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[1250, 0.5, 1250]} position={[0, -0.5, 0]} />
      </RigidBody>

      {/* Completely Separate Keyed Map Geometry (unmounts & disposes old map completely on switch!) */}
      {activeMapId === 'forest' ? (
        <ForestTerrain
          key={`terrain-forest-${sectorNum}-${activeBiome}`}
          sector={sectorNum}
          theme={sectorTheme}
          biome={activeBiome}
          visionMode={visionMode}
          weather={mapSettings.weather}
          terrainMeshRef={terrainMeshRef}
        />
      ) : activeMapId === 'refinery' ? (
        <RefineryGround
          key={`terrain-refinery-${sectorNum}-${activeBiome}`}
          sector={sectorNum}
          biome={activeBiome}
          visionMode={visionMode}
          terrainMeshRef={terrainMeshRef}
        />
      ) : (
        <CityGround
          key={`terrain-city-${sectorNum}-${activeBiome}`}
          sector={sectorNum}
          biome={activeBiome}
          visionMode={visionMode}
          terrainMeshRef={terrainMeshRef}
        />
      )}

      {/* LOS / Building Occlusion Group */}
      <group ref={losGroupRef}>
        {activeMapId === 'city' && layout.town && (
          <TownSectorMesh
            key={`city-sector-${sectorNum}-${activeBiome}`}
            town={layout.town}
            biome={activeBiome}
            visionMode={visionMode}
            timeOfDay={mapSettings.timeOfDay}
            brokenBarrierMask={brokenBarrierMask}
            wallBreaches={wallBreachesState}
            buildingDamage={buildingDamageState}
            skylineFires={skylineFiresState}
            carvedSections={carvedSectionsState}
          />
        )}
        {activeMapId === 'refinery' && layout.refinery && (
          <RefinerySectorMesh
            key={`refinery-sector-${sectorNum}-${activeBiome}`}
            refinery={layout.refinery}
            visionMode={visionMode}
          />
        )}
        {layout.obstacles.map((obs) => (
          <ObstacleMesh
            key={obs.id}
            obs={obs}
            mats={sharedMats}
            sector={sectorNum}
          />
        ))}
      </group>

      {/* MAP 1 ONLY: True Terrain-Deformed Zig-Zag Trenches (y=-2.2), 4000 Instanced 3D Grass Blades, Live & Dead Trees */}
      {activeMapId === 'forest' && (
        <>
          <TrenchTerrainDeformedPatch
            key={`trench-patch-${sectorNum}-${activeBiome}`}
            sector={sectorNum}
            biome={activeBiome}
            visionMode={visionMode}
          />
          <TrenchNetworkMesh
            key={`trenches-${sectorNum}`}
            trenches={layout.trenches}
            visionMode={visionMode}
          />
          <DenseGrassInstancedField
            key={`dense-grass-${sectorNum}-${activeBiome}`}
            sector={sectorNum}
            biome={activeBiome}
            visionMode={visionMode}
          />
          <ForestInstancedField
            key={`forest-props-${sectorNum}-${activeBiome}`}
            pineTrees={layout.pineTrees}
            oakTrees={layout.oakTrees}
            birchTrees={layout.birchTrees}
            shrubs={layout.shrubs}
            fallenLogs={layout.fallenLogs}
            boulders={layout.boulders}
            mats={sharedMats}
            theme={sectorTheme}
            biome={activeBiome}
            visionMode={visionMode}
            snappedTreeKeys={snappedTreeKeys}
          />
          <DeadTreesInstancedField
            key={`dead-trees-${sectorNum}`}
            deadTrees={layout.deadTrees}
            visionMode={visionMode}
          />
        </>
      )}

      {/* Toppling Articulated Roadside Trees snapped by nearby blasts */}
      {topplingTreesState.map((tr) => (
        <TopplingTreeMesh
          key={tr.id}
          tree={tr}
          mats={sharedMats}
          biome={activeBiome}
          groupRef={(el) => {
            if (el) topplingTreeGroupRefs.current.set(tr.id, el);
            else topplingTreeGroupRefs.current.delete(tr.id);
          }}
        />
      ))}

      {/* Tumbling Detached Component Debris (UAV wings/tails, cope cages, wheels, hatches, tarps, sandbags & plates) */}
      {detachedPartsState.map((pt) => (
        <group
          key={`dpart-${pt.id}`}
          position={[pt.x, pt.y, pt.z]}
          rotation={[pt.rx, pt.ry, pt.rz]}
          ref={(el) => {
            if (el) detachedPartGroupRefs.current.set(pt.id, el);
            else detachedPartGroupRefs.current.delete(pt.id);
          }}>
          <DetachedPartDebrisMesh kind={pt.kind} />
        </group>
      ))}
      {/* 3D Blackbox Flight Path Replay Line visible during replay/BDA summary */}
      {(droneRef.current.droneState === 'replay' ||
        droneRef.current.droneState === 'summary') &&
        blackboxRef.current.length >= 2 && (
          <BlackboxFlightPathLine points={blackboxRef.current} />
        )}
      {mapSettings.gatesEnabled && (
        <TrainingGates
          gates={layout.gates}
          passedMask={gatesPassedMask}
          nextGateId={nextGateId}
          sector={sectorNum}
        />
      )}
      <HazeWall radius={1850} height={380} color={activeFogColor} />
      {isRaining ? (
        <RainStreaks active={isRaining && !isPaused} />
      ) : (
        <ForestPollen color={sectorTheme.sunColor} />
      )}

      {/* --- MODE 2: AIR DEFENSE COMMANDER (ПВО) --- */}
      {activePrimaryMode === 'air_defense' && gameState.status === 'PLAYING' && (
        <AirDefenseModeScene
          key={`ad-${activeMapId}-${sectorNum}`}
          mapId={activeMapId}
          sector={sectorNum}
          visionMode={visionMode}
          isPaused={isPaused}
          inputRef={inputRef}
          touchRef={touchRef}
          mats={sharedMats}
          onScoreAdd={(pts) =>
            setGameState((prev) => ({...prev, score: prev.score + pts}))
          }
          onTelemetry={(sam) => onSamTelemetry?.(sam)}
          onBuildingHit={(x, y, z, r, solidHit) => {
            handleSolidBuildingHit(x, y, z, r, solidHit);
            shatterNearbyBarriers(x, z, r);
          }}
          samBatteryRequest={samBatteryRequest}
          samCameraRequest={samCameraRequest}
          samFireTrigger={samFireTrigger}
        />
      )}

      {/* --- MODE 3: GROUND-LAUNCHED FIXED-WING UAV OPERATOR (БПЛА) --- */}
      {activePrimaryMode === 'uav_operator' && gameState.status === 'PLAYING' && (
        <UavOperatorModeScene
          key={`uavop-${activeMapId}-${sectorNum}`}
          mapId={activeMapId}
          sector={sectorNum}
          selectedModel={mapSettings.selectedUavModel ?? 'recon_scout'}
          visionMode={visionMode}
          isPaused={isPaused}
          inputRef={inputRef}
          touchRef={touchRef}
          mats={sharedMats}
          onScoreAdd={(pts) =>
            setGameState((prev) => ({...prev, score: prev.score + pts}))
          }
          onTelemetry={(uav) => onUavOpTelemetry?.(uav)}
          onBuildingHit={(x, y, z, r, solidHit) => {
            handleSolidBuildingHit(x, y, z, r, solidHit);
            shatterNearbyBarriers(x, z, r);
          }}
          uavLaunchTrigger={uavLaunchTrigger}
          uavFlareTrigger={uavFlareTrigger}
          uavModelChangeSeq={uavModelChangeSeq}
        />
      )}

      {/* Classic Mode 1 Entities (hidden during Mode 2 & Mode 3 so scenes never clutter!) */}
      {activePrimaryMode === 'fpv' && (
      <group>
      {/* Interactive Fuel Drums, Ammo Crates & Destructible Floodlights */}
      <InteractiveWorldProps propsList={interactivePropsState} mats={sharedMats} />

      {/* Field Deployment Station (Open Tactical Backpack, Folding Signal Mast, Generator & 3D Assembly Rig) */}
      <FieldDeploymentStation
        position={[deployStationPos.x, deployStationPos.y, deployStationPos.z]}
        rotY={deployStationPos.rotY}
        visible={deployStationPos.visible}
        warheadId={loadout.warhead}
        assemblyProgressRef={assemblyProgressRef}
        mats={sharedMats}
      />

      {/* Physical 3D soldier body remaining visibly in cover/posture while operating FPV drone */}
      <OperatorSoldierBody
        position={[operatorBodyState.x, operatorBodyState.y, operatorBodyState.z]}
        rotY={operatorBodyState.rotY}
        stance={operatorBodyState.stance}
        visible={operatorBodyState.visible}
        mats={sharedMats}
      />

      {/* First-Person M4A1 Carbine Rifle & Tactical Backpack Viewmodel Rigs */}
      <M4A1CarbineRig ref={m4RigRef} visualRef={infantryVisualRef} />
      <TacticalBackpackRig ref={backpackRigRef} visualRef={infantryVisualRef} />

      {/* Pooled supersonic 5.56mm M4A1 player tracer bullets */}
      <instancedMesh
        ref={bulletsMeshRef}
        args={[undefined, undefined, MAX_BULLETS]}
        frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#fde047" toneMapped={false} />
      </instancedMesh>

      {/* Pooled blast scorch craters (fixed zero-allocation InstancedMesh pool) */}
      <instancedMesh
        ref={cratersMeshRef}
        args={[undefined, undefined, MAX_CRATERS]}
        frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial map={craterTex} transparent depthWrite={false} />
      </instancedMesh>

      {/* Persistent dark dual mud tire tracks & skid marks pool */}
      <instancedMesh
        ref={skidsMeshRef}
        args={[undefined, undefined, MAX_SKIDS]}
        frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial
          map={mudTrackTex}
          transparent
          opacity={0.78}
          depthWrite={false}
        />
      </instancedMesh>

      {/* Incoming screaming allied artillery barrage shells (B key laser designator) */}
      <instancedMesh
        ref={shellsMeshRef}
        args={[undefined, undefined, MAX_SHELLS]}
        frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>

      {/* Artillery Laser Designator beam & glowing impact spot */}
      <primitive object={artyBeamObj} />
      <mesh ref={artyDotRef} visible={false}>
        <sphereGeometry args={[1.15, 10, 10]} />
        <meshBasicMaterial color="#fb923c" toneMapped={false} />
      </mesh>

      {/* Steel tow cable linking Enemy ARV winch to immobilized vehicle */}
      <primitive object={towCableObj} />

      {renderedTargets.map((t) => {
        const tempIntact = Boolean(replayIntactIds[t.id]);
        const visible =
          tempIntact || aliveMask[t.id] !== false || wreckMask[t.id] === true;
        if (!visible) return null;
        return (
          <TargetMesh
            key={t.id}
            target={t}
            mats={sharedMats}
            cageIntact={tempIntact ? t.hasCopeCage : cageMask[t.id]}
            wrecked={tempIntact ? false : Boolean(wreckMask[t.id])}
            biome={activeBiome}
            visionMode={visionMode}
            groupRef={(el) => {
              if (el) targetGroupRefs.current.set(t.id, el);
              else targetGroupRefs.current.delete(t.id);
            }}
          />
        );
      })}

      {/* Expanding incandescent explosion fireball spheres */}
      <instancedMesh
        ref={fireballsMeshRef}
        args={[undefined, undefined, MAX_FIREBALLS]}
        frustumCulled={false}>
        <sphereGeometry args={[1, 16, 12]} />
        <meshBasicMaterial transparent opacity={0.9} toneMapped={false} />
      </instancedMesh>

      <instancedMesh
        ref={particlesMeshRef}
        args={[undefined, undefined, MAX_PARTICLES]}
        frustumCulled={false}>
        <dodecahedronGeometry args={[0.9, 0]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>

      {/* Soft radial-gradient Sprite billboard pool (#524d46 road dust & #3a3a3a smoke, opacity 0.22, depthWrite off) */}
      <primitive object={smokeSprites.group} />

      {/* High-velocity directional shrapnel rays radiating from explosions */}
      <instancedMesh
        ref={shrapnelMeshRef}
        args={[undefined, undefined, MAX_SHRAPNEL]}
        frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>

      {/* Escort buggy glowing yellow/red tracer rounds */}
      <instancedMesh
        ref={tracersMeshRef}
        args={[undefined, undefined, MAX_TRACERS]}
        frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>

      {/* Detailed finned falling VOG/mortar munitions aligned nose-down along velocity vector */}
      {Array.from({length: MAX_BOMBS}, (_, bi) => (
        <group
          key={`bomb-${bi}`}
          visible={false}
          ref={(el) => {
            bombGroupRefs.current[bi] = el;
          }}>
          <FinnedMortarMunition scale={3.8} rotation={[0, 0, 0]} />
        </group>
      ))}

      {/* Flying charred tank/IFV turrets launched skyward on catastrophic armor penetrations */}
      {Array.from({length: MAX_TURRETS}, (_, ti) => (
        <group
          key={`turret-${ti}`}
          visible={false}
          ref={(el) => {
            turretGroupRefs.current[ti] = el;
          }}>
          <FlyingTurretDebris />
        </group>
      ))}

      {/* Pooled falling concrete slabs & fractured steel beams from structural collapses */}
      <instancedMesh
        ref={slabsMeshRef}
        args={[undefined, undefined, MAX_SLABS]}
        castShadow
        receiveShadow
        frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial roughness={0.92} metalness={0.28} />
      </instancedMesh>

      {/* Shimmering physical fiber-optic cable trailing from drone back to launch pad */}
      <primitive object={fiberLineObj} />

      {/* Night-Ops IR Laser Pointer Beam, Impact Dot & Illuminator Cone (NVG optics only!) */}
      <primitive object={irBeamObj} />
      <mesh ref={irDotRef} visible={false}>
        <sphereGeometry args={[0.38, 8, 8]} />
        <meshBasicMaterial color="#d9f99d" toneMapped={false} />
      </mesh>
      <mesh ref={irConeRef} visible={false}>
        <coneGeometry args={[7.2, 32, 16, 1, true]} />
        <meshBasicMaterial
          color="#a3e635"
          transparent
          opacity={0.14}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      {/* High-Altitude Hovering Radio Relay UAV (R key) */}
      <RelayUavModel ref={relayUavRef} />

      {/* Parked Ambush Squad Drones staying visibly active on the ground when switched away (1/2/3/N) */}
      {parkedDrones.map((pd) => (
        <ParkedSquadDrone
          key={`parked-${pd.slot}`}
          position={[pd.x, pd.y, pd.z]}
          rotY={pd.rotY}
          payloadId={pd.payload}
          warheadId={pd.warhead}
          mats={sharedMats}
        />
      ))}

      {/* 3D Operator Ground Control Station (GCS) Bunker / Command Van Cockpit (O key) */}
      <OperatorGcsRig
        ref={operatorGcsRef}
        visualRef={droneVisualRef}
        mats={sharedMats}
      />

      {/* Drop reticle kept hidden so no aiming hint is shown over terrain/targets */}
      <group ref={dropReticleRef} visible={false} />

      <mesh
        ref={shockwaveRef}
        visible={false}
        rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.65, 1.0, 32]} />
        <meshBasicMaterial
          color="#fbbf24"
          transparent
          opacity={0.8}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      <pointLight
        ref={flashLightRef}
        color="#ff9933"
        intensity={0}
        distance={115}
        decay={1.35}
        castShadow={false}
      />

      <DroneFrameRig
        ref={frameGroupRef}
        landedRef={landedFlagRef}
        mats={sharedMats}
        payloadId={loadout.payload}
        warheadId={loadout.warhead}
        visualRef={droneVisualRef}
      />
      <ThirdPersonDroneModel
        ref={thirdPersonDroneRef}
        landedRef={landedFlagRef}
        mats={sharedMats}
        payloadId={loadout.payload}
        warheadId={loadout.warhead}
        linkMode={loadout.linkMode}
        visionMode={visionMode}
        visualRef={droneVisualRef}
      />
      </group>
      )}

      {graphicsQuality !== 'low' && (
        <EffectComposer multisampling={0}>
          <Bloom
            mipmapBlur
            luminanceThreshold={0.84}
            intensity={
              mapSettings.timeOfDay === 'night'
                ? 0.54
                : graphicsQuality === 'ultra'
                  ? 0.38
                  : 0.3
            }
            radius={0.42}
          />
          <HueSaturation
            saturation={
              visionMode === 'day' && mapSettings.timeOfDay === 'day'
                ? -0.16
                : 0
            }
          />
          <Vignette eskil={false} offset={0.26} darkness={0.46} />
          <Noise opacity={0.052} />
        </EffectComposer>
      )}
    </group>
  );
}

function canCreateWebGLContext(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const probeCanvas = document.createElement('canvas');
    probeCanvas.width = 1;
    probeCanvas.height = 1;
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    probeCanvas.width = 0;
    probeCanvas.height = 0;
    return true;
  } catch {
    return false;
  }
}

function WebGlUnavailableFallback(): React.ReactElement {
  return (
    <div
      role="alert"
      className="w-full h-full flex items-center justify-center bg-zinc-950 text-zinc-200 p-6 text-center text-sm">
      3D-графика недоступна на этом устройстве или во вкладке браузера.
    </div>
  );
}

const WEBGL_CONTEXT_ERROR_RE = /webgl2? context/i;

class CanvasErrorBoundary extends Component<
  {children: React.ReactNode},
  {error: Error | null}
> {
  state: {error: Error | null} = {error: null};

  static getDerivedStateFromError(error: Error) {
    return {error};
  }

  componentDidCatch(error: Error) {
    if (WEBGL_CONTEXT_ERROR_RE.test(error?.message ?? '')) {
      console.error(error);
    }
  }

  render() {
    const {error} = this.state;
    if (error) {
      if (!WEBGL_CONTEXT_ERROR_RE.test(error.message ?? '')) {
        throw error;
      }
      return <WebGlUnavailableFallback />;
    }
    return this.props.children;
  }
}

const INITIAL_CAMERA_POS: [number, number, number] = [0, 92, 265];
const INITIAL_CAMERA_CONFIG = {
  fov: getConfig('fov'),
  near: 0.05,
  far: 4000,
  position: INITIAL_CAMERA_POS,
};

export function Game({
  gameState,
  setGameState,
  gameStateRef,
  externalInputRef,
  touchRef,
  isPaused,
  assistOnRef,
  loadout = DEFAULT_LOADOUT,
  tuning = DEFAULT_TUNING,
  mapSettings = DEFAULT_MAP_SETTINGS,
  graphicsQuality = 'high',
  visionMode = 'day',
  onCycleVision = () => {},
  onCycleClass = () => {},
  relaunchTrigger = 0,
  replayAgainTrigger = 0,
  replayCamToggleTrigger = 0,
  replayPauseTrigger = 0,
  replaySpeedTrigger = 0,
  thirdPersonToggleTrigger = 0,
  audioMuted = false,
  sandboxSpawnRequest = null,
  onToggleSandbox,
  irLaserToggleTrigger = 0,
  operatorViewToggleTrigger = 0,
  targetLockToggleTrigger = 0,
  switchSquadRequest = null,
  gogglesOffToggleTrigger = 0,
  infantrySlotRequest = null,
  deployBackpackTrigger = 0,
  backpackBuild = 'kamikaze',
  onActiveLoadoutSync,
  onTelemetry,
  onRecordRun,
  onSortieComplete,
  onExitMenu,
  samBatteryRequest = null,
  samCameraRequest = null,
  samFireTrigger = 0,
  uavLaunchTrigger = 0,
  uavFlareTrigger = 0,
  uavModelChangeSeq = 0,
  onSamTelemetry,
  onUavOpTelemetry,
}: {
  gameState: GameState;
  setGameState: React.Dispatch<React.SetStateAction<GameState>>;
  gameStateRef: React.MutableRefObject<GameState>;
  externalInputRef?: React.MutableRefObject<InputSnapshot>;
  touchRef: React.MutableRefObject<TouchState>;
  isPaused: boolean;
  assistOnRef: React.MutableRefObject<boolean>;
  loadout?: DroneLoadout;
  tuning?: FpvTuning;
  mapSettings?: MapSettings;
  graphicsQuality?: GraphicsQuality;
  visionMode?: VisionMode;
  onCycleVision?: () => void;
  onCycleClass?: () => void;
  relaunchTrigger?: number;
  replayAgainTrigger?: number;
  replayCamToggleTrigger?: number;
  replayPauseTrigger?: number;
  replaySpeedTrigger?: number;
  thirdPersonToggleTrigger?: number;
  audioMuted?: boolean;
  sandboxSpawnRequest?: SandboxSpawnRequest | null;
  onToggleSandbox?: () => void;
  irLaserToggleTrigger?: number;
  operatorViewToggleTrigger?: number;
  targetLockToggleTrigger?: number;
  switchSquadRequest?: {slot: number; seq: number} | null;
  gogglesOffToggleTrigger?: number;
  infantrySlotRequest?: {slot: InfantrySlot; seq: number} | null;
  deployBackpackTrigger?: number;
  backpackBuild?: BackpackDroneBuildId;
  onActiveLoadoutSync?: (
    payload: PayloadId,
    warhead: WarheadId,
    battery: BatteryId,
    linkMode?: LinkMode,
  ) => void;
  onTelemetry: (data: HudTelemetry) => void;
  onRecordRun?: (score: number, ambushStreak: number, wave: number) => void;
  onSortieComplete?: (summary: SortieSummary) => void;
  onExitMenu: () => void;
  samBatteryRequest?: {type: SamBatteryType; seq: number} | null;
  samCameraRequest?: {mode: SamCameraMode; seq: number} | null;
  samFireTrigger?: number;
  uavLaunchTrigger?: number;
  uavFlareTrigger?: number;
  uavModelChangeSeq?: number;
  onSamTelemetry?: (sam: SamTelemetry) => void;
  onUavOpTelemetry?: (uav: UavOperatorTelemetry) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useInput(containerRef, {enabled: true, externalInputRef});
  const [webGlAvailable, setWebGlAvailable] = useState(canCreateWebGLContext);
  const isPageVisible = usePageVisibility();
  const sectorNum = Math.max(
    1,
    Math.min(TOTAL_LEVELS, mapSettings.sector || gameState.level || 1),
  );
  const sectorTheme = useMemo(
    () => resolveBiomeTheme(sectorNum, mapSettings.biome ?? 'summer'),
    [sectorNum, mapSettings.biome],
  );
  const todPreset =
    TIME_OF_DAY_PRESETS.find((t) => t.id === mapSettings.timeOfDay) ??
    TIME_OF_DAY_PRESETS[0];
  const pgWindow =
    typeof window !== 'undefined' ? (window as PlaygroundWindow) : undefined;
  const isHeadlessRenderThrottled =
    pgWindow?.__PLAYGROUND_RENDER_ON_CAPTURE__ === true ||
    typeof pgWindow?.__PLAYGROUND_WRAP_WEBGL_RENDERER__ === 'function';

  const createGlRenderer = useCallback(
    (defaultProps: Record<string, unknown>) => {
      try {
        const context =
          !defaultProps.context &&
          defaultProps.canvas instanceof HTMLCanvasElement
            ? (defaultProps.canvas.getContext('webgl2', {
                alpha: false,
                antialias: true,
                powerPreference: 'high-performance',
                preserveDrawingBuffer: false,
              }) ?? undefined)
            : undefined;
        const renderer = new THREE.WebGLRenderer({
          ...defaultProps,
          ...(context ? {context} : {}),
          alpha: false,
          antialias: true,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: false,
        });
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.1;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        setMaxAnisotropy(renderer.capabilities.getMaxAnisotropy());
        return renderer;
      } catch (err) {
        console.error(err);
        setWebGlAvailable(false);
        return new Promise<never>(() => {});
      }
    },
    [],
  );

  return (
    <div
      ref={containerRef}
      className="w-full h-full canvas-wrapper cursor-crosshair select-none">
      {webGlAvailable ? (
        <CanvasErrorBoundary>
          <Canvas
            frameloop={
              !isPageVisible
                ? 'never'
                : isPaused && !isHeadlessRenderThrottled
                  ? 'demand'
                  : 'always'
            }
            shadows={graphicsQuality !== 'low'}
            dpr={
              graphicsQuality === 'low'
                ? [1, 1]
                : graphicsQuality === 'ultra'
                  ? [1, 1.65]
                  : [1, 1.35]
            }
            camera={INITIAL_CAMERA_CONFIG}
            gl={createGlRenderer}>
            <EnvironmentIBL
              theme={sectorTheme}
              skyZenith={gameState.status === 'START' ? '#1b242b' : todPreset.skyZenithOverride}
              skyHorizon={gameState.status === 'START' ? '#2c3c48' : todPreset.skyHorizonOverride}
              sunColor={gameState.status === 'START' ? '#b8d6ee' : todPreset.sunColorOverride}
            />
            <Suspense fallback={null}>
              <Physics
                gravity={[0, getConfig('gravity'), 0]}
                paused={gameState.status !== 'PLAYING' || isPaused}
                timeStep={1 / 60}
                interpolate={false}>
                <Scene
                  gameState={gameState}
                  setGameState={setGameState}
                  inputRef={inputRef}
                  touchRef={touchRef}
                  gameStateRef={gameStateRef}
                  isPaused={isPaused}
                  assistOnRef={assistOnRef}
                  loadout={loadout}
                  tuning={tuning}
                  mapSettings={mapSettings}
                  graphicsQuality={graphicsQuality}
                  visionMode={visionMode}
                  onCycleVision={onCycleVision}
                  onCycleClass={onCycleClass}
                  relaunchTrigger={relaunchTrigger}
                  replayAgainTrigger={replayAgainTrigger}
                  replayCamToggleTrigger={replayCamToggleTrigger}
                  replayPauseTrigger={replayPauseTrigger}
                  replaySpeedTrigger={replaySpeedTrigger}
                  thirdPersonToggleTrigger={thirdPersonToggleTrigger}
                  audioMuted={audioMuted}
                  sandboxSpawnRequest={sandboxSpawnRequest}
                  onToggleSandbox={onToggleSandbox}
                  irLaserToggleTrigger={irLaserToggleTrigger}
                  operatorViewToggleTrigger={operatorViewToggleTrigger}
                  targetLockToggleTrigger={targetLockToggleTrigger}
                  switchSquadRequest={switchSquadRequest}
                  gogglesOffToggleTrigger={gogglesOffToggleTrigger}
                  infantrySlotRequest={infantrySlotRequest}
                  deployBackpackTrigger={deployBackpackTrigger}
                  backpackBuild={backpackBuild}
                  onActiveLoadoutSync={onActiveLoadoutSync}
                  onTelemetry={onTelemetry}
                  onRecordRun={onRecordRun}
                  onSortieComplete={onSortieComplete}
                  onExitMenu={onExitMenu}
                  samBatteryRequest={samBatteryRequest}
                  samCameraRequest={samCameraRequest}
                  samFireTrigger={samFireTrigger}
                  uavLaunchTrigger={uavLaunchTrigger}
                  uavFlareTrigger={uavFlareTrigger}
                  uavModelChangeSeq={uavModelChangeSeq}
                  onSamTelemetry={onSamTelemetry}
                  onUavOpTelemetry={onUavOpTelemetry}
                />
              </Physics>
            </Suspense>
          </Canvas>
        </CanvasErrorBoundary>
      ) : (
        <WebGlUnavailableFallback />
      )}
    </div>
  );
}
