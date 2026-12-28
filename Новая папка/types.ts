// tslint:disable
/* eslint-disable */
/** 3D Vector. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 3D Position as a tuple. */
export type Position3D = [number, number, number];

/** Represents an object in the 3D scene. */
export interface Entity3D {
  id: string | number;
  type?: string;
  position: Vec3 | Position3D;
  rotation?: Vec3 | Position3D;
  scale?: Vec3 | Position3D;
  velocity?: Vec3;
  active?: boolean;
  [key: string]: any;
}

/** Represents a particle in a particle system. */
export interface Particle {
  id: string | number;
  position: Vec3 | Position3D;
  velocity?: Vec3 | Position3D;
  life: number;
  maxLife: number;
  color?: string;
  size?: number;
  [key: string]: any;
}

export type FlightMode = 'acro' | 'angle';
export type PayloadId = 'standard' | 'heavy' | 'light';
export type WarheadId = 'heat' | 'thermobaric' | 'bomber';
export type BatteryId = 'balanced' | 'endurance' | 'sprint';
export type TimeOfDayId = 'day' | 'sunset' | 'night';
export type LaunchPointId = 'south' | 'hilltop' | 'ambush';
export type GraphicsQuality = 'low' | 'high' | 'ultra';
export type VisionMode = 'day' | 'nvg' | 'thermal';
export type WeatherMode = 'clear' | 'rain' | 'fog';
export type BiomeId = 'summer' | 'winter' | 'industrial';
export type MapId = 'forest' | 'city' | 'refinery';
export type PrimaryGameMode = 'fpv' | 'air_defense' | 'uav_operator';
export type UavModelId =
  | 'fpv_carbon'
  | 'shahed'
  | 'hex_bomber'
  | 'recon_scout'
  | 'lancet_x'
  | 'cruise_missile'
  | 'interceptor_fpv';
export type SamBatteryType = 'patriot' | 'pantsir' | 'gepard';
export type SamCameraMode = 'radar' | 'turret' | 'missile';
export type RwrStatus = 'clear' | 'search' | 'lock' | 'launch';
export type GameMode = 'freeflight' | 'campaign';
export type MissionId = 'm1' | 'm2' | 'm3' | 'm4' | 'm5';

export interface SamRadarContact {
  id: number;
  x: number; // -1..1 normalized PPI radar coordinates
  y: number; // -1..1 normalized PPI radar coordinates
  kind: 'threat' | 'missile' | 'battery' | 'city';
  label?: string;
  model?: UavModelId;
  distM?: number;
  locked?: boolean;
}

export interface SamTelemetry {
  activeBattery: SamBatteryType;
  cameraMode: SamCameraMode;
  wave: number;
  cityIntegrity: number; // 0..100
  threatsAlive: number;
  threatsIntercepted: number;
  threatsLeaked: number;
  missilesReady: number;
  missilesMax: number;
  reloading: boolean;
  reloadPct: number;
  cannonHeat: number; // 0..100
  lockedTargetLabel: string;
  lockedTargetDistM: number;
  missileInFlight: boolean;
  missileRangeM: number;
  batteries: Array<{
    type: SamBatteryType;
    name: string;
    missiles: number;
    maxMissiles: number;
    reloading: boolean;
  }>;
  radarContacts: SamRadarContact[];
  statusBanner: string;
  waveBreakTimer: number;
  zoomFactor?: number;
  targetScreenX?: number;
  targetScreenY?: number;
  targetInFront?: boolean;
  pointerLocked?: boolean;
}

export interface UavOperatorTelemetry {
  selectedModel: UavModelId;
  modelName: string;
  phase: 'catapult' | 'flying' | 'crashing' | 'destroyed';
  altitudeM: number;
  speedKmh: number;
  headingDeg: number;
  throttlePct?: number;
  fuelPct: number;
  hullPct: number;
  flaresLeft: number;
  maxFlares: number;
  flareCooldown: number;
  ammoLeft: number;
  maxAmmo: number;
  rwrStatus: RwrStatus;
  rwrSource: string;
  rwrBearingDeg: number;
  rwrDistM: number;
  terrainMasked: boolean;
  incomingMissiles: number;
  samAlive: number;
  groundKills: number;
  thirdPerson: boolean;
  statusBanner: string;
  detachedPart?: UavPartId;
  radarContacts: SamRadarContact[];
  mouseAimX?: number;
  mouseAimY?: number;
  mouseActive?: boolean;
  pointerLocked?: boolean;
}
export type LinkMode = 'radio' | 'fiber';
export type PlayerPerspective = 'infantry' | 'assembly' | 'fpv';
export type InfantrySlot = 1 | 2;
export type InfantryStance = 'stand' | 'crouch' | 'prone';
export type BackpackDroneBuildId = 'kamikaze' | 'bomber' | 'fiber';

