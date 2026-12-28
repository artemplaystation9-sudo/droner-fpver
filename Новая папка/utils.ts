import * as THREE from 'three';

export {
  BackgroundMusic,
  createSeamlessLoopBuffer,
  scanAudioBoundaries,
  type AudioBoundaries,
  type BackgroundMusicProps,
  type SeamlessLoopResult,
} from './utils/music';
export {
  MenuOverlay,
  Overlay,
  clamp,
  createFixedStepper,
  drawAsset,
  drawBackground,
  formatTime,
  gameAudio,
  prepareCanvas,
  shuffle,
  useAssets,
  useAutoFocus,
  useInput,
  useIsMobile,
  useModalDialog,
  useOverlayFocusNavigation,
  usePageVisibility,
  type Entity,
  type GamePhase,
  type GameState,
  type InputAction,
  type InputSnapshot,
  type MenuOverlayProps,
  type MusicTrack,
  type OverlayProps,
  type OverlayTone,
  type PointerState,
  type Position,
  type SpriteConfig,
} from './utils/helper';
export {
  getPlaygroundBootState,
  getPlaygroundLocale,
  syncDocumentLocaleDirection,
  usePlayground,
  usePlaygroundGameLifecycle,
  usePlaygroundResume,
  useRpc,
  type BaseGameState,
  type BooleanConfigEntry,
  type ColorConfigEntry,
  type ConfigEntry,
  type ConfigValues,
  type GameConfig,
  type HostPlaygroundBootState,
  type NumberConfigEntry,
  type PlaygroundBootState,
  type PlaygroundResumeState,
  type SelectConfigEntry,
  type UsePlaygroundResumeOptions,
  type Vector2ConfigEntry,
} from './utils/sdk';

export function degToRad(deg: number): number {
  return deg * (Math.PI / 180);
}

export function radToDeg(rad: number): number {
  return rad * (180 / Math.PI);
}

export function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function randomInt(min: number, max: number): number {
  return Math.floor(randomRange(min, max + 1));
}

export function createSeededRandom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shapeAxis(raw: number, deadZone = 0.14, expo = 1.6): number {
  const a = Math.abs(raw);
  if (a <= deadZone) return 0;
  return Math.sign(raw) * Math.pow(Math.min(1, (a - deadZone) / (1 - deadZone)), expo);
}

export function shapeStick(x: number, y: number, deadZone = 0.14, expo = 1.6) {
  const r = Math.hypot(x, y);
  if (r <= deadZone) return {x: 0, y: 0};
  const k = Math.pow(Math.min(1, (r - deadZone) / (1 - deadZone)), expo) / r;
  return {x: x * k, y: y * k};
}

export function approach(current: number, target: number, rate: number, dt: number) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

interface QuatLike {
  x: number;
  y: number;
  z: number;
  w: number;
}

function finite(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

export function toVec3(v: Vec3Like): Vec3Like {
  return {x: finite(v.x), y: finite(v.y), z: finite(v.z)};
}

export function toQuat(q: QuatLike): QuatLike {
  const {x, y, z, w} = q;
  const lenSq = x * x + y * y + z * z + w * w;
  if (!Number.isFinite(lenSq) || lenSq <= 1e-12) {
    return {x: 0, y: 0, z: 0, w: 1};
  }
  const len = Math.sqrt(lenSq);
  return {x: x / len, y: y / len, z: z / len, w: w / len};
}

export function isBodyAlive(
  body: {isValid(): boolean} | null | undefined,
): boolean {
  try {
    return Boolean(body?.isValid());
  } catch {
    return false;
  }
}

export const formatRuNumber = (n: number): string =>
  new Intl.NumberFormat('ru').format(Math.round(n));

export const tempVec3 = new THREE.Vector3();
export const tempVec3B = new THREE.Vector3();
export const tempVec3C = new THREE.Vector3();
export const tempQuat = new THREE.Quaternion();
export const tempMatrix = new THREE.Matrix4();
export const tempEuler = new THREE.Euler();
