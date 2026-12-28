// tslint:disable
/* eslint-disable */
import {
  Activity,
  Gamepad,
  Pause,
  Play,
  RotateCw,
  Settings,
  Trophy,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {fpvAudio} from './audio';
import {
  BACKPACK_DRONE_BUILDS,
  BATTERY_PRESETS,
  BIOME_PRESETS,
  CAMPAIGN_MISSIONS,
  CROSSHAIR_STYLE_PRESETS,
  DEFAULT_LOADOUT,
  DEFAULT_MAP_SETTINGS,
  DEFAULT_OSD_SETTINGS,
  DEFAULT_TUNING,
  getConfig,
  LAUNCH_POINT_PRESETS,
  LINK_MODE_PRESETS,
  MAP_PRESETS,
  MEDAL_DEFS,
  OSD_COLOR_PRESETS,
  PAYLOAD_PRESETS,
  PILOT_RANKS,
  PRIMARY_MODE_PRESETS,
  SAM_BATTERY_PRESETS,
  SECTORS,
  SQUAD_TEMPLATES,
  THEME,
  TIME_OF_DAY_PRESETS,
  TOTAL_LEVELS,
  UAV_MODEL_PRESETS,
  WARHEAD_PRESETS,
  WEATHER_PRESETS,
} from './constants';
import {
  buildStandaloneCityLayout,
  getLaunchPointCoords,
  getRoadSamples,
  sampleRoadSpline,
  WORLD_SIZE,
} from './environment';
import {Game, type TouchState} from './Game';
import {createInitialInputSnapshot, type InputSnapshot} from './input';
import {phonkMenuMusic} from './phonkSynth';
import type {
  BackpackDroneBuildId,
  BatteryId,
  BiomeId,
  BlackboxPoint,
  CrosshairStyleId,
  DroneLoadout,
  FpvTuning,
  GraphicsQuality,
  HudTelemetry,
  InfantrySlot,
  LaunchPointId,
  LeaderboardEntry,
  LinkMode,
  MapId,
  MapSettings,
  MedalId,
  MissionId,
  OsdColorId,
  OsdSettings,
  PayloadId,
  PilotProfile,
  PrimaryGameMode,
  SamBatteryType,
  SamCameraMode,
  SamTelemetry,
  SandboxSpawnKind,
  SandboxSpawnRequest,
  SandboxSpawnTarget,
  SortieSummary,
  UavModelId,
  UavOperatorTelemetry,
  VisionMode,
  WarheadId,
} from './types';
import {formatRuNumber} from './utils';
import {
  gameAudio,
  type GameState,
  MenuOverlay,
  Overlay,
  useIsMobile,
} from './utils/helper';
import BackgroundMusic from './utils/music';
import {
  usePlayground,
  usePlaygroundGameLifecycle,
  usePlaygroundResume,
  useRpc,
} from './utils/sdk';

const isCoarsePointer = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)').matches ?? false);

const createTouchState = (usingTouch = isCoarsePointer()): TouchState => ({
  stickX: 0,
  stickY: 0,
  stickActive: false,
  held: {},
  taps: {},
  usingTouch,
});

/** Follows latest input device: shows touch pad on touch/pen, hides on mouse/key. */
function useTouchMode(touch: React.MutableRefObject<TouchState>): boolean {
  const [showTouchControls, setShowTouchControls] = useState(isCoarsePointer);

  useEffect(() => {
    touch.current.usingTouch = isCoarsePointer();
    let deferredTouch: boolean | null = null;
    let flushTimer = 0;

    const clearDeferred = () => {
      deferredTouch = null;
      if (flushTimer) {
        window.clearTimeout(flushTimer);
        flushTimer = 0;
      }
    };

    const clearActiveTouches = () => {
      Object.assign(touch.current, {
        stickX: 0,
        stickY: 0,
        stickActive: false,
        held: {},
        taps: {},
      });
    };

    const onPointerDown = (e: PointerEvent) => {
      const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
      touch.current.usingTouch = isTouch;
      if (!isTouch) clearActiveTouches();
      const inModal = (e.target as Element | null)?.closest?.(
        '[data-playground-modal="true"], [data-overlay-container], dialog, [role="dialog"]',
      );
      if (inModal) {
        if (flushTimer) {
          window.clearTimeout(flushTimer);
          flushTimer = 0;
        }
        deferredTouch = isTouch;
        return;
      }
      clearDeferred();
      setShowTouchControls(isTouch);
    };

    const flushNow = () => {
      if (deferredTouch === null) return;
      const next = deferredTouch;
      clearDeferred();
      if (!next) clearActiveTouches();
      setShowTouchControls(next);
    };

    const scheduleFallbackFlush = () => {
      if (deferredTouch === null) return;
      if (flushTimer) window.clearTimeout(flushTimer);
      flushTimer = window.setTimeout(flushNow, 120);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (
        e.isComposing ||
        el?.isContentEditable ||
        el?.closest?.('input, textarea, select')
      ) {
        return;
      }
      if (
        e.key === 'Unidentified' ||
        e.key.startsWith('AudioVolume') ||
        e.key.startsWith('Media')
      ) {
        return;
      }
      clearDeferred();
      touch.current.usingTouch = false;
      clearActiveTouches();
      setShowTouchControls(false);
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('click', flushNow, false);
    window.addEventListener('pointerup', scheduleFallbackFlush, true);
    window.addEventListener('pointercancel', scheduleFallbackFlush, true);
    window.addEventListener('blur', flushNow);
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      clearDeferred();
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('click', flushNow, false);
      window.removeEventListener('pointerup', scheduleFallbackFlush, true);
      window.removeEventListener('pointercancel', scheduleFallbackFlush, true);
      window.removeEventListener('blur', flushNow);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [touch]);

  return showTouchControls;
}

const showPressed = (el: HTMLElement, pressed: boolean) => {
  el.style.opacity = pressed ? '0.9' : '';
};

function FloatingStick({
  touch,
  radius = 58,
  className = '',
  style,
}: {
  touch: React.MutableRefObject<TouchState>;
  radius?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  const pointerId = useRef<number | null>(null);
  const origin = useRef({x: 0, y: 0});
  const baseRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);

  const centerStick = () => {
    Object.assign(touch.current, {stickX: 0, stickY: 0, stickActive: false});
    if (knobRef.current) knobRef.current.style.transform = 'translate(0px, 0px)';
  };

  useEffect(() => {
    return () => {
      Object.assign(touch.current, {stickX: 0, stickY: 0, stickActive: false});
    };
  }, [touch]);

  const release = (e: React.PointerEvent) => {
    if (e.pointerId !== pointerId.current) return;
    pointerId.current = null;
    centerStick();
    if (baseRef.current) {
      Object.assign(baseRef.current.style, {left: '50%', top: '50%'});
    }
  };

  return (
    <div
      aria-label="Стик управления дроном"
      data-testid="mobile-joystick"
      className={`absolute touch-none select-none pointer-events-auto ${className}`}
      style={{WebkitTouchCallout: 'none', ...style}}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.stopPropagation();
        pointerId.current = e.pointerId;
        if (e.currentTarget.isConnected) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
        }
        origin.current = {x: e.clientX, y: e.clientY};
        const rect = e.currentTarget.getBoundingClientRect();
        const half = 56;
        if (baseRef.current) {
          const cx = Math.max(
            half,
            Math.min(Math.max(half, rect.width - half), e.clientX - rect.left),
          );
          const cy = Math.max(
            half,
            Math.min(Math.max(half, rect.height - half), e.clientY - rect.top),
          );
          baseRef.current.style.left = `${cx}px`;
          baseRef.current.style.top = `${cy}px`;
        }
        centerStick();
        touch.current.stickActive = true;
      }}
      onPointerMove={(e) => {
        if (e.pointerId !== pointerId.current) return;
        const dx = e.clientX - origin.current.x;
        const dy = e.clientY - origin.current.y;
        const len = Math.hypot(dx, dy);
        const k = len > radius ? radius / len : 1;
        touch.current.stickX = (dx * k) / radius;
        touch.current.stickY = (dy * k) / radius;
        if (knobRef.current) {
          knobRef.current.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
        }
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}>
      <div
        ref={baseRef}
        className="absolute -translate-x-1/2 -translate-y-1/2 w-28 h-28 rounded-full border-2 border-amber-200/70 bg-slate-950/45 opacity-65"
        style={{left: '50%', top: '50%'}}>
        <div
          ref={knobRef}
          className="absolute left-1/2 top-1/2 -ml-6 -mt-6 w-12 h-12 rounded-full bg-amber-300/85 border border-white/60 shadow-lg"
        />
      </div>
    </div>
  );
}

function HoldButton({
  touch,
  name,
  className = '',
  children,
}: {
  touch: React.MutableRefObject<TouchState>;
  name: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const pointerId = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      touch.current.held[name] = false;
    };
  }, [touch, name]);

  const release = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerId !== pointerId.current) return;
    pointerId.current = null;
    touch.current.held[name] = false;
    showPressed(e.currentTarget, false);
  };

  return (
    <button
      type="button"
      className={`touch-none select-none pointer-events-auto opacity-65 ${className}`}
      style={{WebkitTouchCallout: 'none'}}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.stopPropagation();
        pointerId.current = e.pointerId;
        if (e.currentTarget.isConnected) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
        }
        touch.current.held[name] = true;
        touch.current.taps[name] = (touch.current.taps[name] ?? 0) + 1;
        showPressed(e.currentTarget, true);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}>
      {children}
    </button>
  );
}

function TapButton({
  touch,
  name,
  className = '',
  children,
}: {
  touch: React.MutableRefObject<TouchState>;
  name: string;
  className?: string;
  children?: React.ReactNode;
}) {
  const unpress = (e: React.PointerEvent<HTMLButtonElement>) =>
    showPressed(e.currentTarget, false);

  return (
    <button
      type="button"
      className={`touch-none select-none pointer-events-auto opacity-65 ${className}`}
      style={{WebkitTouchCallout: 'none'}}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.currentTarget.isConnected) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
        }
        touch.current.taps[name] = (touch.current.taps[name] ?? 0) + 1;
        showPressed(e.currentTarget, true);
      }}
      onPointerUp={unpress}
      onPointerCancel={unpress}
      onLostPointerCapture={unpress}>
      {children}
    </button>
  );
}

function useTouchReset(
  touch: React.MutableRefObject<TouchState>,
  resetKey?: unknown,
  showTouchControls?: boolean,
  isGameMenuOpen?: boolean,
) {
  useEffect(() => {
    touch.current = createTouchState(touch.current.usingTouch);
  }, [touch, resetKey, isGameMenuOpen]);
  useEffect(() => {
    if (showTouchControls === false) {
      touch.current = createTouchState(touch.current.usingTouch);
    }
  }, [touch, showTouchControls]);
  useEffect(() => {
    const reset = () => {
      touch.current = createTouchState(touch.current.usingTouch);
    };
    const onVisibility = () => {
      if (document.hidden) reset();
    };
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', reset);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [touch]);
}

const DEFAULT_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  verticalSpeed: 0,
  altitude: 58,
  distanceFromPad: 0,
  cameraTiltDeg: 18,
  battery: 100,
  batteryVoltage: 25.2,
  batteryRestVoltage: 25.2,
  batterySagV: 0,
  batteryMahUsed: 0,
  batteryMahMax: 3200,
  currentDrawA: 18,
  propwashLevel: 0,
  groundEffectActive: false,
  homeAngleDeg: 0,
  ammoDrops: 2,
  maxAmmoDrops: 2,
  ambushStreak: 0,
  bestAmbushStreak: 0,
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
  ewCleared: false,
  ewTruckCount: 1,
  gyroDriftDeg: 0,
  enemyDroneLock: false,
  enemyDroneDist: 0,
  missionStatus: 'none',
  missionProgress: '',
  missionObjectiveText: '',
  missionTimeLeft: 0,
  boostCharge: 100,
  boosting: false,
  dronesLeft: -1,
  dronesLost: 0,
  kills: 0,
  wave: 1,
  targetsLeft: 0,
  targetsTotal: 0,
  infantryLeft: 0,
  uavsLeft: 2,
  combo: 0,
  nearTargetDist: 0,
  lockedOn: false,
  pointerLocked: false,
  landed: false,
  descending: false,
  onRooftop: false,
  motorCut: false,
  canLand: false,
  ambushActive: false,
  underFire: false,
  hitFlash: 0,
  hiddenInCover: false,
  flightMode: 'acro',
  visionMode: 'day',
  thirdPerson: false,
  operatorView: false,
  freeCam: false,
  slowMo: false,
  rthActive: false,
  batteryFailsafe: false,
  damagedMotors: [false, false, false, false],
  warhead: 'thermobaric',
  linkMode: 'radio',
  fiberCableLengthM: 0,
  fiberCableMaxM: 1200,
  fiberCut: false,
  relayActive: false,
  relayDistM: 0,
  irLaserActive: false,
  irRangeDistM: 0,
  sandboxCount: 0,
  cvLocked: false,
  cvTargetLabel: '',
  cvTargetDistM: 0,
  cvScreenX: 50,
  cvScreenY: 50,
  cvBoxSizePct: 8,
  cvInFront: false,
  cvEwAssist: false,
  activeSquadSlot: 0,
  squadSlots: SQUAD_TEMPLATES.map((tpl) => ({
    slot: tpl.slot,
    roleShort: tpl.roleShort,
    warheadShort:
      WARHEAD_PRESETS.find((w) => w.id === tpl.warhead)?.shortLabel ?? 'БЧ',
    status: tpl.slot === 0 ? 'active' : 'ready',
    battery: 100,
    ammoDrops: 2,
    damagedCount: 0,
  })),
  artilleryActive: false,
  artilleryProgress: 0,
  artilleryTargetLabel: '',
  artilleryCooldownSec: 0,
  artilleryIncoming: false,
  artilleryCanUse: true,
  waterSplashLevel: 0,
  arvActive: false,
  arvStateLabel: '',
  radioSubtitle: '',
  radioContract: null,
  playerMode: 'infantry',
  infantrySlot: 1,
  infantryStance: 'stand',
  infantryHp: 100,
  infantryMaxHp: 100,
  m4Ammo: 30,
  m4MaxAmmo: 30,
  m4Reloading: false,
  assemblyProgress: 0,
  assemblyStageLabel: '',
  backpackDeployed: true,
  backpackDistM: 3,
  operatorUnderFire: false,
  canInteractBackpack: true,
  backpackBuild: 'kamikaze',
  dronesLaunchedCount: 0,
  sortieToast: null,
  motorRpmNorm: 0.62,
  dropReticleLocked: false,
  gatesPassed: 0,
  gatesTotal: 10,
  entangled: false,
  lastEvent: '',
  markers: [],
  radarBlips: [],
  droneState: 'countdown',
  replayProgress: 0,
  replayCamMode: 'chase',
  replayPaused: false,
  replaySpeed: 0.5,
  hasReplay: false,
  blackboxPath: [],
  summary: null,
  countdownText: '3',
  pitchDeg: 0,
  rollDeg: 0,
  headingDeg: 0,
  throttlePct: 62,
};

const LEADERBOARD_KEY = 'vector_strike_leaderboard_v1';
const TUNING_KEY = 'vector_strike_tuning_v1';
const PROFILE_KEY = 'vector_strike_profile_v1';
const OSD_KEY = 'vector_strike_osd_v1';

function loadOsdSettings(): OsdSettings {
  if (typeof window === 'undefined') return DEFAULT_OSD_SETTINGS;
  try {
    const raw = window.localStorage.getItem(OSD_KEY);
    if (!raw) return DEFAULT_OSD_SETTINGS;
    const p = JSON.parse(raw);
    const validColor: OsdColorId =
      p?.color === 'amber' || p?.color === 'green' || p?.color === 'white'
        ? p.color
        : DEFAULT_OSD_SETTINGS.color;
    const validCross: CrosshairStyleId =
      p?.crosshairStyle === 'cross' ||
      p?.crosshairStyle === 'dot' ||
      p?.crosshairStyle === 'chevron' ||
      p?.crosshairStyle === 'ring'
        ? p.crosshairStyle
        : DEFAULT_OSD_SETTINGS.crosshairStyle;
    return {
      showHorizon:
        typeof p?.showHorizon === 'boolean'
          ? p.showHorizon
          : DEFAULT_OSD_SETTINGS.showHorizon,
      showBattery:
        typeof p?.showBattery === 'boolean'
          ? p.showBattery
          : DEFAULT_OSD_SETTINGS.showBattery,
      showFiber:
        typeof p?.showFiber === 'boolean'
          ? p.showFiber
          : DEFAULT_OSD_SETTINGS.showFiber,
      showLink:
        typeof p?.showLink === 'boolean'
          ? p.showLink
          : DEFAULT_OSD_SETTINGS.showLink,
      showAltTape:
        typeof p?.showAltTape === 'boolean'
          ? p.showAltTape
          : DEFAULT_OSD_SETTINGS.showAltTape,
      showHomeArrow:
        typeof p?.showHomeArrow === 'boolean'
          ? p.showHomeArrow
          : DEFAULT_OSD_SETTINGS.showHomeArrow,
      showFullTelemetry:
        typeof p?.showFullTelemetry === 'boolean'
          ? p.showFullTelemetry
          : DEFAULT_OSD_SETTINGS.showFullTelemetry,
      crosshairStyle: validCross,
      color: validColor,
    };
  } catch {
    return DEFAULT_OSD_SETTINGS;
  }
}

function saveOsdSettings(osd: OsdSettings): void {
  try {
    window.localStorage.setItem(OSD_KEY, JSON.stringify(osd));
  } catch {}
}

const DEFAULT_PROFILE: PilotProfile = {
  xp: 0,
  totalSorties: 0,
  totalKills: 0,
  totalDistanceM: 0,
  totalAmbushSec: 0,
  bestScore: 0,
  medals: [],
  completedMissions: [],
};

function loadTuning(): FpvTuning {
  if (typeof window === 'undefined') return DEFAULT_TUNING;
  try {
    const raw = window.localStorage.getItem(TUNING_KEY);
    if (!raw) return DEFAULT_TUNING;
    const p = JSON.parse(raw);
    return {
      rates:
        typeof p?.rates === 'number' && Number.isFinite(p.rates)
          ? Math.max(0.5, Math.min(2.0, p.rates))
          : DEFAULT_TUNING.rates,
      throttleExpo:
        typeof p?.throttleExpo === 'number' && Number.isFinite(p.throttleExpo)
          ? Math.max(0, Math.min(1, p.throttleExpo))
          : DEFAULT_TUNING.throttleExpo,
      cameraFov:
        typeof p?.cameraFov === 'number' && Number.isFinite(p.cameraFov)
          ? Math.max(90, Math.min(130, p.cameraFov))
          : DEFAULT_TUNING.cameraFov,
    };
  } catch {
    return DEFAULT_TUNING;
  }
}

function saveTuning(tuning: FpvTuning): void {
  try {
    window.localStorage.setItem(TUNING_KEY, JSON.stringify(tuning));
  } catch {}
}

function loadProfile(): PilotProfile {
  if (typeof window === 'undefined') return DEFAULT_PROFILE;
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return DEFAULT_PROFILE;
    const p = JSON.parse(raw);
    return {
      xp: typeof p?.xp === 'number' && Number.isFinite(p.xp) ? p.xp : 0,
      totalSorties: typeof p?.totalSorties === 'number' ? p.totalSorties : 0,
      totalKills: typeof p?.totalKills === 'number' ? p.totalKills : 0,
      totalDistanceM: typeof p?.totalDistanceM === 'number' ? p.totalDistanceM : 0,
      totalAmbushSec: typeof p?.totalAmbushSec === 'number' ? p.totalAmbushSec : 0,
      bestScore: typeof p?.bestScore === 'number' ? p.bestScore : 0,
      medals: Array.isArray(p?.medals) ? (p.medals as MedalId[]) : [],
      completedMissions: Array.isArray(p?.completedMissions)
        ? (p.completedMissions as MissionId[])
        : [],
    };
  } catch {
    return DEFAULT_PROFILE;
  }
}

function updateProfileFromSortie(
  prev: PilotProfile,
  summary: SortieSummary,
  currentScore: number,
  activeMissionId?: MissionId,
): PilotProfile {
  const earnedXp =
    45 +
    summary.killsInSortie * 140 +
    Math.round(summary.distanceFlownM * 0.08) +
    (summary.penetratedNet ? 160 : 0) +
    (summary.ewClearedThisSortie ? 220 : 0) +
    (summary.airIntercept ? 180 : 0) +
    (summary.missionResult === 'completed' ? 350 : 0);
  const medals = new Set<MedalId>(prev.medals);
  if (summary.hitType === 'direct_hull') medals.add('direct_ace');
  if (summary.penetratedNet) medals.add('net_piercer');
  if (summary.ambushTimeSec >= 10) medals.add('ambush_ghost');
  if (summary.ewClearedThisSortie) medals.add('ew_hunter');
  if (summary.airIntercept) medals.add('air_intercept');
  if (summary.distanceFlownM >= 900) medals.add('long_sortie');

  const doneMissions = new Set<MissionId>(prev.completedMissions);
  if (summary.missionResult === 'completed' && activeMissionId) {
    doneMissions.add(activeMissionId);
  }

  const next: PilotProfile = {
    xp: prev.xp + earnedXp,
    totalSorties: prev.totalSorties + 1,
    totalKills: prev.totalKills + summary.killsInSortie,
    totalDistanceM: prev.totalDistanceM + summary.distanceFlownM,
    totalAmbushSec: Math.round(prev.totalAmbushSec + summary.ambushTimeSec),
    bestScore: Math.max(prev.bestScore, currentScore),
    medals: Array.from(medals),
    completedMissions: Array.from(doneMissions),
  };
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

function getRankForXp(xp: number) {
  let active = PILOT_RANKS[0];
  let nextMin = PILOT_RANKS[1]?.minXp ?? xp;
  for (let i = 0; i < PILOT_RANKS.length; i++) {
    if (xp >= PILOT_RANKS[i].minXp) {
      active = PILOT_RANKS[i];
      nextMin = PILOT_RANKS[i + 1]?.minXp ?? active.minXp;
    }
  }
  const span = Math.max(1, nextMin - active.minXp);
  const progress =
    nextMin === active.minXp
      ? 100
      : Math.min(100, Math.round(((xp - active.minXp) / span) * 100));
  return {active, nextMin, progress};
}

function loadLeaderboard(): LeaderboardEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LEADERBOARD_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is LeaderboardEntry =>
          e &&
          typeof e.score === 'number' &&
          Number.isFinite(e.score) &&
          typeof e.ambushStreak === 'number',
      )
      .slice(0, 5);
  } catch {
    return [];
  }
}

function saveLeaderboardEntry(
  score: number,
  ambushStreak: number,
  wave: number,
): LeaderboardEntry[] {
  const existing = loadLeaderboard();
  if (score <= 0 && ambushStreak <= 0) return existing;
  const nowStr = new Date().toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
  });
  const merged = [...existing];
  const matchIdx = merged.findIndex(
    (e) => e.date === nowStr && e.score <= score && e.wave <= wave,
  );
  if (matchIdx !== -1) {
    merged[matchIdx] = {
      score: Math.max(merged[matchIdx].score, score),
      ambushStreak: Math.max(merged[matchIdx].ambushStreak, ambushStreak),
      wave: Math.max(merged[matchIdx].wave, wave),
      date: nowStr,
    };
  } else {
    merged.push({score, ambushStreak, wave, date: nowStr});
  }
  merged.sort((a, b) => b.score - a.score || b.ambushStreak - a.ambushStreak);
  const top5 = merged.slice(0, 5);
  try {
    window.localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(top5));
  } catch {}
  return top5;
}

