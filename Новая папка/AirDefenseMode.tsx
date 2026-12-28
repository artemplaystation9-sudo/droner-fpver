import {useFrame, useThree} from '@react-three/fiber';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import * as THREE from 'three';
import {
  SMOKE_MAX_LIFE_SEC,
  SMOKE_MAX_OPACITY,
  SoftSmokeSpritePool,
  TACTICAL_SMOKE_COLOR,
} from './SoftSmokeSprites';
import {fpvAudio} from './audio';
import {SAM_BATTERY_PRESETS, UAV_MODEL_PRESETS} from './constants';
import {sampleTerrainHeight} from './environment';
import type {TouchState} from './Game';
import type {InputSnapshot} from './input';
import {DetachedPartDebrisMesh, type useSharedMaterials} from './models';
import {checkSolidCollidersHit, type SolidHitResult} from './solidColliders';
import type {
  MapId,
  SamBatteryType,
  SamCameraMode,
  SamRadarContact,
  SamTelemetry,
  UavModelId,
  UavPartId,
  VisionMode,
} from './types';
import {AirDefenseMissileMesh, MultiPartUavMesh, SamBatteryMesh} from './uavModels';

const _vecFwd = new THREE.Vector3();
const _vecDesired = new THREE.Vector3();
const _vecRight = new THREE.Vector3();
const _vecUp = new THREE.Vector3();
const _vecTmp = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _ndcVec = new THREE.Vector2();
const _uavBox = new THREE.Box3();
const _hitBoxCenter = new THREE.Vector3();
const _prevPosVec = new THREE.Vector3();
const _curPosVec = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

const MAX_SMOKE = 260;
const MAX_TRACERS = 64;
const MAX_FIREBALLS = 8;

interface BatteryRuntime {
  type: SamBatteryType;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  missiles: number;
  maxMissiles: number;
  reloading: boolean;
  reloadTimer: number;
  reloadSec: number;
  cannonHeat: number;
  fireCooldown: number;
  cannonCooldown: number;
}

interface IncomingThreat {
  id: number;
  model: UavModelId;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  hp: number;
  alive: boolean;
  crashing: boolean;
  crashed: boolean;
  detachedPart?: UavPartId;
  smokeTimer: number;
  spinRate: number;
  targetX: number;
  targetZ: number;
}

interface SamMissile {
  id: number;
  type: SamBatteryType;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  turnRate: number;
  proxRadius: number;
  targetId: number;
  age: number;
  maxAge: number;
  active: boolean;
  smokeTimer: number;
}

interface DebrisPiece {
  id: number;
  model: UavModelId;
  part: UavPartId;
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
  settled: boolean;
}

interface SmokePuff {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  life: number;
  maxLife: number;
  kind: 'smoke' | 'fire' | 'flak' | 'white';
}

