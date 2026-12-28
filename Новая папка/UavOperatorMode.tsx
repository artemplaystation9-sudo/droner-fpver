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
import {UAV_MODEL_PRESETS} from './constants';
import {sampleRoadSpline, sampleTerrainHeight} from './environment';
import type {TouchState} from './Game';
import type {InputSnapshot} from './input';
import {DetachedPartDebrisMesh, FinnedMortarMunition, TargetMesh, type useSharedMaterials} from './models';
import {checkSolidCollidersHit, type SolidHitResult} from './solidColliders';
import type {
  DetachedPartKind,
  MapId,
  RwrStatus,
  SamBatteryType,
  SamRadarContact,
  TargetEntity,
  UavModelId,
  UavOperatorTelemetry,
  UavPartId,
  VisionMode,
} from './types';
import {
  AirDefenseMissileMesh,
  GroundCatapultTruckMesh,
  MultiPartUavMesh,
  SamBatteryMesh,
} from './uavModels';
import {gameAudio} from './utils';

const _vecDesired = new THREE.Vector3();
const _vecTmp = new THREE.Vector3();
const _prevPosVec = new THREE.Vector3();
const _curPosVec = new THREE.Vector3();
const _nosePosVec = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

const MAX_SMOKE = 200;
const MAX_BOMBS = 6;
const MAX_FLARES = 20;

interface EnemySam {
  id: number;
  type: SamBatteryType;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  alive: boolean;
  fireCooldown: number;
  flakCooldown: number;
  lockTimer: number;
}

interface EnemyMissile {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  age: number;
  active: boolean;
  seducedFlareId: number;
  smokeTimer: number;
}

interface FlareDecoy {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  active: boolean;
}