/**
 * Interactive Top-Down Tactical Satellite Map inside the Main Menu Mission Planner:
 * Inspect forest road, bridge, 3 compounds, live animated convoy route, and click any of 3 Launch Points!
 */
/** Post-Mission Tactical SVG Map drawing the Blackbox Flight Path Replay Line colored by speed! */
function BlackboxFlightPathMap({
  mapId = 'forest',
  sector,
  biome,
  points,
}: {
  mapId?: MapId;
  sector: number;
  biome: BiomeId;
  points: BlackboxPoint[];
}) {
  const span = mapId === 'city' ? 1040 : mapId === 'refinery' ? 920 : WORLD_SIZE;
  const half = span * 0.5;
  const toSvg = (wx: number, wz: number): [number, number] => [
    ((wx + half) / span) * 240,
    ((wz + half) / span) * 240,
  ];
  const samples = useMemo(() => getRoadSamples(sector, mapId), [sector, mapId]);
  const roadPts = useMemo(
    () =>
      samples
        .filter((_, i) => i % 5 === 0)
        .map((s) => {
          const [x, y] = toSvg(s.x, s.z);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' '),
    [samples, span],
  );
  const bg =
    mapId === 'city'
      ? '#252b33'
      : mapId === 'refinery'
        ? '#282d31'
        : biome === 'winter'
          ? '#2c3d4f'
          : biome === 'industrial'
            ? '#2f3235'
            : '#192618';
  const roadColor =
    mapId === 'city' || mapId === 'refinery'
      ? '#94a3b8'
      : biome === 'winter'
        ? '#94a3b8'
        : biome === 'industrial'
          ? '#6b7280'
          : '#8b6844';

  if (points.length < 2) return null;
  const startPt = toSvg(points[0].x, points[0].z);
  const endPt = toSvg(points[points.length - 1].x, points[points.length - 1].z);

  return (
    <div className="rounded-xl overflow-hidden border border-white/15 bg-black/50 p-1.5 flex flex-col gap-1">
      <div className="flex items-center justify-between text-[9px] font-mono text-zinc-400 px-1">
        <span>ЧЁРНЫЙ ЯЩИК · МАРШРУТ</span>
        <span>{points.length} точек</span>
      </div>
      <svg
        viewBox="0 0 240 240"
        className="w-full h-36 rounded-lg block"
        style={{backgroundColor: bg}}>
        <polyline
          points={roadPts}
          fill="none"
          stroke={roadColor}
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.6"
        />
        {points.slice(1).map((p, idx) => {
          const prev = points[idx];
          const [x0, y0] = toSvg(prev.x, prev.z);
          const [x1, y1] = toSvg(p.x, p.z);
          const spd = Math.min(1, p.speedKmh / 145);
          const stroke =
            spd > 0.72 ? '#ef4444' : spd > 0.38 ? '#f59e0b' : '#10b981';
          return (
            <line
              key={idx}
              x1={x0}
              y1={y0}
              x2={x1}
              y2={y1}
              stroke={stroke}
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          );
        })}
        <circle cx={startPt[0]} cy={startPt[1]} r="4" fill="#10b981" stroke="#fff" strokeWidth="1" />
        <circle cx={endPt[0]} cy={endPt[1]} r="4.5" fill="#ef4444" stroke="#fff" strokeWidth="1" />
      </svg>
    </div>
  );
}

function TacticalMissionMap({
  mapId = 'forest',
  sector,
  biome,
  selectedLaunch,
  onSelectLaunch,
}: {
  mapId?: MapId;
  sector: number;
  biome: BiomeId;
  selectedLaunch: LaunchPointId;
  onSelectLaunch: (id: LaunchPointId) => void;
}) {
  const [animT, setAnimT] = useState(0);

  useEffect(() => {
    let raf = 0;
    const t0 = performance.now();
    const tick = () => {
      setAnimT((performance.now() - t0) * 0.000035);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const isCity = mapId === 'city';
  const isRefinery = mapId === 'refinery';
  const span = isCity ? 1040 : isRefinery ? 920 : WORLD_SIZE;
  const half = span * 0.5;
  const toSvg = useCallback(
    (wx: number, wz: number): [number, number] => [
      ((wx + half) / span) * 260,
      ((wz + half) / span) * 260,
    ],
    [half, span],
  );

  const staticGeo = useMemo(() => {
    const samples = getRoadSamples(sector, mapId);
    const roadPts = samples
      .filter((_, i) => i % 4 === 0)
      .map((s) => {
        const [x, y] = toSvg(s.x, s.z);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const launchCoordsList = LAUNCH_POINT_PRESETS.map((lp) => {
      const c = getLaunchPointCoords(sector, lp.id, mapId);
      const [lx, ly] = toSvg(c.x, c.z);
      return {...lp, lx, ly};
    });
    const cityBuildings = isCity
      ? buildStandaloneCityLayout().buildings.map((b) => {
          const [bx, by] = toSvg(b.x, b.z);
          const swap = Math.abs(Math.sin(b.rotY)) > 0.5;
          const drawW = swap ? b.depth : b.width;
          const drawD = swap ? b.width : b.depth;
          return {
            id: b.id,
            x: bx,
            y: by,
            w: Math.max(4, (drawW / span) * 260),
            h: Math.max(4, (drawD / span) * 260),
            style: b.style ?? 'panel',
          };
        })
      : [];
    return {
      roadPts,
      cityBuildings,
      launchCoordsList,
    };
  }, [sector, mapId, isCity, span, toSvg]);

  // Live animated convoy moving along the active map route on the satellite map
  const convoyDots = useMemo(() => {
    const units = [
      {baseT: 0.56, dir: 1, color: '#38bdf8', r: 3.1}, // BTR / MRAP
      {baseT: 0.44, dir: 1, color: '#f59e0b', r: 3.5}, // MBT
      {baseT: 0.3, dir: 1, color: '#c084fc', r: 3.3}, // IFV
      {baseT: 0.7, dir: 1, color: '#fb923c', r: 3.1}, // Supply truck
    ];
    return units.map((u, idx) => {
      let t = (u.baseT + animT * u.dir) % 0.92;
      if (t < 0.08) t += 0.84;
      const p = sampleRoadSpline(t, sector, mapId);
      const [x, y] = toSvg(p.x, p.z);
      return {idx, x, y, color: u.color, r: u.r};
    });
  }, [animT, sector, mapId, toSvg]);

  return (
    <div className="w-full max-w-[330px] rounded-2xl bg-zinc-950/88 backdrop-blur-md border border-white/15 p-3 shadow-[0_24px_80px_rgba(0,0,0,0.7)] hidden lg:flex flex-col gap-2">
      <div className="flex items-center justify-between text-[10px] font-mono tracking-wider text-amber-300">
        <span className="font-bold">
          {isCity
            ? 'КАРТА 2 · ГОРОД'
            : isRefinery
              ? 'КАРТА 3 · НПЗ'
              : `КАРТА 1 · СЕКТОР ${sector}`}
        </span>
        <span className="text-zinc-400">
          {isCity
            ? '28 зданий · Мост'
            : isRefinery
              ? 'Резервуары · Шоссе'
              : 'Окопы · Лес'}
        </span>
      </div>
      <div
        className="relative rounded-xl overflow-hidden border border-white/15"
        style={{
          backgroundColor: isCity
            ? '#262d35'
            : isRefinery
              ? '#292f34'
              : biome === 'winter'
                ? '#314559'
                : biome === 'industrial'
                  ? '#313538'
                  : '#1b2919',
        }}>
        <svg viewBox="0 0 260 260" className="w-full h-auto block">
          {/* Satellite terrain elevation grid */}
          {[43, 86, 130, 173, 216].map((g) => (
            <g key={g} stroke="rgba(255,255,255,0.06)" strokeWidth="0.6">
              <line x1={g} y1={0} x2={g} y2={260} />
              <line x1={0} y1={g} x2={260} y2={g} />
            </g>
          ))}

          {isRefinery ? (
            <>
              {/* MAP 3: Industrial Oil Refinery (НПЗ) & Asphalt Highway */}
              <polyline
                points={staticGeo.roadPts}
                fill="none"
                stroke="#475569"
                strokeWidth="12"
                strokeLinecap="round"
              />
              <polyline
                points={staticGeo.roadPts}
                fill="none"
                stroke="#d9a441"
                strokeWidth="1.2"
                strokeDasharray="6 4"
              />
              {[
                [78, 165],
                [132, 165],
                [78, 108],
                [132, 108],
                [84, -120],
                [144, -120],
                [84, -182],
                [144, -182],
              ].map(([tx, tz], ti) => {
                const [sx, sy] = toSvg(tx, tz);
                return (
                  <circle
                    key={`rt-${ti}`}
                    cx={sx}
                    cy={sy}
                    r="5.2"
                    fill="#cbd5e1"
                    stroke="#f59e0b"
                    strokeWidth="0.9"
                  />
                );
              })}
              {[
                [-74, -18],
                [-104, -64],
                [-78, -185],
                [-148, -110],
              ].map(([wx, wz], wi) => {
                const [sx, sy] = toSvg(wx, wz);
                return (
                  <rect
                    key={`rw-${wi}`}
                    x={sx - 3}
                    y={sy - 3}
                    width="6"
                    height="6"
                    fill="#38bdf8"
                    stroke="#0f172a"
                    strokeWidth="0.6"
                  />
                );
              })}
              <text x="195" y="24" textAnchor="middle" fill="#fcd34d" fontSize="6.5" fontFamily="monospace" opacity="0.85">
                РЕЗЕРВУАРЫ
              </text>
              <text x="64" y="24" textAnchor="middle" fill="#7dd3fc" fontSize="6.5" fontFamily="monospace" opacity="0.85">
                КОЛОННЫ
              </text>
            </>
          ) : !isCity ? (
            <>
              {/* MAP 1: Pure golden field left + dense green forest right + winding muddy dirt road */}
              <rect
                x="0"
                y="0"
                width="130"
                height="260"
                fill={biome === 'winter' ? '#cbd5e1' : '#8c7448'}
                opacity="0.25"
              />
              <rect
                x="130"
                y="0"
                width="130"
                height="260"
                fill={biome === 'winter' ? '#475569' : '#2f471e'}
                opacity="0.32"
              />
              <polyline
                points={staticGeo.roadPts}
                fill="none"
                stroke={biome === 'winter' ? '#dce7f2' : '#3a3228'}
                strokeWidth="8.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={staticGeo.roadPts}
                fill="none"
                stroke={biome === 'winter' ? '#334155' : '#6c5338'}
                strokeWidth="3.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <text x="58" y="24" textAnchor="middle" fill="#fde68a" fontSize="6.5" fontFamily="monospace" opacity="0.8">
                ПОЛЕ
              </text>
              <text x="196" y="24" textAnchor="middle" fill="#86efac" fontSize="6.5" fontFamily="monospace" opacity="0.8">
                ЛЕС
              </text>
            </>
          ) : (
            <>
              {/* MAP 2: Expanded Urban City 5×5 avenues, river canal, bridges, substation & 28 buildings */}
              {(() => {
                const [, ry] = toSvg(0, 255);
                return (
                  <rect
                    x={12}
                    y={ry - 6.5}
                    width={236}
                    height={13}
                    fill="#1e4a5e"
                    opacity="0.92"
                  />
                );
              })()}
              {[-300, -150, 0, 150, 300].map((ax) => {
                const [sx] = toSvg(ax, 0);
                return (
                  <line
                    key={`v-${ax}`}
                    x1={sx}
                    y1={12}
                    x2={sx}
                    y2={248}
                    stroke="#475569"
                    strokeWidth="5.5"
                  />
                );
              })}
              {[-340, -170, 0, 170, 340].map((az) => {
                const [, sy] = toSvg(0, az);
                return (
                  <line
                    key={`h-${az}`}
                    x1={22}
                    y1={sy}
                    x2={238}
                    y2={sy}
                    stroke="#475569"
                    strokeWidth="5.5"
                  />
                );
              })}
              {/* Power Substation badge */}
              {(() => {
                const [sx, sy] = toSvg(225, -255);
                return (
                  <rect
                    x={sx - 12}
                    y={sy - 14}
                    width={24}
                    height={28}
                    rx="1.5"
                    fill="#ca8a04"
                    opacity="0.55"
                    stroke="#fde047"
                    strokeWidth="0.8"
                  />
                );
              })()}
              {/* Winding convoy route highlight */}
              <polyline
                points={staticGeo.roadPts}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="1.6"
                strokeDasharray="4 3"
                opacity="0.82"
              />
              {/* 28 city buildings */}
              {staticGeo.cityBuildings.map((b) => (
                <rect
                  key={b.id}
                  x={b.x - b.w * 0.5}
                  y={b.y - b.h * 0.5}
                  width={b.w}
                  height={b.h}
                  rx="0.6"
                  fill={
                    b.style === 'administrative'
                      ? '#38bdf8'
                      : b.style === 'panel'
                        ? '#94a3b8'
                        : b.style === 'brick_warehouse'
                          ? '#b45309'
                          : '#c2410c'
                  }
                  stroke="#0f172a"
                  strokeWidth="0.5"
                />
              ))}
            </>
          )}

          {/* Live animated convoy vehicles along road spline */}
          {convoyDots.map((dot) => (
            <circle
              key={dot.idx}
              cx={dot.x}
              cy={dot.y}
              r={dot.r}
              fill={dot.color}
              stroke="#000"
              strokeWidth="0.7"
            />
          ))}

          {/* 3 Clickable Launch Point Pins */}
          {staticGeo.launchCoordsList.map((lp) => {
            const active = selectedLaunch === lp.id;
            return (
              <g
                key={lp.id}
                onClick={() => {
                  onSelectLaunch(lp.id);
                  gameAudio.playCrispClick();
                }}
                style={{cursor: 'pointer'}}>
                {active && (
                  <circle
                    cx={lp.lx}
                    cy={lp.ly}
                    r="11"
                    fill="none"
                    stroke={lp.accentColor}
                    strokeWidth="1.4"
                    strokeDasharray="2.5 2"
                  />
                )}
                <circle
                  cx={lp.lx}
                  cy={lp.ly}
                  r={active ? 6.2 : 4.8}
                  fill={lp.accentColor}
                  stroke="#ffffff"
                  strokeWidth={active ? 1.8 : 1.0}
                />
                <text
                  x={lp.lx + 8.5}
                  y={lp.ly + 2.6}
                  fill={active ? '#ffffff' : '#cbd5e1'}
                  fontSize={active ? '7.2' : '6.4'}
                  fontFamily="monospace"
                  fontWeight="bold">
                  {lp.shortName}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      {/* Direct launch point selector chips below satellite map */}
      <div className="grid grid-cols-3 gap-1">
        {LAUNCH_POINT_PRESETS.map((lp) => {
          const active = selectedLaunch === lp.id;
          return (
            <button
              key={lp.id}
              type="button"
              onClick={() => {
                onSelectLaunch(lp.id);
                gameAudio.playCrispClick();
              }}
              className={`py-1 px-1 rounded-lg border text-[9px] font-bold transition-all leading-tight ${
                active
                  ? 'bg-white/15 border-amber-400 text-white'
                  : 'bg-black/40 border-white/10 text-zinc-400 hover:text-zinc-200'
              }`}>
              {lp.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Persistent Pilot Rank, Medals & Top-5 Pilots Leaderboard widget. */
function PilotProfileAndBoard({
  profile,
  entries,
}: {
  profile: PilotProfile;
  entries: LeaderboardEntry[];
}) {
  const rank = getRankForXp(profile.xp);
  return (
    <div className="w-full max-w-[330px] rounded-2xl bg-zinc-950/88 backdrop-blur-md border border-white/15 p-3 shadow-[0_24px_80px_rgba(0,0,0,0.7)] hidden lg:flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col">
          <span
            className="text-[11px] font-black tracking-wide"
            style={{color: rank.active.badgeColor}}>
            {rank.active.name}
          </span>
          <span className="text-[9px] font-mono text-zinc-400">
            Опыт: {formatRuNumber(profile.xp)} · Вылетов: {profile.totalSorties}
          </span>
        </div>
        <Trophy size={16} className="text-amber-400 shrink-0" />
      </div>
      <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
        <div
          className="h-full transition-all"
          style={{
            width: `${rank.progress}%`,
            backgroundColor: rank.active.badgeColor,
          }}
        />
      </div>
      {/* Medals shelf */}
      <div className="flex flex-wrap gap-1">
        {MEDAL_DEFS.map((m) => {
          const earned = profile.medals.includes(m.id);
          return (
            <span
              key={m.id}
              className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${
                earned
                  ? 'bg-black/60 text-white'
                  : 'bg-black/25 border-white/10 text-zinc-600'
              }`}
              style={earned ? {borderColor: m.color, color: m.color} : undefined}>
              {m.name}
            </span>
          );
        })}
      </div>

      {/* Top-5 Pilots */}
      <div className="pt-1 border-t border-white/10 flex flex-col gap-1">
        <div className="flex items-center justify-between text-[9px] font-mono text-amber-300">
          <span className="font-bold">ЛУЧШИЕ ПИЛОТЫ</span>
          <span className="text-zinc-500">ТОП-5</span>
        </div>
        {entries.length === 0 ? (
          <div className="text-[9px] font-mono text-zinc-500 py-1 text-center">
            Нет записей
          </div>
        ) : (
          <div className="flex flex-col gap-0.5 font-mono text-[9px]">
            {entries.map((entry, idx) => (
              <div
                key={`${entry.date}-${idx}-${entry.score}`}
                className={`grid grid-cols-[18px_1fr_48px_32px] items-center px-1.5 py-0.5 rounded border ${
                  idx === 0
                    ? 'bg-amber-500/15 border-amber-400/40 text-amber-200 font-bold'
                    : 'bg-black/35 border-white/5 text-zinc-200'
                }`}>
                <span className={idx === 0 ? 'text-amber-300' : 'text-zinc-500'}>
                  {idx + 1}
                </span>
                <span>{formatRuNumber(entry.score)}</span>
                <span className="text-right text-emerald-300">
                  ×{entry.ambushStreak}
                </span>
                <span className="text-right text-sky-300">В{entry.wave}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Reusable customizable crosshair reticle (4 selectable styles inside OSD Editor). */
function OsdCrosshair({
  styleId,
  colorHex,
  landed,
}: {
  styleId: CrosshairStyleId;
  colorHex: string;
  landed: boolean;
}) {
  const strokeColor = landed ? '#6ee7b7' : colorHex;
  if (styleId === 'dot') {
    return (
      <div
        className="w-2 h-2 rounded-full"
        style={{
          backgroundColor: strokeColor,
          boxShadow: '0 0 6px rgba(0,0,0,0.9)',
        }}
      />
    );
  }
  if (styleId === 'cross') {
    return (
      <div className="relative w-7 h-7 flex items-center justify-center">
        <div
          className="absolute w-7 h-[1.5px]"
          style={{backgroundColor: strokeColor}}
        />
        <div
          className="absolute h-7 w-[1.5px]"
          style={{backgroundColor: strokeColor}}
        />
        <div className="w-2 h-2 rounded-full bg-black/70" />
      </div>
    );
  }
  if (styleId === 'chevron') {
    return (
      <svg width="26" height="18" viewBox="0 0 26 18" className="block">
        <polyline
          points="3,15 13,4 23,15"
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="13" cy="11" r="1.4" fill={strokeColor} />
      </svg>
    );
  }
  return (
    <div className="relative flex items-center justify-center">
      <div
        className="w-5 h-5 rounded-full border transition-all"
        style={{borderColor: strokeColor}}
      />
      <div
        className="absolute w-1 h-1 rounded-full"
        style={{backgroundColor: strokeColor}}
      />
    </div>
  );
}

/** Dynamic Betaflight-style artificial horizon pitch/roll ladder + customizable crosshair. */
function ArtificialHorizon({
  pitchDeg,
  rollDeg,
  landed,
  showHorizon,
  crosshairStyle,
  colorHex,
}: {
  pitchDeg: number;
  rollDeg: number;
  landed: boolean;
  showHorizon: boolean;
  crosshairStyle: CrosshairStyleId;
  colorHex: string;
}) {
  const rungs = [-20, -10, 0, 10, 20];
  return (
    <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center">
      {showHorizon && (
        <div
          className="w-40 h-32 relative overflow-hidden flex items-center justify-center"
          style={{
            transform: `rotate(${-rollDeg}deg)`,
            filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.9))',
          }}>
          {rungs.map((deg) => {
            const yPx = 64 + (deg - pitchDeg) * -1.45;
            if (yPx < 6 || yPx > 122) return null;
            const isHorizon = deg === 0;
            return (
              <div
                key={deg}
                style={{top: `${yPx}px`}}
                className="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center gap-3">
                <div
                  className={isHorizon ? 'w-12 h-[1.5px]' : 'w-7 h-[1px] border-t border-dashed'}
                  style={{
                    backgroundColor: isHorizon ? colorHex : undefined,
                    borderColor: isHorizon ? undefined : colorHex,
                    opacity: isHorizon ? 0.88 : 0.55,
                  }}
                />
                {!isHorizon && (
                  <span
                    className="text-[8px] font-mono min-w-[20px] text-center"
                    style={{color: colorHex, opacity: 0.72}}>
                    {deg > 0 ? `+${deg}` : deg}
                  </span>
                )}
                <div
                  className={isHorizon ? 'w-12 h-[1.5px]' : 'w-7 h-[1px] border-t border-dashed'}
                  style={{
                    backgroundColor: isHorizon ? colorHex : undefined,
                    borderColor: isHorizon ? undefined : colorHex,
                    opacity: isHorizon ? 0.88 : 0.55,
                  }}
                />
              </div>
            );
          })}
        </div>
      )}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <OsdCrosshair
          styleId={crosshairStyle}
          colorHex={colorHex}
          landed={landed}
        />
      </div>
    </div>
  );
}

/** Vertical scrolling OSD tape for speed or altitude. */
function VerticalOsdTape({
  side,
  value,
  step,
  unit,
  colorHex,
  shadowStyle,
}: {
  side: 'left' | 'right';
  value: number;
  step: number;
  unit: string;
  colorHex: string;
  shadowStyle: React.CSSProperties;
}) {
  const base = Math.round(value / step) * step;
  const ticks = [
    base + step * 2,
    base + step,
    base,
    base - step,
    base - step * 2,
  ].filter((v) => v >= 0);
  const isLeft = side === 'left';
  return (
    <div
      className={`absolute top-1/2 -translate-y-1/2 ${
        isLeft ? 'left-3.5' : 'right-3.5'
      } h-36 w-14 flex flex-col justify-center font-mono text-[9px] pointer-events-none max-[420px]:hidden`}
      style={{...shadowStyle, color: colorHex}}>
      <div
        className={`relative h-full w-full flex flex-col justify-between py-2 ${
          isLeft
            ? 'border-r border-white/35 pr-1.5 items-end'
            : 'border-l border-white/35 pl-1.5 items-start'
        }`}>
        {ticks.map((tk) => (
          <div key={tk} className="flex items-center gap-1 leading-none opacity-75">
            {isLeft ? (
              <>
                <span>{tk}</span>
                <span className="w-2 h-[1px]" style={{backgroundColor: colorHex}} />
              </>
            ) : (
              <>
                <span className="w-2 h-[1px]" style={{backgroundColor: colorHex}} />
                <span>{tk}</span>
              </>
            )}
          </div>
        ))}
        <div
          className={`absolute top-1/2 -translate-y-1/2 ${
            isLeft ? 'right-0' : 'left-0'
          } px-1.5 py-0.5 rounded bg-black/75 border font-bold text-[10px] whitespace-nowrap`}
          style={{borderColor: colorHex, color: colorHex}}>
          {value} {unit}
        </div>
      </div>
    </div>
  );
}

function getCardinalLabel(deg: number): string {
  const dirs = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

function HeadingCompass({
  headingDeg,
  colorHex,
  shadowStyle,
}: {
  headingDeg: number;
  colorHex: string;
  shadowStyle: React.CSSProperties;
}) {
  const h = ((headingDeg % 360) + 360) % 360;
  const ticks = [-30, -15, 0, 15, 30];
  return (
    <div
      className="absolute left-1/2 top-2 -translate-x-1/2 flex flex-col items-center pointer-events-none"
      style={{...shadowStyle, color: colorHex}}>
      <div className="flex items-center gap-3 font-mono text-[9px] leading-none">
        {ticks.map((offset) => {
          const d = Math.round(((h + offset) % 360 + 360) % 360);
          return (
            <span
              key={offset}
              className={
                offset === 0
                  ? 'text-[11px] font-bold min-w-[44px] text-center'
                  : 'min-w-[24px] text-center opacity-55 max-[420px]:hidden'
              }>
              {offset === 0
                ? `${String(d).padStart(3, '0')}° ${getCardinalLabel(d)}`
                : `${String(d).padStart(3, '0')}`}
            </span>
          );
        })}
      </div>
      <div className="mt-0.5 w-28 h-[1px] bg-white/30 relative">
        <div
          className="absolute left-1/2 -top-[2px] -translate-x-1/2 w-[2px] h-[5px]"
          style={{backgroundColor: colorHex}}
        />
      </div>
    </div>
  );
}

export default function App() {
  useEffect(() => {
    document.documentElement.lang = 'ru';
    document.title = getConfig('title');
  }, []);

  // --- PLAYGROUND SDK INTEGRATION ---
  const {sdk, isReady} = usePlayground();
  const [exitChat] = useRpc<Record<string, unknown>, void>('ExitChat');
  const isMobile = useIsMobile();
  const sharedInputRef = useRef<InputSnapshot>(createInitialInputSnapshot());
  const touchRef = useRef<TouchState>(createTouchState());
  const showTouchControls = useTouchMode(touchRef);

  // Do not remove: Playground save/resume
  const {initialLevel, initialScore, persistenceEnabled, autoStartPending} =
    usePlaygroundResume({
      isReady,
      onAutoStart: () => {
        if (gameStateRef.current.status === 'START') {
          initGame();
        }
      },
    });

  const startLevel = Math.min(Math.max(1, initialLevel), TOTAL_LEVELS);
  const startScore = initialScore;

  const levelStartScoreRef = useRef(startScore);
  const prevLevelRef = useRef(startLevel);
  const runWonRef = useRef(false);

  const [gameState, setGameState] = useState<GameState>({
    status: 'START',
    score: startScore,
    level: startLevel,
  });

  const gameStateRef = useRef(gameState);
  gameStateRef.current = gameState;

  const [gameKey, setGameKey] = useState(0);
  const [relaunchTrigger, setRelaunchTrigger] = useState(0);
  const [replayAgainTrigger, setReplayAgainTrigger] = useState(0);
  const [replayCamToggleTrigger, setReplayCamToggleTrigger] = useState(0);
  const [replayPauseTrigger, setReplayPauseTrigger] = useState(0);
  const [replaySpeedTrigger, setReplaySpeedTrigger] = useState(0);
  const [thirdPersonToggleTrigger, setThirdPersonToggleTrigger] = useState(0);
  const [isGameMenuOpen, setIsGameMenuOpen] = useState(false);
  const [isHowToPlayOpen, setIsHowToPlayOpen] = useState(false);
  const [isLoadoutOpen, setIsLoadoutOpen] = useState(false);
  const [isTuningOpen, setIsTuningOpen] = useState(false);
  const [isOsdEditorOpen, setIsOsdEditorOpen] = useState(false);
  const [isMapSettingsOpen, setIsMapSettingsOpen] = useState(false);
  const [isSandboxOpen, setIsSandboxOpen] = useState(false);
  const [sandboxTarget, setSandboxTarget] = useState<SandboxSpawnTarget>('ahead');
  const [sandboxSpawnRequest, setSandboxSpawnRequest] =
    useState<SandboxSpawnRequest | null>(null);
  const [irLaserToggleTrigger, setIrLaserToggleTrigger] = useState(0);
  const [operatorViewToggleTrigger, setOperatorViewToggleTrigger] = useState(0);
  const [targetLockToggleTrigger, setTargetLockToggleTrigger] = useState(0);
  const [gogglesOffToggleTrigger, setGogglesOffToggleTrigger] = useState(0);
  const [infantrySlotRequest, setInfantrySlotRequest] = useState<{
    slot: InfantrySlot;
    seq: number;
  } | null>(null);
  const [deployBackpackTrigger, setDeployBackpackTrigger] = useState(0);
  const [switchSquadRequest, setSwitchSquadRequest] = useState<{
    slot: number;
    seq: number;
  } | null>(null);
  const [loadout, setLoadout] = useState<DroneLoadout>(DEFAULT_LOADOUT);
  const [backpackBuild, setBackpackBuild] = useState<BackpackDroneBuildId>('kamikaze');
  const [tuning, setTuning] = useState<FpvTuning>(() => loadTuning());
  const [osdSettings, setOsdSettings] = useState<OsdSettings>(() => loadOsdSettings());
  const [mapSettings, setMapSettings] =
    useState<MapSettings>(DEFAULT_MAP_SETTINGS);
  const [graphicsQuality, setGraphicsQuality] =
    useState<GraphicsQuality>('high');
  const [visionMode, setVisionMode] = useState<VisionMode>('day');
  const [profile, setProfile] = useState<PilotProfile>(() => loadProfile());

  // Mode 2 (ПВО) & Mode 3 (БПЛА) state & live telemetry
  const [samTelemetry, setSamTelemetry] = useState<SamTelemetry | null>(null);
  const [uavOpTelemetry, setUavOpTelemetry] = useState<UavOperatorTelemetry | null>(null);
  const [samBatteryRequest, setSamBatteryRequest] = useState<{type: SamBatteryType; seq: number} | null>(null);
  const [samCameraRequest, setSamCameraRequest] = useState<{mode: SamCameraMode; seq: number} | null>(null);
  const [samFireTrigger, setSamFireTrigger] = useState(0);
  const [uavLaunchTrigger, setUavLaunchTrigger] = useState(0);
  const [uavFlareTrigger, setUavFlareTrigger] = useState(0);
  const [uavModelChangeSeq, setUavModelChangeSeq] = useState(0);
  const activePrimaryMode: PrimaryGameMode = mapSettings.primaryMode ?? 'fpv';

  useEffect(() => {
    saveTuning(tuning);
  }, [tuning]);

  useEffect(() => {
    saveOsdSettings(osdSettings);
  }, [osdSettings]);

  const handleActiveLoadoutSync = useCallback(
    (
      payload: PayloadId,
      warhead: WarheadId,
      battery: BatteryId,
      linkMode?: LinkMode,
    ) => {
      setLoadout((prev) => ({
        ...prev,
        payload,
        warhead,
        battery,
        ...(linkMode ? {linkMode} : {}),
      }));
    },
    [],
  );

  const requestSquadSlot = useCallback((slot: number) => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    setSwitchSquadRequest((prev) => ({slot, seq: (prev?.seq ?? 0) + 1}));
    gameAudio.playCrispClick();
  }, []);

  const requestInfantrySlot = useCallback((slot: InfantrySlot) => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    setInfantrySlotRequest((prev) => ({slot, seq: (prev?.seq ?? 0) + 1}));
    if (slot === 2 && !touchRef.current.usingTouch) {
      const canvas = document.querySelector('canvas');
      if (
        canvas &&
        !document.pointerLockElement &&
        typeof canvas.requestPointerLock === 'function'
      ) {
        try {
          Promise.resolve(canvas.requestPointerLock()).catch(() => {});
        } catch {}
      }
    } else if (slot !== 2 && document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch {}
    }
    gameAudio.playCrispClick();
  }, [touchRef]);

  const triggerDeployBackpack = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    setDeployBackpackTrigger((prev) => prev + 1);
    gameAudio.playConfirmSelect();
  }, []);
  const [sfxMuted, setSfxMuted] = useState(false);
  const [isMusicEnabled, setIsMusicEnabled] = useState(true);
  const musicMuted = !isMusicEnabled;
  const isMusicEnabledRef = useRef(isMusicEnabled);
  isMusicEnabledRef.current = isMusicEnabled;
  const [menuActiveIdx, setMenuActiveIdx] = useState(0);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>(() =>
    loadLeaderboard(),
  );

  // Procedural Dark / Drift Phonk Main Menu soundtrack (exclusive to START screen!)
  useEffect(() => {
    phonkMenuMusic.setEnabled(isMusicEnabled);
  }, [isMusicEnabled]);

  useEffect(() => {
    const inMainMenu = gameState.status === 'START';
    phonkMenuMusic.setActive(inMainMenu);
    if (!inMainMenu) {
      phonkMenuMusic.stop();
      return;
    }

    const handleFirstPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      // If the user's very first click is directly on the music toggle button, let its click handler manage state cleanly
      if (target?.closest?.('[data-testid="menu-music-toggle"]')) return;
      if (gameStateRef.current.status === 'START' && isMusicEnabledRef.current) {
        void phonkMenuMusic.unlockAndStart();
      }
    };
    window.addEventListener('pointerdown', handleFirstPointerDown, {
      once: true,
      passive: true,
    });
    return () => {
      window.removeEventListener('pointerdown', handleFirstPointerDown);
    };
  }, [gameState.status]);

  useEffect(() => {
    return () => {
      phonkMenuMusic.dispose();
    };
  }, []);

  const handleRecordRun = useCallback(
    (score: number, ambushStreak: number, wave: number) => {
      const updated = saveLeaderboardEntry(score, ambushStreak, wave);
      setLeaderboard(updated);
    },
    [],
  );

  const handleSortieComplete = useCallback(
    (summary: SortieSummary) => {
      setProfile((prev) =>
        updateProfileFromSortie(
          prev,
          summary,
          gameStateRef.current.score,
          mapSettings.mode === 'campaign' ? mapSettings.missionId : undefined,
        ),
      );
    },
    [mapSettings.mode, mapSettings.missionId],
  );

  const selectCampaignMission = useCallback((missionId: MissionId) => {
    const m =
      CAMPAIGN_MISSIONS.find((cm) => cm.id === missionId) ??
      CAMPAIGN_MISSIONS[0];
    setMapSettings((prev) => ({
      ...prev,
      mode: 'campaign',
      missionId: m.id,
      biome: m.biome,
      sector: m.sector,
      launchPoint: m.launchPoint,
      timeOfDay: m.timeOfDay,
      weather: m.weather,
    }));
    setLoadout((prev) => ({...prev, warhead: m.defaultWarhead}));
    setGameState((prev) => ({...prev, level: m.sector}));
    gameAudio.playCrispClick();
  }, []);

  const cycleVisionMode = useCallback(() => {
    setVisionMode((prev) =>
      prev === 'day' ? 'nvg' : prev === 'nvg' ? 'thermal' : 'day',
    );
  }, []);

  const cycleDroneClass = useCallback(() => {
    setLoadout((prev) => ({
      ...prev,
      payload: prev.payload === 'light' ? 'heavy' : 'light',
    }));
  }, []);
  const [assistOn, setAssistOn] = useState(false);
  const assistOnRef = useRef(assistOn);
  assistOnRef.current = assistOn;
  const anySubModalOpen =
    isHowToPlayOpen ||
    isLoadoutOpen ||
    isTuningOpen ||
    isOsdEditorOpen ||
    isMapSettingsOpen ||
    isSandboxOpen;

  const [hud, setHud] = useState<HudTelemetry>(DEFAULT_TELEMETRY);

  useTouchReset(touchRef, gameState.status, showTouchControls, isGameMenuOpen);

  useEffect(() => {
    if (gameState.status === 'GAME_OVER') {
      gameAudio.playDefeatMotif();
    } else if (gameState.status === 'VICTORY') {
      gameAudio.playVictoryFanfare();
    } else if (gameState.status === 'LEVEL_COMPLETE') {
      gameAudio.playLevelUpStinger();
    }
  }, [gameState.status]);

  useEffect(() => {
    if (gameState.level !== prevLevelRef.current) {
      prevLevelRef.current = gameState.level;
      levelStartScoreRef.current = gameStateRef.current.score;
    }
  }, [gameState.level]);

  useEffect(() => {
    if (gameState.status === 'VICTORY') {
      runWonRef.current = true;
    }
  }, [gameState.status]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.key === 'Escape') {
        if (isLoadoutOpen) {
          e.preventDefault();
          setIsLoadoutOpen(false);
          return;
        }
        if (isTuningOpen) {
          e.preventDefault();
          setIsTuningOpen(false);
          return;
        }
        if (isOsdEditorOpen) {
          e.preventDefault();
          setIsOsdEditorOpen(false);
          return;
        }
        if (isMapSettingsOpen) {
          e.preventDefault();
          setIsMapSettingsOpen(false);
          return;
        }
        if (isHowToPlayOpen) {
          e.preventDefault();
          setIsHowToPlayOpen(false);
          return;
        }
        if (isSandboxOpen) {
          e.preventDefault();
          setIsSandboxOpen(false);
          return;
        }
        if (gameStateRef.current.status === 'PLAYING') {
          e.preventDefault();
          if (document.pointerLockElement) document.exitPointerLock?.();
          setIsGameMenuOpen((prev) => !prev);
          gameAudio.playCrispClick();
        }
      } else if (
        (e.code === 'F1' || e.key === 'F1') &&
        gameStateRef.current.status === 'PLAYING'
      ) {
        e.preventDefault();
        if (document.pointerLockElement) document.exitPointerLock?.();
        setIsSandboxOpen((prev) => !prev);
        gameAudio.playCrispClick();
      } else if (
        (e.code === 'KeyM' ||
          e.key.toLowerCase() === 'm' ||
          e.key.toLowerCase() === 'ь') &&
        gameStateRef.current.status === 'PLAYING' &&
        !isGameMenuOpen &&
        !anySubModalOpen
      ) {
        const canvas = document.querySelector('canvas');
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        } else if (canvas && typeof canvas.requestPointerLock === 'function') {
          try {
            Promise.resolve(canvas.requestPointerLock()).catch(() => {});
          } catch {}
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isHowToPlayOpen,
    isLoadoutOpen,
    isTuningOpen,
    isOsdEditorOpen,
    isMapSettingsOpen,
    isSandboxOpen,
    anySubModalOpen,
  ]);

  useEffect(() => {
    const canHandleBackKey =
      ['PLAYING', 'PAUSED'].includes(gameState.status) || isGameMenuOpen;
    (window as unknown as Record<string, unknown>).canHandleBackKey =
      canHandleBackKey;
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(
        {type: 'PLAYGROUND_CAN_HANDLE_BACK_KEY', value: canHandleBackKey},
        '*',
      );
    }
  }, [gameState.status, isGameMenuOpen]);

  const startRun = useCallback(
    (level: number, score: number) => {
      (document.activeElement as HTMLElement | null)?.blur?.();
      phonkMenuMusic.setActive(false);
      phonkMenuMusic.stop();
      fpvAudio.unlock();
      const clampedLevel = Math.max(1, Math.min(TOTAL_LEVELS, level));
      levelStartScoreRef.current = score;
      prevLevelRef.current = clampedLevel;
      runWonRef.current = false;
      setIsGameMenuOpen(false);
      setIsHowToPlayOpen(false);
      Object.assign(sharedInputRef.current, createInitialInputSnapshot());
      setHud({...DEFAULT_TELEMETRY});
      setGameState((prev) => ({
        ...prev,
        status: 'PLAYING',
        level: clampedLevel,
        score,
      }));
      setGameKey((prev) => prev + 1);
      gameAudio.playConfirmSelect();
      if (sdk) sdk.startGame();
    },
    [sdk],
  );

  const relaunchDrone = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    fpvAudio.unlock();
    Object.assign(sharedInputRef.current, createInitialInputSnapshot());
    setRelaunchTrigger((prev) => prev + 1);
    gameAudio.playConfirmSelect();
  }, []);

  const watchReplayAgain = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    setReplayAgainTrigger((prev) => prev + 1);
    gameAudio.playCrispClick();
  }, []);

  const toggleReplayCam = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    setReplayCamToggleTrigger((prev) => prev + 1);
    gameAudio.playCrispClick();
  }, []);

  const toggleReplayPause = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    setReplayPauseTrigger((prev) => prev + 1);
    gameAudio.playCrispClick();
  }, []);

  const cycleReplaySpeed = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    setReplaySpeedTrigger((prev) => prev + 1);
    gameAudio.playCrispClick();
  }, []);

  const initGame = useCallback(() => {
    if (persistenceEnabled && !runWonRef.current) {
      startRun(gameStateRef.current.level, levelStartScoreRef.current);
    } else {
      startRun(1, 0);
    }
  }, [startRun, persistenceEnabled]);

  const resetGame = useCallback(() => {
    startRun(1, 0);
  }, [startRun]);

  const nextSector = useCallback(() => {
    const next = Math.min(TOTAL_LEVELS, gameStateRef.current.level + 1);
    setMapSettings((prev) => ({...prev, sector: next}));
    startRun(next, gameStateRef.current.score);
  }, [startRun]);

  const retrySector = useCallback(() => {
    setIsGameMenuOpen(false);
    startRun(gameStateRef.current.level, levelStartScoreRef.current);
  }, [startRun]);

  const quitToMenu = useCallback(() => {
    setIsGameMenuOpen(false);
    setIsHowToPlayOpen(false);
    setIsLoadoutOpen(false);
    setIsTuningOpen(false);
    setIsOsdEditorOpen(false);
    setIsMapSettingsOpen(false);
    setIsSandboxOpen(false);
    if (document.pointerLockElement) document.exitPointerLock?.();
    phonkMenuMusic.setActive(true);
    if (isMusicEnabledRef.current) {
      void phonkMenuMusic.unlockAndStart();
    }
    setGameState((prev) => ({...prev, status: 'START'}));
  }, []);

  const triggerSandboxSpawn = useCallback(
    (kind: SandboxSpawnKind) => {
      setSandboxSpawnRequest((prev) => ({
        kind,
        target: sandboxTarget,
        seq: (prev?.seq ?? 0) + 1,
      }));
    },
    [sandboxTarget],
  );

  const togglePointerLock = useCallback(() => {
    const canvas = document.querySelector('canvas');
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    } else if (canvas && typeof canvas.requestPointerLock === 'function') {
      try {
        Promise.resolve(canvas.requestPointerLock()).catch(() => {});
      } catch {}
    }
    setIsGameMenuOpen(false);
  }, []);

  usePlaygroundGameLifecycle(gameState, sdk);

  const hasAutoplayed = useRef(false);
  useEffect(() => {
    if (
      !hasAutoplayed.current &&
      new URLSearchParams(window.location.search).has('autoplay')
    ) {
      hasAutoplayed.current = true;
      initGame();
    }
  }, [initGame]);

  const isMusicPlaying =
    ['PLAYING', 'LEVEL_COMPLETE'].includes(gameState.status) && !isGameMenuOpen;
  const currentSector =
    SECTORS[Math.max(0, Math.min(TOTAL_LEVELS - 1, gameState.level - 1))];

  const staticOpacity =
    gameState.status === 'PLAYING'
      ? Math.max(
          hud.videoInterference * 0.86,
          hud.jammed ? 0.28 : 0,
          hud.losBlocked ? 0.18 : 0,
          hud.distanceFromPad > 1000 ? 0.34 : 0,
        )
      : 0;
  const isLowSignal =
    hud.signal < 48 ||
    hud.linkQuality < 55 ||
    hud.losBlocked ||
    hud.distanceFromPad > 1000 ||
    hud.ewActive;
  const activeWarheadPreset =
    WARHEAD_PRESETS.find((w) => w.id === loadout.warhead) ?? WARHEAD_PRESETS[1];
  const visionLabel =
    visionMode === 'nvg' ? 'ПНВ' : visionMode === 'thermal' ? 'FLIR' : 'HD';

  const isFpvFeedActive =
    gameState.status === 'PLAYING' &&
    activePrimaryMode === 'fpv' &&
    hud.playerMode === 'fpv' &&
    hud.droneState !== 'replay' &&
    hud.droneState !== 'summary';
  const edgeBlurAmt =
    gameState.status === 'PLAYING' && !hud.landed
      ? Math.min(1, Math.max(0, (hud.speedKmh - 95) / 145)) *
        (hud.boosting ? 1.0 : 0.65)
      : 0;
  // Soft baseline radial lens blur on active FPV feed, intensifying smoothly on high-speed dives
  const fpvRadialBlurPx = isFpvFeedActive ? 1.35 + edgeBlurAmt * 3.8 : edgeBlurAmt * 4.2;
  const linkDbm = Math.round(-48 - (1 - hud.signal / 100) * 62);
  const linkBars = Math.max(1, Math.ceil((hud.signal / 100) * 4));
  const activeOsdColor =
    OSD_COLOR_PRESETS.find((c) => c.id === osdSettings.color) ??
    OSD_COLOR_PRESETS[0];
  const osdColorHex = activeOsdColor.hex;
  const osdShadow = {
    textShadow: '0 1px 3px rgba(0,0,0,0.92), 0 0 8px rgba(0,0,0,0.6)',
  };

  return (
    <div className="fixed inset-0 overflow-hidden touch-none flex flex-col bg-zinc-950 text-white font-sans select-none">
      <BackgroundMusic
        url={getConfig('backgroundMusicUrl')}
        isPlaying={isMusicPlaying}
        isMuted={musicMuted}
        volume={getConfig('defaultMusicVolume')}
      />

      {/* Compact Top HUD Header */}
      {gameState.status === 'PLAYING' && (
        <header className="w-full max-w-full overflow-x-hidden flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1 px-2 sm:px-3 py-1.5 bg-zinc-950/80 border-b border-amber-500/25 z-20 shrink-0">
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold text-[10px] sm:text-xs whitespace-nowrap">
              {activePrimaryMode === 'air_defense'
                ? `ПВО · Волна ${samTelemetry?.wave ?? 1}`
                : activePrimaryMode === 'uav_operator'
                  ? `БПЛА · ${(UAV_MODEL_PRESETS.find((u) => u.id === mapSettings.selectedUavModel) ?? UAV_MODEL_PRESETS[0]).shortName}`
                  : `Волна ${hud.wave}`}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-zinc-900/90 border border-zinc-700/80 text-white font-mono text-[10px] sm:text-xs whitespace-nowrap">
              {formatRuNumber(gameState.score)}
              <span className="max-[420px]:hidden text-zinc-400"> очк.</span>
            </span>
            {activePrimaryMode === 'fpv' && (
              <>
                <span className="px-1.5 py-0.5 rounded bg-orange-950/80 border border-orange-500/50 text-orange-200 font-mono text-[10px] sm:text-xs whitespace-nowrap">
                  Цели: {hud.targetsLeft}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-sky-950/80 border border-sky-500/45 text-sky-200 font-mono text-[10px] sm:text-xs whitespace-nowrap">
                  БПЛА: {hud.uavsLeft}
                </span>
                {hud.gatesTotal > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-cyan-950/80 border border-cyan-500/45 text-cyan-200 font-mono text-[10px] sm:text-xs whitespace-nowrap max-[440px]:hidden">
                    Ворота: {hud.gatesPassed}/{hud.gatesTotal}
                  </span>
                )}
              </>
            )}
            {activePrimaryMode === 'air_defense' && samTelemetry && (
              <>
                <span className="px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/50 text-emerald-200 font-mono text-[10px] sm:text-xs whitespace-nowrap">
                  Сбито: {samTelemetry.threatsIntercepted}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-red-950/80 border border-red-500/50 text-red-200 font-mono text-[10px] sm:text-xs whitespace-nowrap">
                  Город: {samTelemetry.cityIntegrity}%
                </span>
              </>
            )}
            {activePrimaryMode === 'uav_operator' && uavOpTelemetry && (
              <>
                <span className="px-1.5 py-0.5 rounded bg-orange-950/80 border border-orange-500/50 text-orange-200 font-mono text-[10px] sm:text-xs whitespace-nowrap">
                  ПВО: {uavOpTelemetry.samAlive}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/50 text-emerald-200 font-mono text-[10px] sm:text-xs whitespace-nowrap">
                  Цели: {uavOpTelemetry.groundKills}
                </span>
              </>
            )}
            <span className="px-1.5 py-0.5 rounded bg-zinc-800/90 border border-zinc-600 text-zinc-100 font-mono text-[10px] sm:text-xs whitespace-nowrap max-[400px]:hidden">
              {visionLabel}
            </span>
            {hud.missionStatus !== 'none' && (
              <span
                className={`px-1.5 py-0.5 rounded border font-mono text-[10px] sm:text-xs font-bold whitespace-nowrap ${
                  hud.missionStatus === 'completed'
                    ? 'bg-emerald-950/90 border-emerald-400 text-emerald-200'
                    : hud.missionStatus === 'failed'
                      ? 'bg-red-950/90 border-red-400 text-red-200'
                      : 'bg-amber-950/85 border-amber-400/70 text-amber-200'
                }`}>
                {hud.missionStatus === 'completed'
                  ? 'ЗАДАЧА ВЫПОЛНЕНА'
                  : hud.missionStatus === 'failed'
                    ? 'ВРЕМЯ ВЫШЛО'
                    : `${hud.missionObjectiveText} ${hud.missionProgress}${
                        hud.missionTimeLeft > 0 ? ` · ${hud.missionTimeLeft}с` : ''
                      }`}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (document.pointerLockElement) document.exitPointerLock?.();
              setIsGameMenuOpen(true);
              gameAudio.playCrispClick();
            }}
            data-testid="menu-button"
            aria-label="Меню"
            className="shrink-0 min-h-[36px] px-2.5 py-1 rounded-lg bg-zinc-800/90 hover:bg-amber-500 hover:text-zinc-950 border border-zinc-600/80 text-zinc-100 font-bold text-xs flex items-center gap-1 transition-colors">
            <Pause size={14} />
            <span>Меню</span>
          </button>
        </header>
      )}

      {/* 3D Canvas Viewport */}
      <div className="flex-1 w-full min-h-0 relative overflow-hidden">
        <div
          className="absolute inset-0"
          style={
            isFpvFeedActive && visionMode === 'day'
              ? {filter: 'contrast(0.92) saturate(0.75) brightness(1.02)'}
              : undefined
          }>
          <Game
            key={`${gameKey}-${mapSettings.mapId}-${activePrimaryMode}`}
            gameState={gameState}
            setGameState={setGameState}
            gameStateRef={gameStateRef}
            externalInputRef={sharedInputRef}
            touchRef={touchRef}
            isPaused={isGameMenuOpen || anySubModalOpen}
            assistOnRef={assistOnRef}
            loadout={loadout}
            tuning={tuning}
            mapSettings={mapSettings}
            graphicsQuality={graphicsQuality}
            visionMode={visionMode}
            onCycleVision={cycleVisionMode}
            onCycleClass={cycleDroneClass}
            relaunchTrigger={relaunchTrigger}
            replayAgainTrigger={replayAgainTrigger}
            replayCamToggleTrigger={replayCamToggleTrigger}
            replayPauseTrigger={replayPauseTrigger}
            replaySpeedTrigger={replaySpeedTrigger}
            thirdPersonToggleTrigger={thirdPersonToggleTrigger}
            audioMuted={sfxMuted}
            sandboxSpawnRequest={sandboxSpawnRequest}
            onToggleSandbox={() => {
              if (document.pointerLockElement) document.exitPointerLock?.();
              setIsSandboxOpen((prev) => !prev);
            }}
            irLaserToggleTrigger={irLaserToggleTrigger}
            operatorViewToggleTrigger={operatorViewToggleTrigger}
            targetLockToggleTrigger={targetLockToggleTrigger}
            switchSquadRequest={switchSquadRequest}
            gogglesOffToggleTrigger={gogglesOffToggleTrigger}
            infantrySlotRequest={infantrySlotRequest}
            deployBackpackTrigger={deployBackpackTrigger}
            backpackBuild={backpackBuild}
            onActiveLoadoutSync={handleActiveLoadoutSync}
            onTelemetry={setHud}
            onRecordRun={handleRecordRun}
            onSortieComplete={handleSortieComplete}
            onExitMenu={() => {
              exitChat({}).catch(() => {});
            }}
            samBatteryRequest={samBatteryRequest}
            samCameraRequest={samCameraRequest}
            samFireTrigger={samFireTrigger}
            uavLaunchTrigger={uavLaunchTrigger}
            uavFlareTrigger={uavFlareTrigger}
            uavModelChangeSeq={uavModelChangeSeq}
            onSamTelemetry={setSamTelemetry}
            onUavOpTelemetry={setUavOpTelemetry}
          />
        </div>

        {/* Optical Vision Mode Post-Filters */}
        {visionMode === 'nvg' && (
          <div
            className="absolute inset-0 pointer-events-none z-[7]"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(34,197,94,0.12) 0%, rgba(5,46,22,0.48) 100%)',
              mixBlendMode: 'screen',
            }}
          />
        )}
        {visionMode === 'nvg' && (
          <div
            className="absolute inset-0 pointer-events-none z-[7]"
            style={{
              opacity: 0.28,
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(134,239,172,0.18) 0px, rgba(134,239,172,0.18) 1px, transparent 1px, transparent 3px)',
            }}
          />
        )}
        {visionMode === 'thermal' && (
          <div
            className="absolute inset-0 pointer-events-none z-[7]"
            style={{
              opacity: 0.22,
              backgroundImage:
                'repeating-linear-gradient(0deg, rgba(255,255,255,0.12) 0px, rgba(255,255,255,0.12) 1px, transparent 1px, transparent 2px)',
              boxShadow: 'inset 0 0 85px rgba(0,0,0,0.55)',
            }}
          />
        )}

        {/* Cinematic vignette & dynamic edge blur (tightens cleanly during 0.25x pre-impact slow-motion) */}
        <div
          className="absolute inset-0 pointer-events-none z-[8] transition-all duration-200"
          style={{
            background: hud.slowMo
              ? 'radial-gradient(ellipse at center, rgba(0,0,0,0) 42%, rgba(0,0,0,0.58) 100%)'
              : 'radial-gradient(ellipse at center, rgba(0,0,0,0) 56%, rgba(0,0,0,0.34) 100%)',
          }}
        />
        {(isFpvFeedActive || edgeBlurAmt > 0.04) && (
          <div
            className="absolute inset-0 pointer-events-none z-[9] transition-opacity duration-150"
            style={{
              opacity: isFpvFeedActive
                ? Math.min(0.92, 0.58 + edgeBlurAmt * 0.34)
                : edgeBlurAmt * 0.85,
              backdropFilter: `blur(${fpvRadialBlurPx.toFixed(2)}px)`,
              WebkitBackdropFilter: `blur(${fpvRadialBlurPx.toFixed(2)}px)`,
              maskImage:
                'radial-gradient(ellipse at center, transparent 46%, rgba(0,0,0,0.55) 76%, black 100%)',
              WebkitMaskImage:
                'radial-gradient(ellipse at center, transparent 46%, rgba(0,0,0,0.55) 76%, black 100%)',
            }}
          />
        )}

        {/* Water Droplet Splash Blur Overlay on FPV Lens (clears faster with airspeed!) */}
        {gameState.status === 'PLAYING' && hud.waterSplashLevel > 0.03 && (
          <div
            className="absolute inset-0 pointer-events-none z-[9] transition-opacity duration-100"
            style={{
              opacity: Math.min(0.95, hud.waterSplashLevel),
              backdropFilter: `blur(${(hud.waterSplashLevel * 5.2).toFixed(2)}px)`,
              WebkitBackdropFilter: `blur(${(hud.waterSplashLevel * 5.2).toFixed(2)}px)`,
              backgroundImage:
                'radial-gradient(circle at 22% 30%, rgba(215,244,255,0.48) 0px, rgba(215,244,255,0.12) 14px, transparent 20px), radial-gradient(circle at 74% 24%, rgba(215,244,255,0.44) 0px, rgba(215,244,255,0.1) 18px, transparent 24px), radial-gradient(circle at 46% 68%, rgba(215,244,255,0.5) 0px, rgba(215,244,255,0.12) 16px, transparent 23px), radial-gradient(circle at 82% 72%, rgba(215,244,255,0.42) 0px, rgba(215,244,255,0.1) 20px, transparent 28px), radial-gradient(circle at 14% 76%, rgba(215,244,255,0.46) 0px, rgba(215,244,255,0.1) 15px, transparent 22px)',
            }}
          />
        )}

        {/* MODE 2: AIR DEFENSE COMMANDER (ПВО) Dedicated Tactical HUD */}
        {gameState.status === 'PLAYING' &&
          activePrimaryMode === 'air_defense' &&
          samTelemetry &&
          !isGameMenuOpen &&
          !anySubModalOpen && (
            <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
              {/* Live Mouse-Targeted Threat Lock Bracket (Radar & Optical Turret views) */}
              {(samTelemetry.cameraMode === 'radar' || samTelemetry.cameraMode === 'turret') &&
                samTelemetry.targetInFront &&
                samTelemetry.lockedTargetLabel && (
                  <div
                    className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
                    style={{
                      left: `${samTelemetry.targetScreenX ?? 50}%`,
                      top: `${samTelemetry.targetScreenY ?? 50}%`,
                    }}>
                    <div className="relative w-11 h-11">
                      <div className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-amber-400" />
                      <div className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-amber-400" />
                      <div className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-amber-400" />
                      <div className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-amber-400" />
                    </div>
                    <span className="mt-1 px-1.5 py-0.5 rounded bg-black/82 border border-amber-400/80 text-amber-200 font-mono text-[9px] font-bold whitespace-nowrap shadow">
                      {samTelemetry.lockedTargetLabel} · {samTelemetry.lockedTargetDistM}м
                    </span>
                  </div>
                )}

              {/* Gunner Optical/Thermal Crosshair Reticle */}
              {samTelemetry.cameraMode === 'turret' && (
                <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center">
                  <div className="relative w-14 h-14 flex items-center justify-center">
                    <div className="absolute w-14 h-[1.5px] bg-sky-300/85" />
                    <div className="absolute h-14 w-[1.5px] bg-sky-300/85" />
                    <div className="w-7 h-7 rounded-full border border-amber-300/90" />
                  </div>
                  <span className="mt-1 px-2 py-0.5 rounded bg-black/75 border border-sky-400/60 text-sky-200 font-mono text-[10px] font-bold">
                    ЗУМ {(samTelemetry.zoomFactor ?? 1).toFixed(1)}×
                  </span>
                </div>
              )}

              {/* Status Banner */}
              {samTelemetry.statusBanner && (
                <div className="absolute left-1/2 top-4 -translate-x-1/2 px-4 py-1.5 rounded-xl bg-zinc-950/88 border border-sky-400/70 text-sky-100 font-mono text-xs font-black shadow-xl">
                  {samTelemetry.statusBanner}
                </div>
              )}

              {/* Subtle Desktop Mouse Control Hint */}
              {!showTouchControls && (
                <div className="absolute left-3 top-3 px-2.5 py-1 rounded-lg bg-zinc-950/75 border border-white/15 font-mono text-[9px] text-zinc-200 shadow">
                  {samTelemetry.cameraMode === 'turret'
                    ? 'Мышь — наведение · ЛКМ — ЗУР · ПКМ — 30мм · Колесо — зум · M — захват'
                    : samTelemetry.cameraMode === 'missile'
                      ? 'Мышь — коррекция ракеты · ЛКМ — новый пуск · Колесо — дистанция'
                      : 'Перетащить ЛКМ — обзор · ЛКМ по цели — ЗУР · ПКМ — 30мм · Колесо — зум'}
                </div>
              )}

              {/* Circular 2D PPI Air Defense Tactical Radar (Top-Right) */}
              <div className="absolute right-3 top-3 w-32 h-32 sm:w-40 sm:h-40 rounded-full bg-zinc-950/88 border-2 border-emerald-400/65 shadow-2xl overflow-hidden flex items-center justify-center">
                <svg viewBox="0 0 120 120" className="w-full h-full">
                  <circle cx="60" cy="60" r="56" fill="rgba(4,47,46,0.35)" stroke="#10b981" strokeWidth="0.6" opacity="0.7" />
                  <circle cx="60" cy="60" r="38" fill="none" stroke="#10b981" strokeWidth="0.6" opacity="0.55" />
                  <circle cx="60" cy="60" r="20" fill="none" stroke="#10b981" strokeWidth="0.6" opacity="0.45" />
                  <line x1="60" y1="4" x2="60" y2="116" stroke="#10b981" strokeWidth="0.5" opacity="0.4" />
                  <line x1="4" y1="60" x2="116" y2="60" stroke="#10b981" strokeWidth="0.5" opacity="0.4" />
                  <line
                    x1="60"
                    y1="60"
                    x2="60"
                    y2="4"
                    stroke="#34d399"
                    strokeWidth="1.6"
                    opacity="0.85"
                    style={{
                      transformOrigin: '60px 60px',
                      animation: 'spin 3.2s linear infinite',
                    }}
                  />
                  {samTelemetry.radarContacts.map((c) => {
                    const cx = 60 + c.x * 54;
                    const cy = 60 + c.y * 54;
                    return (
                      <circle
                        key={c.id}
                        cx={cx}
                        cy={cy}
                        r={c.kind === 'threat' ? 3.0 : c.kind === 'missile' ? 2.2 : 3.2}
                        fill={
                          c.kind === 'threat'
                            ? '#ef4444'
                            : c.kind === 'missile'
                              ? '#fde047'
                              : '#38bdf8'
                        }
                      />
                    );
                  })}
                </svg>
                <span className="absolute bottom-1.5 text-[8px] font-mono text-emerald-300 font-bold">
                  РЛС · {samTelemetry.threatsAlive} ЦЕЛ.
                </span>
              </div>

              {/* Bottom-Left: 3 SAM Battery Switcher (Patriot / Pantsir-S1 / Gepard) */}
              <div className="absolute left-3 bottom-3 flex flex-col gap-1.5 pointer-events-auto">
                <div className="flex flex-wrap gap-1">
                  {samTelemetry.batteries.map((b, bi) => {
                    const active = samTelemetry.activeBattery === b.type;
                    return (
                      <button
                        key={b.type}
                        type="button"
                        onClick={() =>
                          setSamBatteryRequest((prev) => ({
                            type: b.type,
                            seq: (prev?.seq ?? 0) + 1,
                          }))
                        }
                        className={`px-2.5 py-1.5 rounded-xl border font-mono text-[10px] font-bold transition-all ${
                          active
                            ? 'bg-sky-400 text-zinc-950 border-white shadow-lg'
                            : 'bg-zinc-950/85 text-zinc-200 border-white/20 hover:border-sky-300'
                        }`}>
                        {bi + 1} · {b.name}{' '}
                        <span className="opacity-85">
                          {b.reloading ? 'ЗАР...' : `${b.missiles}/${b.maxMissiles}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-zinc-950/82 border border-white/15 font-mono text-[10px] flex items-center gap-3">
                  <span className="text-sky-300 font-bold">
                    ЗУР: {samTelemetry.reloading ? `${samTelemetry.reloadPct}%` : `${samTelemetry.missilesReady}/${samTelemetry.missilesMax}`}
                  </span>
                  <span className="text-amber-300 font-bold">
                    ПЕРЕГРЕВ: {samTelemetry.cannonHeat}%
                  </span>
                </div>
              </div>

              {/* Bottom-Center: Camera Mode Switcher (Radar / Optical Turret / Missile Cam) */}
              <div className="absolute left-1/2 -translate-x-1/2 bottom-3 flex items-center gap-1.5 pointer-events-auto">
                {(
                  [
                    {id: 'radar', label: 'РАДАР'},
                    {id: 'turret', label: 'ОПТИКА / ТПВ'},
                    {id: 'missile', label: 'РАКЕТА'},
                  ] as const
                ).map((cm) => (
                  <button
                    key={cm.id}
                    type="button"
                    onClick={() =>
                      setSamCameraRequest((prev) => ({
                        mode: cm.id,
                        seq: (prev?.seq ?? 0) + 1,
                      }))
                    }
                    className={`min-h-[38px] px-3 py-1 rounded-xl border font-mono text-[10px] sm:text-xs font-bold ${
                      samTelemetry.cameraMode === cm.id
                        ? 'bg-amber-400 text-zinc-950 border-white shadow-lg'
                        : 'bg-zinc-950/85 text-zinc-200 border-white/25 hover:border-amber-300'
                    }`}>
                    {cm.label}
                  </button>
                ))}
                {!showTouchControls && samTelemetry.cameraMode === 'turret' && (
                  <button
                    type="button"
                    onClick={togglePointerLock}
                    className={`min-h-[38px] px-2.5 py-1 rounded-xl border font-mono text-[10px] font-bold ${
                      samTelemetry.pointerLocked
                        ? 'bg-emerald-500/90 text-zinc-950 border-white'
                        : 'bg-sky-950/88 text-sky-200 border-sky-400/60 hover:bg-sky-900'
                    }`}>
                    {samTelemetry.pointerLocked ? 'МЫШЬ: ЗАХВ.' : 'МЫШЬ [M]'}
                  </button>
                )}
              </div>

              {/* Bottom-Right: Launch SAM Button */}
              <div className="absolute right-3 bottom-3 flex items-center gap-2 pointer-events-auto">
                <button
                  type="button"
                  onClick={cycleVisionMode}
                  className="min-h-[42px] px-3 rounded-xl bg-zinc-950/85 border border-emerald-400/50 text-emerald-200 font-mono text-[10px] font-bold">
                  {visionLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setSamFireTrigger((n) => n + 1)}
                  className="min-h-[46px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white border border-red-300 font-mono font-black text-xs sm:text-sm shadow-xl">
                  ПУСК ЗУР [ПРОБЕЛ]
                </button>
              </div>
            </div>
          )}

        {/* MODE 3: GROUND-LAUNCHED FIXED-WING UAV OPERATOR (БПЛА) Dedicated HUD */}
        {gameState.status === 'PLAYING' &&
          activePrimaryMode === 'uav_operator' &&
          uavOpTelemetry &&
          !isGameMenuOpen &&
          !anySubModalOpen && (
            <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
              {/* Top-Left: RWR Radar Warning Receiver & Terrain Masking Badge */}
              <div className="absolute left-3 top-3 flex flex-col gap-1.5">
                <div
                  className={`px-3 py-1.5 rounded-xl border font-mono text-xs font-black flex items-center gap-2 shadow-lg ${
                    uavOpTelemetry.rwrStatus === 'launch'
                      ? 'bg-red-950/92 border-red-400 text-red-100 animate-pulse'
                      : uavOpTelemetry.rwrStatus === 'lock'
                        ? 'bg-amber-950/92 border-amber-400 text-amber-200 animate-pulse'
                        : uavOpTelemetry.rwrStatus === 'search'
                          ? 'bg-sky-950/88 border-sky-400 text-sky-200'
                          : 'bg-zinc-950/82 border-emerald-400/55 text-emerald-200'
                  }`}>
                  <span>
                    СПО:{' '}
                    {uavOpTelemetry.rwrStatus === 'launch'
                      ? 'ПУСК РАКЕТЫ!'
                      : uavOpTelemetry.rwrStatus === 'lock'
                        ? `ЗАХВАТ РЛС (${uavOpTelemetry.rwrSource})`
                        : uavOpTelemetry.rwrStatus === 'search'
                          ? `ПОИСК (${uavOpTelemetry.rwrSource})`
                          : 'ЧИСТО'}
                  </span>
                  {uavOpTelemetry.rwrDistM > 0 && (
                    <span className="text-[10px] opacity-90">{uavOpTelemetry.rwrDistM}м</span>
                  )}
                </div>
                {uavOpTelemetry.terrainMasked && (
                  <div className="px-2.5 py-0.5 rounded-lg bg-emerald-950/88 border border-emerald-400 text-emerald-200 font-mono text-[10px] font-bold w-fit">
                    СКРЫТ РЕЛЬЕФОМ (НЕВИДИМ ДЛЯ ПВО)
                  </div>
                )}
              </div>

              {/* Status Banner */}
              {uavOpTelemetry.statusBanner && (
                <div className="absolute left-1/2 top-4 -translate-x-1/2 px-4 py-1.5 rounded-xl bg-zinc-950/90 border border-amber-400/75 text-amber-200 font-mono text-xs font-black shadow-xl">
                  {uavOpTelemetry.statusBanner}
                </div>
              )}

              {/* Mouse Flight-Director Reticle & Vector Line (Mode 3 Desktop Flight) */}
              {!showTouchControls &&
                uavOpTelemetry.phase === 'flying' &&
                !uavOpTelemetry.pointerLocked &&
                uavOpTelemetry.mouseActive && (
                  <svg className="absolute inset-0 w-full h-full pointer-events-none">
                    <line
                      x1="50%"
                      y1="50%"
                      x2={`${uavOpTelemetry.mouseAimX ?? 50}%`}
                      y2={`${uavOpTelemetry.mouseAimY ?? 50}%`}
                      stroke="rgba(251, 191, 36, 0.45)"
                      strokeWidth="1.5"
                      strokeDasharray="4 4"
                    />
                    <circle
                      cx="50%"
                      cy="50%"
                      r="5"
                      fill="none"
                      stroke="rgba(255,255,255,0.5)"
                      strokeWidth="1.2"
                    />
                    <circle
                      cx={`${uavOpTelemetry.mouseAimX ?? 50}%`}
                      cy={`${uavOpTelemetry.mouseAimY ?? 50}%`}
                      r="10"
                      fill="rgba(251, 191, 36, 0.1)"
                      stroke="#fbbf24"
                      strokeWidth="1.6"
                    />
                  </svg>
                )}

              {/* Subtle Desktop Mouse Control Hint */}
              {!showTouchControls && (
                <div className="absolute left-3 top-[68px] px-2.5 py-1 rounded-lg bg-zinc-950/75 border border-white/15 font-mono text-[9px] text-zinc-200 shadow">
                  {uavOpTelemetry.phase === 'catapult'
                    ? 'Перетащить ЛКМ — осмотр · Клик ЛКМ / Пробел — пуск'
                    : 'Мышь — курс и тангаж · ЛКМ — сброс · ПКМ — ЛТЦ · Колесо — газ · M — захват'}
                </div>
              )}

              {/* Top-Right: Live 7-Model UAV Quick Selector */}
              <div className="absolute right-3 top-3 flex flex-wrap justify-end gap-1 max-w-[260px] pointer-events-auto">
                {UAV_MODEL_PRESETS.map((u) => {
                  const active = mapSettings.selectedUavModel === u.id;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setMapSettings((prev) => ({...prev, selectedUavModel: u.id}));
                        setUavModelChangeSeq((n) => n + 1);
                      }}
                      className={`px-2 py-0.5 rounded-lg border font-mono text-[9px] font-bold ${
                        active
                          ? 'bg-amber-400 text-zinc-950 border-white'
                          : 'bg-zinc-950/80 text-zinc-300 border-white/20 hover:border-amber-300'
                      }`}>
                      {u.shortName}
                    </button>
                  );
                })}
              </div>

              {/* Bottom-Left: Telemetry Readout */}
              <div className="absolute left-3 bottom-3 rounded-xl bg-zinc-950/82 border border-white/15 px-3 py-2 font-mono text-[11px] flex flex-col gap-0.5">
                <div className="text-amber-300 font-bold">{uavOpTelemetry.modelName}</div>
                <div className="text-zinc-200">
                  ВЫС: <b>{uavOpTelemetry.altitudeM}м</b> · СКР: <b>{uavOpTelemetry.speedKmh} км/ч</b>
                </div>
                <div className="text-sky-300">
                  ТОПЛИВО: <b>{uavOpTelemetry.fuelPct}%</b> · ГАЗ: <b>{uavOpTelemetry.throttlePct ?? 72}%</b> · КУРС: <b>{uavOpTelemetry.headingDeg}°</b>
                </div>
              </div>

              {/* Bottom-Center: Catapult Launch OR Decoy Flares (F) */}
              <div className="absolute left-1/2 -translate-x-1/2 bottom-3 flex items-center gap-2 pointer-events-auto">
                {uavOpTelemetry.phase === 'catapult' ? (
                  <button
                    type="button"
                    onClick={() => setUavLaunchTrigger((n) => n + 1)}
                    className="min-h-[48px] px-5 rounded-xl bg-amber-400 hover:bg-amber-300 text-zinc-950 border-2 border-white font-black text-sm shadow-2xl">
                    ПУСК С КАТАПУЛЬТЫ [ПРОБЕЛ]
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setUavFlareTrigger((n) => n + 1)}
                      className="min-h-[44px] px-4 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 border border-white font-black text-xs shadow-xl">
                      ЛТЦ [F] · {uavOpTelemetry.flaresLeft}/{uavOpTelemetry.maxFlares}
                    </button>
                    <button
                      type="button"
                      onClick={cycleVisionMode}
                      className="min-h-[44px] px-3 rounded-xl bg-zinc-950/85 border border-emerald-400/50 text-emerald-200 font-mono text-xs font-bold">
                      {visionLabel}
                    </button>
                  </>
                )}
              </div>

              {/* Bottom-Right: Ammo / Ground Targets Counter */}
              <div className="absolute right-3 bottom-3 rounded-xl bg-zinc-950/82 border border-white/15 px-3 py-2 font-mono text-right">
                <div className="text-[10px] text-zinc-400">БОЕКОМПЛЕКТ</div>
                <div className="text-lg font-black text-amber-300 leading-tight">
                  {uavOpTelemetry.ammoLeft}/{uavOpTelemetry.maxAmmo}
                </div>
              </div>
            </div>
          )}

        {/* First-Person Infantry HUD (MODE 1: on foot before putting on FPV goggles or after pressing G) */}
        {gameState.status === 'PLAYING' &&
          activePrimaryMode === 'fpv' &&
          hud.playerMode === 'infantry' &&
          !isGameMenuOpen &&
          !anySubModalOpen && (
            <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
              {hud.hitFlash > 0.04 && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    opacity: Math.min(0.65, hud.hitFlash * 0.7),
                    background:
                      'radial-gradient(circle at center, rgba(239,68,68,0.12) 0%, rgba(220,38,38,0.6) 100%)',
                  }}
                />
              )}

              {/* Subtle center rifle dot / aiming crosshair */}
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center">
                {hud.infantrySlot === 2 ? (
                  <div
                    className="relative w-7 h-7 flex items-center justify-center"
                    style={{filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.9))'}}>
                    <div className="absolute left-0 w-2 h-[1.5px] bg-white/90" />
                    <div className="absolute right-0 w-2 h-[1.5px] bg-white/90" />
                    <div className="absolute top-0 h-2 w-[1.5px] bg-white/90" />
                    <div className="absolute bottom-0 h-2 w-[1.5px] bg-white/90" />
                    <div className="w-1.5 h-1.5 rounded-full bg-red-500" />
                  </div>
                ) : (
                  <div className="w-2 h-2 rounded-full border border-amber-300/85 bg-amber-300/30" />
                )}
              </div>

              {/* Compact Russian desktop mouse-aiming hint when M4A1 is equipped */}
              {hud.infantrySlot === 2 && !showTouchControls && (
                <div className="absolute left-1/2 bottom-[72px] -translate-x-1/2 px-2.5 py-0.5 rounded-lg bg-zinc-950/75 border border-white/15 font-mono text-[9px] text-zinc-200 whitespace-nowrap shadow">
                  Мышь — прицел · ЛКМ — огонь · ПКМ — прицеливание · R — перезарядка
                </div>
              )}

              {/* Compact Non-Intrusive Sortie Hit Result Notification Toast (auto-fades, never locks player!) */}
              {hud.sortieToast && (
                <div className="absolute right-3 top-3 max-w-[260px] rounded-xl bg-zinc-950/88 border border-white/20 px-3 py-2 shadow-xl flex flex-col gap-0.5 pointer-events-none">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-white">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          hud.sortieToast.outcome === 'destroyed'
                            ? 'bg-emerald-400'
                            : hud.sortieToast.outcome === 'entangled'
                              ? 'bg-amber-400'
                              : 'bg-red-400'
                        }`}
                      />
                      <span className="leading-tight break-words">
                        {hud.sortieToast.label}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                    <span className="text-zinc-300 truncate">
                      {hud.sortieToast.targetLabel
                        ? hud.sortieToast.targetLabel
                        : hud.sortieToast.outcome === 'entangled'
                          ? 'Потеря борта'
                          : 'Связь прервана'}
                    </span>
                    <span
                      className={
                        hud.sortieToast.scoreAdded > 0
                          ? 'text-emerald-300 font-bold shrink-0'
                          : 'text-zinc-400 shrink-0'
                      }>
                      {hud.sortieToast.scoreAdded > 0
                        ? `+${formatRuNumber(hud.sortieToast.scoreAdded)} очк.`
                        : '+0 очк.'}
                    </span>
                  </div>
                </div>
              )}

              {/* Top status alert (under fire / interact backpack) */}
              <div className="absolute left-1/2 top-4 -translate-x-1/2 flex flex-col items-center gap-1.5">
                {hud.operatorUnderFire && (
                  <div className="px-3 py-1 rounded bg-red-950/92 border border-red-400 text-red-100 text-xs font-mono font-black animate-pulse whitespace-nowrap shadow-lg">
                    ОГОНЬ ПО ПОЗИЦИИ!
                  </div>
                )}
                {hud.radioSubtitle && (
                  <div className="px-3.5 py-1.5 rounded-xl bg-zinc-950/88 border border-white/20 text-zinc-100 text-[11px] font-mono text-center max-w-md shadow-lg">
                    {hud.radioSubtitle}
                  </div>
                )}
                {hud.canInteractBackpack && (
                  <button
                    type="button"
                    onClick={triggerDeployBackpack}
                    className="pointer-events-auto px-4 py-1.5 rounded-xl bg-amber-400/92 hover:bg-amber-300 text-zinc-950 border border-white/70 font-black text-xs sm:text-sm shadow-xl transition-colors">
                    [E / ЛКМ] Собрать{' '}
                    {BACKPACK_DRONE_BUILDS.find((b) => b.id === backpackBuild)?.name ??
                      'FPV'}
                  </button>
                )}
              </div>

              {/* Bottom-left Operator HP, Stance & Mast distance */}
              <div className="absolute left-3.5 bottom-4 flex flex-col gap-1 font-mono text-[11px] bg-zinc-950/78 border border-white/15 rounded-xl px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-emerald-300 font-bold">
                    ОЗ {hud.infantryHp}/{hud.infantryMaxHp}
                  </span>
                  <span className="text-white/30">|</span>
                  <span className="text-zinc-200 font-bold">
                    {hud.infantryStance === 'prone'
                      ? 'ЛЁЖА'
                      : hud.infantryStance === 'crouch'
                        ? 'ПРИСЕД'
                        : 'СТОЯ'}
                  </span>
                </div>
                <div className="w-36 h-1.5 bg-white/15 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${hud.infantryHp < 35 ? 'bg-red-500' : 'bg-emerald-400'}`}
                    style={{width: `${Math.round((hud.infantryHp / hud.infantryMaxHp) * 100)}%`}}
                  />
                </div>
                <div className="text-[10px] text-sky-300">
                  Мачта связи: {hud.backpackDistM}м
                </div>
              </div>

              {/* Bottom-center Drone Build Picker (when Slot 1 Backpack active) + Equipment Slots */}
              <div className="absolute left-1/2 -translate-x-1/2 bottom-4 flex flex-col items-center gap-1.5 pointer-events-auto">
                {hud.infantrySlot === 1 && (
                  <div className="flex items-center gap-1 bg-zinc-950/85 border border-white/15 rounded-xl p-1 shadow-lg">
                    {BACKPACK_DRONE_BUILDS.map((b) => {
                      const selected = backpackBuild === b.id;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            setBackpackBuild(b.id);
                            setLoadout((prev) => ({
                              ...prev,
                              payload: b.payload,
                              warhead: b.warhead,
                              battery: b.battery,
                              linkMode: b.linkMode,
                            }));
                            gameAudio.playCrispClick();
                          }}
                          className={`px-2 py-1 rounded-lg border text-[10px] font-mono font-bold transition-all whitespace-nowrap ${
                            selected
                              ? 'bg-white/15 text-white border-white/70'
                              : 'bg-black/30 text-zinc-400 border-transparent hover:text-zinc-200'
                          }`}
                          style={selected ? {borderColor: b.accentColor, color: b.accentColor} : undefined}>
                          {b.name}
                          <span className="ml-1 opacity-75 max-[460px]:hidden">
                            · {b.shortTag}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => requestInfantrySlot(1)}
                    className={`min-h-[42px] px-3 py-1.5 rounded-xl border text-xs font-mono font-bold transition-all ${
                      hud.infantrySlot === 1
                        ? 'bg-amber-400 text-zinc-950 border-white shadow-lg'
                        : 'bg-zinc-950/82 text-zinc-200 border-white/25 hover:border-amber-300'
                    }`}>
                    1 · Рюкзак FPV (∞)
                  </button>
                  <button
                    type="button"
                    onClick={() => requestInfantrySlot(2)}
                    className={`min-h-[42px] px-3 py-1.5 rounded-xl border text-xs font-mono font-bold transition-all ${
                      hud.infantrySlot === 2
                        ? 'bg-emerald-400 text-zinc-950 border-white shadow-lg'
                        : 'bg-zinc-950/82 text-zinc-200 border-white/25 hover:border-emerald-300'
                    }`}>
                    2 · M4A1
                  </button>
                </div>
              </div>

              {/* Bottom-right Unlimited Drone Supply / M4A1 Magazine Counter */}
              <div className="absolute right-3.5 bottom-4 flex flex-col items-end font-mono bg-zinc-950/78 border border-white/15 rounded-xl px-3 py-2">
                {hud.infantrySlot === 2 ? (
                  <>
                    <span className="text-[10px] text-zinc-400">
                      M4A1 · 5.56 мм
                    </span>
                    <span
                      className={`text-lg font-black leading-tight ${
                        hud.m4Reloading
                          ? 'text-amber-300 animate-pulse'
                          : hud.m4Ammo <= 6
                            ? 'text-red-400'
                            : 'text-white'
                      }`}>
                      {hud.m4Reloading
                        ? 'ПЕРЕЗАРЯДКА...'
                        : `${hud.m4Ammo}/${hud.m4MaxAmmo}`}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-[10px] text-zinc-400">
                      РЮКЗАК FPV
                    </span>
                    <span className="text-lg font-black leading-tight text-amber-300">
                      ∞
                    </span>
                    <span className="text-[9px] text-zinc-400">
                      Вылетов: {hud.dronesLaunchedCount}
                    </span>
                  </>
                )}
              </div>
            </div>
          )}

        {/* 3D Drone Assembly Sequence Progress Overlay */}
        {gameState.status === 'PLAYING' &&
          hud.playerMode === 'assembly' &&
          !isGameMenuOpen &&
          !anySubModalOpen && (
            <div className="absolute inset-0 pointer-events-none z-20 flex flex-col items-center justify-end pb-10 px-4">
              <div className="w-full max-w-sm rounded-2xl bg-zinc-950/88 border border-amber-400/75 px-4 py-3 flex flex-col gap-2 shadow-2xl">
                <div className="flex items-center justify-between text-xs font-mono font-bold text-amber-300">
                  <span>{hud.assemblyStageLabel || 'Сборка FPV-дрона'}</span>
                  <span>{Math.round(hud.assemblyProgress * 100)}%</span>
                </div>
                <div className="w-full h-2 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-all duration-75"
                    style={{width: `${Math.round(hud.assemblyProgress * 100)}%`}}
                  />
                </div>
              </div>
            </div>
          )}

        {/* Clean FPV Telemetry OSD Layer (MODE 1 ONLY) */}
        {gameState.status === 'PLAYING' &&
          activePrimaryMode === 'fpv' &&
          hud.playerMode === 'fpv' &&
          hud.droneState !== 'replay' &&
          hud.droneState !== 'summary' &&
          !isGameMenuOpen &&
          !anySubModalOpen && (
            <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
              {hud.hitFlash > 0.04 && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    opacity: Math.min(0.82, hud.hitFlash * 0.85),
                    background:
                      'radial-gradient(circle at center, rgba(255,248,210,0.92) 0%, rgba(255,140,28,0.68) 42%, rgba(239,68,68,0.28) 100%)',
                  }}
                />
              )}

              {/* Authentic Analog FPV Camera Grain & Subtle Horizontal Scanlines (always gentle in FPV!) */}
              <div
                className="absolute inset-0 pointer-events-none z-[1]"
                style={{
                  opacity: 0.14 + Math.min(0.26, staticOpacity * 0.45),
                  backgroundImage:
                    'repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, rgba(0,0,0,0.09) 1px, rgba(0,0,0,0.09) 2px)',
                }}
              />
              <div
                className="absolute inset-0 pointer-events-none z-[1]"
                style={{
                  opacity: 0.08 + Math.min(0.28, staticOpacity * 0.4),
                  backgroundImage:
                    "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='2' stitchTiles='stitch'/></filter><rect width='120' height='120' filter='url(%23n)' opacity='0.9'/></svg>\")",
                  mixBlendMode: 'overlay',
                }}
              />

              {/* Analog/digital LOS & EW video interference */}
              {staticOpacity > 0.02 && hud.droneState !== 'signal_lost' && (
                <>
                  <div
                    className="absolute inset-0 transition-opacity duration-100"
                    style={{
                      opacity: Math.min(
                        0.9,
                        staticOpacity + (hud.ewActive ? hud.ewStrength * 0.4 : 0),
                      ),
                      backgroundImage: hud.ewActive
                        ? 'repeating-linear-gradient(0deg, rgba(255,255,255,0.36) 0px, rgba(255,255,255,0.36) 2px, transparent 2px, transparent 6px), repeating-linear-gradient(0deg, rgba(255,255,255,0.46) 0px, rgba(255,255,255,0.46) 14px, transparent 14px, transparent 105px)'
                        : 'repeating-linear-gradient(0deg, rgba(255,255,255,0.24) 0px, rgba(255,255,255,0.24) 1px, transparent 1px, transparent 3px), repeating-linear-gradient(90deg, rgba(0,0,0,0.1) 0px, rgba(255,255,255,0.14) 2px, transparent 5px)',
                      animation:
                        hud.ewActive || hud.videoInterference > 0.52
                          ? 'pulse 0.18s infinite'
                          : undefined,
                    }}
                  />
                  {hud.videoInterference > 0.16 && (
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        opacity: Math.min(0.75, hud.videoInterference * 0.85),
                        boxShadow: `inset ${Math.round(
                          hud.videoInterference * 18,
                        )}px 0 ${Math.round(
                          hud.videoInterference * 28,
                        )}px rgba(239,68,68,0.48), inset -${Math.round(
                          hud.videoInterference * 18,
                        )}px 0 ${Math.round(
                          hud.videoInterference * 28,
                        )}px rgba(6,182,212,0.48)`,
                      }}
                    />
                  )}
                </>
              )}

              {hud.droneState === 'signal_lost' && (
                <div
                  className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-zinc-950/92"
                  style={{
                    backgroundImage:
                      'repeating-linear-gradient(0deg, rgba(255,255,255,0.22) 0px, rgba(255,255,255,0.22) 2px, rgba(0,0,0,0.75) 2px, rgba(0,0,0,0.75) 4px), repeating-linear-gradient(90deg, rgba(255,255,255,0.09) 0px, rgba(0,0,0,0.25) 3px, rgba(255,255,255,0.11) 6px)',
                  }}>
                  <div className="px-6 py-3 rounded-xl bg-black/82 border-2 border-red-500/85 text-center animate-pulse">
                    <div className="text-2xl sm:text-3xl font-black font-mono tracking-[0.22em] text-red-400">
                      СИГНАЛ ПОТЕРЯН
                    </div>
                  </div>
                </div>
              )}

              {osdSettings.showFullTelemetry && (
                <HeadingCompass
                  headingDeg={hud.headingDeg}
                  colorHex={osdColorHex}
                  shadowStyle={osdShadow}
                />
              )}

              {/* Toggleable Home Direction Arrow */}
              {osdSettings.showFullTelemetry && osdSettings.showHomeArrow && (
                <div
                  className="absolute left-1/2 top-8 -translate-x-1/2 flex items-center gap-1 font-mono text-[10px] font-bold pointer-events-none"
                  style={{
                    ...osdShadow,
                    color: hud.distanceFromPad <= 28 ? '#6ee7b7' : osdColorHex,
                  }}>
                  <span>ДОМОЙ {hud.distanceFromPad}м</span>
                  <span
                    className="inline-block text-xs leading-none"
                    style={{
                      transform: `rotate(${hud.homeAngleDeg - 90}deg)`,
                      color:
                        hud.distanceFromPad <= 28
                          ? '#6ee7b7'
                          : activeOsdColor.accentHex,
                    }}>
                    ➔
                  </span>
                </div>
              )}

              {/* Compact 3-Drone Squad Bar + Minimalist/Full Betaflight Telemetry Toggle (Top-Right) */}
              <div className="absolute right-2.5 top-2.5 flex items-center gap-1 pointer-events-auto z-20">
                <button
                  type="button"
                  onClick={() => {
                    setOsdSettings((prev) => ({
                      ...prev,
                      showFullTelemetry: !prev.showFullTelemetry,
                    }));
                    gameAudio.playCrispClick();
                  }}
                  title="Переключить полную телеметрию Betaflight"
                  className={`px-1.5 py-0.5 rounded border font-mono text-[9px] font-bold leading-tight transition-colors ${
                    osdSettings.showFullTelemetry
                      ? 'bg-emerald-950/90 border-emerald-400 text-emerald-200'
                      : 'bg-zinc-950/80 border-white/30 text-zinc-200 hover:border-amber-300'
                  }`}>
                  OSD {osdSettings.showFullTelemetry ? 'ПОЛН' : 'МИН'}
                </button>
                {hud.squadSlots.map((slot) => {
                  const isActive = slot.slot === hud.activeSquadSlot;
                  const statusLabel =
                    slot.status === 'ambush'
                      ? 'ЗАС'
                      : slot.status === 'expended'
                        ? 'СБР'
                        : slot.status === 'entangled'
                          ? 'СЕТЬ'
                          : slot.status === 'active'
                            ? `${slot.battery}%`
                            : 'ГОТ';
                  const disabled =
                    slot.status === 'expended' || slot.status === 'entangled';
                  return (
                    <button
                      key={slot.slot}
                      type="button"
                      disabled={disabled}
                      onClick={() => requestSquadSlot(slot.slot)}
                      className={`px-1.5 py-0.5 rounded border font-mono text-[9px] leading-tight transition-colors ${
                        isActive
                          ? 'bg-amber-400/90 border-white text-zinc-950 font-black'
                          : slot.status === 'ambush'
                            ? 'bg-emerald-950/90 border-emerald-400 text-emerald-200 font-bold'
                            : disabled
                              ? 'bg-zinc-950/60 border-zinc-700/60 text-zinc-600 line-through cursor-not-allowed'
                              : 'bg-zinc-950/80 border-white/25 text-zinc-200 hover:border-amber-300'
                      }`}>
                      <span className="font-bold">{slot.slot + 1}</span>
                      <span className="max-[440px]:hidden"> {slot.roleShort}</span>
                      <span className="ml-1 opacity-90">{statusLabel}</span>
                    </button>
                  );
                })}
              </div>

              {/* Optical Target Lock / Terminal Guidance Green Tracking Box (X key) */}
              {hud.cvLocked && hud.cvInFront && (
                <div
                  className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center"
                  style={{
                    left: `${hud.cvScreenX}%`,
                    top: `${hud.cvScreenY}%`,
                  }}>
                  <div
                    className="relative"
                    style={{
                      width: `${Math.round(hud.cvBoxSizePct * 8)}px`,
                      height: `${Math.round(hud.cvBoxSizePct * 8)}px`,
                    }}>
                    <div className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-emerald-400" />
                    <div className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-emerald-400" />
                    <div className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-emerald-400" />
                    <div className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-emerald-400" />
                    <div className="absolute inset-0 border border-emerald-400/35 bg-emerald-400/5" />
                  </div>
                  <div className="mt-1 px-1.5 py-0.5 rounded bg-emerald-950/90 border border-emerald-400 text-emerald-200 text-[9px] font-mono font-bold whitespace-nowrap shadow">
                    ЦЕЛЬ ЗАХВАЧЕНА · {hud.cvTargetDistM}м
                    {hud.cvEwAssist ? ' · АВТО' : ''}
                  </div>
                </div>
              )}

              {!showTouchControls && osdSettings.showFullTelemetry && (
                <div
                  className="absolute left-3.5 top-2.5 flex items-center gap-2 font-mono text-[10px] tracking-wider"
                  style={{...osdShadow, color: osdColorHex}}>
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                  <span>{visionLabel}</span>
                  <span className="opacity-50">|</span>
                  <span className="font-bold" style={{color: activeOsdColor.accentHex}}>
                    {loadout.payload === 'heavy'
                      ? 'ТЯЖ'
                      : loadout.payload === 'light'
                        ? 'ПЕР'
                        : 'УНИВ'}
                  </span>
                  <span className="opacity-50">|</span>
                  <span
                    className={
                      loadout.warhead === 'heat'
                        ? 'text-amber-300 font-bold'
                        : loadout.warhead === 'bomber'
                          ? 'text-sky-300 font-bold'
                          : 'text-red-300 font-bold'
                    }>
                    {activeWarheadPreset.shortLabel}
                  </span>
                  {osdSettings.showLink && (
                    <>
                      <span className="opacity-50">|</span>
                      <span
                        className={
                          hud.linkQuality < 55
                            ? 'text-amber-300 font-bold'
                            : 'text-emerald-300'
                        }>
                        LQ {hud.linkQuality}%
                      </span>
                    </>
                  )}
                  {((hud.linkMode === 'fiber' && osdSettings.showFiber) ||
                    (hud.linkMode !== 'fiber' && osdSettings.showLink)) && (
                    <>
                      <span className="opacity-50">|</span>
                      <span
                        className={
                          hud.linkMode === 'fiber'
                            ? hud.fiberCut
                              ? 'text-red-400 font-bold'
                              : 'text-cyan-300 font-bold'
                            : hud.signal < 35
                              ? 'text-purple-300 font-bold'
                              : 'text-emerald-300'
                        }>
                        {hud.linkMode === 'fiber'
                          ? hud.fiberCut
                            ? 'ОПТ ОБРЫВ'
                            : `ОПТ ${hud.fiberCableLengthM}/${hud.fiberCableMaxM}м`
                          : `${linkDbm} дБм`}
                      </span>
                    </>
                  )}
                  {hud.relayActive && hud.linkMode === 'radio' && (
                    <>
                      <span className="opacity-50">|</span>
                      <span className="text-sky-300 font-bold">
                        РЕТР. {hud.relayDistM}м
                      </span>
                    </>
                  )}
                  {hud.visionMode === 'nvg' && hud.irLaserActive && (
                    <>
                      <span className="opacity-50">|</span>
                      <span className="text-lime-300 font-bold">
                        ИК {hud.irRangeDistM}м
                      </span>
                    </>
                  )}
                  {hud.operatorView && (
                    <>
                      <span className="opacity-50">|</span>
                      <span className="text-sky-200 font-bold">ПУЛЬТ</span>
                    </>
                  )}
                </div>
              )}

              {!hud.thirdPerson &&
                (osdSettings.showFullTelemetry ? (
                  <ArtificialHorizon
                    pitchDeg={hud.pitchDeg}
                    rollDeg={hud.rollDeg}
                    landed={hud.landed}
                    showHorizon={osdSettings.showHorizon}
                    crosshairStyle={osdSettings.crosshairStyle}
                    colorHex={osdColorHex}
                  />
                ) : (
                  /* Crisp small white minimalist FPV center crosshair pointing straight ahead of the warhead cone */
                  <div
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center"
                    style={{filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.9))'}}>
                    <div className="relative w-5 h-5 flex items-center justify-center">
                      <div className="absolute left-0 w-1.5 h-[1.5px] bg-white/95" />
                      <div className="absolute right-0 w-1.5 h-[1.5px] bg-white/95" />
                      <div className="absolute top-0 h-1.5 w-[1.5px] bg-white/95" />
                      <div className="absolute bottom-0 h-1.5 w-[1.5px] bg-white/95" />
                      <div className="w-1 h-1 rounded-full bg-white" />
                    </div>
                  </div>
                ))}

              {/* Artillery Laser Designator Hold Progress Bar (B key, Recon/Bomber) */}
              {(hud.artilleryActive || hud.artilleryProgress > 0.04) && (
                <div className="absolute left-1/2 top-[60%] -translate-x-1/2 flex flex-col items-center gap-1 pointer-events-none">
                  <div className="px-2 py-0.5 rounded bg-orange-950/92 border border-orange-400 text-orange-200 text-[10px] font-mono font-bold whitespace-nowrap shadow">
                    АРТОБСТРЕЛ: {hud.artilleryTargetLabel || 'ЦЕЛЬ'} ·{' '}
                    {Math.round(hud.artilleryProgress * 100)}%
                  </div>
                  <div className="w-36 h-1.5 rounded-full bg-black/70 border border-orange-400/60 overflow-hidden">
                    <div
                      className="h-full bg-orange-400"
                      style={{width: `${Math.round(hud.artilleryProgress * 100)}%`}}
                    />
                  </div>
                </div>
              )}

              {!showTouchControls && osdSettings.showFullTelemetry && (
                <>
                  <VerticalOsdTape
                    side="left"
                    value={hud.speedKmh}
                    step={20}
                    unit="км/ч"
                    colorHex={osdColorHex}
                    shadowStyle={osdShadow}
                  />
                  {osdSettings.showAltTape && (
                    <VerticalOsdTape
                      side="right"
                      value={hud.altitude}
                      step={10}
                      unit="м"
                      colorHex={osdColorHex}
                      shadowStyle={osdShadow}
                    />
                  )}
                </>
              )}

              {hud.droneState === 'countdown' && hud.countdownText && (
                <div className="absolute left-1/2 top-[28%] -translate-x-1/2 -translate-y-1/2 flex flex-col items-center">
                  <div className="px-5 py-2 rounded-2xl bg-zinc-950/80 border-2 border-amber-400 text-amber-300 font-black text-4xl font-mono shadow-2xl">
                    {hud.countdownText}
                  </div>
                  <div className="mt-1.5 px-2.5 py-0.5 rounded bg-zinc-950/75 text-zinc-200 text-xs font-bold">
                    {currentSector.name}
                  </div>
                </div>
              )}

              <div className="absolute left-1/2 top-12 -translate-x-1/2 flex flex-col items-center gap-1">
                {hud.artilleryIncoming && hud.droneState === 'flying' && (
                  <div className="px-2.5 py-0.5 rounded bg-orange-950/92 border border-orange-400 text-orange-200 text-[10px] font-mono font-black animate-pulse whitespace-nowrap shadow">
                    СНАРЯДЫ В ПОЛЁТЕ!
                  </div>
                )}
                {hud.arvActive && hud.arvStateLabel && hud.droneState === 'flying' && (
                  <div className="px-2.5 py-0.5 rounded bg-amber-950/92 border border-amber-400 text-amber-200 text-[10px] font-mono font-bold whitespace-nowrap shadow">
                    {hud.arvStateLabel}
                  </div>
                )}
                {hud.damagedMotors.some(Boolean) && hud.droneState === 'flying' && (
                  <div className="px-2.5 py-0.5 rounded bg-orange-950/90 border border-orange-400 text-orange-200 text-[10px] font-mono font-bold whitespace-nowrap shadow flex items-center gap-1.5">
                    <span>МОТОР</span>
                    {hud.damagedMotors.map((dmg, idx) => (
                      <span
                        key={idx}
                        className={
                          dmg
                            ? 'px-1 rounded bg-red-600 text-white animate-pulse'
                            : 'px-1 rounded bg-emerald-800/70 text-emerald-200'
                        }>
                        {idx + 1}
                      </span>
                    ))}
                    <span className="text-orange-300">ПОВР.</span>
                  </div>
                )}
                {hud.ewActive && hud.droneState === 'flying' && (
                  <div className="px-2.5 py-0.5 rounded bg-purple-950/92 border border-purple-400 text-purple-100 text-[10px] font-mono font-black animate-pulse whitespace-nowrap">
                    РЭБ {Math.round(hud.ewStrength * 100)}%
                  </div>
                )}
                {hud.rthActive && hud.droneState === 'flying' && (
                  <div className="px-2.5 py-0.5 rounded bg-emerald-950/88 border border-emerald-400 text-emerald-100 text-[10px] font-mono font-bold whitespace-nowrap">
                    ДОМОЙ {hud.distanceFromPad}м
                  </div>
                )}
              </div>

              {/* Crisp White Minimalist Bottom-Left OSD: Vertical Battery Icon + Live Voltage (4.20 v down to 3.30 v) */}
              {!showTouchControls && (
                <div className="absolute left-3.5 bottom-3.5 flex items-end gap-3 pointer-events-none">
                  {(() => {
                    const cellV = Math.max(3.3, Math.min(4.2, hud.batteryVoltage / 6));
                    const fillPct = Math.max(6, Math.min(100, Math.round(((cellV - 3.3) / 0.9) * 100)));
                    return (
                      <div
                        className="flex items-center gap-1.5 font-mono text-white"
                        style={osdShadow}>
                        {/* Vertical Battery SVG Icon */}
                        <svg width="16" height="30" viewBox="0 0 16 30" className="block drop-shadow">
                          <rect x="5" y="1" width="6" height="2.5" rx="0.8" fill="#ffffff" />
                          <rect
                            x="2"
                            y="4"
                            width="12"
                            height="24"
                            rx="1.8"
                            fill="rgba(0,0,0,0.32)"
                            stroke="#ffffff"
                            strokeWidth="2"
                          />
                          <rect
                            x="4.5"
                            y={25.5 - (fillPct / 100) * 19}
                            width="7"
                            height={(fillPct / 100) * 19}
                            rx="0.6"
                            fill={cellV < 3.5 ? '#ef4444' : cellV < 3.7 ? '#f59e0b' : '#ffffff'}
                          />
                        </svg>
                        <span
                          className={`text-sm font-bold tracking-tight whitespace-nowrap ${
                            cellV < 3.5 ? 'text-red-300 animate-pulse' : 'text-white'
                          }`}>
                          {cellV.toFixed(2)} v
                        </span>
                      </div>
                    );
                  })()}

                  {osdSettings.showFullTelemetry && (
                    <div
                      className="flex flex-col gap-0.5 font-mono text-[11px] leading-snug"
                      style={{...osdShadow, color: osdColorHex}}>
                      <div>
                        <span className="opacity-65 text-[10px]">СКР </span>
                        <span className="font-bold">{hud.speedKmh}</span>
                        <span className="opacity-65 text-[10px]"> км/ч · КАМ </span>
                        <span className="font-bold" style={{color: activeOsdColor.accentHex}}>
                          {hud.cameraTiltDeg}°
                        </span>
                      </div>
                      <div>
                        <span className="opacity-65 text-[10px]">ВЫС </span>
                        <span className="font-bold">{hud.altitude}</span>
                        <span className="opacity-65 text-[10px]"> м · ДИСТ </span>
                        <span
                          className={
                            hud.distanceFromPad > 800
                              ? 'text-red-400 font-bold'
                              : 'font-bold'
                          }>
                          {hud.distanceFromPad}м
                        </span>
                      </div>
                      <div>
                        <span className="opacity-65 text-[10px]">ГАЗ </span>
                        <span className="font-bold">
                          {hud.motorCut ? 'ВЫКЛ' : `${hud.throttlePct}%`}
                        </span>
                        {osdSettings.showLink && (
                          <>
                            <span className="opacity-65 text-[10px]"> · RSSI </span>
                            <span
                              className={
                                isLowSignal
                                  ? 'text-red-300 font-bold'
                                  : 'text-emerald-300 font-bold'
                              }>
                              {hud.signal}%
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-[10px] pt-0.5 flex items-center gap-2">
                        <span>
                          СБРОС:{' '}
                          <span
                            className={
                              hud.ammoDrops > 0
                                ? 'text-amber-300 font-bold'
                                : 'text-zinc-500'
                            }>
                            {'●'.repeat(hud.ammoDrops)}
                            {'○'.repeat(Math.max(0, hud.maxAmmoDrops - hud.ammoDrops))}
                          </span>
                        </span>
                        {hud.artilleryCanUse && (
                          <span
                            className={
                              hud.artilleryCooldownSec > 0
                                ? 'text-zinc-400'
                                : 'text-orange-300 font-bold'
                            }>
                            АРТ [B]:{' '}
                            {hud.artilleryCooldownSec > 0
                              ? `${hud.artilleryCooldownSec}с`
                              : 'ГОТ'}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {!showTouchControls && osdSettings.showFullTelemetry && (
                <div
                  className="absolute right-3.5 bottom-3.5 flex flex-col gap-1 font-mono text-[11px] leading-snug min-w-[168px]"
                  style={{...osdShadow, color: osdColorHex}}>
                  {osdSettings.showBattery && (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-bold text-[11px] ${
                            hud.batteryVoltage < 21.0
                              ? 'text-red-400 animate-pulse'
                              : hud.batterySagV > 0.9
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                          }`}>
                          {hud.batteryVoltage.toFixed(1)}В (
                          {(hud.batteryVoltage / 6).toFixed(2)}В)
                        </span>
                        <span
                          className={
                            hud.battery < 25
                              ? 'text-red-400 font-bold'
                              : 'text-emerald-300 font-bold'
                          }>
                          {hud.landed ? '0.2' : hud.currentDrawA.toFixed(1)}А
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[9px]">
                        <span className="opacity-70">
                          {hud.batteryMahUsed}/{hud.batteryMahMax} мА·ч
                        </span>
                        {hud.batterySagV > 0.55 && !hud.landed && (
                          <span className="text-amber-300 font-bold">
                            -{hud.batterySagV.toFixed(1)}В
                          </span>
                        )}
                      </div>
                      <div className="w-full h-[3px] bg-white/20 rounded-full overflow-hidden">
                        <div
                          className={`h-full ${
                            hud.battery < 25 ? 'bg-red-500' : 'bg-emerald-400'
                          }`}
                          style={{width: `${hud.battery}%`}}
                        />
                      </div>
                    </>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] opacity-70">ФОРСАЖ</span>
                    <span
                      className={
                        hud.boosting
                          ? 'text-amber-300 font-bold'
                          : 'font-bold'
                      }>
                      {hud.boosting ? 'АКТИВ' : `${hud.boostCharge}%`}
                    </span>
                  </div>
                  <div className="w-full h-[3px] bg-white/20 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${
                        hud.boosting ? 'bg-amber-300' : 'bg-amber-400/85'
                      }`}
                      style={{width: `${hud.boostCharge}%`}}
                    />
                  </div>
                  {osdSettings.showLink && (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[10px] opacity-70">
                        LQ {hud.linkQuality}%
                      </span>
                      <span className="flex items-end gap-[2px] h-3">
                        {[1, 2, 3, 4].map((bar) => (
                          <span
                            key={bar}
                            className={`w-[3px] rounded-[1px] ${
                              bar <= linkBars
                                ? hud.signal < 35
                                  ? 'bg-purple-400'
                                  : 'bg-sky-300'
                                : 'bg-white/20'
                            }`}
                            style={{height: `${bar * 25}%`}}
                          />
                        ))}
                        <span
                          className={`ml-1 text-[10px] ${
                            hud.signal < 35
                              ? 'text-purple-300 font-bold'
                              : 'text-sky-200'
                          }`}>
                          {hud.signal}%
                        </span>
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Dynamic Side-Contracts & Tactical Radio Chatter Subtitles */}
              {(hud.radioSubtitle || hud.radioContract) && (
                <div
                  className={`absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 max-w-[92%] sm:max-w-lg px-2 pointer-events-none ${
                    showTouchControls ? 'top-20' : 'bottom-4'
                  }`}>
                  {hud.radioContract && hud.radioContract.status === 'active' && (
                    <div className="px-2.5 py-0.5 rounded-full bg-zinc-950/88 border border-amber-400/70 text-amber-200 text-[10px] font-mono font-bold whitespace-nowrap shadow">
                      КОНТРАКТ: {hud.radioContract.title} ·{' '}
                      {Math.ceil(hud.radioContract.timeLeft)}с
                    </div>
                  )}
                  {hud.radioSubtitle && (
                    <div className="px-3.5 py-1.5 rounded-xl bg-zinc-950/88 border border-white/20 text-zinc-100 text-[11px] sm:text-xs font-mono text-center leading-snug shadow-lg break-words">
                      {hud.radioSubtitle}
                    </div>
                  )}
                </div>
              )}

              {showTouchControls && (
                <div className="absolute left-2 top-2 flex flex-col gap-1">
                  <div className="flex flex-col gap-0.5 px-2 py-1 rounded bg-zinc-950/75 border border-white/20 font-mono text-[10px] text-white/95">
                    <div>
                      {hud.speedKmh} км/ч · {hud.altitude}м
                    </div>
                    <div>
                      {hud.batteryMahUsed} мА·ч ·{' '}
                      <span
                        className={
                          hud.signal < 35
                            ? 'text-purple-300 font-bold'
                            : 'text-sky-300'
                        }>
                        {hud.signal}%
                      </span>
                    </div>
                  </div>
                  <TapButton
                    touch={touchRef}
                    name="drop"
                    className={`px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold ${
                      hud.ammoDrops > 0
                        ? 'bg-amber-500/85 border-amber-200 text-zinc-950'
                        : 'bg-zinc-900/75 border-zinc-600 text-zinc-400'
                    }`}>
                    СБРОС ({hud.ammoDrops})
                  </TapButton>
                </div>
              )}
            </div>
          )}
      </div>

      {/* Two-Thumb Touch Controls Overlay (Mode-Adaptive!) */}
      {showTouchControls &&
        gameState.status === 'PLAYING' &&
        !isGameMenuOpen &&
        !anySubModalOpen && (
          <div className="absolute inset-0 z-30 pointer-events-none">
            <FloatingStick
              touch={touchRef}
              radius={getConfig('stickRadiusPx')}
              className="left-8 w-[calc(50%-40px)] max-w-[220px] h-[45%] max-h-[200px] min-h-[120px]"
              style={{bottom: 'calc(28px + env(safe-area-inset-bottom, 0px))'}}
            />
            {activePrimaryMode === 'air_defense' ? (
              <div
                className="absolute right-8 flex flex-wrap justify-end items-end gap-2.5 max-w-[calc(50%-40px)]"
                style={{bottom: 'calc(28px + env(safe-area-inset-bottom, 0px))'}}>
                <HoldButton
                  touch={touchRef}
                  name="cannon"
                  className="min-w-[48px] min-h-[48px] w-16 h-16 rounded-full border-2 border-amber-200 bg-amber-600/80 text-white text-[10px] font-bold shrink-0">
                  30ММ
                </HoldButton>
                <TapButton
                  touch={touchRef}
                  name="fire"
                  className="min-w-[48px] min-h-[48px] w-20 h-20 rounded-full border-2 border-red-200 bg-red-600/85 text-white text-[11px] font-black shrink-0">
                  ПУСК
                </TapButton>
              </div>
            ) : activePrimaryMode === 'uav_operator' ? (
              <div
                className="absolute right-8 flex flex-wrap justify-end items-end gap-2.5 max-w-[calc(50%-40px)]"
                style={{bottom: 'calc(28px + env(safe-area-inset-bottom, 0px))'}}>
                <TapButton
                  touch={touchRef}
                  name="flare"
                  className="min-w-[48px] min-h-[48px] w-16 h-16 rounded-full border-2 border-orange-200 bg-orange-600/85 text-white text-[10px] font-bold shrink-0">
                  ЛТЦ
                </TapButton>
                <TapButton
                  touch={touchRef}
                  name={uavOpTelemetry?.phase === 'catapult' ? 'launch' : 'drop'}
                  className="min-w-[48px] min-h-[48px] w-20 h-20 rounded-full border-2 border-amber-200 bg-amber-500/85 text-zinc-950 text-[11px] font-black shrink-0">
                  {uavOpTelemetry?.phase === 'catapult' ? 'ПУСК' : 'СБРОС'}
                </TapButton>
              </div>
            ) : (
              <div
                className="absolute right-8 flex flex-wrap justify-end items-end gap-2.5 max-w-[calc(50%-40px)]"
                style={{bottom: 'calc(28px + env(safe-area-inset-bottom, 0px))'}}>
                <HoldButton
                  touch={touchRef}
                  name="climb"
                  className="min-w-[48px] min-h-[48px] w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-sky-200 bg-sky-600/75 text-white text-[10px] font-bold shrink-0">
                  ВВЕРХ
                </HoldButton>
                <TapButton
                  touch={touchRef}
                  name="boost"
                  className="min-w-[48px] min-h-[48px] w-14 h-14 sm:w-16 sm:h-16 rounded-full border-2 border-amber-200 bg-amber-500/80 text-zinc-950 text-[10px] font-black shrink-0">
                  ФОРСАЖ
                </TapButton>
                <TapButton
                  touch={touchRef}
                  name="land"
                  className={`min-w-[48px] min-h-[48px] w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 text-[11px] font-black shrink-0 ${
                    hud.landed
                      ? 'border-emerald-200 bg-emerald-600/85 text-white'
                      : hud.descending
                        ? 'border-amber-200 bg-amber-600/85 text-zinc-950'
                        : 'border-white/80 bg-zinc-900/80 text-white'
                  }`}>
                  {hud.landed ? 'ВЗЛЁТ' : hud.descending ? 'ОТМЕНА' : 'СЕСТЬ'}
                </TapButton>
              </div>
            )}
          </div>
        )}

      {/* Live Slow-Motion Instant Kill-Cam Replay Overlay */}
      {gameState.status === 'PLAYING' &&
        hud.droneState === 'replay' &&
        !isGameMenuOpen &&
        !anySubModalOpen && (
          <div className="absolute inset-0 z-30 pointer-events-none flex flex-col justify-between p-3 sm:p-5">
            {hud.hitFlash > 0.04 && (
              <div
                className="absolute inset-0 pointer-events-none"
                style={{
                  opacity: Math.min(0.65, hud.hitFlash * 0.7),
                  background:
                    'radial-gradient(circle at center, rgba(255,248,210,0.92) 0%, rgba(255,140,28,0.58) 44%, rgba(239,68,68,0.18) 100%)',
                }}
              />
            )}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
              <div className="px-3 py-1 rounded-full bg-zinc-950/82 border border-white/25 flex items-center gap-2 text-xs font-mono font-bold text-white shadow-lg">
                <span
                  className={`w-2 h-2 rounded-full ${
                    hud.replayPaused ? 'bg-amber-400' : 'bg-red-500 animate-pulse'
                  }`}
                />
                <span>
                  {hud.replayPaused
                    ? 'ПАУЗА'
                    : `ПОВТОР · ${hud.replaySpeed}×`}
                </span>
              </div>
              <button
                type="button"
                onClick={relaunchDrone}
                className="pointer-events-auto min-h-[40px] px-4 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-zinc-950 font-black text-xs sm:text-sm shadow-lg transition-colors">
                Пропустить
              </button>
            </div>
            <div className="relative z-10 w-full max-w-md mx-auto flex flex-col gap-2 bg-zinc-950/80 border border-white/15 rounded-2xl px-3.5 py-2.5 backdrop-blur-sm shadow-xl pointer-events-auto">
              <div className="w-full h-1.5 bg-white/20 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-400"
                  style={{width: `${Math.round(hud.replayProgress * 100)}%`}}
                />
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={toggleReplayPause}
                  className="min-h-[34px] px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/20 text-white text-xs font-bold flex items-center gap-1.5 transition-colors">
                  {hud.replayPaused ? <Play size={13} /> : <Pause size={13} />}
                  <span>{hud.replayPaused ? 'Старт' : 'Пауза'}</span>
                </button>
                <button
                  type="button"
                  onClick={cycleReplaySpeed}
                  className="min-h-[34px] px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/20 text-amber-300 text-xs font-mono font-bold transition-colors">
                  {hud.replaySpeed}×
                </button>
                <button
                  type="button"
                  onClick={toggleReplayCam}
                  className="min-h-[34px] px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-sky-400/50 text-sky-200 text-xs font-bold transition-colors">
                  {hud.replayCamMode === 'chase'
                    ? 'Камера: Со стороны'
                    : 'Камера: FPV'}
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Post-Mission Battle Damage Assessment (BDA) Screen */}
      {gameState.status === 'PLAYING' &&
        hud.droneState === 'summary' &&
        !isGameMenuOpen &&
        !anySubModalOpen && (
          <MenuOverlay
            tone="neutral"
            zIndex={45}
            backdropClassName="bg-black/74 backdrop-blur-sm">
            <div className="w-full max-w-sm max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col gap-3 bg-zinc-950/95 border border-white/20 rounded-2xl p-5 shadow-2xl">
              <div className="text-center border-b border-white/10 pb-2.5">
                <div className="text-[10px] font-mono tracking-widest text-zinc-400 uppercase">
                  ОЦЕНКА РЕЗУЛЬТАТА (BDA)
                </div>
                <div
                  className={`mt-1 text-lg sm:text-xl font-black leading-tight ${
                    hud.summary?.outcome === 'destroyed'
                      ? 'text-emerald-300'
                      : hud.summary?.outcome === 'entangled'
                        ? 'text-amber-300'
                        : 'text-red-300'
                  }`}>
                  {hud.summary?.hitLocationLabel ?? 'Вылет завершён'}
                </div>
                {hud.summary?.targetLabel && (
                  <div className="mt-0.5 text-xs font-mono text-zinc-300">
                    Цель: {hud.summary.targetLabel}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                <div className="rounded-xl bg-black/45 border border-white/10 px-3 py-2 flex flex-col">
                  <span className="text-[9px] text-zinc-400">ПРОЙДЕНО</span>
                  <span className="text-sm font-bold text-white">
                    {formatRuNumber(hud.summary?.distanceFlownM ?? 0)} м
                  </span>
                </div>
                <div className="rounded-xl bg-black/45 border border-white/10 px-3 py-2 flex flex-col">
                  <span className="text-[9px] text-zinc-400">В ЗАСАДЕ</span>
                  <span className="text-sm font-bold text-emerald-300">
                    {(hud.summary?.ambushTimeSec ?? 0).toFixed(1)} с
                  </span>
                </div>
                <div className="rounded-xl bg-black/45 border border-white/10 px-3 py-2 flex flex-col">
                  <span className="text-[9px] text-zinc-400">СКОРОСТЬ</span>
                  <span className="text-sm font-bold text-amber-300">
                    {hud.summary?.impactSpeedKmh ?? 0} км/ч
                  </span>
                </div>
                <div className="rounded-xl bg-black/45 border border-white/10 px-3 py-2 flex flex-col">
                  <span className="text-[9px] text-zinc-400">ОЧКИ ВЫЛЕТА</span>
                  <span className="text-sm font-bold text-sky-300">
                    +{formatRuNumber(hud.summary?.scoreAdded ?? 0)}
                  </span>
                </div>
              </div>

              {/* Blackbox Flight Path Replay Line on Tactical Map */}
              <BlackboxFlightPathMap
                mapId={mapSettings.mapId}
                sector={mapSettings.sector}
                biome={mapSettings.biome}
                points={
                  (hud.summary?.blackboxPath?.length ?? 0) >= 2
                    ? hud.summary!.blackboxPath!
                    : hud.blackboxPath
                }
              />

              <button
                type="button"
                autoFocus
                onClick={relaunchDrone}
                className="w-full min-h-[48px] bg-amber-400 hover:bg-amber-300 text-zinc-950 font-black rounded-xl text-base flex items-center justify-center gap-2 transition-colors shadow-lg">
                <Play size={18} />
                НОВЫЙ ВЫЛЕТ
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsLoadoutOpen(true);
                    gameAudio.playCrispClick();
                  }}
                  className="min-h-[44px] bg-zinc-800 hover:bg-zinc-700 text-amber-200 border border-amber-400/40 font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors">
                  <Zap size={15} />
                  СМЕНИТЬ БЧ
                </button>
                {hud.hasReplay && (
                  <button
                    type="button"
                    onClick={watchReplayAgain}
                    className="min-h-[44px] bg-zinc-800 hover:bg-zinc-700 text-white border border-white/20 font-bold rounded-xl text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors">
                    <RotateCw size={15} />
                    ПОВТОР
                  </button>
                )}
              </div>
            </div>
          </MenuOverlay>
        )}

      {/* Minimalist Left-Aligned Typography Main Menu over Live Atmospheric 3D Drone Scene */}
      {gameState.status === 'START' && !autoStartPending && !anySubModalOpen && (
        <MenuOverlay
          tone="neutral"
          layout="fill"
          backdropClassName="bg-[linear-gradient(90deg,rgba(16,22,27,0.82)_0%,rgba(27,36,43,0.42)_38%,rgba(27,36,43,0.0)_72%)]">
          <div className="min-h-full w-full flex flex-col justify-between px-6 sm:px-12 lg:px-16 py-8 sm:py-12 [@media(max-height:450px)]:py-4 relative z-10">
            {/* Upper-Left Clean Bold Game Title with Glowing Accent Icon */}
            <div className="flex flex-col items-start gap-2 [@media(max-height:450px)]:gap-1">
              <div className="flex items-center gap-3">
                <span
                  className="inline-flex items-center justify-center w-9 h-9 sm:w-11 sm:h-11 shrink-0"
                  style={{
                    filter: 'drop-shadow(0 0 12px rgba(56,189,248,0.85))',
                  }}>
                  <Zap size={28} className="text-sky-300" />
                </span>
                <h1
                  className="text-3xl sm:text-5xl [@media(max-height:450px)]:text-2xl font-black uppercase tracking-[0.08em] text-white leading-none"
                  style={{
                    fontFamily: THEME.fontFamily,
                    textShadow: '0 2px 24px rgba(0,0,0,0.65)',
                  }}>
                  НЕБЕСНЫЙ ЩИТ{' '}
                  <span className="text-sky-300/90 font-light">//</span>{' '}
                  <span className="text-sky-200">FPV</span>
                </h1>
              </div>
              <div className="pl-12 sm:pl-14 text-[11px] font-mono uppercase tracking-[0.26em] text-slate-300/75 [@media(max-height:450px)]:hidden">
                {getRankForXp(profile.xp).active.name} ·{' '}
                {formatRuNumber(profile.xp)} XP
              </div>
            </div>

            {/* Minimalist Borderless Vertical Menu List (no bulky boxes, open right 70% showcases live 3D drone!) */}
            <nav
              aria-label="Главное меню"
              className="my-auto py-6 [@media(max-height:450px)]:py-2 flex flex-col items-start gap-0.5 w-full max-w-[360px]">
              {(
                [
                  {
                    id: 'launch_fpv',
                    label: 'ЗАПУСК: FPV И ПЕХОТА',
                    testId: 'start-button',
                    onClick: () => {
                      setMapSettings((prev) => ({...prev, primaryMode: 'fpv'}));
                      startRun(mapSettings.sector, startScore);
                    },
                  },
                  {
                    id: 'launch_sam',
                    label: 'ЗАПУСК: ПВО',
                    testId: 'mode-select-air_defense',
                    onClick: () => {
                      setMapSettings((prev) => ({
                        ...prev,
                        primaryMode: 'air_defense',
                      }));
                      startRun(mapSettings.sector, startScore);
                    },
                  },
                  {
                    id: 'launch_uav',
                    label: 'ЗАПУСК: ПУСК БПЛА',
                    testId: 'mode-select-uav_operator',
                    onClick: () => {
                      setMapSettings((prev) => ({
                        ...prev,
                        primaryMode: 'uav_operator',
                      }));
                      startRun(mapSettings.sector, startScore);
                    },
                  },
                  {
                    id: 'toggle_map',
                    label:
                      mapSettings.mapId === 'city'
                        ? 'КАРТА: ГОРОДСКОЙ СЕКТОР'
                        : mapSettings.mapId === 'refinery'
                          ? 'КАРТА: НПЗ И ШОССЕ'
                          : 'КАРТА: ЛЕСНЫЕ ОКОПЫ',
                    testId: 'map-select-toggle',
                    onClick: () => {
                      setMapSettings((prev) => ({
                        ...prev,
                        mapId:
                          prev.mapId === 'forest'
                            ? 'city'
                            : prev.mapId === 'city'
                              ? 'refinery'
                              : 'forest',
                      }));
                      gameAudio.playCrispClick();
                    },
                  },
                  {
                    id: 'loadout',
                    label: 'СНАРЯЖЕНИЕ И РЕЙТЫ',
                    testId: 'open-loadout-button',
                    onClick: () => {
                      setIsLoadoutOpen(true);
                      gameAudio.playCrispClick();
                    },
                  },
                  {
                    id: 'controls',
                    label: 'УПРАВЛЕНИЕ',
                    testId: 'open-controls-button',
                    onClick: () => {
                      setIsHowToPlayOpen(true);
                      gameAudio.playCrispClick();
                    },
                  },
                  {
                    id: 'music_toggle',
                    label: isMusicEnabled ? 'МУЗЫКА: ВКЛ' : 'МУЗЫКА: ВЫКЛ',
                    testId: 'menu-music-toggle',
                    onClick: async () => {
                      const nextEnabled = !isMusicEnabled;
                      isMusicEnabledRef.current = nextEnabled;
                      setIsMusicEnabled(nextEnabled);
                      phonkMenuMusic.setEnabled(nextEnabled);
                      if (nextEnabled) {
                        phonkMenuMusic.setActive(true);
                        await phonkMenuMusic.unlockAndStart();
                      } else {
                        phonkMenuMusic.stop();
                      }
                      gameAudio.playCrispClick();
                    },
                  },
                ] as const
              ).map((item, idx) => {
                const highlighted = menuActiveIdx === idx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    autoFocus={idx === 0}
                    data-testid={item.testId}
                    onMouseEnter={() => setMenuActiveIdx(idx)}
                    onFocus={() => setMenuActiveIdx(idx)}
                    onClick={item.onClick}
                    className={`w-full text-left px-4 py-2.5 [@media(max-height:450px)]:py-1.5 text-sm sm:text-[17px] [@media(max-height:450px)]:text-xs font-semibold uppercase tracking-[0.14em] transition-all duration-150 ease-out border-0 outline-none focus:outline-none whitespace-nowrap overflow-hidden text-ellipsis ${
                      highlighted
                        ? 'text-white translate-x-1'
                        : 'text-slate-200/80 hover:text-white'
                    }`}
                    style={{
                      backgroundColor: highlighted
                        ? 'rgba(255, 255, 255, 0.18)'
                        : 'transparent',
                      borderLeft: highlighted
                        ? '2px solid #7dd3fc'
                        : '2px solid transparent',
                      textShadow: highlighted
                        ? '0 1px 12px rgba(125,211,252,0.45)'
                        : '0 1px 8px rgba(0,0,0,0.65)',
                    }}>
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* Bottom-Left Subtle Minimalist Footer (Sound Toggle + Active Loadout Tag) */}
            <div className="flex items-center gap-4 text-[11px] font-mono uppercase tracking-[0.18em] text-slate-300/75 [@media(max-height:450px)]:hidden">
              <button
                type="button"
                aria-label="Переключить звук"
                onClick={async () => {
                  const muted = gameAudio.toggleMute();
                  fpvAudio.setMuted(muted);
                  setSfxMuted(muted);
                  const nextEnabled = !muted;
                  isMusicEnabledRef.current = nextEnabled;
                  setIsMusicEnabled(nextEnabled);
                  phonkMenuMusic.setEnabled(nextEnabled);
                  if (nextEnabled) {
                    phonkMenuMusic.setActive(true);
                    await phonkMenuMusic.unlockAndStart();
                  } else {
                    phonkMenuMusic.stop();
                  }
                }}
                className="inline-flex items-center gap-1.5 text-slate-200/80 hover:text-white transition-colors bg-transparent border-0 p-0">
                {sfxMuted && !isMusicEnabled ? <VolumeX size={15} /> : <Volume2 size={15} />}
                <span>{sfxMuted && !isMusicEnabled ? 'ЗВУК ВЫКЛ' : 'ЗВУК ВКЛ'}</span>
              </button>
              <span className="text-slate-500">/</span>
              <span className="truncate">
                {activeWarheadPreset.shortLabel} ·{' '}
                {loadout.linkMode === 'fiber' ? 'ОПТОВОЛОКНО' : 'РАДИО VTX'}
              </span>
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* PAUSE / GAME MENU Overlay */}
      {isGameMenuOpen && gameState.status === 'PLAYING' && (
        <MenuOverlay tone="neutral" zIndex={40}>
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-zinc-950/95 border-2 border-amber-500/60 rounded-2xl p-5 [@media(max-height:450px)]:p-3 gap-3 [@media(max-height:450px)]:gap-1.5 shadow-2xl">
            <h2 className="text-2xl sm:text-3xl [@media(max-height:450px)]:text-xl font-black text-amber-400">
              Пауза
            </h2>
            <button
              type="button"
              autoFocus
              onClick={() => {
                (document.activeElement as HTMLElement | null)?.blur?.();
                setIsGameMenuOpen(false);
                gameAudio.playCrispClick();
              }}
              className="w-full min-h-[48px] bg-amber-400 hover:bg-amber-300 text-zinc-950 font-black text-base rounded-xl px-4 py-2 transition-colors flex items-center justify-center gap-2">
              <Play size={18} />
              Продолжить
            </button>
            <div className="w-full grid grid-cols-2 gap-2 [@media(max-height:450px)]:gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setGraphicsQuality((q) =>
                    q === 'low' ? 'high' : q === 'high' ? 'ultra' : 'low',
                  );
                  gameAudio.playCrispClick();
                }}
                className="col-span-2 min-h-[42px] bg-zinc-900 hover:bg-zinc-800 text-sky-200 border border-sky-500/40 rounded-xl px-2 py-1.5 text-xs font-bold">
                Графика:{' '}
                {graphicsQuality === 'low'
                  ? 'Низкое'
                  : graphicsQuality === 'ultra'
                    ? 'Ультра'
                    : 'Высокое'}
              </button>
              <button
                type="button"
                onClick={retrySector}
                className="min-h-[48px] bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-600 rounded-xl px-2 py-2 text-xs sm:text-sm font-bold">
                Сектор заново
              </button>
              <button
                type="button"
                onClick={quitToMenu}
                className="min-h-[48px] bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-600 rounded-xl px-2 py-2 text-xs sm:text-sm font-bold">
                Главное меню
              </button>
              <button
                type="button"
                onClick={() => {
                  const muted = gameAudio.toggleMute();
                  fpvAudio.setMuted(muted);
                  setSfxMuted(muted);
                }}
                className="min-h-[48px] bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-600 rounded-xl px-2 py-2 text-xs sm:text-sm font-bold">
                Звуки: {sfxMuted ? 'Выкл' : 'Вкл'}
              </button>
              <button
                type="button"
                onClick={() => setIsMusicEnabled((prev) => !prev)}
                className="min-h-[48px] bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-600 rounded-xl px-2 py-2 text-xs sm:text-sm font-bold">
                Музыка: {isMusicEnabled ? 'Вкл' : 'Выкл'}
              </button>
              <button
                type="button"
                onClick={() => setAssistOn((v) => !v)}
                className={`min-h-[48px] border rounded-xl px-2 py-2 text-xs sm:text-sm font-bold ${
                  assistOn
                    ? 'bg-emerald-900 border-emerald-400 text-emerald-100'
                    : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-600 text-white'
                }`}>
                Помощь: {assistOn ? 'Вкл' : 'Выкл'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLoadoutOpen(true);
                  gameAudio.playCrispClick();
                }}
                className="min-h-[48px] bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-600 rounded-xl px-2 py-2 text-xs sm:text-sm font-bold">
                Сборка дрона
              </button>
              <button
                type="button"
                onClick={() => {
                  cycleVisionMode();
                  gameAudio.playCrispClick();
                }}
                className="min-h-[42px] bg-emerald-950/80 hover:bg-emerald-900 text-emerald-200 border border-emerald-500/50 rounded-xl px-2 py-1.5 text-xs font-bold">
                Камера: {visionLabel}
              </button>
              <button
                type="button"
                onClick={() => {
                  setThirdPersonToggleTrigger((n) => n + 1);
                  setIsGameMenuOpen(false);
                  gameAudio.playCrispClick();
                }}
                className="min-h-[42px] bg-amber-950/80 hover:bg-amber-900 text-amber-200 border border-amber-500/50 rounded-xl px-2 py-1.5 text-xs font-bold">
                Вид: {hud.thirdPerson ? '3-е лицо' : 'FPV'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsTuningOpen(true);
                  gameAudio.playCrispClick();
                }}
                className="min-h-[44px] bg-zinc-800 hover:bg-zinc-700 text-cyan-200 border border-cyan-500/40 rounded-xl px-2 py-2 text-xs font-bold">
                Тюнинг / Рейты
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsHowToPlayOpen(true);
                  gameAudio.playCrispClick();
                }}
                className="min-h-[44px] bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-600 rounded-xl px-2 py-2 text-xs font-bold">
                Управление
              </button>
              <button
                type="button"
                onClick={() => {
                  setIrLaserToggleTrigger((n) => n + 1);
                  setIsGameMenuOpen(false);
                }}
                className={`min-h-[42px] border rounded-xl px-2 py-1.5 text-xs font-bold ${
                  hud.irLaserActive
                    ? 'bg-lime-900/80 border-lime-400 text-lime-100'
                    : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-600 text-white'
                }`}>
                ИК-лазер: {hud.irLaserActive ? 'Вкл' : 'Выкл'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsGameMenuOpen(false);
                  setIsSandboxOpen(true);
                  gameAudio.playCrispClick();
                }}
                className="min-h-[42px] bg-cyan-950/85 hover:bg-cyan-900 text-cyan-200 border border-cyan-400/50 rounded-xl px-2 py-1.5 text-xs font-bold">
                Песочница (F1)
              </button>
              <button
                type="button"
                onClick={() => {
                  setOperatorViewToggleTrigger((n) => n + 1);
                  setIsGameMenuOpen(false);
                }}
                className={`min-h-[42px] border rounded-xl px-2 py-1.5 text-xs font-bold ${
                  hud.operatorView
                    ? 'bg-sky-900/85 border-sky-300 text-sky-100'
                    : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-600 text-white'
                }`}>
                Пункт упр. (O): {hud.operatorView ? 'Вкл' : 'Выкл'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTargetLockToggleTrigger((n) => n + 1);
                  setIsGameMenuOpen(false);
                }}
                className={`min-h-[42px] border rounded-xl px-2 py-1.5 text-xs font-bold ${
                  hud.cvLocked
                    ? 'bg-emerald-900/85 border-emerald-300 text-emerald-100'
                    : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-600 text-white'
                }`}>
                Захват (X): {hud.cvLocked ? 'Вкл' : 'Поиск'}
              </button>
              {hud.playerMode === 'fpv' && (
                <button
                  type="button"
                  onClick={() => {
                    setGogglesOffToggleTrigger((n) => n + 1);
                    setIsGameMenuOpen(false);
                  }}
                  className="col-span-2 min-h-[42px] bg-amber-900/85 hover:bg-amber-800 text-amber-100 border border-amber-400/60 rounded-xl px-2 py-1.5 text-xs font-bold">
                  Снять очки (пехота · M4A1, G)
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsOsdEditorOpen(true);
                  gameAudio.playCrispClick();
                }}
                className="col-span-2 min-h-[40px] bg-emerald-950/75 hover:bg-emerald-900 text-emerald-200 border border-emerald-500/40 rounded-xl px-2 py-1.5 text-xs font-bold">
                Редактор OSD
              </button>
              {!isMobile && (
                <button
                  type="button"
                  onClick={togglePointerLock}
                  className="col-span-2 min-h-[46px] bg-sky-900/90 hover:bg-sky-800 border border-sky-400/70 text-sky-100 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold">
                  {hud.pointerLocked ? 'Отпустить мышь' : 'Захватить мышь'}
                </button>
              )}
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* DRONE SETUP / LOADOUT Modal */}
      {isLoadoutOpen && (
        <MenuOverlay tone="neutral" zIndex={60} backdropClassName="bg-black/88">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col gap-3 bg-zinc-950 border border-sky-400/50 rounded-2xl p-5 [@media(max-height:450px)]:p-3 shadow-2xl">
            <h2 className="text-xl sm:text-2xl font-black text-sky-300 text-center uppercase tracking-wider">
              Снаряжение и рейты
            </h2>

            {/* Quick Navigation Tabs to Tuning / OSD / Map Settings */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsLoadoutOpen(false);
                  setIsTuningOpen(true);
                  gameAudio.playCrispClick();
                }}
                className="min-h-[38px] rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-cyan-500/40 text-cyan-200 text-[11px] font-bold">
                Рейты / FOV
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLoadoutOpen(false);
                  setIsOsdEditorOpen(true);
                  gameAudio.playCrispClick();
                }}
                className="min-h-[38px] rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-emerald-500/40 text-emerald-200 text-[11px] font-bold">
                Редактор OSD
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsLoadoutOpen(false);
                  setIsMapSettingsOpen(true);
                  gameAudio.playCrispClick();
                }}
                className="min-h-[38px] rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-amber-500/40 text-amber-200 text-[11px] font-bold">
                Биом / Погода
              </button>
            </div>

            {/* Mode 3 Default UAV Model Selector (7 models) */}
            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                БПЛА для режима пуска (7 моделей)
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {UAV_MODEL_PRESETS.map((u) => {
                  const active = mapSettings.selectedUavModel === u.id;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setMapSettings((prev) => ({
                          ...prev,
                          selectedUavModel: u.id,
                        }));
                        gameAudio.playCrispClick();
                      }}
                      className={`px-2 py-1.5 rounded-lg border text-left text-[10px] font-bold leading-tight transition-colors ${
                        active
                          ? 'bg-sky-300 text-zinc-950 border-white'
                          : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                      }`}>
                      <div>{u.shortName}</div>
                      <div className={active ? 'text-zinc-800 text-[9px]' : 'text-zinc-400 text-[9px]'}>
                        {u.role}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                Режим полёта
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {id: 'acro', label: 'Акро'},
                    {id: 'angle', label: 'Стабилизация'},
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setLoadout((p) => ({...p, flightMode: m.id}))}
                    className={`min-h-[42px] rounded-xl border text-xs sm:text-sm font-bold transition-colors ${
                      loadout.flightMode === m.id
                        ? 'bg-amber-400 text-zinc-950 border-amber-300'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                Канал связи
              </div>
              <div className="grid grid-cols-2 gap-2">
                {LINK_MODE_PRESETS.map((lm) => (
                  <button
                    key={lm.id}
                    type="button"
                    onClick={() =>
                      setLoadout((prev) => ({...prev, linkMode: lm.id}))
                    }
                    className={`min-h-[46px] px-2 py-1.5 rounded-xl border text-xs font-bold transition-colors flex flex-col items-center justify-center ${
                      loadout.linkMode === lm.id
                        ? lm.id === 'fiber'
                          ? 'bg-cyan-400 text-zinc-950 border-cyan-200'
                          : 'bg-emerald-400 text-zinc-950 border-emerald-200'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    <span>{lm.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                Боевая часть / Подвес
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {WARHEAD_PRESETS.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() =>
                      setLoadout((prev) => ({...prev, warhead: w.id}))
                    }
                    className={`min-h-[50px] px-1.5 py-1.5 rounded-xl border text-[10px] sm:text-[11px] font-bold transition-colors flex flex-col items-center justify-center text-center leading-tight ${
                      loadout.warhead === w.id
                        ? w.id === 'heat'
                          ? 'bg-amber-400 text-zinc-950 border-amber-300'
                          : w.id === 'bomber'
                            ? 'bg-sky-400 text-zinc-950 border-sky-200'
                            : 'bg-red-500 text-white border-red-300'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    <span>{w.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                Класс дрона
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {PAYLOAD_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setLoadout((prev) => ({...prev, payload: p.id}))
                    }
                    className={`min-h-[48px] px-1.5 py-1.5 rounded-xl border text-[11px] font-bold transition-colors flex flex-col items-center justify-center ${
                      loadout.payload === p.id
                        ? 'bg-amber-400 text-zinc-950 border-amber-300'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                Аккумулятор
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {BATTERY_PRESETS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() =>
                      setLoadout((prev) => ({...prev, battery: b.id}))
                    }
                    className={`min-h-[48px] px-1.5 py-1.5 rounded-xl border text-[10px] sm:text-[11px] font-bold transition-colors flex items-center justify-center text-center ${
                      loadout.battery === b.id
                        ? 'bg-emerald-400 text-zinc-950 border-emerald-300'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    {b.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[11px] text-zinc-300">
                <span>Рейты</span>
                <span className="font-mono text-amber-300">
                  {Math.round(loadout.rateScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.5}
                step={0.05}
                value={loadout.rateScale}
                onChange={(e) =>
                  setLoadout((prev) => ({
                    ...prev,
                    rateScale: Number(e.target.value),
                  }))
                }
                className="w-full accent-amber-400"
              />
            </div>

            <button
              type="button"
              onClick={() =>
                setLoadout((prev) => ({...prev, invertY: !prev.invertY}))
              }
              className="min-h-[40px] rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-bold text-zinc-200 flex justify-between items-center px-3">
              <span>Инверсия тангажа по Y</span>
              <span
                className={loadout.invertY ? 'text-amber-300' : 'text-zinc-500'}>
                {loadout.invertY ? 'ВКЛ' : 'ВЫКЛ'}
              </span>
            </button>

            <button
              type="button"
              autoFocus
              onClick={() => {
                setIsLoadoutOpen(false);
                gameAudio.playConfirmSelect();
              }}
              className="w-full min-h-[46px] bg-amber-400 hover:bg-amber-300 text-zinc-950 font-black rounded-xl text-sm sm:text-base transition-colors">
              Готово
            </button>
          </div>
        </MenuOverlay>
      )}

      {/* FPV TUNING / RATES Modal */}
      {isTuningOpen && (
        <MenuOverlay tone="neutral" zIndex={60} backdropClassName="bg-black/88">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col gap-3.5 bg-zinc-950 border border-cyan-400/70 rounded-2xl p-5 [@media(max-height:450px)]:p-3 shadow-2xl">
            <h2 className="text-xl sm:text-2xl font-black text-cyan-300 text-center">
              ТЮНИНГ / РЕЙТЫ
            </h2>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs text-zinc-200">
                <span>Рейты</span>
                <span className="font-mono text-amber-300 font-bold">
                  {tuning.rates.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.05}
                value={tuning.rates}
                onChange={(e) =>
                  setTuning((prev) => ({...prev, rates: Number(e.target.value)}))
                }
                className="w-full accent-amber-400"
              />
              <div className="flex justify-between text-[10px] text-zinc-500 font-mono">
                <span>0.5×</span>
                <span>2.0×</span>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs text-zinc-200">
                <span>Кривая газа (Экспо)</span>
                <span className="font-mono text-emerald-300 font-bold">
                  {Math.round(tuning.throttleExpo * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={tuning.throttleExpo}
                onChange={(e) =>
                  setTuning((prev) => ({
                    ...prev,
                    throttleExpo: Number(e.target.value),
                  }))
                }
                className="w-full accent-emerald-400"
              />
              <div className="flex justify-between text-[10px] text-zinc-500 font-mono">
                <span>0%</span>
                <span>100%</span>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs text-zinc-200">
                <span>FOV</span>
                <span className="font-mono text-sky-300 font-bold">
                  {Math.round(tuning.cameraFov)}°
                </span>
              </div>
              <input
                type="range"
                min={90}
                max={130}
                step={2}
                value={tuning.cameraFov}
                onChange={(e) =>
                  setTuning((prev) => ({
                    ...prev,
                    cameraFov: Number(e.target.value),
                  }))
                }
                className="w-full accent-sky-400"
              />
              <div className="flex justify-between text-[10px] text-zinc-500 font-mono">
                <span>90°</span>
                <span>110°</span>
                <span>130°</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setTuning(DEFAULT_TUNING);
                  gameAudio.playCrispClick();
                }}
                className="min-h-[44px] bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-600 rounded-xl text-xs font-bold">
                Сбросить
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  setIsTuningOpen(false);
                  gameAudio.playConfirmSelect();
                }}
                className="min-h-[44px] bg-cyan-400 hover:bg-cyan-300 text-zinc-950 font-black rounded-xl text-sm">
                Сохранить
              </button>
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* MAP SETTINGS Modal */}
      {isMapSettingsOpen && (
        <MenuOverlay tone="neutral" zIndex={60} backdropClassName="bg-black/88">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col gap-3 bg-zinc-950 border border-amber-400/70 rounded-2xl p-5 [@media(max-height:450px)]:p-3 shadow-2xl">
            <h2 className="text-xl sm:text-2xl font-black text-amber-400 text-center">
              Параметры карты
            </h2>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                Выбор карты
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {MAP_PRESETS.map((mp) => (
                  <button
                    key={mp.id}
                    type="button"
                    onClick={() => {
                      setMapSettings((prev) => ({...prev, mapId: mp.id}));
                      gameAudio.playCrispClick();
                    }}
                    className={`min-h-[48px] px-1.5 py-1.5 rounded-xl border text-[10px] sm:text-[11px] font-bold transition-colors leading-tight ${
                      mapSettings.mapId === mp.id
                        ? mp.id === 'city'
                          ? 'bg-amber-400 text-zinc-950 border-amber-200'
                          : mp.id === 'refinery'
                            ? 'bg-sky-400 text-zinc-950 border-sky-200'
                            : 'bg-emerald-400 text-zinc-950 border-emerald-200'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    <div>{mp.code}</div>
                    <div>{mp.shortName}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                Биом карты
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {BIOME_PRESETS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() =>
                      setMapSettings((prev) => ({...prev, biome: b.id}))
                    }
                    className={`min-h-[44px] px-1.5 py-1.5 rounded-xl border text-[11px] font-bold transition-colors ${
                      mapSettings.biome === b.id
                        ? 'bg-sky-300 text-zinc-950 border-sky-100'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    {b.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                Сектор / Маршрут
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {SECTORS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setMapSettings((prev) => ({...prev, sector: s.id}));
                      setGameState((prev) => ({...prev, level: s.id}));
                    }}
                    className={`min-h-[46px] px-1.5 py-1.5 rounded-xl border text-[11px] font-bold transition-colors ${
                      mapSettings.sector === s.id
                        ? 'bg-amber-400 text-zinc-950 border-amber-300'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    {s.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                Точка старта
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {LAUNCH_POINT_PRESETS.map((lp) => (
                  <button
                    key={lp.id}
                    type="button"
                    onClick={() =>
                      setMapSettings((prev) => ({...prev, launchPoint: lp.id}))
                    }
                    className={`min-h-[44px] px-1.5 py-1.5 rounded-xl border text-[10px] font-bold transition-colors ${
                      mapSettings.launchPoint === lp.id
                        ? 'bg-emerald-400 text-zinc-950 border-emerald-200'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    {lp.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                Время суток
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {TIME_OF_DAY_PRESETS.map((tod) => (
                  <button
                    key={tod.id}
                    type="button"
                    onClick={() =>
                      setMapSettings((prev) => ({...prev, timeOfDay: tod.id}))
                    }
                    className={`min-h-[40px] rounded-xl border text-xs font-bold transition-colors ${
                      mapSettings.timeOfDay === tod.id
                        ? 'bg-sky-400 text-zinc-950 border-sky-300'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    {tod.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                Погода
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {WEATHER_PRESETS.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() =>
                      setMapSettings((prev) => ({...prev, weather: w.id}))
                    }
                    className={`min-h-[40px] rounded-xl border text-xs font-bold transition-colors ${
                      mapSettings.weather === w.id
                        ? 'bg-cyan-400 text-zinc-950 border-cyan-300'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    {w.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[11px] text-zinc-300">
                <span>Плотность дымки</span>
                <span className="font-mono text-amber-300">
                  {Math.round(mapSettings.fogScale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                value={mapSettings.fogScale}
                onChange={(e) =>
                  setMapSettings((prev) => ({
                    ...prev,
                    fogScale: Number(e.target.value),
                  }))
                }
                className="w-full accent-amber-400"
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[11px] text-zinc-300">
                <span>БПЛА</span>
                <span className="font-mono text-sky-300">
                  {mapSettings.uavCount}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={4}
                step={1}
                value={mapSettings.uavCount}
                onChange={(e) =>
                  setMapSettings((prev) => ({
                    ...prev,
                    uavCount: Number(e.target.value),
                  }))
                }
                className="w-full accent-sky-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  setMapSettings((prev) => ({
                    ...prev,
                    copeCagesEnabled: !prev.copeCagesEnabled,
                  }))
                }
                className={`min-h-[42px] rounded-xl border text-xs font-bold ${
                  mapSettings.copeCagesEnabled
                    ? 'bg-amber-900/70 border-amber-400 text-amber-100'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                }`}>
                Сетки: {mapSettings.copeCagesEnabled ? 'Вкл' : 'Выкл'}
              </button>
              <button
                type="button"
                onClick={() =>
                  setMapSettings((prev) => ({
                    ...prev,
                    infantryEnabled: !prev.infantryEnabled,
                  }))
                }
                className={`min-h-[42px] rounded-xl border text-xs font-bold ${
                  mapSettings.infantryEnabled
                    ? 'bg-red-900/70 border-red-400 text-red-100'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                }`}>
                Пехота: {mapSettings.infantryEnabled ? 'Вкл' : 'Выкл'}
              </button>
              <button
                type="button"
                onClick={() =>
                  setMapSettings((prev) => ({
                    ...prev,
                    gatesEnabled: !prev.gatesEnabled,
                  }))
                }
                className={`col-span-2 min-h-[40px] rounded-xl border text-xs font-bold ${
                  mapSettings.gatesEnabled
                    ? 'bg-emerald-900/70 border-emerald-400 text-emerald-100'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                }`}>
                Тренировочные ворота: {mapSettings.gatesEnabled ? 'Вкл' : 'Выкл'}
              </button>
            </div>

            <button
              type="button"
              autoFocus
              onClick={() => {
                setIsMapSettingsOpen(false);
                gameAudio.playConfirmSelect();
              }}
              className="w-full min-h-[46px] bg-amber-400 hover:bg-amber-300 text-zinc-950 font-black rounded-xl text-sm sm:text-base transition-colors">
              Применить
            </button>
          </div>
        </MenuOverlay>
      )}

      {/* HOW TO PLAY / CONTROLS Modal */}
      {isHowToPlayOpen && (
        <MenuOverlay tone="neutral" zIndex={60} backdropClassName="bg-black/90">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col items-center bg-zinc-950 border border-amber-400/70 rounded-2xl p-5 [@media(max-height:450px)]:p-3 gap-2.5 shadow-2xl">
            <h2 className="text-2xl font-black text-amber-400">Управление</h2>
            <div className="w-full flex flex-col gap-1.5 text-xs sm:text-sm text-zinc-200">
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">W / S</span>
                <span className="text-right">Тангаж</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">A / D</span>
                <span className="text-right">Крен</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">Q / E</span>
                <span className="text-right">Рыскание</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">Shift / Ctrl / Колёсико</span>
                <span className="text-right">Газ</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">A (у земли) / F / L</span>
                <span className="text-right">Засада: посадка / взлёт</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">Геймпад (Mode 2)</span>
                <span className="text-right">Левый: газ/рыскание · Правый: крен/тангаж</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">H</span>
                <span className="text-right">GPS возврат домой</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">Пробел / G</span>
                <span className="text-right">Бомбовый сброс</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">V</span>
                <span className="text-right">Камера: День / ПНВ / FLIR</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">C</span>
                <span className="text-right">Перехватчик / Тяжёлый FPV</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">T</span>
                <span className="text-right">Камера от 3-го лица</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">Tab</span>
                <span className="text-right">Свободная камера</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">Стрелки ↑ / ↓</span>
                <span className="text-right">Наклон камеры FPV</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">R</span>
                <span className="text-right">БПЛА-ретранслятор (220м)</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">I (или F в ПНВ)</span>
                <span className="text-right">ИК-подсветка / лазер</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">F1</span>
                <span className="text-right">Редактор песочницы</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">O</span>
                <span className="text-right">Бункер оператора / пульт</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">X</span>
                <span className="text-right">Оптический захват цели</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">N / 1 / 2 / 3</span>
                <span className="text-right">Отряд из 3 дронов</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">B (удержание 3с)</span>
                <span className="text-right">Лазер артудара (Разведчик)</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">1 / 2 (пешком)</span>
                <span className="text-right">Рюкзак FPV / Карабин M4A1</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">E / ЛКМ (рюкзак)</span>
                <span className="text-right">Сборка дрона и надевание очков</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">G (в полёте)</span>
                <span className="text-right">Снять очки (оборона позиции)</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">ПВО (Мышь)</span>
                <span className="text-right">Наведение · ЛКМ: ЗУР · ПКМ: 30мм · Колесо: зум</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">БПЛА (Мышь)</span>
                <span className="text-right">Курс/тангаж · ЛКМ: пуск/сброс · ПКМ: ЛТЦ · Колесо: газ</span>
              </div>
              <div className="flex justify-between gap-2 bg-zinc-900 px-3 py-1.5 rounded-lg border border-zinc-700">
                <span className="text-amber-300 font-bold">Мышь / M</span>
                <span className="text-right">Захват мыши</span>
              </div>
            </div>
            <button
              type="button"
              autoFocus
              onClick={() => {
                setIsHowToPlayOpen(false);
                gameAudio.playCrispClick();
              }}
              className="w-full min-h-[46px] bg-amber-400 hover:bg-amber-300 text-zinc-950 font-black rounded-xl text-base transition-colors">
              Закрыть
            </button>
          </div>
        </MenuOverlay>
      )}

      {/* INTERACTIVE BETAFLIGHT OSD EDITOR Modal */}
      {isOsdEditorOpen && (
        <MenuOverlay tone="neutral" zIndex={62} backdropClassName="bg-black/88">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col gap-3 bg-zinc-950 border-2 border-emerald-400/70 rounded-2xl p-5 [@media(max-height:450px)]:p-3 shadow-2xl">
            <h2 className="text-xl sm:text-2xl font-black text-emerald-300 text-center">
              РЕДАКТОР OSD
            </h2>

            {/* Live mini Betaflight OSD preview frame */}
            <div
              className="relative w-full h-28 rounded-xl border border-white/20 bg-gradient-to-b from-slate-800 via-slate-900 to-zinc-950 overflow-hidden font-mono text-[9px]"
              style={{color: osdColorHex}}>
              {osdSettings.showHomeArrow && (
                <div className="absolute left-1/2 top-2 -translate-x-1/2 font-bold">
                  ДОМОЙ 240м ➔
                </div>
              )}
              {osdSettings.showLink && (
                <div className="absolute left-2.5 top-2">LQ 98% · -54 дБм</div>
              )}
              {osdSettings.showFiber && (
                <div className="absolute right-2.5 top-2 text-cyan-300">
                  ОПТ 310/1200м
                </div>
              )}
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
                {osdSettings.showHorizon && (
                  <div className="flex items-center gap-6 opacity-80">
                    <span className="w-8 h-[1.5px]" style={{backgroundColor: osdColorHex}} />
                    <span className="w-8 h-[1.5px]" style={{backgroundColor: osdColorHex}} />
                  </div>
                )}
                <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
                  <OsdCrosshair
                    styleId={osdSettings.crosshairStyle}
                    colorHex={osdColorHex}
                    landed={false}
                  />
                </div>
              </div>
              {osdSettings.showAltTape && (
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 px-1 py-0.5 rounded bg-black/70 border" style={{borderColor: osdColorHex}}>
                  42 м
                </div>
              )}
              {osdSettings.showBattery && (
                <div className="absolute right-2.5 bottom-2 font-bold text-emerald-300">
                  24.4В · 1120 мА·ч
                </div>
              )}
              <div className="absolute left-2.5 bottom-2">СКР 86 км/ч</div>
            </div>

            {/* Individual element visibility toggles */}
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  {key: 'showFullTelemetry', label: 'Полный Betaflight'},
                  {key: 'showHorizon', label: 'Горизонт'},
                  {key: 'showBattery', label: 'Батарея В / мА·ч'},
                  {key: 'showFiber', label: 'Оптоволокно'},
                  {key: 'showLink', label: 'LQ / RSSI'},
                  {key: 'showAltTape', label: 'Шкала высоты'},
                  {key: 'showHomeArrow', label: 'Стрелка ДОМОЙ'},
                ] as const
              ).map((item) => {
                const enabled = osdSettings[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setOsdSettings((prev) => ({
                        ...prev,
                        [item.key]: !prev[item.key],
                      }));
                      gameAudio.playCrispClick();
                    }}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center justify-between transition-colors ${
                      enabled
                        ? 'bg-emerald-950/80 border-emerald-400 text-emerald-100'
                        : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                    }`}>
                    <span className="truncate">{item.label}</span>
                    <span className="ml-1 text-[10px]">
                      {enabled ? 'ВКЛ' : 'ВЫКЛ'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Crosshair Style selector */}
            <div className="flex flex-col gap-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                Стиль прицела
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {CROSSHAIR_STYLE_PRESETS.map((cs) => (
                  <button
                    key={cs.id}
                    type="button"
                    onClick={() => {
                      setOsdSettings((prev) => ({
                        ...prev,
                        crosshairStyle: cs.id,
                      }));
                      gameAudio.playCrispClick();
                    }}
                    className={`min-h-[38px] px-1 rounded-xl border text-[10px] font-bold transition-colors ${
                      osdSettings.crosshairStyle === cs.id
                        ? 'bg-amber-400 text-zinc-950 border-amber-200'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    {cs.name}
                  </button>
                ))}
              </div>
            </div>

            {/* OSD Font Color selector */}
            <div className="flex flex-col gap-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                Цвет шрифта OSD
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {OSD_COLOR_PRESETS.map((cp) => (
                  <button
                    key={cp.id}
                    type="button"
                    onClick={() => {
                      setOsdSettings((prev) => ({...prev, color: cp.id}));
                      gameAudio.playCrispClick();
                    }}
                    className={`min-h-[38px] px-1.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors ${
                      osdSettings.color === cp.id
                        ? 'bg-white/15 border-white text-white'
                        : 'bg-zinc-900 text-zinc-300 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-black/40"
                      style={{backgroundColor: cp.hex}}
                    />
                    <span>{cp.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setOsdSettings(DEFAULT_OSD_SETTINGS);
                  gameAudio.playCrispClick();
                }}
                className="min-h-[44px] bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-600 rounded-xl text-xs font-bold">
                Сбросить
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  setIsOsdEditorOpen(false);
                  gameAudio.playConfirmSelect();
                }}
                className="min-h-[44px] bg-emerald-400 hover:bg-emerald-300 text-zinc-950 font-black rounded-xl text-sm">
                Сохранить
              </button>
            </div>
          </div>
        </MenuOverlay>
      )}

      {/* SANDBOX SCENARIO EDITOR Overlay (F1 Key) */}
      {isSandboxOpen && gameState.status === 'PLAYING' && (
        <MenuOverlay tone="neutral" zIndex={62} backdropClassName="bg-black/72">
          <div className="w-full max-w-md max-h-[calc(100dvh-16px)] overflow-y-auto flex flex-col gap-3 bg-zinc-950/95 border-2 border-cyan-400/75 rounded-2xl p-5 shadow-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
              <h2 className="text-lg sm:text-xl font-black text-cyan-300">
                Редактор песочницы
              </h2>
              <span className="text-[11px] font-mono text-zinc-400">
                Добавлено: {hud.sandboxCount}
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                Место размещения
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    {id: 'ahead', label: 'Перед дроном'},
                    {id: 'road', label: 'На дорогу'},
                    {id: 'base', label: 'На базу'},
                  ] as const
                ).map((loc) => (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => {
                      setSandboxTarget(loc.id);
                      gameAudio.playCrispClick();
                    }}
                    className={`min-h-[40px] px-1.5 rounded-xl border text-[11px] font-bold transition-colors ${
                      sandboxTarget === loc.id
                        ? 'bg-cyan-400 text-zinc-950 border-cyan-200'
                        : 'bg-zinc-900 text-zinc-200 border-zinc-700 hover:bg-zinc-800'
                    }`}>
                    {loc.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                Создать объект
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {id: 'truck', label: 'Бронегрузовик'},
                    {id: 'ew_truck', label: 'Машина РЭБ'},
                    {id: 'uav', label: 'БПЛА-разведчик'},
                    {id: 'net_barrier', label: 'Сетчатый барьер'},
                    {id: 'barrels', label: 'Топливные бочки'},
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => triggerSandboxSpawn(item.id)}
                    className="min-h-[44px] px-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/15 hover:border-amber-400/70 text-xs font-bold text-white transition-colors">
                    + {item.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              autoFocus
              onClick={() => {
                setIsSandboxOpen(false);
                gameAudio.playCrispClick();
              }}
              className="w-full min-h-[46px] bg-amber-400 hover:bg-amber-300 text-zinc-950 font-black rounded-xl text-sm sm:text-base transition-colors">
              Вернуться к полёту
            </button>
          </div>
        </MenuOverlay>
      )}

      {/* LEVEL COMPLETE Overlay */}
      {gameState.status === 'LEVEL_COMPLETE' && (
        <Overlay
          title={`Сектор ${gameState.level} зачищен!`}
          description={`Очки: ${formatRuNumber(gameState.score)} · Уничтожено: ${hud.kills}`}
          actionLabel="Следующий сектор"
          onAction={nextSector}
          icon={<Play size={20} />}
          tone="victory"
        />
      )}

      {/* GAME OVER Overlay */}
      {gameState.status === 'GAME_OVER' && (
        <Overlay
          title="Вылет завершён"
          description={`Итоговый счёт: ${formatRuNumber(gameState.score)}`}
          actionLabel="Повторить сектор"
          onAction={initGame}
          icon={<RotateCw size={20} />}
          tone="danger">
          <button
            type="button"
            onClick={resetGame}
            className="min-h-[48px] px-5 py-2 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-600 text-sm font-bold">
            Начать с 1 сектора
          </button>
        </Overlay>
      )}

      {/* VICTORY Overlay */}
      {gameState.status === 'VICTORY' && (
        <Overlay
          title="Сектор зачищен!"
          description={`Финальный счёт: ${formatRuNumber(gameState.score)} · Уничтожено: ${hud.kills}`}
          actionLabel="Играть снова"
          onAction={resetGame}
          icon={<RotateCw size={20} />}
          tone="victory"
        />
      )}
    </div>
  );
}
