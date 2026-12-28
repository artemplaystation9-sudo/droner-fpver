import * as THREE from 'three';
import {createSoftDustTexture} from './textures';

export interface SoftSmokeSpriteItem {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  active: boolean;
  vx: number;
  vy: number;
  vz: number;
  startScale: number;
  endScale: number;
  maxOpacity: number;
  age: number;
  maxLife: number;
  rotSpeed: number;
}

/**
 * Zero-allocation pool of soft radial-gradient billboard THREE.Sprite particles
 * (transparent: true, depthWrite: false, max opacity <= 0.22).
 *
 * Replaces opaque SphereGeometry / DodecahedronGeometry / MeshBasicMaterial smoke blobs
 * for vehicle wheel dust (#524d46) and engine/tactical smoke screens (#3a3a3a).
 * Each puff expands slowly, drifts upward, and fades smoothly to 0 opacity within maxLife (<= 2.0s).
 */
export class SoftSmokeSpritePool {
  public readonly group: THREE.Group;
  public readonly texture: THREE.CanvasTexture;
  private readonly items: SoftSmokeSpriteItem[];
  private writeIdx = 0;

  constructor(maxCount = 160) {
    this.group = new THREE.Group();
    this.group.frustumCulled = false;
    this.texture = createSoftDustTexture();
    this.items = [];

    for (let i = 0; i < maxCount; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.texture,
        color: '#524d46',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: true,
        fog: true,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 4;
      sprite.position.set(0, -999, 0);
      sprite.scale.set(0.01, 0.01, 1);
      this.group.add(sprite);

      this.items.push({
        sprite,
        mat,
        active: false,
        vx: 0,
        vy: 0,
        vz: 0,
        startScale: 1,
        endScale: 3,
        maxOpacity: 0.22,
        age: 0,
        maxLife: 2.0,
        rotSpeed: 0,
      });
    }
  }

  /**
   * Spawn a soft semi-transparent radial-gradient sprite puff.
   * Defaults strictly honor: opacity 0.22, #524d46 road dust / #3a3a3a smoke, fade out in 2.0s.
   */
  public spawn(opts: {
    x: number;
    y: number;
    z: number;
    vx?: number;
    vy?: number;
    vz?: number;
    startScale?: number;
    endScale?: number;
    color?: string;
    opacity?: number;
    maxLife?: number;
  }): void {
    // Prefer an inactive slot; otherwise recycle oldest slot cleanly via ring cursor
    let slot: SoftSmokeSpriteItem | undefined;
    for (let i = 0; i < this.items.length; i++) {
      if (!this.items[i].active) {
        slot = this.items[i];
        break;
      }
    }
    if (!slot) {
      slot = this.items[this.writeIdx % this.items.length];
      this.writeIdx++;
    }

    slot.active = true;
    slot.age = 0;
    slot.maxLife = Math.min(2.0, Math.max(0.25, opts.maxLife ?? 2.0));
    slot.maxOpacity = Math.min(0.22, Math.max(0.02, opts.opacity ?? 0.22));
    slot.vx = opts.vx ?? 0;
    slot.vy = opts.vy ?? 0.85;
    slot.vz = opts.vz ?? 0;
    slot.startScale = opts.startScale ?? 1.4;
    slot.endScale = opts.endScale ?? 4.2;
    slot.rotSpeed = (Math.random() - 0.5) * 0.45;

    slot.mat.color.set(opts.color ?? '#3a3a3a');
    slot.mat.opacity = 0;
    slot.mat.rotation = Math.random() * Math.PI * 2;
    slot.sprite.position.set(opts.x, opts.y, opts.z);
    slot.sprite.scale.set(slot.startScale, slot.startScale, 1);
    slot.sprite.visible = true;
  }

  public update(dt: number): void {
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (!it.active) continue;
      it.age += dt;
      if (it.age >= it.maxLife) {
        it.active = false;
        it.mat.opacity = 0;
        it.sprite.visible = false;
        continue;
      }
      const k = it.age / it.maxLife;
      // Gentle horizontal drag + steady upward drift
      it.vx *= Math.max(0, 1 - 1.35 * dt);
      it.vz *= Math.max(0, 1 - 1.35 * dt);
      it.vy = Math.max(0.45, it.vy * Math.max(0, 1 - 0.25 * dt));
      it.sprite.position.x += it.vx * dt;
      it.sprite.position.y += it.vy * dt;
      it.sprite.position.z += it.vz * dt;
      it.mat.rotation += it.rotSpeed * dt;

      // Slowly expand over lifetime
      const easeOut = 1 - Math.pow(1 - k, 2.0);
      const sc = it.startScale + (it.endScale - it.startScale) * easeOut;
      it.sprite.scale.set(sc, sc, 1);

      // Soft fade-in (first 12%), smooth fade to exact 0.0 by 2.0s
      const fadeIn = Math.min(1, k / 0.12);
      const fadeOut = Math.pow(1 - k, 1.35);
      it.mat.opacity = it.maxOpacity * fadeIn * fadeOut;
    }
  }

  public clear(): void {
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      it.active = false;
      it.mat.opacity = 0;
      it.sprite.visible = false;
      it.sprite.position.set(0, -999, 0);
    }
  }

  public dispose(): void {
    for (let i = 0; i < this.items.length; i++) {
      this.items[i].mat.dispose();
    }
    this.texture.dispose();
  }
}

export const ROAD_DUST_COLOR = '#524d46';
export const TACTICAL_SMOKE_COLOR = '#3a3a3a';
export const SMOKE_MAX_OPACITY = 0.22;
export const SMOKE_MAX_LIFE_SEC = 2.0;