interface DroppedBomb {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

interface SmokePuff {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vy: number;
  scale: number;
  life: number;
  maxLife: number;
  kind: 'smoke' | 'fire' | 'white' | 'flare';
}

/**
 * MODE 3: GROUND-LAUNCHED FIXED-WING UAV OPERATOR (БПЛА)
 * Start at a detailed 3D Ground Launch Catapult Truck with any of 7 selectable multi-part UAV models!
 * Launch off the pneumatic rail, scout or strike targets, evade enemy AI Pantsir & Patriot SAMs
 * with authentic RWR LOCK warnings, terrain masking (flying low breaks radar lock!), and F-key decoy flares!
 */
export function UavOperatorModeScene({
  mapId,
  sector,
  selectedModel,
  visionMode,
  isPaused,
  inputRef,
  touchRef,
  mats,
  onScoreAdd,
  onTelemetry,
  onBuildingHit,
  uavLaunchTrigger = 0,
  uavFlareTrigger = 0,
  uavModelChangeSeq = 0,
}: {
  mapId: MapId;
  sector: number;
  selectedModel: UavModelId;
  visionMode: VisionMode;
  isPaused: boolean;
  inputRef: React.MutableRefObject<InputSnapshot>;
  touchRef: React.MutableRefObject<TouchState>;
  mats: ReturnType<typeof useSharedMaterials>;
  onScoreAdd: (pts: number) => void;
  onTelemetry: (uav: UavOperatorTelemetry) => void;
  onBuildingHit?: (
    x: number,
    y: number,
    z: number,
    radius: number,
    solidHit?: SolidHitResult,
  ) => void;
  uavLaunchTrigger?: number;
  uavFlareTrigger?: number;
  uavModelChangeSeq?: number;
}) {
  const {camera} = useThree();
  const isCity = mapId === 'city';
  const preset = UAV_MODEL_PRESETS.find((u) => u.id === selectedModel) ?? UAV_MODEL_PRESETS[0];

  const catPos = isCity
    ? {x: 0, y: 0.14, z: 335}
    : (() => {
        const sp = sampleRoadSpline(0.1, sector, 'forest');
        const cx = sp.x - sp.nx * 24;
        const cz = sp.z - sp.nz * 24;
        return {x: cx, y: sampleTerrainHeight(cx, cz, sector, 'forest'), z: cz};
      })();

  const uavRef = useRef({
    phase: 'catapult' as 'catapult' | 'flying' | 'crashing' | 'destroyed',
    x: catPos.x,
    y: catPos.y + 4.0,
    z: catPos.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0.25,
    roll: 0,
    speed: 0,
    throttle: 0.72,
    fuel: 100,
    hull: preset.hull,
    flares: preset.flares,
    flareCooldown: 0,
    ammo: preset.ammo,
    thirdPerson: true,
    detachedPart: undefined as UavPartId | undefined,
    rwrStatus: 'clear' as RwrStatus,
    rwrSource: '',
    rwrBearingDeg: 0,
    rwrDistM: 0,
    terrainMasked: false,
    rwrBeepTimer: 0,
    groundKills: 0,
    statusBanner: 'ГОТОВ К ПУСКУ · [ПРОБЕЛ / E]',
    bannerTimer: 4.0,
    smokeTimer: 0,
    crashResetTimer: 0,
  });

  const playerUavGroupRef = useRef<THREE.Group>(null);
  const samsRef = useRef<EnemySam[]>([]);
  const [renderedSams, setRenderedSams] = useState<EnemySam[]>([]);
  const [destroyedSamMask, setDestroyedSamMask] = useState<Record<number, boolean>>({});
  const markSamsDestroyed = useCallback((ids: number[]) => {
    if (ids.length === 0) return;
    setDestroyedSamMask((prev) => {
      const next = {...prev};
      for (let i = 0; i < ids.length; i++) next[ids[i]] = true;
      return next;
    });
  }, []);

  const targetsRef = useRef<TargetEntity[]>([]);
  const [renderedTargets, setRenderedTargets] = useState<TargetEntity[]>([]);
  const targetGroupRefs = useRef<Map<number, THREE.Group>>(new Map());

  const enemyMissilesRef = useRef<EnemyMissile[]>([]);
  const [renderedMissiles, setRenderedMissiles] = useState<EnemyMissile[]>([]);
  const missileGroupRefs = useRef<Map<number, THREE.Group>>(new Map());

  const flaresRef = useRef<FlareDecoy[]>([]);
  const [renderedFlares, setRenderedFlares] = useState<FlareDecoy[]>([]);
  const flareGroupRefs = useRef<Map<number, THREE.Group>>(new Map());

  const bombsRef = useRef<DroppedBomb[]>(
    Array.from({length: MAX_BOMBS}, () => ({active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0})),
  );
  const bombGroupRefs = useRef<Array<THREE.Group | null>>([null, null, null, null, null, null]);

  // Separate falling burning aircraft breakup pieces (`leftWing`, `rightWing`, `tailSection`)
  const fallingPiecesRef = useRef<
    Array<{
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
      exploded: boolean;
      smokeTimer: number;
    }>
  >([]);
  const [renderedPieces, setRenderedPieces] = useState<typeof fallingPiecesRef.current>([]);
  const pieceGroupRefs = useRef<Map<number, THREE.Group>>(new Map());
  const nextPieceIdRef = useRef(1);

  const smokeSprites = useMemo(() => new SoftSmokeSpritePool(160), []);
  useEffect(() => () => smokeSprites.dispose(), [smokeSprites]);
  const hudTimerRef = useRef(0);
  const nextMissileIdRef = useRef(1);
  const nextFlareIdRef = useRef(1);
  const lastLaunchSeqRef = useRef(uavLaunchTrigger);
  const lastFlareSeqRef = useRef(uavFlareTrigger);
  const lastModelSeqRef = useRef(uavModelChangeSeq);
  const catOrbitAngleRef = useRef(0.55);
  const catOrbitHeightRef = useRef(7.2);
  const prevLmbDownRef = useRef(false);
  const lmbDragDistRef = useRef(0);
  const prevRightDownRef = useRef(false);
  const launchGraceTimerRef = useRef(0);

  const spawnSmoke = useCallback(
    (kind: SmokePuff['kind'], x: number, y: number, z: number, vy: number, scale: number, maxLife: number) => {
      smokeSprites.spawn({
        x,
        y,
        z,
        vx: (Math.random() - 0.5) * 0.6,
        vy: Math.max(0.55, vy * 0.5),
        vz: (Math.random() - 0.5) * 0.6,
        startScale: Math.max(1.2, scale),
        endScale: Math.max(2.8, scale * 2.4),
        color:
          kind === 'fire'
            ? '#ea580c'
            : kind === 'flare'
              ? '#f59e0b'
              : kind === 'white'
                ? '#524d46'
                : TACTICAL_SMOKE_COLOR,
        opacity: SMOKE_MAX_OPACITY,
        maxLife: Math.min(SMOKE_MAX_LIFE_SEC, Math.max(0.45, maxLife)),
      });
    },
    [smokeSprites],
  );

  const resetToCatapult = useCallback(() => {
    const u = uavRef.current;
    u.phase = 'catapult';
    u.x = catPos.x;
    u.y = catPos.y + 4.15;
    u.z = catPos.z;
    u.vx = 0;
    u.vy = 0;
    u.vz = 0;
    u.yaw = 0;
    u.pitch = 0.28;
    u.roll = 0;
    u.speed = 0;
    u.throttle = 0.72;
    u.fuel = 100;
    u.hull = preset.hull;
    u.flares = preset.flares;
    u.flareCooldown = 0;
    u.ammo = preset.ammo;
    u.detachedPart = undefined;
    u.rwrStatus = 'clear';
    u.terrainMasked = false;
    u.statusBanner = `НА КАТАПУЛЬТЕ: ${preset.shortName.toUpperCase()} · [ПРОБЕЛ] ПУСК`;
    u.bannerTimer = 4.0;
    u.crashResetTimer = 0;
    enemyMissilesRef.current = [];
    setRenderedMissiles([]);
    flaresRef.current = [];
    setRenderedFlares([]);
    fallingPiecesRef.current = [];
    setRenderedPieces([]);
  }, [catPos.x, catPos.y, catPos.z, preset]);

  const launchFromCatapult = useCallback(() => {
    const u = uavRef.current;
    if (u.phase !== 'catapult') return;
    u.phase = 'flying';
    u.speed = preset.cruiseSpeed;
    u.pitch = 0.16;
    u.vy = 14;
    u.vx = 0;
    u.vz = -preset.cruiseSpeed;
    u.statusBanner = 'ПУСК С КАТАПУЛЬТЫ! НИЗКИЙ ПОЛЁТ СКРЫВАЕТ ОТ РЛС';
    u.bannerTimer = 3.8;
    launchGraceTimerRef.current = 0.45;
    fpvAudio.playCatapultLaunch();
    spawnSmoke('white', catPos.x, catPos.y + 3.2, catPos.z + 1.8, 2.5, 4.0, 1.8);
  }, [catPos.x, catPos.y, catPos.z, preset.cruiseSpeed, spawnSmoke]);

  const spawnBreakupPieces = useCallback((x: number, y: number, z: number, vx: number, vz: number, yaw: number) => {
    const newPieces = (['uav_wing', 'uav_wing', 'uav_tail'] as DetachedPartKind[]).map((kind, ki) => {
      const side = ki === 0 ? -1 : ki === 1 ? 1 : 0;
      return {
        id: nextPieceIdRef.current++,
        kind,
        x: x + side * 2.4,
        y,
        z,
        vx: vx * 0.4 + side * (10 + Math.random() * 6),
        vy: 4 + Math.random() * 6,
        vz: vz * 0.4 + (Math.random() - 0.5) * 10,
        rx: 0,
        ry: yaw,
        rz: 0,
        vrx: (Math.random() - 0.5) * 9,
        vry: (Math.random() - 0.5) * 7,
        vrz: (Math.random() - 0.5) * 9,
        exploded: false,
        smokeTimer: 0,
      };
    });
    fallingPiecesRef.current = [...fallingPiecesRef.current, ...newPieces];
    setRenderedPieces([...fallingPiecesRef.current]);
  }, []);

  const popFlares = useCallback(() => {
    const u = uavRef.current;
    if (u.phase !== 'flying' || u.flares <= 0 || u.flareCooldown > 0) return;
    u.flares -= 1;
    u.flareCooldown = 0.85;
    fpvAudio.playFlarePop();
    const spawned: FlareDecoy[] = [];
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const rx = Math.cos(u.yaw) * side;
      const rz = -Math.sin(u.yaw) * side;
      const fl: FlareDecoy = {
        id: nextFlareIdRef.current++,
        x: u.x + rx * 1.5,
        y: u.y - 0.5,
        z: u.z + rz * 1.5,
        vx: u.vx * 0.3 + rx * 14,
        vy: -5 + Math.random() * 4,
        vz: u.vz * 0.3 + rz * 14,
        life: 0,
        active: true,
      };
      spawned.push(fl);
      // Seduce nearby tracking enemy SAM missiles onto the burning flare decoy!
      for (let mi = 0; mi < enemyMissilesRef.current.length; mi++) {
        const em = enemyMissilesRef.current[mi];
        if (em.active && Math.hypot(em.x - u.x, em.y - u.y, em.z - u.z) < 260) {
          em.seducedFlareId = fl.id;
        }
      }
    }
    flaresRef.current = [...flaresRef.current.filter((f) => f.active).slice(-MAX_FLARES + 2), ...spawned];
    setRenderedFlares([...flaresRef.current]);
    u.statusBanner = `ЛОЖНЫЕ ТЕПЛОВЫЕ ЦЕЛИ! (${u.flares})`;
    u.bannerTimer = 1.6;
  }, []);