export interface SortieToast {
  outcome: 'destroyed' | 'entangled' | 'crashed';
  label: string;
  targetLabel?: string;
  scoreAdded: number;
  killsInSortie: number;
}

export interface TrenchSegment {
  id: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  length: number;
  hasDugout: boolean;
  hasCamoNet: boolean;
}

export type InteractivePropKind = 'fuel_drum' | 'ammo_crate' | 'floodlight';

export interface InteractiveProp {
  id: number;
  kind: InteractivePropKind;
  x: number;
  y: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  leaking?: boolean;
}
export type SandboxSpawnKind =
  | 'truck'
  | 'ew_truck'
  | 'uav'
  | 'net_barrier'
  | 'barrels'
  | 'interceptor';
export type SandboxSpawnTarget = 'road' | 'ahead' | 'base';

export interface SandboxSpawnRequest {
  kind: SandboxSpawnKind;
  target: SandboxSpawnTarget;
  seq: number;
}

export interface BlackboxPoint {
  x: number;
  y: number;
  z: number;
  throttle: number;
  speedKmh: number;
  t: number;
}

export type BdaHitType =
  | 'direct_hull'
  | 'net_entangle'
  | 'shrapnel_splash'
  | 'mid_air_intercept'
  | 'terrain_crash'
  | 'signal_loss'
  | 'escort_fire'
  | 'enemy_interceptor'
  | 'artillery_barrage';

export interface FpvTuning {
  rates: number; // 0.5..2.0 pitch/roll sensitivity multiplier
  throttleExpo: number; // 0.0..1.0 throttle curve expo
  cameraFov: number; // 90..130 degrees
}

export type OsdColorId = 'white' | 'amber' | 'green';
export type CrosshairStyleId = 'ring' | 'cross' | 'dot' | 'chevron';

export interface OsdSettings {
  showHorizon: boolean;
  showBattery: boolean;
  showFiber: boolean;
  showLink: boolean;
  showAltTape: boolean;
  showHomeArrow: boolean;
  showFullTelemetry: boolean;
  crosshairStyle: CrosshairStyleId;
  color: OsdColorId;
}

export type SquadDroneStatus = 'ready' | 'active' | 'ambush' | 'expended' | 'entangled';

export interface SquadSlotSummary {
  slot: 0 | 1 | 2;
  roleShort: string;
  warheadShort: string;
  status: SquadDroneStatus;
  battery: number;
  ammoDrops: number;
  damagedCount: number;
}

export interface TrainingGate {
  id: number;
  x: number;
  y: number; // center Y of the gate opening
  z: number;
  rotY: number;
  radius: number; // opening half-width / pass radius
  passed: boolean;
}

export interface DroneLoadout {
  flightMode: FlightMode;
  payload: PayloadId;
  warhead: WarheadId;
  battery: BatteryId;
  linkMode: LinkMode;
  rateScale: number; // 0.6..1.5 multiplier
  invertY: boolean;
}

export interface MapSettings {
  primaryMode: PrimaryGameMode; // 'fpv' | 'air_defense' | 'uav_operator'
  selectedUavModel: UavModelId; // selectable in Mode 3 (7 distinct UAV/drone models)
  mapId: MapId; // 'forest' (pure dirt road & field, ZERO buildings) | 'city' (standalone urban city)
  sector: number; // 1..3
  biome: BiomeId;
  mode: GameMode;
  missionId: MissionId;
  launchPoint: LaunchPointId;
  timeOfDay: TimeOfDayId;
  weather: WeatherMode;
  fogScale: number; // 0.6..1.6
  uavCount: number; // 0..4
  copeCagesEnabled: boolean;
  infantryEnabled: boolean;
  gatesEnabled: boolean;
}