interface FlakTracer {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

interface Fireball {
  active: boolean;
  x: number;
  y: number;
  z: number;
  age: number;
  maxR: number;
}

/**
 * MODE 2: AIR DEFENSE COMMANDER (ПВО — Patriot PAC-3, Pantsir-S1, Gepard/ZSU-35)
 * Defend the city / forest corridor against escalating waves of Shahed-136 delta-wings,
 * Jet Cruise Missiles, Lancet X-wings, Hexacopter Bombers & Recon Scouts!
 * Features 3 switchable camera views (radar / gunner thermal turret / direct missile guidance),
 * proportional navigation SAMs, proximity airbursts, and burning multi-part aircraft breakups!
 */
export function AirDefenseModeScene({
  mapId,
  sector,
  visionMode,
  isPaused,
  inputRef,
  touchRef,
  mats,
  onScoreAdd,
  onTelemetry,
  onBuildingHit,
  samBatteryRequest,
  samCameraRequest,
  samFireTrigger = 0,
}: {
  mapId: MapId;
  sector: number;
  visionMode: VisionMode;
  isPaused: boolean;
  inputRef: React.MutableRefObject<InputSnapshot>;
  touchRef: React.MutableRefObject<TouchState>;
  mats: ReturnType<typeof useSharedMaterials>;
  onScoreAdd: (pts: number) => void;
  onTelemetry: (sam: SamTelemetry) => void;
  onBuildingHit?: (
    x: number,
    y: number,
    z: number,
    radius: number,
    solidHit?: SolidHitResult,
  ) => void;
  samBatteryRequest?: {type: SamBatteryType; seq: number} | null;
  samCameraRequest?: {mode: SamCameraMode; seq: number} | null;
  samFireTrigger?: number;
}) {
  const {camera} = useThree();
  const isCity = mapId === 'city';
  const defCenterZ = 0;

  const batteriesRef = useRef<BatteryRuntime[]>([]);
  const initBatteries = useCallback(() => {
    const coords: Array<{type: SamBatteryType; x: number; z: number}> = isCity
      ? [
          {type: 'patriot', x: -165, z: 215},
          {type: 'pantsir', x: 0, z: 235},
          {type: 'gepard', x: 165, z: 205},
        ]
      : [
          {type: 'patriot', x: -95, z: 140},
          {type: 'pantsir', x: 25, z: 110},
          {type: 'gepard', x: 110, z: -20},
        ];
    batteriesRef.current = coords.map((c) => {
      const preset = SAM_BATTERY_PRESETS.find((p) => p.type === c.type)!;
      const gy = isCity ? 0.14 : sampleTerrainHeight(c.x, c.z, sector, mapId);
      return {
        type: c.type,
        x: c.x,
        y: gy,
        z: c.z,
        yaw: 0,
        pitch: 0.42,
        missiles: preset.maxMissiles,
        maxMissiles: preset.maxMissiles,
        reloading: false,
        reloadTimer: 0,
        reloadSec: preset.reloadSec,
        cannonHeat: 0,
        fireCooldown: 0,
        cannonCooldown: 0,
      };
    });
  }, [isCity, sector, mapId]);

  const [batteryRenderList, setBatteryRenderList] = useState<BatteryRuntime[]>([]);
  const activeBatteryRef = useRef<SamBatteryType>('pantsir');
  const camModeRef = useRef<SamCameraMode>('radar');
  const gunYawRef = useRef(0);
  const gunPitchRef = useRef(0.32);
  const orbitAngleRef = useRef(0.42);
  const radarElevRef = useRef(isCity ? 195 : 165);
  const radarDistRef = useRef(isCity ? 390 : 290);
  const turretFovRef = useRef(62);
  const missileCamDistRef = useRef(14);
  const missileSteerXRef = useRef(0);
  const missileSteerYRef = useRef(0);
  const prevLmbDownRef = useRef(false);
  const lmbDragDistRef = useRef(0);
  const lmbPendingClickRef = useRef(false);
  const hoveredTargetIdRef = useRef(-1);
  const cityIntegrityRef = useRef(100);
  const waveRef = useRef(1);
  const waveBreakRef = useRef(0);
  const interceptedRef = useRef(0);
  const leakedRef = useRef(0);
  const nextThreatIdRef = useRef(1);
  const nextMissileIdRef = useRef(1);
  const nextDebrisIdRef = useRef(1);
  const statusBannerRef = useRef('ВОЛНА 1 · ВХОДЯЩИЕ ЦЕЛИ');
  const statusTimerRef = useRef(3.5);
  const hudTimerRef = useRef(0);
  const buzzTimerRef = useRef(0);
  const followedMissileIdRef = useRef(-1);

  const threatsRef = useRef<IncomingThreat[]>([]);
  const [renderedThreats, setRenderedThreats] = useState<IncomingThreat[]>([]);
  const threatGroupRefs = useRef<Map<number, THREE.Group>>(new Map());

  const missilesRef = useRef<SamMissile[]>([]);
  const [renderedMissiles, setRenderedMissiles] = useState<SamMissile[]>([]);
  const missileGroupRefs = useRef<Map<number, THREE.Group>>(new Map());

  const debrisRef = useRef<DebrisPiece[]>([]);
  const [renderedDebris, setRenderedDebris] = useState<DebrisPiece[]>([]);
  const debrisGroupRefs = useRef<Map<number, THREE.Group>>(new Map());

  const smokeSprites = useMemo(() => new SoftSmokeSpritePool(180), []);
  useEffect(() => () => smokeSprites.dispose(), [smokeSprites]);
  const tracerMeshRef = useRef<THREE.InstancedMesh>(null);
  const tracerPoolRef = useRef<FlakTracer[]>(
    Array.from({length: MAX_TRACERS}, () => ({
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
  const fireballMeshRef = useRef<THREE.InstancedMesh>(null);
  const fireballPoolRef = useRef<Fireball[]>(
    Array.from({length: MAX_FIREBALLS}, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      age: 0,
      maxR: 12,
    })),
  );
  const flashLightRef = useRef<THREE.PointLight>(null);

  const lastBattSeqRef = useRef(samBatteryRequest?.seq ?? 0);
  const lastCamSeqRef = useRef(samCameraRequest?.seq ?? 0);
  const lastFireTriggerRef = useRef(samFireTrigger);

  const spawnSmoke = useCallback(
    (
      kind: SmokePuff['kind'],
      x: number,
      y: number,
      z: number,
      vx: number,
      vy: number,
      vz: number,
      scale: number,
      maxLife: number,
    ) => {
      smokeSprites.spawn({
        x,
        y,
        z,
        vx: vx * 0.45,
        vy: Math.max(0.55, vy * 0.45),
        vz: vz * 0.45,
        startScale: Math.max(1.2, scale),
        endScale: Math.max(3.0, scale * 2.5),
        color:
          kind === 'fire'
            ? '#ea580c'
            : kind === 'white'
              ? '#524d46'
              : TACTICAL_SMOKE_COLOR,
        opacity: SMOKE_MAX_OPACITY,
        maxLife: Math.min(SMOKE_MAX_LIFE_SEC, Math.max(0.45, maxLife)),
      });
    },
    [smokeSprites],
  );

  const spawnFireball = useCallback((x: number, y: number, z: number, maxR = 14) => {
    const pool = fireballPoolRef.current;
    for (let i = 0; i < MAX_FIREBALLS; i++) {
      if (pool[i].active) continue;
      pool[i].active = true;
      pool[i].x = x;
      pool[i].y = y;
      pool[i].z = z;
      pool[i].age = 0;
      pool[i].maxR = maxR;
      break;
    }
    if (flashLightRef.current) {
      flashLightRef.current.position.set(x, y, z);
      flashLightRef.current.intensity = 175;
    }
  }, []);

  const spawnWave = useCallback((waveNum: number) => {
    const count = Math.min(11, 4 + waveNum * 2);
    const poolModels: UavModelId[] = [
      'shahed',
      'shahed',
      'lancet_x',
      'cruise_missile',
      'hex_bomber',
      'recon_scout',
    ];
    const created: IncomingThreat[] = [];
    for (let i = 0; i < count; i++) {
      const model =
        waveNum === 1 && i < 3
          ? 'shahed'
          : poolModels[(waveNum + i) % poolModels.length];
      const preset = UAV_MODEL_PRESETS.find((u) => u.id === model) ?? UAV_MODEL_PRESETS[1];
      const az = -Math.PI * 0.42 + (i / Math.max(1, count - 1)) * Math.PI * 0.84 + (Math.random() - 0.5) * 0.25;
      const dist = (isCity ? 680 : 540) + i * 52 + Math.random() * 65;
      const sx = Math.sin(az) * dist;
      const sz = -Math.cos(az) * dist;
      const tx = (Math.random() - 0.5) * (isCity ? 340 : 120);
      const tz = defCenterZ + (Math.random() - 0.5) * (isCity ? 240 : 90);
      const alt =
        model === 'hex_bomber'
          ? 72 + Math.random() * 28
          : model === 'cruise_missile'
            ? 85 + Math.random() * 35
            : 105 + Math.random() * 55;
      const dx = tx - sx;
      const dz = tz - sz;
      const len = Math.max(1, Math.hypot(dx, dz));
      const spd = preset.cruiseSpeed * (0.72 + Math.min(0.45, waveNum * 0.06));
      created.push({
        id: nextThreatIdRef.current++,
        model,
        x: sx,
        y: alt,
        z: sz,
        vx: (dx / len) * spd,
        vy: 0,
        vz: (dz / len) * spd,
        yaw: Math.atan2(-dx, -dz),
        pitch: 0,
        roll: 0,
        speed: spd,
        hp: 1,
        alive: true,
        crashing: false,
        crashed: false,
        smokeTimer: 0,
        spinRate: (Math.random() > 0.5 ? 1 : -1) * (2.6 + Math.random() * 1.4),
        targetX: tx,
        targetZ: tz,
      });
    }
    threatsRef.current = [...threatsRef.current.filter((t) => !t.crashed), ...created];
    setRenderedThreats([...threatsRef.current]);
    statusBannerRef.current = `ВОЛНА ${waveNum} · ОБНАРУЖЕНО ${count} ЦЕЛЕЙ!`;
    statusTimerRef.current = 3.8;
    fpvAudio.playRadioChirp();
  }, [isCity]);

  const breakThreat = useCallback(
    (thr: IncomingThreat, hitX: number, hitY: number, hitZ: number) => {
      if (!thr.alive) return;
      thr.alive = false;
      thr.crashing = true;
      interceptedRef.current += 1;
      // Hide leftWing & rightWing on the spiraling fuselage so it splits cleanly into 3 burning falling pieces!
      thr.detachedPart = 'leftWing';
      thr.vy = -4.2;
      const side = Math.random() < 0.5 ? -1 : 1;
      thr.vx *= 0.68;
      thr.vz *= 0.68;

      // Spawn BOTH detached burning wings (`leftWing` & `rightWing`) as separate tumbling gravity pieces
      const spawnedPieces: DebrisPiece[] = [];
      const wingSpecs: Array<{part: UavPartId; dirX: number}> = [
        {part: 'leftWing', dirX: -1},
        {part: 'rightWing', dirX: 1},
      ];
      for (const ws of wingSpecs) {
        const rightX = Math.cos(thr.yaw) * ws.dirX;
        const rightZ = -Math.sin(thr.yaw) * ws.dirX;
        spawnedPieces.push({
          id: nextDebrisIdRef.current++,
          model: thr.model,
          part: ws.part,
          x: hitX + rightX * 2.6,
          y: hitY,
          z: hitZ + rightZ * 2.6,
          vx: thr.vx * 0.4 + rightX * (10 + Math.random() * 8),
          vy: 3.5 + Math.random() * 6.5,
          vz: thr.vz * 0.4 + rightZ * (10 + Math.random() * 8),
          rx: 0,
          ry: thr.yaw,
          rz: 0,
          vrx: (Math.random() - 0.5) * 9,
          vry: (Math.random() - 0.5) * 7,
          vrz: (Math.random() - 0.5) * 9,
          smokeTimer: 0,
          settled: false,
        });
      }
      // Also spawn detached burning tail/fuselage chunk on fast cruise missiles or side hits
      if (side > 0 || thr.model === 'cruise_missile') {
        spawnedPieces.push({
          id: nextDebrisIdRef.current++,
          model: thr.model,
          part: 'tailSection',
          x: hitX,
          y: hitY + 0.5,
          z: hitZ,
          vx: thr.vx * 0.35 + (Math.random() - 0.5) * 12,
          vy: 5.0 + Math.random() * 7.0,
          vz: thr.vz * 0.35 + (Math.random() - 0.5) * 12,
          rx: Math.random() * 3,
          ry: thr.yaw,
          rz: Math.random() * 3,
          vrx: (Math.random() - 0.5) * 11,
          vry: (Math.random() - 0.5) * 8,
          vrz: (Math.random() - 0.5) * 11,
          smokeTimer: 0,
          settled: false,
        });
      }
      debrisRef.current = [...debrisRef.current.slice(-24), ...spawnedPieces];
      setRenderedDebris([...debrisRef.current]);
      spawnFireball(hitX, hitY, hitZ, 13.5);
      fpvAudio.playExplosion(false);
      onScoreAdd(thr.model === 'cruise_missile' ? 400 : 250);
    },
    [onScoreAdd, spawnFireball],
  );

  const findBestTarget = useCallback((batt: BatteryRuntime, aimDir?: THREE.Vector3): IncomingThreat | null => {
    const preset = SAM_BATTERY_PRESETS.find((p) => p.type === batt.type)!;
    let best: IncomingThreat | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < threatsRef.current.length; i++) {
      const th = threatsRef.current[i];
      if (!th.alive) continue;
      const dist = Math.hypot(th.x - batt.x, th.y - batt.y, th.z - batt.z);
      if (dist > preset.rangeM * 1.15) continue;
      let score = dist;
      if (aimDir) {
        const dx = (th.x - batt.x) / Math.max(1, dist);
        const dy = (th.y - (batt.y + 4)) / Math.max(1, dist);
        const dz = (th.z - batt.z) / Math.max(1, dist);
        const dot = dx * aimDir.x + dy * aimDir.y + dz * aimDir.z;
        if (dot < 0.72) continue;
        score = (1 - dot) * 900 + dist * 0.25;
      }
      if (score < bestScore) {
        bestScore = score;
        best = th;
      }
    }
    return best;
  }, []);

  /** Pick the alive incoming threat closest to the mouse cursor (in NDC -1..1 space). */
  const findTargetNearCursor = useCallback(
    (batt: BatteryRuntime, cursorNx: number, cursorNy: number, maxNdcDist = 0.48): IncomingThreat | null => {
      const preset = SAM_BATTERY_PRESETS.find((p) => p.type === batt.type)!;
      camera.getWorldDirection(_vecFwd);
      let best: IncomingThreat | null = null;
      let bestD = maxNdcDist;
      for (let i = 0; i < threatsRef.current.length; i++) {
        const th = threatsRef.current[i];
        if (!th.alive) continue;
        const dist = Math.hypot(th.x - batt.x, th.y - batt.y, th.z - batt.z);
        if (dist > preset.rangeM * 1.2) continue;
        _vecTmp.set(th.x - camera.position.x, th.y - camera.position.y, th.z - camera.position.z);
        if (_vecTmp.dot(_vecFwd) <= 0) continue;
        _projVec.set(th.x, th.y, th.z).project(camera);
        if (_projVec.z < -1 || _projVec.z > 1) continue;
        const dNdc = Math.hypot(_projVec.x - cursorNx, _projVec.y - cursorNy);
        if (dNdc < bestD) {
          bestD = dNdc;
          best = th;
        }
      }
      return best;
    },
    [camera],
  );

  const fireActiveSam = useCallback(() => {
    const batt = batteriesRef.current.find((b) => b.type === activeBatteryRef.current);
    if (!batt || batt.fireCooldown > 0) return;
    const preset = SAM_BATTERY_PRESETS.find((p) => p.type === batt.type)!;
    if (batt.reloading || batt.missiles <= 0) {
      if (!batt.reloading) {
        batt.reloading = true;
        batt.reloadTimer = batt.reloadSec;
      }
      return;
    }

    const ptr = inputRef.current.pointer;
    let target: IncomingThreat | null = null;
    if (camModeRef.current === 'turret') {
      if (ptr.locked) {
        camera.getWorldDirection(_vecFwd);
        target = findBestTarget(batt, _vecFwd) ?? findTargetNearCursor(batt, 0, 0, 0.55);
      } else {
        target =
          findTargetNearCursor(batt, ptr.active ? ptr.nx : 0, ptr.active ? ptr.ny : 0, 0.55) ??
          (() => {
            camera.getWorldDirection(_vecFwd);
            return findBestTarget(batt, _vecFwd);
          })();
      }
    } else if (camModeRef.current === 'radar' && ptr.active && !touchRef.current.usingTouch) {
      target = findTargetNearCursor(batt, ptr.nx, ptr.ny, 0.48);
    }
    if (!target) target = findBestTarget(batt);
    if (!target) {
      statusBannerRef.current = 'НЕТ ЦЕЛИ В ЗОНЕ ПОРАЖЕНИЯ';
      statusTimerRef.current = 1.6;
      return;
    }

    batt.missiles -= 1;
    batt.fireCooldown = batt.type === 'patriot' ? 0.65 : 0.42;
    if (batt.missiles === 0) {
      batt.reloading = true;
      batt.reloadTimer = batt.reloadSec;
    }

    const yaw = Math.atan2(-(target.x - batt.x), -(target.z - batt.z));
    batt.yaw = yaw;
    const launchX = batt.x;
    const launchY = batt.y + 4.8;
    const launchZ = batt.z;
    const dx = target.x - launchX;
    const dy = target.y - launchY;
    const dz = target.z - launchZ;
    const len = Math.max(1, Math.hypot(dx, dy, dz));
    const initSpd = preset.missileSpeed * 0.65;

    const m: SamMissile = {
      id: nextMissileIdRef.current++,
      type: batt.type,
      x: launchX,
      y: launchY,
      z: launchZ,
      vx: (dx / len) * initSpd,
      vy: (dy / len) * initSpd + (batt.type === 'patriot' ? 28 : 12),
      vz: (dz / len) * initSpd,
      speed: preset.missileSpeed,
      turnRate: preset.missileTurnRate,
      proxRadius: preset.proxRadius,
      targetId: target.id,
      age: 0,
      maxAge: 9.0,
      active: true,
      smokeTimer: 0,
    };
    missilesRef.current = [...missilesRef.current.filter((x) => x.active), m];
    setRenderedMissiles([...missilesRef.current]);
    followedMissileIdRef.current = m.id;
    fpvAudio.playSamLaunch(batt.type === 'patriot');
    spawnSmoke('white', launchX, launchY, launchZ, 0, 4, 0, 3.2, 1.4);
  }, [camera, findBestTarget, findTargetNearCursor, inputRef, spawnSmoke, touchRef]);

  useEffect(() => {
    initBatteries();
    setBatteryRenderList([...batteriesRef.current]);
    spawnWave(1);
    return () => {
      threatsRef.current = [];
      missilesRef.current = [];
      debrisRef.current = [];
    };
  }, [initBatteries, spawnWave]);

  useEffect(() => {
    if (samBatteryRequest && samBatteryRequest.seq !== lastBattSeqRef.current) {
      lastBattSeqRef.current = samBatteryRequest.seq;
      activeBatteryRef.current = samBatteryRequest.type;
    }
  }, [samBatteryRequest]);

  useEffect(() => {
    if (samCameraRequest && samCameraRequest.seq !== lastCamSeqRef.current) {
      lastCamSeqRef.current = samCameraRequest.seq;
      camModeRef.current = samCameraRequest.mode;
      // Snap optical turret onto the nearest threat when entering turret view
      if (samCameraRequest.mode === 'turret') {
        const batt = batteriesRef.current.find((b) => b.type === activeBatteryRef.current);
        if (batt) {
          const tgt = findBestTarget(batt);
          if (tgt) {
            const dx = tgt.x - batt.x;
            const dy = tgt.y - (batt.y + 6.2);
            const dz = tgt.z - batt.z;
            const hd = Math.max(1, Math.hypot(dx, dz));
            gunYawRef.current = Math.atan2(-dx, -dz);
            gunPitchRef.current = THREE.MathUtils.clamp(Math.atan2(dy, hd), 0.06, 1.25);
          }
        }
      }
    }
  }, [samCameraRequest, findBestTarget]);

  useEffect(() => {
    if (samFireTrigger !== lastFireTriggerRef.current) {
      lastFireTriggerRef.current = samFireTrigger;
      fireActiveSam();
    }
  }, [samFireTrigger, fireActiveSam]);

  useFrame(({clock}, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    if (isPaused) return;

    const input = inputRef.current;
    const touch = touchRef.current;
    if (statusTimerRef.current > 0) statusTimerRef.current = Math.max(0, statusTimerRef.current - dt);

    // Quick keyboard battery switch (1 Patriot / 2 Pantsir / 3 Gepard)
    if (input.squadSlotRequest >= 0) {
      const idx = input.squadSlotRequest;
      input.squadSlotRequest = -1;
      if (idx === 0) activeBatteryRef.current = 'patriot';
      else if (idx === 1) activeBatteryRef.current = 'pantsir';
      else if (idx === 2) activeBatteryRef.current = 'gepard';
    }
    // Quick camera switch (T cycles Radar -> Turret -> Missile Cam)
    if (input.thirdPersonTrigger > 0) {
      input.thirdPersonTrigger = 0;
      camModeRef.current =
        camModeRef.current === 'radar'
          ? 'turret'
          : camModeRef.current === 'turret'
            ? 'missile'
            : 'radar';
    }

    const activeBatt =
      batteriesRef.current.find((b) => b.type === activeBatteryRef.current) ??
      batteriesRef.current[0];

    // Reload & heat timers on all batteries
    for (let i = 0; i < batteriesRef.current.length; i++) {
      const b = batteriesRef.current[i];
      b.fireCooldown = Math.max(0, b.fireCooldown - dt);
      b.cannonCooldown = Math.max(0, b.cannonCooldown - dt);
      b.cannonHeat = Math.max(0, b.cannonHeat - dt * 22);
      if (b.reloading) {
        b.reloadTimer -= dt;
        if (b.reloadTimer <= 0) {
          b.reloading = false;
          b.missiles = b.maxMissiles;
        }
      }
    }

    const ptr = input.pointer;

    // Scroll wheel: optical zoom in Turret, distance zoom in Radar / Missile view
    if (Math.abs(ptr.wheelDelta) > 0.01) {
      const wd = ptr.wheelDelta;
      ptr.wheelDelta = 0;
      if (camModeRef.current === 'turret') {
        turretFovRef.current = THREE.MathUtils.clamp(turretFovRef.current + wd * 0.045, 22, 68);
      } else if (camModeRef.current === 'missile') {
        missileCamDistRef.current = THREE.MathUtils.clamp(missileCamDistRef.current + wd * 0.025, 8, 32);
      } else {
        radarDistRef.current = THREE.MathUtils.clamp(radarDistRef.current + wd * 0.35, 160, 560);
      }
    }

    // Track drag distance so Radar drag-orbit doesn't fire an accidental SAM on release
    if (ptr.down) {
      if (!prevLmbDownRef.current) {
        lmbDragDistRef.current = 0;
        lmbPendingClickRef.current = true;
      }
      lmbDragDistRef.current += Math.hypot(ptr.dragDx, ptr.dragDy);
    } else if (prevLmbDownRef.current) {
      if (camModeRef.current === 'radar' && lmbPendingClickRef.current && lmbDragDistRef.current < 8 && !touch.usingTouch) {
        fireActiveSam();
      }
      lmbPendingClickRef.current = false;
      lmbDragDistRef.current = 0;
    }
    prevLmbDownRef.current = ptr.down;

    // Full Mouse Steering & Aiming across ALL 3 camera modes!
    const zoomSens = THREE.MathUtils.clamp(turretFovRef.current / 62, 0.35, 1.0);
    missileSteerXRef.current = 0;
    missileSteerYRef.current = 0;
    if (camModeRef.current === 'turret' && activeBatt) {
      if (ptr.locked) {
        gunYawRef.current -= ptr.dx * 0.0028 * zoomSens;
        gunPitchRef.current = THREE.MathUtils.clamp(
          gunPitchRef.current - ptr.dy * 0.0026 * zoomSens,
          0.04,
          1.32,
        );
        ptr.dx = 0;
        ptr.dy = 0;
      } else if (!touch.usingTouch) {
        if ((ptr.down || ptr.rightDown) && (Math.abs(ptr.dragDx) > 0 || Math.abs(ptr.dragDy) > 0)) {
          // Crisp direct drag-aiming for iframe / unlocked play
          gunYawRef.current -= ptr.dragDx * 0.0042 * zoomSens;
          gunPitchRef.current = THREE.MathUtils.clamp(
            gunPitchRef.current - ptr.dragDy * 0.0038 * zoomSens,
            0.04,
            1.32,
          );
          ptr.dragDx = 0;
          ptr.dragDy = 0;
        } else if (ptr.active) {
          // Smooth responsive hover-aim toward cursor with tiny center deadzone
          const ax = Math.abs(ptr.nx) > 0.04 ? ptr.nx : 0;
          const ay = Math.abs(ptr.ny) > 0.04 ? ptr.ny : 0;
          gunYawRef.current -= ax * 2.45 * zoomSens * dt;
          gunPitchRef.current = THREE.MathUtils.clamp(
            gunPitchRef.current + ay * 1.85 * zoomSens * dt,
            0.04,
            1.32,
          );
        }
      }
      if (input.actions.left) gunYawRef.current += 1.65 * dt;
      if (input.actions.right) gunYawRef.current -= 1.65 * dt;
      if (input.actions.up) gunPitchRef.current = Math.min(1.32, gunPitchRef.current + 1.15 * dt);
      if (input.actions.down) gunPitchRef.current = Math.max(0.04, gunPitchRef.current - 1.15 * dt);
      if (touch.stickActive) {
        gunYawRef.current -= touch.stickX * 1.65 * dt;
        gunPitchRef.current = THREE.MathUtils.clamp(
          gunPitchRef.current - touch.stickY * 1.15 * dt,
          0.04,
          1.32,
        );
      }
      activeBatt.yaw = gunYawRef.current;
      activeBatt.pitch = gunPitchRef.current;
    } else if (camModeRef.current === 'radar') {
      // Mouse drag orbits the tactical radar command camera smoothly
      if (ptr.locked) {
        orbitAngleRef.current -= ptr.dx * 0.0032;
        radarElevRef.current = THREE.MathUtils.clamp(radarElevRef.current + ptr.dy * 0.45, 70, 320);
        ptr.dx = 0;
        ptr.dy = 0;
      } else if (ptr.down && !touch.usingTouch && (Math.abs(ptr.dragDx) > 0 || Math.abs(ptr.dragDy) > 0)) {
        orbitAngleRef.current -= ptr.dragDx * 0.0045;
        radarElevRef.current = THREE.MathUtils.clamp(radarElevRef.current + ptr.dragDy * 0.65, 70, 320);
        ptr.dragDx = 0;
        ptr.dragDy = 0;
      } else if (!ptr.down) {
        ptr.dragDx = 0;
        ptr.dragDy = 0;
      }
    } else if (camModeRef.current === 'missile') {
      // Subtle manual command-line-of-sight steering bias on active SAM missile!
      if (ptr.locked) {
        missileSteerXRef.current = THREE.MathUtils.clamp(ptr.dx * 0.08, -1, 1);
        missileSteerYRef.current = THREE.MathUtils.clamp(-ptr.dy * 0.08, -1, 1);
        ptr.dx = 0;
        ptr.dy = 0;
      } else if (ptr.active && !touch.usingTouch) {
        missileSteerXRef.current = Math.abs(ptr.nx) > 0.08 ? ptr.nx * 0.85 : 0;
        missileSteerYRef.current = Math.abs(ptr.ny) > 0.08 ? ptr.ny * 0.85 : 0;
        ptr.dragDx = 0;
        ptr.dragDy = 0;
      }
    }

    // Launch SAM Missile on Left-Click (immediate in turret/missile; click-release in radar so drag orbits cleanly)
    const immediateClickFire = camModeRef.current !== 'radar' && input.fireTrigger > 0;
    const fireSamInput =
      immediateClickFire || input.jumpTrigger > 0 || (touch.taps.fire ?? 0) > 0;
    if (input.fireTrigger > 0 && camModeRef.current === 'radar') {
      // Consume trigger; radar click fires on pointerup if dragDist < 8px
      input.fireTrigger = 0;
    }
    if (fireSamInput) {
      input.fireTrigger = 0;
      input.jumpTrigger = 0;
      if (touch.taps) touch.taps.fire = 0;
      fireActiveSam();
    }

    // Twin 30mm / 35mm Autocannon Flak Burst on Right-Click / Shift / Touch hold — aimed right at mouse!
    const presetActive = SAM_BATTERY_PRESETS.find((p) => p.type === activeBatt?.type);
    const wantsCannon =
      activeBatt &&
      presetActive?.hasCannon &&
      activeBatt.cannonHeat < 96 &&
      activeBatt.cannonCooldown <= 0 &&
      (ptr.rightDown || input.actions.throttleUp || Boolean(touch.held.cannon));
    if (wantsCannon && activeBatt) {
      activeBatt.cannonCooldown = 0.085;
      activeBatt.cannonHeat = Math.min(100, activeBatt.cannonHeat + 4.8);
      if (camModeRef.current === 'turret') {
        camera.getWorldDirection(_vecFwd);
      } else if (camModeRef.current === 'radar' && ptr.active && !touch.usingTouch) {
        const hoverTgt = findTargetNearCursor(activeBatt, ptr.nx, ptr.ny, 0.45);
        if (hoverTgt) {
          _vecFwd.set(hoverTgt.x - activeBatt.x, hoverTgt.y - (activeBatt.y + 4.2), hoverTgt.z - activeBatt.z).normalize();
        } else {
          _ndcVec.set(ptr.nx, ptr.ny);
          _raycaster.setFromCamera(_ndcVec, camera);
          _vecTmp.copy(camera.position).addScaledVector(_raycaster.ray.direction, 320);
          _vecFwd.set(_vecTmp.x - activeBatt.x, Math.max(25, _vecTmp.y) - (activeBatt.y + 4.2), _vecTmp.z - activeBatt.z).normalize();
        }
        activeBatt.yaw = Math.atan2(-_vecFwd.x, -_vecFwd.z);
        activeBatt.pitch = Math.asin(Math.max(-0.5, Math.min(0.95, _vecFwd.y)));
      } else {
        const tg = findBestTarget(activeBatt);
        if (tg) {
          _vecFwd.set(tg.x - activeBatt.x, tg.y - (activeBatt.y + 4.2), tg.z - activeBatt.z).normalize();
          activeBatt.yaw = Math.atan2(-_vecFwd.x, -_vecFwd.z);
          activeBatt.pitch = Math.asin(Math.max(-0.5, Math.min(0.95, _vecFwd.y)));
        } else {
          _vecFwd.set(0, 0.5, -1).normalize();
        }
      }
      const tr = tracerPoolRef.current.find((x) => !x.active);
      if (tr) {
        tr.active = true;
        tr.x = activeBatt.x;
        tr.y = activeBatt.y + 4.1;
        tr.z = activeBatt.z;
        const spread = 0.032;
        tr.vx = (_vecFwd.x + (Math.random() - 0.5) * spread) * 280;
        tr.vy = (_vecFwd.y + (Math.random() - 0.5) * spread) * 280;
        tr.vz = (_vecFwd.z + (Math.random() - 0.5) * spread) * 280;
        tr.life = 0;
      }
      fpvAudio.playFlakBurst();
    }

    // Update Incoming UAV Threats & Distinct Shahed-136 Buzz Audio (with solid Box3 building impact!)
    let threatsAlive = 0;
    let closestShahed = 999;
    for (let i = 0; i < threatsRef.current.length; i++) {
      const th = threatsRef.current[i];
      if (th.crashed) continue;
      const px = th.x;
      const py = th.y;
      const pz = th.z;
      if (th.alive) {
        threatsAlive++;
        th.x += th.vx * dt;
        th.y += th.vy * dt;
        th.z += th.vz * dt;
        th.roll = Math.sin(t * 1.4 + th.id) * 0.14;
        if (th.model === 'shahed') {
          const d = Math.hypot(th.x, th.z);
          if (d < closestShahed) closestShahed = d;
        }
        // Subtle contrail / exhaust behind jets
        if (th.model === 'cruise_missile') {
          th.smokeTimer -= dt;
          if (th.smokeTimer <= 0) {
            th.smokeTimer = 0.05;
            spawnSmoke('white', th.x, th.y, th.z, 0, 0.5, 0, 0.9, 1.3);
          }
        }
        // Check solid building Box3 hit against incoming Shahed / cruise missile!
        _prevPosVec.set(px, py, pz);
        _curPosVec.set(th.x, th.y, th.z);
        const solidHit = checkSolidCollidersHit(_curPosVec, 2.2, undefined, _prevPosVec);
        if (solidHit) {
          th.alive = false;
          th.crashed = true;
          leakedRef.current += 1;
          cityIntegrityRef.current = Math.max(0, cityIntegrityRef.current - 12);
          spawnFireball(solidHit.point.x, solidHit.point.y, solidHit.point.z, 22);
          fpvAudio.playExplosion(true);
          onBuildingHit?.(solidHit.point.x, solidHit.point.y, solidHit.point.z, 34, solidHit);
          statusBannerRef.current = 'ПОПАДАНИЕ В ЗДАНИЕ! ОБРУШЕНИЕ СТЕНЫ!';
          statusTimerRef.current = 3.2;
        } else if (Math.hypot(th.x - th.targetX, th.z - th.targetZ) < 32) {
          // Threat reached defended city / road center -> damage city integrity, trigger multi-stage building damage & explode!
          th.alive = false;
          th.crashed = true;
          leakedRef.current += 1;
          cityIntegrityRef.current = Math.max(0, cityIntegrityRef.current - 12);
          spawnFireball(th.x, 18, th.z, 22);
          fpvAudio.playExplosion(true);
          onBuildingHit?.(th.x, 16, th.z, 38);
          statusBannerRef.current = 'ПРОРЫВ! ПОВРЕЖДЕНИЕ ЗДАНИЙ СЕКТОРА!';
          statusTimerRef.current = 3.2;
        }
      } else if (th.crashing) {
        // Damaged UAV fuselage spirals downward under REAL gravity (vy -= 9.8 * dt) leaving thick black smoke!
        th.vy -= 9.8 * dt;
        th.yaw += th.spinRate * 0.72 * dt;
        th.roll += th.spinRate * 1.5 * dt;
        th.pitch = Math.max(-1.25, th.pitch - 0.35 * dt);
        th.x += th.vx * 0.75 * dt;
        th.y += th.vy * dt;
        th.z += th.vz * 0.75 * dt;
        th.smokeTimer -= dt;
        if (th.smokeTimer <= 0) {
          th.smokeTimer = 0.05;
          spawnSmoke('smoke', th.x, th.y, th.z, 0, 2.5, 0, 2.0, 2.4);
          if (Math.random() < 0.5) spawnSmoke('fire', th.x, th.y, th.z, 0, 1, 0, 1.0, 0.35);
        }
        // Check building Box3 impact while spiraling down!
        _prevPosVec.set(px, py, pz);
        _curPosVec.set(th.x, th.y, th.z);
        const crashHit = checkSolidCollidersHit(_curPosVec, 2.0, undefined, _prevPosVec);
        const gy = isCity ? 0.2 : sampleTerrainHeight(th.x, th.z, sector, mapId);
        if (crashHit) {
          th.crashing = false;
          th.crashed = true;
          spawnFireball(crashHit.point.x, crashHit.point.y, crashHit.point.z, 17);
          fpvAudio.playExplosion(true);
          onBuildingHit?.(crashHit.point.x, crashHit.point.y, crashHit.point.z, 26, crashHit);
        } else if (th.y <= gy + 1.0) {
          th.y = gy + 1.0;
          th.crashing = false;
          th.crashed = true;
          spawnFireball(th.x, gy + 2, th.z, 17);
          fpvAudio.playExplosion(true);
          onBuildingHit?.(th.x, gy + 4, th.z, 28);
        }
      }
      const grp = threatGroupRefs.current.get(th.id);
      if (grp) {
        grp.visible = !th.crashed;
        grp.position.set(th.x, th.y, th.z);
        grp.rotation.set(th.pitch, th.yaw, th.roll);
      }
    }

    if (closestShahed < 340) {
      buzzTimerRef.current -= dt;
      if (buzzTimerRef.current <= 0) {
        buzzTimerRef.current = 0.22;
        fpvAudio.playShahedBuzzTick();
      }
    }

    // Spawn next escalating wave when clear
    if (threatsAlive === 0) {
      if (waveBreakRef.current <= 0) {
        waveBreakRef.current = 4.5;
        statusBannerRef.current = `ВОЛНА ${waveRef.current} ОТБИТА!`;
        statusTimerRef.current = 4.0;
      } else {
        waveBreakRef.current -= dt;
        if (waveBreakRef.current <= 0) {
          waveRef.current += 1;
          spawnWave(waveRef.current);
        }
      }
    }

    // Update SAM Interceptor Missiles with Proportional Navigation & Proximity Fuze Detonation!
    let missileChanged = false;
    for (let i = 0; i < missilesRef.current.length; i++) {
      const m = missilesRef.current[i];
      if (!m.active) continue;
      m.age += dt;
      const target = threatsRef.current.find((t) => t.id === m.targetId && t.alive);
      if (target) {
        const dx = target.x - m.x;
        const dy = target.y - m.y;
        const dz = target.z - m.z;
        const dist = Math.hypot(dx, dy, dz);
        // Lead intercept proportional navigation vector
        const tGo = Math.min(2.2, dist / Math.max(40, m.speed));
        _vecDesired
          .set(
            target.x + target.vx * tGo - m.x,
            target.y + target.vy * tGo - m.y,
            target.z + target.vz * tGo - m.z,
          )
          .normalize();
        // Manual mouse command-guidance override when piloting in Missile Camera!
        if (camModeRef.current === 'missile' && m.id === followedMissileIdRef.current) {
          const mx = missileSteerXRef.current;
          const my = missileSteerYRef.current;
          if (Math.abs(mx) > 0.01 || Math.abs(my) > 0.01) {
            _vecRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
            _vecUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
            _vecDesired.addScaledVector(_vecRight, mx * 0.55).addScaledVector(_vecUp, my * 0.55).normalize();
          }
        }
        const curSpd = Math.hypot(m.vx, m.vy, m.vz) || 1;
        _vecTmp.set(m.vx / curSpd, m.vy / curSpd, m.vz / curSpd);
        _vecTmp.lerp(_vecDesired, Math.min(1, m.turnRate * dt)).normalize();
        m.vx = _vecTmp.x * m.speed;
        m.vy = _vecTmp.y * m.speed;
        m.vz = _vecTmp.z * m.speed;

        if (dist <= m.proxRadius) {
          m.active = false;
          missileChanged = true;
          breakThreat(target, m.x, m.y, m.z);
        }
      }
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;
      m.smokeTimer -= dt;
      if (m.smokeTimer <= 0) {
        m.smokeTimer = 0.032;
        spawnSmoke('white', m.x, m.y, m.z, 0, 0.4, 0, 1.45, 1.75);
      }
      // Check SAM missile impact against solid city building Box3!
      _curPosVec.set(m.x, m.y, m.z);
      const mSolid = checkSolidCollidersHit(_curPosVec, 1.2);
      if (mSolid) {
        m.active = false;
        missileChanged = true;
        spawnFireball(mSolid.point.x, mSolid.point.y, mSolid.point.z, 12);
        fpvAudio.playExplosion(false);
        onBuildingHit?.(mSolid.point.x, mSolid.point.y, mSolid.point.z, 18, mSolid);
      } else if (m.age > m.maxAge || m.y < 0.2) {
        m.active = false;
        missileChanged = true;
      }
      const mGrp = missileGroupRefs.current.get(m.id);
      if (mGrp) {
        mGrp.visible = m.active;
        mGrp.position.set(m.x, m.y, m.z);
        mGrp.lookAt(m.x + m.vx, m.y + m.vy, m.z + m.vz);
        mGrp.rotateY(Math.PI);
      }
    }
    if (missileChanged) {
      missilesRef.current = missilesRef.current.filter((m) => m.active);
      setRenderedMissiles([...missilesRef.current]);
    }

    // Update 30mm / 35mm Flak Tracers + Airburst Detonation
    if (tracerMeshRef.current) {
      for (let i = 0; i < MAX_TRACERS; i++) {
        const tr = tracerPoolRef.current[i];
        if (!tr.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          tracerMeshRef.current.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        tr.life += dt;
        tr.x += tr.vx * dt;
        tr.y += tr.vy * dt;
        tr.z += tr.vz * dt;
        let hit = tr.life > 1.85;
        if (!hit) {
          _curPosVec.set(tr.x, tr.y, tr.z);
          for (let ti = 0; ti < threatsRef.current.length; ti++) {
            const th = threatsRef.current[ti];
            if (!th.alive) continue;
            const tGrp = threatGroupRefs.current.get(th.id);
            let boxHit = false;
            if (tGrp) {
              tGrp.updateWorldMatrix(true, true);
              _uavBox.setFromObject(tGrp);
              _uavBox.expandByScalar(2.6); // flak proximity burst margin
              boxHit = _uavBox.containsPoint(_curPosVec);
            } else {
              _hitBoxCenter.set(th.x, th.y, th.z);
              boxHit = _curPosVec.distanceTo(_hitBoxCenter) < 9.5;
            }
            if (boxHit) {
              hit = true;
              spawnSmoke('flak', tr.x, tr.y, tr.z, 0, 0.5, 0, 3.2, 0.75);
              breakThreat(th, tr.x, tr.y, tr.z);
              break;
            }
          }
        }
        if (hit) {
          tr.active = false;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
        } else {
          _dummy.position.set(tr.x, tr.y, tr.z);
          _dummy.lookAt(tr.x + tr.vx, tr.y + tr.vy, tr.z + tr.vz);
          _dummy.scale.set(0.28, 0.28, 5.5);
          _dummy.updateMatrix();
        }
        tracerMeshRef.current.setMatrixAt(i, _dummy.matrix);
      }
      tracerMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    // Update Tumbling Burning Detached Wings/Tails (`leftWing`, `rightWing`, `tailSection`) with REAL gravity (vy -= 9.8 * dt)
    for (let i = 0; i < debrisRef.current.length; i++) {
      const db = debrisRef.current[i];
      if (!db.settled) {
        db.vy -= 9.8 * dt;
        db.x += db.vx * dt;
        db.y += db.vy * dt;
        db.z += db.vz * dt;
        db.rx += db.vrx * dt;
        db.ry += db.vry * dt;
        db.rz += db.vrz * dt;
        _curPosVec.set(db.x, db.y, db.z);
        const dbSolid = checkSolidCollidersHit(_curPosVec, 0.9);
        const gy = isCity ? 0.2 : sampleTerrainHeight(db.x, db.z, sector, mapId);
        if (dbSolid) {
          db.settled = true;
          spawnFireball(dbSolid.point.x, dbSolid.point.y, dbSolid.point.z, 8.5);
          fpvAudio.playExplosion(false);
          onBuildingHit?.(dbSolid.point.x, dbSolid.point.y, dbSolid.point.z, 16, dbSolid);
        } else if (db.y <= gy + 0.5) {
          db.y = gy + 0.5;
          // Secondary explosion on ground contact!
          spawnFireball(db.x, gy + 1.2, db.z, 7.5);
          fpvAudio.playExplosion(false);
          db.settled = true;
        }
      }
      db.smokeTimer -= dt;
      if (db.smokeTimer <= 0 && (!db.settled || Math.random() < 0.24)) {
        db.smokeTimer = 0.085;
        spawnSmoke('smoke', db.x, db.y, db.z, 0, 2.2, 0, 1.4, 1.5);
        if (!db.settled && Math.random() < 0.45) {
          spawnSmoke('fire', db.x, db.y, db.z, 0, 1.0, 0, 0.85, 0.3);
        }
      }
      const grp = debrisGroupRefs.current.get(db.id);
      if (grp) {
        grp.position.set(db.x, db.y, db.z);
        grp.rotation.set(db.rx, db.ry, db.rz);
      }
    }

    // Update soft radial-gradient Sprite smoke pool
    smokeSprites.update(dt);

    if (fireballMeshRef.current) {
      for (let i = 0; i < MAX_FIREBALLS; i++) {
        const fb = fireballPoolRef.current[i];
        if (!fb.active) {
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          fireballMeshRef.current.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        fb.age += dt;
        const k = fb.age / 0.7;
        if (k >= 1) {
          fb.active = false;
          _dummy.position.set(0, -999, 0);
          _dummy.scale.setScalar(0.001);
        } else {
          _dummy.position.set(fb.x, fb.y, fb.z);
          _dummy.scale.setScalar(fb.maxR * (1 - Math.pow(1 - k, 3)));
          _color.setRGB(1, Math.max(0.15, 0.9 - k * 0.8), 0.15 * (1 - k));
          fireballMeshRef.current.setColorAt(i, _color);
        }
        _dummy.updateMatrix();
        fireballMeshRef.current.setMatrixAt(i, _dummy.matrix);
      }
      fireballMeshRef.current.instanceMatrix.needsUpdate = true;
      if (fireballMeshRef.current.instanceColor) fireballMeshRef.current.instanceColor.needsUpdate = true;
    }
    if (flashLightRef.current && flashLightRef.current.intensity > 0) {
      flashLightRef.current.intensity = Math.max(0, flashLightRef.current.intensity - dt * 280);
    }

    // Camera Mode Handling: Radar Command / Gunner Optical Turret / Direct Missile Guidance!
    const followMissile = missilesRef.current.find((m) => m.active && m.id === followedMissileIdRef.current) ??
      missilesRef.current.find((m) => m.active);
    if (camModeRef.current === 'missile' && followMissile) {
      const len = Math.max(1, Math.hypot(followMissile.vx, followMissile.vy, followMissile.vz));
      const mDist = missileCamDistRef.current;
      camera.position.set(
        followMissile.x - (followMissile.vx / len) * mDist,
        followMissile.y - (followMissile.vy / len) * mDist + 3.2,
        followMissile.z - (followMissile.vz / len) * mDist,
      );
      camera.lookAt(
        followMissile.x + followMissile.vx * 0.5,
        followMissile.y + followMissile.vy * 0.5,
        followMissile.z + followMissile.vz * 0.5,
      );
    } else if (camModeRef.current === 'turret' && activeBatt) {
      _euler.set(gunPitchRef.current, gunYawRef.current, 0, 'YXZ');
      camera.position.set(activeBatt.x, activeBatt.y + 6.2, activeBatt.z);
      camera.quaternion.setFromEuler(_euler);
    } else {
      orbitAngleRef.current += dt * (input.actions.left ? 0.55 : input.actions.right ? -0.55 : ptr.down ? 0 : 0.02);
      const rad = radarDistRef.current;
      camera.position.set(
        Math.sin(orbitAngleRef.current) * rad,
        radarElevRef.current,
        (isCity ? 180 : 140) + Math.cos(orbitAngleRef.current) * rad * 0.65,
      );
      camera.lookAt(0, 38, -80);
    }
    if (camera instanceof THREE.PerspectiveCamera) {
      const desiredFov =
        camModeRef.current === 'turret'
          ? turretFovRef.current
          : camModeRef.current === 'missile'
            ? 76
            : 68;
      if (Math.abs(camera.fov - desiredFov) > 0.25) {
        camera.fov = desiredFov;
        camera.updateProjectionMatrix();
      }
    }

    // Throttled PPI Radar & Telemetry Broadcast
    hudTimerRef.current += dt;
    if (hudTimerRef.current >= 0.08 && activeBatt) {
      hudTimerRef.current = 0;
      const contacts: SamRadarContact[] = [];
      const rangeScale = 720;
      batteriesRef.current.forEach((b, bi) => {
        contacts.push({
          id: 900 + bi,
          x: THREE.MathUtils.clamp(b.x / rangeScale, -0.94, 0.94),
          y: THREE.MathUtils.clamp(b.z / rangeScale, -0.94, 0.94),
          kind: 'battery',
        });
      });
      threatsRef.current.forEach((th) => {
        if (!th.alive) return;
        contacts.push({
          id: th.id,
          x: THREE.MathUtils.clamp(th.x / rangeScale, -0.94, 0.94),
          y: THREE.MathUtils.clamp(th.z / rangeScale, -0.94, 0.94),
          kind: 'threat',
          model: th.model,
          distM: Math.round(Math.hypot(th.x - activeBatt.x, th.z - activeBatt.z)),
        });
      });
      missilesRef.current.forEach((m) => {
        if (!m.active) return;
        contacts.push({
          id: 5000 + m.id,
          x: THREE.MathUtils.clamp(m.x / rangeScale, -0.94, 0.94),
          y: THREE.MathUtils.clamp(m.z / rangeScale, -0.94, 0.94),
          kind: 'missile',
        });
      });
      const lockTgt =
        (ptr.active && !touch.usingTouch && (camModeRef.current === 'radar' || camModeRef.current === 'turret')
          ? findTargetNearCursor(activeBatt, ptr.locked ? 0 : ptr.nx, ptr.locked ? 0 : ptr.ny, 0.5)
          : null) ?? findBestTarget(activeBatt);
      hoveredTargetIdRef.current = lockTgt?.id ?? -1;
      let targetInFront = false;
      let targetScreenX = 50;
      let targetScreenY = 50;
      if (lockTgt) {
        camera.getWorldDirection(_vecFwd);
        _vecTmp.set(lockTgt.x - camera.position.x, lockTgt.y - camera.position.y, lockTgt.z - camera.position.z);
        if (_vecTmp.dot(_vecFwd) > 0) {
          _projVec.set(lockTgt.x, lockTgt.y, lockTgt.z).project(camera);
          if (_projVec.z >= -1 && _projVec.z <= 1) {
            targetInFront = true;
            targetScreenX = THREE.MathUtils.clamp((_projVec.x * 0.5 + 0.5) * 100, 6, 94);
            targetScreenY = THREE.MathUtils.clamp((-_projVec.y * 0.5 + 0.5) * 100, 8, 90);
          }
        }
      }
      const lockPreset = lockTgt ? UAV_MODEL_PRESETS.find((u) => u.id === lockTgt.model) : undefined;
      onTelemetry({
        activeBattery: activeBatt.type,
        cameraMode: camModeRef.current,
        wave: waveRef.current,
        cityIntegrity: cityIntegrityRef.current,
        threatsAlive,
        threatsIntercepted: interceptedRef.current,
        threatsLeaked: leakedRef.current,
        missilesReady: activeBatt.missiles,
        missilesMax: activeBatt.maxMissiles,
        reloading: activeBatt.reloading,
        reloadPct: activeBatt.reloading
          ? Math.round((1 - activeBatt.reloadTimer / activeBatt.reloadSec) * 100)
          : 100,
        cannonHeat: Math.round(activeBatt.cannonHeat),
        lockedTargetLabel: lockPreset?.shortName ?? '',
        lockedTargetDistM: lockTgt
          ? Math.round(Math.hypot(lockTgt.x - activeBatt.x, lockTgt.z - activeBatt.z))
          : 0,
        missileInFlight: Boolean(followMissile),
        missileRangeM: followMissile
          ? Math.round(Math.hypot(followMissile.x - activeBatt.x, followMissile.z - activeBatt.z))
          : 0,
        batteries: batteriesRef.current.map((b) => ({
          type: b.type,
          name: SAM_BATTERY_PRESETS.find((p) => p.type === b.type)?.shortName ?? b.type,
          missiles: b.missiles,
          maxMissiles: b.maxMissiles,
          reloading: b.reloading,
        })),
        radarContacts: contacts,
        statusBanner: statusTimerRef.current > 0 ? statusBannerRef.current : '',
        waveBreakTimer: Math.ceil(Math.max(0, waveBreakRef.current)),
        zoomFactor:
          camModeRef.current === 'turret'
            ? Math.round((62 / turretFovRef.current) * 10) / 10
            : 1,
        targetScreenX,
        targetScreenY,
        targetInFront,
        pointerLocked: Boolean(ptr.locked),
      });
    }
  });

  return (
    <group>
      {/* 3 Detailed 3D Air-Defense Batteries (Patriot PAC-3, Pantsir-S1, Gepard/ZSU) */}
      {batteryRenderList.map((b) => (
        <SamBatteryMesh
          key={b.type}
          type={b.type}
          position={[b.x, b.y, b.z]}
          yaw={b.yaw}
          pitch={b.pitch}
          mats={mats}
        />
      ))}

      {/* Incoming Multi-Part UAV Waves (Shahed-136, Cruise Missiles, Lancet, Hexacopter, Orlan) */}
      {renderedThreats.map((th) => (
        <group
          key={`thr-${th.id}`}
          position={[th.x, th.y, th.z]}
          rotation={[th.pitch, th.yaw, th.roll]}
          ref={(el) => {
            if (el) threatGroupRefs.current.set(th.id, el);
            else threatGroupRefs.current.delete(th.id);
          }}>
          <MultiPartUavMesh
            model={th.model}
            detachedPart={th.detachedPart}
            burning={th.crashing}
            visionMode={visionMode}
            scale={1.85}
          />
        </group>
      ))}

      {/* Fired SAM Interceptor Missiles */}
      {renderedMissiles.map((m) => (
        <group
          key={`msl-${m.id}`}
          position={[m.x, m.y, m.z]}
          ref={(el) => {
            if (el) missileGroupRefs.current.set(m.id, el);
            else missileGroupRefs.current.delete(m.id);
          }}>
          <AirDefenseMissileMesh heavy={m.type === 'patriot'} />
        </group>
      ))}

      {/* Detached Burning Tumbling Wings & Tails (`leftWing`, `rightWing`, `tailSection`) */}
      {renderedDebris.map((db) => (
        <group
          key={`db-${db.id}`}
          position={[db.x, db.y, db.z]}
          rotation={[db.rx, db.ry, db.rz]}
          ref={(el) => {
            if (el) debrisGroupRefs.current.set(db.id, el);
            else debrisGroupRefs.current.delete(db.id);
          }}>
          <DetachedPartDebrisMesh
            kind={db.part === 'tailSection' ? 'uav_tail' : 'uav_wing'}
          />
        </group>
      ))}

      <primitive object={smokeSprites.group} />
      <instancedMesh ref={tracerMeshRef} args={[undefined, undefined, MAX_TRACERS]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#fef08a" toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={fireballMeshRef} args={[undefined, undefined, MAX_FIREBALLS]} frustumCulled={false}>
        <sphereGeometry args={[1, 12, 10]} />
        <meshBasicMaterial transparent opacity={0.9} toneMapped={false} />
      </instancedMesh>
      <pointLight ref={flashLightRef} color="#ff8c26" intensity={0} distance={140} decay={1.4} />
    </group>
  );
}