  // Initialize Enemy AI Air Defense Batteries & Ground Strike Targets
  useEffect(() => {
    const samCoords: Array<{type: SamBatteryType; x: number; z: number}> = isCity
      ? [
          {type: 'pantsir', x: -120, z: -20},
          {type: 'patriot', x: 118, z: -135},
        ]
      : [
          {type: 'pantsir', x: 26, z: -220},
          {type: 'patriot', x: -38, z: -480},
        ];
    samsRef.current = samCoords.map((sc, i) => ({
      id: i + 1,
      type: sc.type,
      x: sc.x,
      y: isCity ? 0.14 : sampleTerrainHeight(sc.x, sc.z, sector, mapId),
      z: sc.z,
      yaw: Math.PI,
      pitch: 0.4,
      alive: true,
      fireCooldown: 2.5 + i * 1.5,
      flakCooldown: 0.8,
      lockTimer: 0,
    }));
    setRenderedSams([...samsRef.current]);
    setDestroyedSamMask({});

    const tList: TargetEntity[] = [];
    for (let i = 0; i < 6; i++) {
      const sp = sampleRoadSpline(0.28 + i * 0.1, sector, mapId);
      const kind: TargetEntity['kind'] = i % 3 === 0 ? 'apc' : i % 3 === 1 ? 'btr' : 'truck';
      tList.push({
        id: 200 + i,
        kind,
        required: true,
        x: sp.x,
        y: isCity ? 0.08 : sampleTerrainHeight(sp.x, sp.z, sector, mapId) + 0.08,
        z: sp.z,
        rotY: sp.rotY,
        radius: 4.5,
        hp: 1,
        maxHp: 1,
        alive: true,
        points: 300,
        hasCopeCage: kind === 'apc',
        cageIntact: kind === 'apc',
      });
    }
    targetsRef.current = tList;
    setRenderedTargets(tList);
    resetToCatapult();
  }, [isCity, sector, mapId, resetToCatapult]);

  useEffect(() => {
    resetToCatapult();
  }, [selectedModel, uavModelChangeSeq, resetToCatapult]);

  useEffect(() => {
    if (uavLaunchTrigger !== lastLaunchSeqRef.current) {
      lastLaunchSeqRef.current = uavLaunchTrigger;
      if (uavRef.current.phase === 'catapult') launchFromCatapult();
      else if (uavRef.current.phase === 'destroyed') resetToCatapult();
    }
  }, [uavLaunchTrigger, launchFromCatapult, resetToCatapult]);

  useEffect(() => {
    if (uavFlareTrigger !== lastFlareSeqRef.current) {
      lastFlareSeqRef.current = uavFlareTrigger;
      popFlares();
    }
  }, [uavFlareTrigger, popFlares]);

  useEffect(() => {
    if (uavModelChangeSeq !== lastModelSeqRef.current) {
      lastModelSeqRef.current = uavModelChangeSeq;
    }
  }, [uavModelChangeSeq]);