export type TargetKind =
  | 'apc' // Main Battle Tank (ОБТ T-72/T-90 style)
  | 'btr' // Wheeled APC / BTR (8x8)
  | 'ifv' // Armored IFV / BMP (tracked autocannon)
  | 'sam_pantsir' // Mobile Air Defense Truck (Pantsir-S1 8x8)
  | 'sam_patriot' // Patriot SAM Launcher Trailer & Radar Station
  | 'truck' // Heavy Military Supply & Fuel Truck (6x6)
  | 'buggy' // Fast Recon MRAP / Armored Buggy (4x4)
  | 'jeep' // Open-Top Military Off-Road Jeep (UAZ style)
  | 'motorcycle' // Military Sidecar Motorcycle (3-wheel)
  | 'arv'
  | 'barrel'
  | 'drone'
  | 'uav'
  | 'infantry'
  | 'netbarrier';

export type UavPartId = 'leftWing' | 'rightWing' | 'tailSection' | 'fuselage';

export type DetachedPartKind =
  | 'uav_wing'
  | 'uav_tail'
  | 'cage_panel'
  | 'wheel'
  | 'hatch'
  | 'tarp'
  | 'sandbag'
  | 'metal_plate';

export interface TopplingTreeState {
  id: string;
  species: 'pine' | 'birch' | 'oak';
  instanceIndex: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  fallDirAngle: number; // direction tree topples in XZ plane
  angle: number; // 0 = upright -> ~Math.PI/2 = lying flat
  angVel: number;
  settled: boolean;
  dustSpawned: boolean;
  color: string;
}

export interface WallBreachDecal {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  scale: number;
}

export type TownBuildingStyle =
  | 'panel'
  | 'administrative'
  | 'brick_warehouse'
  | 'brick_house'
  | 'substation';

export interface TownBuildingSpec {
  id: number;
  x: number;
  z: number;
  rotY: number;
  width: number;
  depth: number;
  stories: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  height: number;
  tint: string;
  style?: TownBuildingStyle;
}

export interface TownStreetSpec {
  x: number;
  z: number;
  width: number;
  length: number;
  rotY: number;
}