  useFrame(({clock}, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    if (isPaused) return;
    const u = uavRef.current;
    const input = inputRef.current;
    const touch = touchRef.current;

    if (u.bannerTimer > 0) u.bannerTimer = Math.max(0, u.bannerTimer - dt);
    if (launchGraceTimerRef.current > 0) {
      launchGraceTimerRef.current = Math.max(0, launchGraceTimerRef.current - dt);
    }
    u.flareCooldown = Math.max(0, u.flareCooldown - dt);
    const ptr = input.pointer;

    // Camera toggle (T)
    if (input.thirdPersonTrigger > 0) {
      input.thirdPersonTrigger = 0;
      u.thirdPerson = !u.thirdPerson;
    }

    // Right-click edge detection for instant flare countermeasure release (RMB in flight)
    const rmbEdge = ptr.rightDown && !prevRightDownRef.current;
    prevRightDownRef.current = ptr.rightDown;

    // Flare pop (F / L / Right-Click in flight / Touch)
    if (
      input.keyFTrigger > 0 ||
      input.keyLTrigger > 0 ||
      (rmbEdge && u.phase === 'flying') ||
      (touch.taps.flare ?? 0) > 0
    ) {
      input.keyFTrigger = 0;
      input.keyLTrigger = 0;
      input.landTrigger = 0;
      if (touch.taps) touch.taps.flare = 0;
      popFlares();
    }

    // Mouse Scroll Wheel adjusts UAV throttle smoothly!
    if (Math.abs(ptr.wheelDelta) > 0.01) {
      u.throttle = THREE.MathUtils.clamp(u.throttle - ptr.wheelDelta * 0.0009, 0.15, 1.0);
      ptr.wheelDelta = 0;
    }

    if (u.phase === 'catapult') {
      // Allow mouse drag to orbit the catapult truck cleanly; quick click launches!
      let clickLaunch = false;
      if (ptr.down) {
        if (!prevLmbDownRef.current) lmbDragDistRef.current = 0;
        lmbDragDistRef.current += Math.hypot(ptr.dragDx, ptr.dragDy);
        catOrbitAngleRef.current -= ptr.dragDx * 0.008;
        catOrbitHeightRef.current = THREE.MathUtils.clamp(
          catOrbitHeightRef.current + ptr.dragDy * 0.035,
          3.2,
          15.0,
        );
        ptr.dragDx = 0;
        ptr.dragDy = 0;
      } else if (prevLmbDownRef.current && lmbDragDistRef.current < 8 && !touch.usingTouch) {
        clickLaunch = true;
      }
      prevLmbDownRef.current = ptr.down;
      if (ptr.locked && (Math.abs(ptr.dx) > 0 || Math.abs(ptr.dy) > 0)) {
        catOrbitAngleRef.current -= ptr.dx * 0.004;
        catOrbitHeightRef.current = THREE.MathUtils.clamp(
          catOrbitHeightRef.current + ptr.dy * 0.025,
          3.2,
          15.0,
        );
        ptr.dx = 0;
        ptr.dy = 0;
      }

      const wantsLaunch =
        input.jumpTrigger > 0 ||
        input.interactTrigger > 0 ||
        clickLaunch ||
        (touch.taps.launch ?? 0) > 0;
      if (input.fireTrigger > 0) input.fireTrigger = 0;
      if (wantsLaunch) {
        input.jumpTrigger = 0;
        input.interactTrigger = 0;
        if (touch.taps) touch.taps.launch = 0;
        launchFromCatapult();
      }
      // Smooth orbiting inspection camera over Ground Launch Catapult Truck & selected UAV!
      const ang = catOrbitAngleRef.current + (ptr.down ? 0 : Math.sin(t * 0.35) * 0.14);
      camera.position.set(
        catPos.x + Math.sin(ang) * 14,
        catPos.y + catOrbitHeightRef.current,
        catPos.z + Math.cos(ang) * 14,
      );
      camera.lookAt(catPos.x, catPos.y + 3.2, catPos.z);
    } else if (u.phase === 'flying') {
      prevLmbDownRef.current = ptr.down;

      // Full 2-Axis Mouse + Keyboard + Touch Flight Controls!
      let yawInput =
        (input.actions.right ? 1 : 0) -
        (input.actions.left ? 1 : 0) +
        (touch.stickActive ? touch.stickX : 0);
      let pitchInput =
        (input.actions.down ? 1 : 0) -
        (input.actions.up ? 1 : 0) +
        (touch.stickActive ? -touch.stickY : 0);

      if (ptr.locked) {
        // Crisp 1:1 Pointer Lock mouse flight steering (yaw + pitch + roll bank!)
        const mYaw = THREE.MathUtils.clamp(ptr.dx * 0.045, -1.5, 1.5);
        const mPitch = THREE.MathUtils.clamp(-ptr.dy * 0.042, -1.4, 1.4);
        u.yaw -= ptr.dx * 0.0028;
        u.pitch = THREE.MathUtils.clamp(u.pitch - ptr.dy * 0.0025, -1.08, 0.8);
        yawInput += mYaw * 0.5;
        pitchInput += mPitch * 0.25;
        ptr.dx = 0;
        ptr.dy = 0;
      } else if (!touch.usingTouch) {
        if (ptr.down && (Math.abs(ptr.dragDx) > 0 || Math.abs(ptr.dragDy) > 0)) {
          // Extra responsive direct drag steering inside iframes
          u.yaw -= ptr.dragDx * 0.0042;
          u.pitch = THREE.MathUtils.clamp(u.pitch - ptr.dragDy * 0.0038, -1.08, 0.8);
          yawInput += THREE.MathUtils.clamp(ptr.dragDx * 0.055, -1.2, 1.2);
          ptr.dragDx = 0;
          ptr.dragDy = 0;
        } else if (ptr.active) {
          // Smooth continuous 2-axis mouse cursor steering (War Thunder / UAV Director style!)
          const dz = 0.05;
          const nx = Math.abs(ptr.nx) > dz ? (ptr.nx - Math.sign(ptr.nx) * dz) / (1 - dz) : 0;
          const ny = Math.abs(ptr.ny) > dz ? (ptr.ny - Math.sign(ptr.ny) * dz) / (1 - dz) : 0;
          const curvedX = Math.sign(nx) * Math.pow(Math.abs(nx), 1.25);
          const curvedY = Math.sign(ny) * Math.pow(Math.abs(ny), 1.25);
          yawInput += curvedX * 1.15;
          pitchInput += curvedY * 1.05;
        }
      }

      yawInput = THREE.MathUtils.clamp(yawInput, -1.45, 1.45);
      pitchInput = THREE.MathUtils.clamp(pitchInput, -1.3, 1.3);

      u.yaw -= yawInput * preset.turnRate * dt;
      u.roll = THREE.MathUtils.lerp(u.roll, -yawInput * 0.72, Math.min(1, dt * 6.5));
      u.pitch = THREE.MathUtils.clamp(u.pitch + pitchInput * 1.18 * dt, -1.08, 0.8);

      if (input.actions.throttleUp && !ptr.rightDown) u.throttle = Math.min(1, u.throttle + dt * 0.7);
      if (input.actions.throttleDown) u.throttle = Math.max(0.15, u.throttle - dt * 0.7);
      const targetSpd = preset.minSpeed + (preset.maxSpeed - preset.minSpeed) * u.throttle;
      u.speed = THREE.MathUtils.lerp(u.speed, targetSpd, Math.min(1, dt * 3.5));

      _euler.set(u.pitch, u.yaw, u.roll, 'YXZ');
      _vecTmp.set(0, 0, -1).applyEuler(_euler).normalize();
      const prevX = u.x;
      const prevY = u.y;
      const prevZ = u.z;
      u.vx = _vecTmp.x * u.speed;
      u.vy = _vecTmp.y * u.speed;
      u.vz = _vecTmp.z * u.speed;
      u.x += u.vx * dt;
      u.y += u.vy * dt;
      u.z += u.vz * dt;
      u.fuel = Math.max(0, u.fuel - dt * (0.45 + u.throttle * 0.45));

      // Solid Building & Wall Box3 Impact Check (drone sphere + nose warhead + swept segment!)
      _prevPosVec.set(prevX, prevY, prevZ);
      _curPosVec.set(u.x, u.y, u.z);
      _nosePosVec.set(u.x + _vecTmp.x * 2.4, u.y + _vecTmp.y * 2.4, u.z + _vecTmp.z * 2.4);
      const uavSolidHit =
        launchGraceTimerRef.current <= 0
          ? checkSolidCollidersHit(_curPosVec, 1.35, _nosePosVec, _prevPosVec)
          : null;
      if (uavSolidHit) {
        u.x = uavSolidHit.point.x;
        u.y = uavSolidHit.point.y;
        u.z = uavSolidHit.point.z;
        u.vx = 0;
        u.vy = 0;
        u.vz = 0;
        u.phase = 'destroyed';
        u.crashResetTimer = 2.6;
        u.statusBanner = 'СТОЛКНОВЕНИЕ СО ЗДАНИЕМ! ОБРУШЕНИЕ СТЕНЫ!';
        u.bannerTimer = 2.8;
        spawnSmoke('fire', uavSolidHit.point.x, uavSolidHit.point.y, uavSolidHit.point.z, 3, 7, 1.0);
        fpvAudio.playExplosion(true);
        onBuildingHit?.(uavSolidHit.point.x, uavSolidHit.point.y, uavSolidHit.point.z, 22, uavSolidHit);
      }

      // Drop bomb/munition on Space / Left-Click (after brief launch grace period!)
      const dropReq =
        launchGraceTimerRef.current <= 0 &&
        (input.dropTrigger > 0 || input.fireTrigger > 0 || (touch.taps.drop ?? 0) > 0);
      if (input.fireTrigger > 0 && launchGraceTimerRef.current > 0) input.fireTrigger = 0;
      if (dropReq && u.ammo > 0) {
        input.dropTrigger = 0;
        input.fireTrigger = 0;
        input.jumpTrigger = 0;
        if (touch.taps) touch.taps.drop = 0;
        const b = bombsRef.current.find((x) => !x.active);
        if (b) {
          u.ammo -= 1;
          b.active = true;
          b.x = u.x;
          b.y = u.y - 1.2;
          b.z = u.z;
          b.vx = u.vx * 0.75;
          b.vy = Math.min(0, u.vy) - 3;
          b.vz = u.vz * 0.75;
          gameAudio.playCrispClick();
        }
      }

      // Ground impact check (strike / crash!)
      const gY = isCity ? 0.2 : sampleTerrainHeight(u.x, u.z, sector, mapId);
      if (u.y <= gY + 1.4) {
        // Check direct kamikaze hit against SAM batteries & ground targets!
        let scoredHit = false;
        const newlyDeadIds: number[] = [];
        for (const s of samsRef.current) {
          if (!s.alive) continue;
          if (Math.hypot(u.x - s.x, u.z - s.z) < 16) {
            s.alive = false;
            scoredHit = true;
            u.groundKills += 1;
            newlyDeadIds.push(s.id);
            onScoreAdd(600);
          }
        }
        if (newlyDeadIds.length > 0) markSamsDestroyed(newlyDeadIds);
        for (const tg of targetsRef.current) {
          if (!tg.alive) continue;
          if (Math.hypot(u.x - tg.x, u.z - tg.z) < 14) {
            tg.alive = false;
            scoredHit = true;
            u.groundKills += 1;
            onScoreAdd(300);
            const g = targetGroupRefs.current.get(tg.id);
            if (g) g.visible = false;
          }
        }
        u.phase = 'destroyed';
        u.crashResetTimer = 2.6;
        u.statusBanner = scoredHit
          ? 'ПРЯМОЕ ПОРАЖЕНИЕ ЦЕЛИ! ВОЗВРАТ НА КАТАПУЛЬТУ...'
          : 'УДАР О ЗЕМЛЮ! ВОЗВРАТ НА КАТАПУЛЬТУ...';
        u.bannerTimer = 2.8;
        spawnSmoke('fire', u.x, gY + 2, u.z, 3, 7, 1.0);
        fpvAudio.playExplosion(true);
      }

      // Camera placement (3rd-person chase OR nose optical camera)
      if (u.thirdPerson) {
        const distBack = 12.5;
        camera.position.set(
          u.x + Math.sin(u.yaw) * distBack,
          u.y + 3.8 - Math.sin(u.pitch) * 3.5,
          u.z + Math.cos(u.yaw) * distBack,
        );
        camera.lookAt(u.x - Math.sin(u.yaw) * 14, u.y + Math.sin(u.pitch) * 6, u.z - Math.cos(u.yaw) * 14);
      } else {
        camera.position.set(u.x - Math.sin(u.yaw) * 1.4, u.y - 0.15, u.z - Math.cos(u.yaw) * 1.4);
        _euler.set(u.pitch, u.yaw, u.roll, 'YXZ');
        camera.quaternion.setFromEuler(_euler);
      }
      if (camera instanceof THREE.PerspectiveCamera) {
        const targetFov = u.thirdPerson ? 72 : 84;
        if (Math.abs(camera.fov - targetFov) > 0.3) {
          camera.fov = targetFov;
          camera.updateProjectionMatrix();
        }
      }
    } else if (u.phase === 'crashing') {
      // Spiral down burning under REAL gravity (vy -= 9.8 * dt) after losing wings to enemy SAM!
      const px = u.x;
      const py = u.y;
      const pz = u.z;
      u.vy -= 9.8 * dt;
      u.yaw += 2.6 * dt;
      u.roll += 4.2 * dt;
      u.x += u.vx * 0.65 * dt;
      u.y += u.vy * dt;
      u.z += u.vz * 0.65 * dt;
      u.smokeTimer -= dt;
      if (u.smokeTimer <= 0) {
        u.smokeTimer = 0.05;
        spawnSmoke('smoke', u.x, u.y, u.z, 2.2, 2.2, 2.2);
        if (Math.random() < 0.5) spawnSmoke('fire', u.x, u.y, u.z, 1.0, 1.3, 0.4);
      }
      camera.position.set(u.x + 14, u.y + 7, u.z + 14);
      camera.lookAt(u.x, u.y, u.z);
      _prevPosVec.set(px, py, pz);
      _curPosVec.set(u.x, u.y, u.z);
      const crashHit = checkSolidCollidersHit(_curPosVec, 1.6, undefined, _prevPosVec);
      const gY = isCity ? 0.2 : sampleTerrainHeight(u.x, u.z, sector, mapId);
      if (crashHit) {
        u.phase = 'destroyed';
        u.crashResetTimer = 2.6;
        fpvAudio.playExplosion(true);
        spawnSmoke('fire', crashHit.point.x, crashHit.point.y, crashHit.point.z, 3, 8, 1.0);
        onBuildingHit?.(crashHit.point.x, crashHit.point.y, crashHit.point.z, 24, crashHit);
      } else if (u.y <= gY + 1.2) {
        u.phase = 'destroyed';
        u.crashResetTimer = 2.6;
        fpvAudio.playExplosion(true);
        spawnSmoke('fire', u.x, gY + 2, u.z, 3, 8, 1.0);
      }
    } else if (u.phase === 'destroyed') {
      u.crashResetTimer -= dt;
      if (u.crashResetTimer <= 0) {
        resetToCatapult();
      }
    }

    if (playerUavGroupRef.current) {
      playerUavGroupRef.current.visible = u.phase !== 'destroyed';
      playerUavGroupRef.current.position.set(u.x, u.y, u.z);
      playerUavGroupRef.current.rotation.set(u.pitch, u.yaw, u.roll);
    }

    // Terrain Masking check: flying low (< 26m AGL) breaks enemy SAM radar lock!
    const gUnder = isCity ? 0.14 : sampleTerrainHeight(u.x, u.z, sector, mapId);
    const agl = Math.max(0, u.y - gUnder);
    u.terrainMasked = u.phase === 'flying' && agl < 26;

    // Enemy AI Air Defense Batteries (Pantsir & Patriot) Radar Lock & Firing!
    let highestRwr: RwrStatus = 'clear';
    let rwrSource = '';
    let rwrDist = 999;
    let rwrBearing = 0;
    let mSpawned = false;

    if (u.phase === 'flying') {
      for (const s of samsRef.current) {
        if (!s.alive) continue;
        const dist = Math.hypot(u.x - s.x, u.y - s.y, u.z - s.z);
        const maxR = s.type === 'patriot' ? 620 : 420;
        if (dist > maxR) continue;
        s.yaw = Math.atan2(-(u.x - s.x), -(u.z - s.z));
        if (u.terrainMasked) {
          s.lockTimer = Math.max(0, s.lockTimer - dt * 1.5);
          if (highestRwr === 'clear') {
            highestRwr = 'search';
            rwrSource = s.type === 'patriot' ? 'ПЭТРИОТ' : 'ПАНЦИРЬ-С1';
            rwrDist = Math.round(dist);
          }
          continue;
        }
        s.lockTimer = Math.min(3.0, s.lockTimer + dt);
        const isLocked = s.lockTimer >= 1.2;
        if (isLocked && (highestRwr === 'clear' || highestRwr === 'search')) {
          highestRwr = 'lock';
          rwrSource = s.type === 'patriot' ? 'ПЭТРИОТ' : 'ПАНЦИРЬ-С1';
          rwrDist = Math.round(dist);
          rwrBearing = Math.round((((THREE.MathUtils.radToDeg(Math.atan2(s.x - u.x, -(s.z - u.z)))) % 360) + 360) % 360);
        }
        s.fireCooldown -= dt;
        if (isLocked && s.fireCooldown <= 0) {
          s.fireCooldown = s.type === 'patriot' ? 7.5 : 5.2;
          const dx = u.x - s.x;
          const dy = u.y - (s.y + 4.8);
          const dz = u.z - s.z;
          const len = Math.max(1, Math.hypot(dx, dy, dz));
          const spd = s.type === 'patriot' ? 128 : 108;
          const em: EnemyMissile = {
            id: nextMissileIdRef.current++,
            x: s.x,
            y: s.y + 4.8,
            z: s.z,
            vx: (dx / len) * spd,
            vy: (dy / len) * spd + 14,
            vz: (dz / len) * spd,
            speed: spd,
            age: 0,
            active: true,
            seducedFlareId: -1,
            smokeTimer: 0,
          };
          enemyMissilesRef.current = [...enemyMissilesRef.current.filter((x) => x.active), em];
          mSpawned = true;
          fpvAudio.playSamLaunch(s.type === 'patriot');
        }
      }
    }

    // Update Enemy SAM Missiles (can be seduced by F-key decoy flares!)
    let incomingCount = 0;
    let mDirty = mSpawned;
    for (let i = 0; i < enemyMissilesRef.current.length; i++) {
      const em = enemyMissilesRef.current[i];
      if (!em.active) continue;
      incomingCount++;
      em.age += dt;
      let tx = u.x;
      let ty = u.y;
      let tz = u.z;
      if (em.seducedFlareId >= 0) {
        const fl = flaresRef.current.find((f) => f.id === em.seducedFlareId && f.active);
        if (fl) {
          tx = fl.x;
          ty = fl.y;
          tz = fl.z;
        }
      }
      const dist = Math.hypot(tx - em.x, ty - em.y, tz - em.z);
      _vecDesired.set(tx - em.x, ty - em.y, tz - em.z).normalize();
      _vecTmp.set(em.vx, em.vy, em.vz).normalize().lerp(_vecDesired, Math.min(1, 3.2 * dt)).normalize();
      em.vx = _vecTmp.x * em.speed;
      em.vy = _vecTmp.y * em.speed;
      em.vz = _vecTmp.z * em.speed;
      em.x += em.vx * dt;
      em.y += em.vy * dt;
      em.z += em.vz * dt;
      em.smokeTimer -= dt;
      if (em.smokeTimer <= 0) {
        em.smokeTimer = 0.04;
        spawnSmoke('white', em.x, em.y, em.z, 0.4, 1.35, 1.5);
      }

      if (em.seducedFlareId >= 0 && dist < 12) {
        em.active = false;
        mDirty = true;
        spawnSmoke('fire', em.x, em.y, em.z, 2, 4.5, 0.65);
        fpvAudio.playFlakBurst();
      } else if (em.seducedFlareId < 0 && u.phase === 'flying' && dist < 8.5) {
        em.active = false;
        mDirty = true;
        u.detachedPart = Math.random() < 0.5 ? 'leftWing' : 'rightWing';
        u.phase = 'crashing';
        u.vy = -4.5;
        // Spawn separate burning falling `leftWing` + `rightWing` + `tailSection` pieces with real gravity!
        spawnBreakupPieces(u.x, u.y, u.z, u.vx, u.vz, u.yaw);
        u.statusBanner = 'ПОПАДАНИЕ ЗУР! СПИРАЛЬНОЕ ПАДЕНИЕ!';
        u.bannerTimer = 3.0;
        spawnSmoke('fire', u.x, u.y, u.z, 2, 6, 0.85);
        fpvAudio.playExplosion(false);
      } else {
        // Enemy missile solid building Box3 check
        _curPosVec.set(em.x, em.y, em.z);
        const emHit = checkSolidCollidersHit(_curPosVec, 1.0);
        if (emHit) {
          em.active = false;
          mDirty = true;
          spawnSmoke('fire', emHit.point.x, emHit.point.y, emHit.point.z, 3, 6, 0.8);
          fpvAudio.playExplosion(false);
          onBuildingHit?.(emHit.point.x, emHit.point.y, emHit.point.z, 18, emHit);
        } else if (em.age > 8.5 || em.y < 0.4) {
          em.active = false;
          mDirty = true;
        }
      }
      const mGrp = missileGroupRefs.current.get(em.id);
      if (mGrp) {
        mGrp.visible = em.active;
        mGrp.position.set(em.x, em.y, em.z);
        mGrp.lookAt(em.x + em.vx, em.y + em.vy, em.z + em.vz);
        mGrp.rotateY(Math.PI);
      }
    }
    if (mDirty) {
      enemyMissilesRef.current = enemyMissilesRef.current.filter((m) => m.active);
      setRenderedMissiles([...enemyMissilesRef.current]);
    }
    if (incomingCount > 0) highestRwr = 'launch';
    u.rwrStatus = highestRwr;
    u.rwrSource = rwrSource;
    u.rwrDistM = rwrDist < 900 ? rwrDist : 0;
    u.rwrBearingDeg = rwrBearing;

    // Cockpit RWR warning beep cadence
    if (highestRwr === 'lock' || highestRwr === 'launch') {
      u.rwrBeepTimer -= dt;
      if (u.rwrBeepTimer <= 0) {
        u.rwrBeepTimer = highestRwr === 'launch' ? 0.24 : 0.72;
        fpvAudio.playRwrLockBeep(highestRwr === 'launch');
      }
    }

    // Update burning F-key decoy flares
    let fDirty = false;
    for (let i = 0; i < flaresRef.current.length; i++) {
      const fl = flaresRef.current[i];
      if (!fl.active) continue;
      fl.life += dt;
      fl.vy -= 4.8 * dt;
      fl.x += fl.vx * dt;
      fl.y += fl.vy * dt;
      fl.z += fl.vz * dt;
      spawnSmoke('flare', fl.x, fl.y, fl.z, 0.8, 0.85, 0.55);
      if (fl.life > 4.2 || fl.y < 0.5) {
        fl.active = false;
        fDirty = true;
      }
      const grp = flareGroupRefs.current.get(fl.id);
      if (grp) {
        grp.visible = fl.active;
        grp.position.set(fl.x, fl.y, fl.z);
      }
    }
    if (fDirty) {
      flaresRef.current = flaresRef.current.filter((f) => f.active);
      setRenderedFlares([...flaresRef.current]);
    }

    // Update falling burning aircraft breakup pieces (real gravity vy -= 9.8 * dt + spin + ground explosion!)
    for (let i = 0; i < fallingPiecesRef.current.length; i++) {
      const pc = fallingPiecesRef.current[i];
      if (!pc.exploded) {
        pc.vy -= 9.8 * dt;
        pc.x += pc.vx * dt;
        pc.y += pc.vy * dt;
        pc.z += pc.vz * dt;
        pc.rx += pc.vrx * dt;
        pc.ry += pc.vry * dt;
        pc.rz += pc.vrz * dt;
        pc.smokeTimer -= dt;
        if (pc.smokeTimer <= 0) {
          pc.smokeTimer = 0.08;
          spawnSmoke('smoke', pc.x, pc.y, pc.z, 2.0, 1.5, 1.5);
          if (Math.random() < 0.4) spawnSmoke('fire', pc.x, pc.y, pc.z, 1.0, 0.9, 0.35);
        }
        _curPosVec.set(pc.x, pc.y, pc.z);
        const pcHit = checkSolidCollidersHit(_curPosVec, 0.9);
        const gy = isCity ? 0.2 : sampleTerrainHeight(pc.x, pc.z, sector, mapId);
        if (pcHit || pc.y <= gy + 0.5) {
          pc.exploded = true;
          const hx = pcHit ? pcHit.point.x : pc.x;
          const hy = pcHit ? pcHit.point.y : gy + 0.9;
          const hz = pcHit ? pcHit.point.z : pc.z;
          spawnSmoke('fire', hx, hy, hz, 3.0, 5.5, 0.8);
          fpvAudio.playExplosion(false);
          if (pcHit) onBuildingHit?.(hx, hy, hz, 14, pcHit);
        }
      }
      const pGrp = pieceGroupRefs.current.get(pc.id);
      if (pGrp) {
        pGrp.visible = !pc.exploded;
        pGrp.position.set(pc.x, pc.y, pc.z);
        pGrp.rotation.set(pc.rx, pc.ry, pc.rz);
      }
    }

    // Update dropped strike bombs (with solid city roof/wall Box3 impact!)
    for (let i = 0; i < MAX_BOMBS; i++) {
      const b = bombsRef.current[i];
      const grp = bombGroupRefs.current[i];
      if (!b.active) {
        if (grp) grp.visible = false;
        continue;
      }
      const bpx = b.x;
      const bpy = b.y;
      const bpz = b.z;
      b.vy -= 9.8 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      _prevPosVec.set(bpx, bpy, bpz);
      _curPosVec.set(b.x, b.y, b.z);
      const bSolidHit = checkSolidCollidersHit(_curPosVec, 0.65, undefined, _prevPosVec);
      const gy = isCity ? 0.2 : sampleTerrainHeight(b.x, b.z, sector, mapId);
      if (bSolidHit || b.y <= gy + 0.5) {
        const hx = bSolidHit ? bSolidHit.point.x : b.x;
        const hy = bSolidHit ? bSolidHit.point.y : gy + 1.5;
        const hz = bSolidHit ? bSolidHit.point.z : b.z;
        b.active = false;
        if (grp) grp.visible = false;
        spawnSmoke('fire', hx, hy, hz, 3.5, 6.5, 0.9);
        fpvAudio.playExplosion(true);
        if (bSolidHit) {
          onBuildingHit?.(hx, hy, hz, 22, bSolidHit);
        }
        const bombDeadIds: number[] = [];
        for (const s of samsRef.current) {
          if (s.alive && Math.hypot(hx - s.x, hz - s.z) < 22) {
            s.alive = false;
            u.groundKills += 1;
            bombDeadIds.push(s.id);
            onScoreAdd(600);
          }
        }
        if (bombDeadIds.length > 0) markSamsDestroyed(bombDeadIds);
        for (const tg of targetsRef.current) {
          if (tg.alive && Math.hypot(hx - tg.x, hz - tg.z) < 18) {
            tg.alive = false;
            u.groundKills += 1;
            onScoreAdd(300);
            const g = targetGroupRefs.current.get(tg.id);
            if (g) g.visible = false;
          }
        }
      } else if (grp) {
        grp.visible = true;
        grp.position.set(b.x, b.y, b.z);
      }
    }

    // Soft radial-gradient Sprite smoke pool update
    smokeSprites.update(dt);

    // Throttled telemetry to App.tsx
    hudTimerRef.current += dt;
    if (hudTimerRef.current >= 0.08) {
      hudTimerRef.current = 0;
      const contacts: SamRadarContact[] = [];
      const rangeScale = 640;
      samsRef.current.forEach((s) => {
        if (!s.alive) return;
        contacts.push({
          id: 800 + s.id,
          x: THREE.MathUtils.clamp((s.x - u.x) / rangeScale, -0.94, 0.94),
          y: THREE.MathUtils.clamp((s.z - u.z) / rangeScale, -0.94, 0.94),
          kind: 'battery',
        });
      });
      enemyMissilesRef.current.forEach((m) => {
        if (!m.active) return;
        contacts.push({
          id: 6000 + m.id,
          x: THREE.MathUtils.clamp((m.x - u.x) / rangeScale, -0.94, 0.94),
          y: THREE.MathUtils.clamp((m.z - u.z) / rangeScale, -0.94, 0.94),
          kind: 'missile',
        });
      });
      onTelemetry({
        selectedModel,
        modelName: preset.name,
        phase: u.phase,
        altitudeM: Math.round(agl),
        speedKmh: Math.round(u.speed * 3.6),
        headingDeg: Math.round((((-THREE.MathUtils.radToDeg(u.yaw)) % 360) + 360) % 360),
        throttlePct: Math.round(u.throttle * 100),
        fuelPct: Math.round(u.fuel),
        hullPct: Math.round(u.hull),
        flaresLeft: u.flares,
        maxFlares: preset.flares,
        flareCooldown: u.flareCooldown,
        ammoLeft: u.ammo,
        maxAmmo: preset.ammo,
        rwrStatus: u.rwrStatus,
        rwrSource: u.rwrSource,
        rwrBearingDeg: u.rwrBearingDeg,
        rwrDistM: u.rwrDistM,
        terrainMasked: u.terrainMasked,
        incomingMissiles: incomingCount,
        samAlive: samsRef.current.filter((s) => s.alive).length,
        groundKills: u.groundKills,
        thirdPerson: u.thirdPerson,
        statusBanner: u.bannerTimer > 0 ? u.statusBanner : '',
        detachedPart: u.detachedPart,
        radarContacts: contacts,
        mouseAimX: (ptr.nx * 0.5 + 0.5) * 100,
        mouseAimY: (-ptr.ny * 0.5 + 0.5) * 100,
        mouseActive: Boolean(ptr.active && !touch.usingTouch),
        pointerLocked: Boolean(ptr.locked),
      });
    }
  });

  return (
    <group>
      {/* Ground Launch Catapult Truck */}
      <GroundCatapultTruckMesh position={[catPos.x, catPos.y, catPos.z]} mats={mats} />

      {/* Player's Selected Multi-Part 3D UAV (all 7 models supported!) */}
      <group ref={playerUavGroupRef} position={[catPos.x, catPos.y + 4.15, catPos.z]}>
        <MultiPartUavMesh
          model={selectedModel}
          detachedPart={uavRef.current.detachedPart}
          burning={uavRef.current.phase === 'crashing'}
          visionMode={visionMode}
          ammoLeft={uavRef.current.ammo}
          scale={1.35}
        />
      </group>

      {/* Enemy AI Air Defense Batteries (Pantsir-S1 & Patriot PAC-3) */}
      {renderedSams.map((s) => (
        <SamBatteryMesh
          key={`esam-${s.id}`}
          type={s.type}
          position={[s.x, s.y, s.z]}
          yaw={s.yaw}
          pitch={s.pitch}
          isEnemy
          destroyed={!s.alive}
          mats={mats}
        />
      ))}

      {/* Ground Strike Convoy Targets */}
      {renderedTargets.map((tg) => (
        <TargetMesh
          key={`utgt-${tg.id}`}
          target={tg}
          mats={mats}
          cageIntact={tg.cageIntact}
          visionMode={visionMode}
          groupRef={(el) => {
            if (el) targetGroupRefs.current.set(tg.id, el);
            else targetGroupRefs.current.delete(tg.id);
          }}
        />
      ))}

      {/* Incoming Enemy SAM Interceptor Missiles */}
      {renderedMissiles.map((m) => (
        <group
          key={`emsl-${m.id}`}
          position={[m.x, m.y, m.z]}
          ref={(el) => {
            if (el) missileGroupRefs.current.set(m.id, el);
            else missileGroupRefs.current.delete(m.id);
          }}>
          <AirDefenseMissileMesh isEnemy />
        </group>
      ))}

      {/* Glowing Magnesium Countermeasure Flares (F key) */}
      {renderedFlares.map((fl) => (
        <mesh
          key={`flr-${fl.id}`}
          position={[fl.x, fl.y, fl.z]}
          ref={(el) => {
            if (el) flareGroupRefs.current.set(fl.id, el as unknown as THREE.Group);
            else flareGroupRefs.current.delete(fl.id);
          }}>
          <sphereGeometry args={[0.75, 8, 8]} />
          <meshBasicMaterial color="#fef08a" toneMapped={false} />
        </mesh>
      ))}

      {/* Falling Burning Detached UAV Breakup Pieces */}
      {renderedPieces.map((pc) => (
        <group
          key={`upiece-${pc.id}`}
          position={[pc.x, pc.y, pc.z]}
          rotation={[pc.rx, pc.ry, pc.rz]}
          ref={(el) => {
            if (el) pieceGroupRefs.current.set(pc.id, el);
            else pieceGroupRefs.current.delete(pc.id);
          }}>
          <DetachedPartDebrisMesh kind={pc.kind} />
        </group>
      ))}

      {/* Dropped Munitions */}
      {Array.from({length: MAX_BOMBS}, (_, bi) => (
        <group
          key={`ubomb-${bi}`}
          visible={false}
          ref={(el) => {
            bombGroupRefs.current[bi] = el;
          }}>
          <FinnedMortarMunition scale={3.6} rotation={[0, 0, 0]} />
        </group>
      ))}

      <primitive object={smokeSprites.group} />
    </group>
  );
}