export interface TownSidewalkSpec {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface TownCourtyardSpec {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface TownBridgeSpec {
  z: number;
  riverWidth: number;
  spanWidth: number;
  deckY: number;
  roadXs: number[];
}

export interface TownSubstationSpec {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface TownBarrierSpec {
  x: number;
  z: number;
  rotY: number;
  length: number;
}

export interface TownParkedVehicleSpec {
  x: number;
  z: number;
  rotY: number;
  kind: 'sedan' | 'van' | 'cargo' | 'burned_car';
  color: string;
  burned?: boolean;
}

export interface SkylineFireSpec {
  id: number;
  x: number;
  y: number;
  z: number;
  scale: number;
}

export interface TownSectorLayout {
  centerX: number;
  centerZ: number;
  halfWidth: number;
  halfDepth: number;
  streets: TownStreetSpec[];
  sidewalks: TownSidewalkSpec[];
  courtyards: TownCourtyardSpec[];
  bridge?: TownBridgeSpec;
  substation?: TownSubstationSpec;
  buildings: TownBuildingSpec[];
  barriers: TownBarrierSpec[];
  parkedVehicles: TownParkedVehicleSpec[];
}

export interface RefineryTankSpec {
  id: number;
  x: number;
  z: number;
  radius: number;
  height: number;
  color: string;
  stripeColor: string;
}

export interface RefineryTowerSpec {
  id: number;
  x: number;
  z: number;
  radius: number;
  height: number;
  isFlare?: boolean;
}

export interface RefineryPipeSpec {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y: number;
  radius: number;
}

export interface RefineryWallSpec {
  x: number;
  z: number;
  length: number;
  height: number;
  rotY: number;
}

export interface RefineryBuildingSpec {
  id: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  rotY: number;
  color: string;
}

export interface RefinerySectorLayout {
  highwayWidth: number;
  tanks: RefineryTankSpec[];
  towers: RefineryTowerSpec[];
  pipes: RefineryPipeSpec[];
  walls: RefineryWallSpec[];
  buildings: RefineryBuildingSpec[];
}

export interface TargetEntity {
  id: number;
  kind: TargetKind;
  required: boolean;
  x: number;
  y: number;
  z: number;
  rotY: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  /** Mission tag (e.g. 'lead_fuel', 'ew_truck', 'transformer', 'sky_uav', 'patrol_drone', 'convoy_armor'). */
  missionTag?: string;
  /** Anti-drone cope cage / woven mesh canopy protecting top approach. */
  hasCopeCage?: boolean;
  cageIntact?: boolean;
  /** Mobile EW jammer mounted on convoy vehicle (180-unit jamming radius). */
  hasEwJammer?: boolean;
  ewRange?: number;
  /** Aggressive enemy FPV hunter-killer interceptor AI flag & state. */
  isInterceptor?: boolean;
  interceptorState?: 'search' | 'pursue';
  interceptorLostTimer?: number;
  /** Exact spline-road travel state (t in 0..1 along south->north road curve). */
  splineT?: number;
  splineSpeed?: number; // world meters per second along spline arc length
  splineDir?: 1 | -1;
  splineLaneOffset?: number; // lateral offset from centerline (0 = exact spline)
  /** When true, vehicle despawns cleanly upon reaching the end of the road curve (t >= 0.99). */
  despawnAtEnd?: boolean;
  /** Pair ID linking 2-man patrolling infantry squads across the field. */
  pairId?: number;
  /** Optional spline / circular patrol. */
  patrolCenterX?: number;
  patrolCenterZ?: number;
  patrolRadius?: number;
  patrolSpeed?: number;
  patrolAngle?: number;
  /** Fixed-wing UAV altitude & ellipse factor. */
  ellipseRatio?: number;
  baseAltitude?: number;
  /** Straight-line patrol axis (for highway convoys and infantry guards). */
  lineAxis?: 'x' | 'z';
  lineStart?: number;
  lineEnd?: number;
  lineFixed?: number;
  lineSpeed?: number;
  lineDir?: 1 | -1;
  bobPhase?: number;
  points: number;
  // Active defense AI state (mutated in useFrame)
  fireCooldown?: number;
  burstLeft?: number;
  aimProgress?: number;
  alerted?: boolean;
  muzzleFlash?: number;
  uniformColor?: string;
  helmetColor?: string;
  /** Designated marksman / spotter optics (ONLY targets on-foot player soldier, never FPV drones). */
  hasOptic?: boolean;
  hasThermalScope?: boolean;
  scopeGlintTimer?: number;
  spotReactionTimer?: number;
  panicDuck?: boolean;
  inTrench?: boolean;
  // Visual trail timer for UAVs & dust
  contrailTimer?: number;
  // Convoy ambush reaction: thermosmoke screen + acceleration + off-center forest edge evasion
  pausedTimer?: number;
  smokeTimer?: number;
  evadeTimer?: number;
  evadeSide?: -1 | 1;
  evadeOffset?: number;
  // Independent rotating turret heading for MBT/IFV & recon buggy gunner
  turretYaw?: number;
  muzzleFlashPos?: [number, number, number];
  // Immobilization & Armored Recovery Vehicle (ARV) dynamic towing state
  immobilized?: boolean;
  arvDispatched?: boolean;
  beingTowedBy?: number;
  towTargetId?: number;
  arvState?: 'approach' | 'attaching' | 'towing' | 'escaped';
  arvAttachTimer?: number;
  mudTrackTimer?: number;
  // Realistic Multi-Part Destruction & Air-to-Air UAV Breakup state
  detachedUavPart?: UavPartId;
  crashingSpiral?: boolean;
  crashed?: boolean;
  spiralTimer?: number;
  spiralVelX?: number;
  spiralVelY?: number;
  spiralVelZ?: number;
  spiralRoll?: number;
  spiralPitch?: number;
  spiralSpinRate?: number;
  spiralSmokeTimer?: number;
  wreckTiltX?: number;
  wreckTiltZ?: number;
  wreckWheelMissing?: boolean;
  wreckTarpLost?: boolean;
  wreckHatchLost?: boolean;
  wreckTurretLost?: boolean;
}

export interface RadioContractInfo {
  id: string;
  title: string;
  timeLeft: number;
  bonusPoints: number;
  status: 'active' | 'completed' | 'failed';
}

export interface LeaderboardEntry {
  score: number;
  ambushStreak: number;
  wave: number;
  date: string;
}

export type MedalId =
  | 'direct_ace'
  | 'net_piercer'
  | 'ambush_ghost'
  | 'ew_hunter'
  | 'air_intercept'
  | 'long_sortie';

export interface PilotProfile {
  xp: number;
  totalSorties: number;
  totalKills: number;
  totalDistanceM: number;
  totalAmbushSec: number;
  bestScore: number;
  medals: MedalId[];
  completedMissions: MissionId[];
}

export interface JammerEntity {
  id: number;
  x: number;
  z: number;
  height: number;
  range: number;
}

export type ObstacleKind = 'rock' | 'log';

export interface ForestPropInstance {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  leanX: number;
  leanZ: number;
  colorIdx: number;
}

export interface ObstacleEntity {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  kind: ObstacleKind;
  rotY: number;
  scaleX: number;
  scaleZ: number;
  color: string;
  blocksLos?: boolean;
  /** Optional flat rooftop dimensions for landing in ambush mode. */
  landable?: boolean;
  roofHalfX?: number;
  roofHalfZ?: number;
  roofHeight?: number;
}

export interface TargetMarker2D {
  id: number;
  kind: TargetKind;
  required: boolean;
  screenX: number; // 0..100 %
  screenY: number; // 0..100 %
  distance: number;
  inFront: boolean;
  locked: boolean;
  hasCage?: boolean;
}

export interface RadarBlip {
  id: number;
  x: number; // -1..1 relative to radar
  y: number; // -1..1 relative to radar
  kind: TargetKind | 'jammer' | 'pad';
  alerted?: boolean;
}

export interface SortieSummary {
  outcome: 'destroyed' | 'entangled' | 'crashed';
  hitType: BdaHitType;
  hitLocationLabel: string;
  targetLabel?: string;
  title: string;
  detail: string;
  scoreAdded: number;
  killsInSortie: number;
  impactSpeedKmh: number;
  distanceFromStart: number;
  distanceFlownM: number;
  ambushTimeSec: number;
  flightDurationSec: number;
  penetratedNet?: boolean;
  ewClearedThisSortie?: boolean;
  airIntercept?: boolean;
  missionResult?: 'completed' | 'failed';
  blackboxPath?: BlackboxPoint[];
}

export interface HudTelemetry {
  speedKmh: number;
  verticalSpeed: number; // m/s
  altitude: number;
  distanceFromPad: number; // m from launch pad
  cameraTiltDeg: number; // adjustable FPV camera tilt angle
  battery: number; // 0..100
  batteryVoltage: number; // live 6S LiPo voltage under load (25.2V .. 19.8V)
  batteryRestVoltage: number; // unloaded open-circuit pack voltage
  batterySagV: number; // instantaneous voltage sag drop in volts
  batteryMahUsed: number; // consumed mAh
  batteryMahMax: number; // pack capacity mAh
  currentDrawA: number; // live amp draw (0.2A resting in ambush)
  propwashLevel: number; // 0..1 propwash turbulence intensity
  groundEffectActive: boolean; // extra lift cushion within 1.2m of surface
  homeAngleDeg: number; // relative bearing to launch pad (0 = straight ahead)
  ammoDrops: number; // remaining bomber munitions
  maxAmmoDrops: number;
  ambushStreak: number;
  bestAmbushStreak: number;
  hull: number; // 0..100
  signal: number; // 0..100 (RSSI)
  linkQuality: number; // 0..100 (ELRS LQ)
  losBlocked: boolean; // raycast LOS occlusion flag
  losObstacle: 'none' | 'terrain' | 'trees' | 'building' | 'range';
  videoInterference: number; // 0..1 progressive analog/digital breakup
  lowSignalTree: boolean;
  jammed: boolean;
  ewActive: boolean;
  ewStrength: number; // 0..1 intensity inside 180-unit EW zone
  ewCleared: boolean; // true when all mobile EW trucks are destroyed
  ewTruckCount: number; // remaining alive mobile EW trucks
  gyroDriftDeg: number; // compass/gyro drift under EW jamming
  enemyDroneLock: boolean; // aggressive enemy FPV interceptor lock warning
  enemyDroneDist: number; // distance in meters to chasing interceptor
  missionStatus: 'none' | 'active' | 'completed' | 'failed';
  missionProgress: string;
  missionObjectiveText: string;
  missionTimeLeft: number; // seconds remaining (0 = untimed)
  boostCharge: number; // 0..100
  boosting: boolean;
  dronesLeft: number; // -1 denotes infinite
  dronesLost: number;
  kills: number;
  wave: number;
  targetsLeft: number;
  targetsTotal: number;
  infantryLeft: number;
  uavsLeft: number;
  combo: number;
  nearTargetDist: number;
  lockedOn: boolean;
  pointerLocked: boolean;
  landed: boolean;
  descending: boolean;
  onRooftop: boolean;
  motorCut: boolean;
  canLand: boolean;
  ambushActive: boolean;
  underFire: boolean;
  hitFlash: number; // 0..1
  hiddenInCover: boolean;
  flightMode: FlightMode;
  visionMode: VisionMode;
  thirdPerson: boolean;
  operatorView: boolean;
  freeCam: boolean;
  slowMo: boolean;
  rthActive: boolean;
  batteryFailsafe: boolean;
  damagedMotors: [boolean, boolean, boolean, boolean];
  warhead: WarheadId;
  linkMode: LinkMode;
  fiberCableLengthM: number;
  fiberCableMaxM: number;
  fiberCut: boolean;
  relayActive: boolean;
  relayDistM: number;
  irLaserActive: boolean;
  irRangeDistM: number;
  sandboxCount: number;
  // Optical Computer-Vision Target Lock (X key)
  cvLocked: boolean;
  cvTargetLabel: string;
  cvTargetDistM: number;
  cvScreenX: number; // 0..100 %
  cvScreenY: number; // 0..100 %
  cvBoxSizePct: number; // visual bracket size
  cvInFront: boolean;
  cvEwAssist: boolean;
  // 3-Drone Squad Management (N / 1 / 2 / 3 keys)
  activeSquadSlot: 0 | 1 | 2;
  squadSlots: SquadSlotSummary[];
  // Part 8: Artillery Laser Designator (B key), ARV, Water Splash & Radio Chatter Contracts
  artilleryActive: boolean;
  artilleryProgress: number; // 0..1 over 3.0s hold
  artilleryTargetLabel: string;
  artilleryCooldownSec: number;
  artilleryIncoming: boolean;
  artilleryCanUse: boolean;
  waterSplashLevel: number; // 0..1 droplet blur intensity on FPV lens
  arvActive: boolean;
  arvStateLabel: string;
  radioSubtitle: string;
  radioContract: RadioContractInfo | null;
  // Part 9: First-Person Infantry Mode, Backpack Assembly, M4A1 Rifle & Portable Mast
  playerMode: PlayerPerspective;
  infantrySlot: InfantrySlot;
  infantryStance: InfantryStance;
  infantryHp: number;
  infantryMaxHp: number;
  m4Ammo: number;
  m4MaxAmmo: number;
  m4Reloading: boolean;
  assemblyProgress: number; // 0..1
  assemblyStageLabel: string;
  backpackDeployed: boolean;
  backpackDistM: number;
  operatorUnderFire: boolean;
  canInteractBackpack: boolean;
  backpackBuild: BackpackDroneBuildId;
  dronesLaunchedCount: number;
  sortieToast: SortieToast | null;
  motorRpmNorm: number; // 0..1 normalized motor RPM
  dropReticleLocked: boolean; // true when predictive ballistic ring is over a target
  gatesPassed: number;
  gatesTotal: number;
  lastEvent: string;
  markers: TargetMarker2D[];
  radarBlips: RadarBlip[];
  entangled: boolean;
  droneState:
    | 'flying'
    | 'entangled'
    | 'impact'
    | 'replay'
    | 'signal_lost'
    | 'summary'
    | 'countdown';
  replayProgress: number; // 0..1
  replayCamMode: 'chase' | 'fpv';
  replayPaused: boolean;
  replaySpeed: 0.25 | 0.5 | 1;
  hasReplay: boolean;
  blackboxPath: BlackboxPoint[];
  summary: SortieSummary | null;
  countdownText: string;
  pitchDeg: number;
  rollDeg: number;
  headingDeg: number;
  throttlePct: number;
  primaryMode?: PrimaryGameMode;
  samTelemetry?: SamTelemetry;
  uavOpTelemetry?: UavOperatorTelemetry;
}
