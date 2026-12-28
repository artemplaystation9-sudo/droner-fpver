import * as THREE from 'three';
import {createSeededRandom} from './utils';

export interface PBRMapSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap?: THREE.CanvasTexture;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

let _maxAnisotropy = 16;

/** Store the active WebGLRenderer's maximum supported anisotropy so all procedural road & ground textures stay razor-sharp at shallow angles. */
export function setMaxAnisotropy(value: number): void {
  if (Number.isFinite(value) && value >= 1) {
    _maxAnisotropy = value;
  }
}

export function getMaxAnisotropy(): number {
  return _maxAnisotropy;
}

export function applyMaxAnisotropy(
  tex: THREE.Texture | undefined | null,
  anisotropy = _maxAnisotropy,
): void {
  if (!tex) return;
  if (tex.anisotropy !== anisotropy) {
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
  }
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = _maxAnisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
}

export function disposePBRSet(set: PBRMapSet): void {
  set.map.dispose();
  set.bumpMap.dispose();
  set.roughnessMap.dispose();
  if (set.normalMap) set.normalMap.dispose();
}

/** Convert a grayscale heightfield canvas into a seamless tangent-space RGB normal map texture. */
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength = 2.6,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sampleH = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const hL = sampleH(x - 1, y);
      const hR = sampleH(x + 1, y);
      const hD = sampleH(x, y + 1);
      const hU = sampleH(x, y - 1);
      const nx = (hL - hR) * strength;
      const ny = (hD - hU) * strength;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      const idx = (y * w + x) * 4;
      dst[idx + 0] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  outCtx.putImageData(outImg, 0, 0);
  return finalizeTexture(outCanvas, repeatX, repeatY, false);
}

/**
 * High-resolution photorealistic forest floor PBR set:
 * damp dark loam, glossy mud puddles, dry golden grass blades, pine needles & stones.
 */
export function createForestFloorPBR(
  baseHex: string,
  accentHex: string,
  needleHex: string,
): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  const base = new THREE.Color(baseHex);
  const accent = new THREE.Color(accentHex);
  const needle = new THREE.Color(needleHex);
  const r0 = Math.round(base.r * 255);
  const g0 = Math.round(base.g * 255);
  const b0 = Math.round(base.b * 255);

  aCtx.fillStyle = `rgb(${r0},${g0},${b0})`;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e0e0e0'; // matte soil default
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(7301);

  // Damp soil & moss blotches (natural earthy contrast, never crushed near-black)
  for (let i = 0; i < 160; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 16 + rng() * 48;
    const isMud = rng() < 0.16;
    const c = isMud ? new THREE.Color('#47392b') : rng() > 0.42 ? accent : needle;
    const gr = aCtx.createRadialGradient(x, y, 2, x, y, rad);
    gr.addColorStop(
      0,
      `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${isMud ? 0.36 : 0.34})`,
    );
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = gr;
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();

    // Mud puddles sit lower (dark bump) & reflect sky (lower roughness)
    if (isMud) {
      const bGr = bCtx.createRadialGradient(x, y, 2, x, y, rad * 0.85);
      bGr.addColorStop(0, 'rgba(72,72,72,0.55)');
      bGr.addColorStop(1, 'rgba(128,128,128,0)');
      bCtx.fillStyle = bGr;
      bCtx.beginPath();
      bCtx.arc(x, y, rad * 0.85, 0, Math.PI * 2);
      bCtx.fill();

      const rGr = rCtx.createRadialGradient(x, y, 2, x, y, rad * 0.72);
      rGr.addColorStop(0, 'rgba(85,85,85,0.72)');
      rGr.addColorStop(1, 'rgba(224,224,224,0)');
      rCtx.fillStyle = rGr;
      rCtx.beginPath();
      rCtx.arc(x, y, rad * 0.72, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  // Dry grass tufts & pine needle litter
  for (let i = 0; i < 6500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const ang = rng() * Math.PI * 2;
    const len = 3 + rng() * 7;
    const dryGrass = rng() < 0.22;
    const d = (rng() - 0.5) * 42;
    aCtx.strokeStyle = dryGrass
      ? `rgba(${152 + (rng() - 0.5) * 32},${132 + (rng() - 0.5) * 26},${68 + (rng() - 0.5) * 20},0.55)`
      : `rgba(${Math.max(0, Math.min(255, r0 + d))},${Math.max(0, Math.min(255, g0 + d * 0.9))},${Math.max(0, Math.min(255, b0 + d * 0.6))},0.48)`;
    aCtx.lineWidth = dryGrass ? 1.2 : 0.9;
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    aCtx.stroke();

    bCtx.strokeStyle = 'rgba(215,215,215,0.45)';
    bCtx.lineWidth = 1;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    bCtx.stroke();
  }

  // Micro pebbles & soil grit
  for (let i = 0; i < 4200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 1 + rng() * 2.5;
    const dark = rng() > 0.45 ? -32 : 26;
    aCtx.fillStyle = `rgba(${Math.max(0, Math.min(255, r0 + dark))},${Math.max(0, Math.min(255, g0 + dark))},${Math.max(0, Math.min(255, b0 + dark * 0.7))},0.45)`;
    aCtx.fillRect(x, y, s, s);
    bCtx.fillStyle = dark > 0 ? 'rgba(235,235,235,0.5)' : 'rgba(65,65,65,0.4)';
    bCtx.fillRect(x, y, s, s);
  }

  return {
    map: finalizeTexture(albedoC, 42, 42, true),
    bumpMap: finalizeTexture(bumpC, 42, 42, false),
    roughnessMap: finalizeTexture(roughC, 42, 42, false),
  };
}

/**
 * Photorealistic brown mud & gravel forest dirt road PBR set:
 * rich damp brown earth, crushed gravel stones, twin recessed glossy wet tire ruts,
 * realistic puddle sheen (roughnessMap reflections) & raised muddy verge edges.
 */
export function createForestRoadPBR(): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  // Rich damp brown earth & gravel base
  aCtx.fillStyle = '#624830';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#8e8e8e';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dedede'; // matte dry soil default
  rCtx.fillRect(0, 0, size, size);

  // Soft overgrown grassy/muddy shoulder edges on left & right (mapped along U across 14m width)
  const drawVerge = (xStart: number, w: number, toRight: boolean) => {
    const gr = aCtx.createLinearGradient(
      toRight ? xStart : xStart + w,
      0,
      toRight ? xStart + w : xStart,
      0,
    );
    gr.addColorStop(0, 'rgba(56, 74, 34, 0.96)');
    gr.addColorStop(0.4, 'rgba(74, 58, 36, 0.85)');
    gr.addColorStop(1, 'rgba(98, 72, 48, 0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(xStart, 0, w, size);

    const bGr = bCtx.createLinearGradient(
      toRight ? xStart : xStart + w,
      0,
      toRight ? xStart + w : xStart,
      0,
    );
    bGr.addColorStop(0, 'rgba(180,180,180,0.85)');
    bGr.addColorStop(1, 'rgba(142,142,142,0)');
    bCtx.fillStyle = bGr;
    bCtx.fillRect(xStart, 0, w, size);
  };
  drawVerge(0, 78, true);
  drawVerge(size - 78, 78, false);

  // Four twin recessed dark wet mud tire ruts (two traffic lanes) running continuously lengthwise (V)
  const drawMudRut = (xStart: number, w: number, depth = 0.88) => {
    const gr = aCtx.createLinearGradient(xStart, 0, xStart + w, 0);
    gr.addColorStop(0, 'rgba(58, 40, 24, 0)');
    gr.addColorStop(0.32, `rgba(42, 28, 16, ${depth * 0.82})`);
    gr.addColorStop(0.5, `rgba(26, 18, 10, ${depth})`);
    gr.addColorStop(0.68, `rgba(42, 28, 16, ${depth * 0.82})`);
    gr.addColorStop(1, 'rgba(58, 40, 24, 0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(xStart, 0, w, size);

    const bGr = bCtx.createLinearGradient(xStart, 0, xStart + w, 0);
    bGr.addColorStop(0, 'rgba(142,142,142,0)');
    bGr.addColorStop(0.5, 'rgba(22,22,22,0.94)');
    bGr.addColorStop(1, 'rgba(142,142,142,0)');
    bCtx.fillStyle = bGr;
    bCtx.fillRect(xStart, 0, w, size);

    // Glistening wet mud reflection inside ruts (low roughness = dark in roughnessMap)
    const rGr = rCtx.createLinearGradient(xStart, 0, xStart + w, 0);
    rGr.addColorStop(0, 'rgba(222,222,222,0)');
    rGr.addColorStop(0.5, 'rgba(42,42,42,0.92)');
    rGr.addColorStop(1, 'rgba(222,222,222,0)');
    rCtx.fillStyle = rGr;
    rCtx.fillRect(xStart, 0, w, size);
  };
  drawMudRut(86, 68, 0.86);
  drawMudRut(168, 62, 0.72);
  drawMudRut(size - 230, 62, 0.72);
  drawMudRut(size - 154, 68, 0.86);

  // Subtle grassy-gravel crown ridge down center between opposing lanes
  const crownGr = aCtx.createLinearGradient(size / 2 - 44, 0, size / 2 + 44, 0);
  crownGr.addColorStop(0, 'rgba(98, 72, 48, 0)');
  crownGr.addColorStop(0.5, 'rgba(94, 92, 48, 0.62)');
  crownGr.addColorStop(1, 'rgba(98, 72, 48, 0)');
  aCtx.fillStyle = crownGr;
  aCtx.fillRect(size / 2 - 44, 0, 88, size);

  const rng = createSeededRandom(914);
  // Distinct glossy rain puddles inside the wheel ruts (sky-reflecting roughnessMap patches!)
  for (let i = 0; i < 36; i++) {
    const lane = rng() > 0.5 ? 122 : size - 122;
    const px = lane + (rng() - 0.5) * 46;
    const py = rng() * size;
    const pr = 16 + rng() * 32;

    const aGr = aCtx.createRadialGradient(px, py, 2, px, py, pr);
    aGr.addColorStop(0, 'rgba(38, 42, 44, 0.58)');
    aGr.addColorStop(0.65, 'rgba(42, 32, 22, 0.35)');
    aGr.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = aGr;
    aCtx.beginPath();
    aCtx.ellipse(px, py, Math.max(1, pr * 0.56), Math.max(1, pr * 1.45), 0, 0, Math.PI * 2);
    aCtx.fill();

    const rGr = rCtx.createRadialGradient(px, py, 2, px, py, pr);
    rGr.addColorStop(0, 'rgba(14,14,14,0.98)'); // mirror-wet water puddle
    rGr.addColorStop(0.7, 'rgba(36,36,36,0.75)');
    rGr.addColorStop(1, 'rgba(222,222,222,0)');
    rCtx.fillStyle = rGr;
    rCtx.beginPath();
    rCtx.ellipse(px, py, Math.max(1, pr * 0.58), Math.max(1, pr * 1.45), 0, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Crushed gravel pebbles & brown mud clods
  for (let i = 0; i < 8200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const onVerge = x < 58 || x > size - 58;
    const s = 1.2 + rng() * 3.0;
    const isLightGravel = rng() > 0.44;
    if (onVerge) {
      const g = 52 + Math.floor(rng() * 46);
      aCtx.fillStyle = `rgba(${Math.round(g * 0.78)},${g},${Math.round(g * 0.46)},0.52)`;
    } else if (isLightGravel) {
      const v = 104 + Math.floor(rng() * 62);
      aCtx.fillStyle = `rgba(${v},${Math.round(v * 0.84)},${Math.round(v * 0.64)},0.48)`;
    } else {
      const v = 44 + Math.floor(rng() * 36);
      aCtx.fillStyle = `rgba(${v},${Math.round(v * 0.72)},${Math.round(v * 0.46)},0.52)`;
    }
    aCtx.fillRect(x, y, s, s);
    bCtx.fillStyle = isLightGravel
      ? 'rgba(228,228,228,0.52)'
      : 'rgba(50,50,50,0.48)';
    bCtx.fillRect(x, y, s, s);
  }

  // Tire tread chevrons stamped lengthwise along outer wheel tracks
  bCtx.strokeStyle = 'rgba(18,18,18,0.6)';
  bCtx.lineWidth = 3;
  for (let y = 0; y < size; y += 20) {
    bCtx.beginPath();
    bCtx.moveTo(98, y);
    bCtx.lineTo(142, y + 9);
    bCtx.moveTo(size - 142, y + 9);
    bCtx.lineTo(size - 98, y);
    bCtx.stroke();
  }

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
  };
}

/** Realistic white birch bark texture with dark horizontal lenticel markings & mossy base. */
export function createBirchBarkTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const [canvas, ctx] = makeCanvas(w, h);
  ctx.fillStyle = '#e7e2d7';
  ctx.fillRect(0, 0, w, h);

  const rng = createSeededRandom(2811);
  // Subtle papery vertical grain
  for (let i = 0; i < 65; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.28)' : 'rgba(175,168,154,0.24)';
    ctx.fillRect(rng() * w, 0, 1 + rng() * 3, h);
  }
  // Classic black horizontal birch bark eyes & lenticels
  for (let i = 0; i < 60; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const lw = 8 + rng() * 28;
    const lh = 2 + rng() * 4.5;
    ctx.fillStyle = rng() > 0.3 ? 'rgba(34,32,28,0.88)' : 'rgba(72,68,60,0.7)';
    ctx.fillRect(x, y, lw, lh);
  }
  // Rough dark cracked bark near root base
  const gr = ctx.createLinearGradient(0, h, 0, h * 0.72);
  gr.addColorStop(0, 'rgba(38,34,28,0.92)');
  gr.addColorStop(1, 'rgba(38,34,28,0)');
  ctx.fillStyle = gr;
  ctx.fillRect(0, h * 0.72, w, h * 0.28);

  return finalizeTexture(canvas, 1, 1, true);
}

/** Semi-transparent woodland camouflage netting canopy texture for fuel/ammo depot. */
export function createCamoNetTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  const rng = createSeededRandom(3901);
  const colors = [
    'rgba(62, 82, 42, 0.88)',
    'rgba(86, 102, 54, 0.85)',
    'rgba(104, 92, 56, 0.82)',
    'rgba(42, 56, 30, 0.86)',
  ];
  for (let y = 0; y < size; y += 16) {
    for (let x = 0; x < size; x += 16) {
      if (rng() < 0.22) continue; // perforated camo cutouts letting sun peek through
      ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
      ctx.beginPath();
      ctx.ellipse(
        x + 8 + (rng() - 0.5) * 4,
        y + 8 + (rng() - 0.5) * 4,
        Math.max(1, 9 + rng() * 5),
        Math.max(1, 6 + rng() * 4),
        rng() * Math.PI,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Shimmering stream water texture with ripples & pebble tint. */
export function createStreamWaterTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#2d5c66';
  ctx.fillRect(0, 0, size, size);
  const rng = createSeededRandom(4421);
  for (let i = 0; i < 140; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rw = 6 + rng() * 18;
    const rh = 18 + rng() * 42;
    ctx.fillStyle = rng() > 0.4 ? 'rgba(130, 198, 214, 0.26)' : 'rgba(26, 62, 70, 0.34)';
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(1, rw), Math.max(1, rh), 0.12, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTexture(canvas, 3, 18, true);
}

/**
 * High-detail painted steel woodland/pixel camouflage armor PBR set:
 * olive-green, dark brown & tan camo patches, weld seams, raised steel rivets,
 * chipped bare steel edge wear (low roughness), rust runoff & wheel-line mud splatters.
 */
export function createArmorPBR(baseHex = '#4b5a3d'): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = baseHex;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  // Brushed armor steel baseline (~0.35 roughness -> 0.35 * 255 ≈ 89 = #595959)
  rCtx.fillStyle = '#595959';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(311);

  // Subtle horizontal brushed-steel micro-streaks across armor plates
  for (let y = 0; y < size; y += 2) {
    const shade = (rng() - 0.5) * 16;
    aCtx.fillStyle =
      shade > 0
        ? `rgba(210,218,210,${(shade / 16) * 0.045})`
        : `rgba(18,22,18,${(-shade / 16) * 0.055})`;
    aCtx.fillRect(0, y, size, 1.5);
    const rv = Math.max(66, Math.min(118, Math.round(89 + shade * 1.4)));
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, y, size, 1.5);
  }

  // Woodland organic blotches (dark brown, tan, deep forest green)
  const camoColors = ['#33281d', '#7c6a4b', '#2f4026', '#5c4b35', '#425233'];
  for (let i = 0; i < 48; i++) {
    const col = camoColors[Math.floor(rng() * camoColors.length)];
    aCtx.fillStyle = col;
    aCtx.globalAlpha = 0.72;
    aCtx.beginPath();
    const cx = rng() * size;
    const cy = rng() * size;
    aCtx.ellipse(
      cx,
      cy,
      Math.max(4, 28 + rng() * 68),
      Math.max(4, 18 + rng() * 44),
      rng() * Math.PI,
      0,
      Math.PI * 2,
    );
    aCtx.fill();
  }
  aCtx.globalAlpha = 1;

  // Digital pixel camouflage micro-blocks layered subtly along edges
  const cell = 16;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      if (rng() > 0.24) continue;
      aCtx.fillStyle = camoColors[Math.floor(rng() * camoColors.length)];
      aCtx.globalAlpha = 0.34;
      aCtx.fillRect(x, y, cell, cell);
    }
  }
  aCtx.globalAlpha = 1;

  // Heavy dried mud gradient + discrete mud splatter flecks climbing up from wheel line
  const mudGr = aCtx.createLinearGradient(0, size, 0, size * 0.54);
  mudGr.addColorStop(0, 'rgba(62,45,28,0.9)');
  mudGr.addColorStop(0.55, 'rgba(72,54,36,0.46)');
  mudGr.addColorStop(1, 'rgba(66,48,30,0)');
  aCtx.fillStyle = mudGr;
  aCtx.fillRect(0, 0, size, size);

  const mudRough = rCtx.createLinearGradient(0, size, 0, size * 0.54);
  mudRough.addColorStop(0, 'rgba(235,235,235,0.96)'); // matte dry mud (~0.92)
  mudRough.addColorStop(1, 'rgba(89,89,89,0)');
  rCtx.fillStyle = mudRough;
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 420; i++) {
    const mx = rng() * size;
    const my = size * 0.48 + rng() * size * 0.52;
    const mr = 1.5 + rng() * 5.2;
    aCtx.fillStyle = rng() > 0.4 ? 'rgba(54,38,24,0.72)' : 'rgba(84,64,42,0.62)';
    aCtx.beginPath();
    aCtx.arc(mx, my, Math.max(0.5, mr), 0, Math.PI * 2);
    aCtx.fill();
    bCtx.fillStyle = 'rgba(210,210,210,0.62)';
    bCtx.beginPath();
    bCtx.arc(mx, my, Math.max(0.5, mr), 0, Math.PI * 2);
    bCtx.fill();
    rCtx.fillStyle = 'rgba(240,240,240,0.82)';
    rCtx.beginPath();
    rCtx.arc(mx, my, Math.max(0.5, mr), 0, Math.PI * 2);
    rCtx.fill();
  }

  // Armor panel weld seams & hatch lines (deep recessed bump)
  aCtx.strokeStyle = 'rgba(10,14,9,0.62)';
  aCtx.lineWidth = 3.5;
  bCtx.strokeStyle = '#242424';
  bCtx.lineWidth = 4.5;
  [aCtx, bCtx].forEach((ctx) => {
    ctx.strokeRect(10, 10, size - 20, size - 20);
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.moveTo(size * 0.25, 0);
    ctx.lineTo(size * 0.25, size);
    ctx.moveTo(size * 0.75, 0);
    ctx.lineTo(size * 0.75, size);
    ctx.stroke();
  });

  // Rust streaks dripping from panel seams & rivets
  for (let i = 0; i < 42; i++) {
    const rx = rng() * size;
    const ry = rng() * size * 0.85;
    const h = 14 + rng() * 58;
    const gr = aCtx.createLinearGradient(rx, ry, rx, ry + h);
    gr.addColorStop(0, 'rgba(128, 52, 20, 0.56)');
    gr.addColorStop(1, 'rgba(92, 42, 18, 0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(rx - 2, ry, 3 + rng() * 5, h);
    rCtx.fillStyle = 'rgba(235,235,235,0.48)';
    rCtx.fillRect(rx - 2, ry, 4, h);
  }

  // Raised steel bolt rivets catching specular light
  for (let p = 24; p < size; p += 36) {
    [
      [p, 20],
      [p, size - 20],
      [20, p],
      [size - 20, p],
      [p, size / 2 - 12],
      [p, size / 2 + 12],
    ].forEach(([rx, ry]) => {
      aCtx.fillStyle = 'rgba(218,224,210,0.34)';
      aCtx.beginPath();
      aCtx.arc(rx, ry, 3.0, 0, Math.PI * 2);
      aCtx.fill();
      bCtx.fillStyle = '#f2f2f2';
      bCtx.beginPath();
      bCtx.arc(rx, ry, 3.6, 0, Math.PI * 2);
      bCtx.fill();
      rCtx.fillStyle = '#404040';
      rCtx.beginPath();
      rCtx.arc(rx, ry, 3.6, 0, Math.PI * 2);
      rCtx.fill();
    });
  }

  // Highlighted chipped bare-steel panel edges (realistic edge wear!)
  aCtx.strokeStyle = 'rgba(196,204,200,0.28)';
  aCtx.lineWidth = 2.0;
  rCtx.strokeStyle = '#2d2d2d'; // glossy exposed steel edge (~0.18 roughness)
  rCtx.lineWidth = 3.0;
  [aCtx, rCtx].forEach((ctx) => {
    ctx.strokeRect(13, 13, size - 26, size - 26);
    ctx.beginPath();
    ctx.moveTo(0, size / 2 - 2);
    ctx.lineTo(size, size / 2 - 2);
    ctx.moveTo(size / 2 + 2, 0);
    ctx.lineTo(size / 2 + 2, size);
    ctx.stroke();
  });

  // Bare metallic edge scratches (shiny low roughness!)
  for (let i = 0; i < 380; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const ang = rng() * Math.PI * 2;
    const len = 5 + rng() * 28;
    aCtx.strokeStyle = 'rgba(202,210,206,0.38)';
    aCtx.lineWidth = 1.1;
    aCtx.beginPath();
    aCtx.moveTo(sx, sy);
    aCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    aCtx.stroke();

    rCtx.strokeStyle = 'rgba(32,32,32,0.82)';
    rCtx.beginPath();
    rCtx.moveTo(sx, sy);
    rCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    rCtx.stroke();
  }

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
    normalMap: heightCanvasToNormalTexture(bumpC, 2.2, 1, 1),
  };
}

/** Winter white/slate/olive jagged camouflage armor PBR set with frost & mud grit. */
export function createWinterCamoArmorPBR(): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#d9e2ea';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#bcbcbc';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(319);
  const patches = ['#b8c6d4', '#4e5a4f', '#6b727a', '#ecf2f8'];
  for (let i = 0; i < 42; i++) {
    aCtx.fillStyle = patches[Math.floor(rng() * patches.length)];
    aCtx.globalAlpha = 0.72;
    aCtx.beginPath();
    aCtx.ellipse(
      rng() * size,
      rng() * size,
      Math.max(4, 24 + rng() * 64),
      Math.max(4, 16 + rng() * 42),
      rng() * Math.PI,
      0,
      Math.PI * 2,
    );
    aCtx.fill();
  }
  aCtx.globalAlpha = 1;

  // Seam lines & scuffs
  aCtx.strokeStyle = 'rgba(30,38,44,0.38)';
  aCtx.lineWidth = 3;
  bCtx.strokeStyle = '#303030';
  bCtx.lineWidth = 4;
  [aCtx, bCtx].forEach((ctx) => {
    ctx.strokeRect(12, 12, size - 24, size - 24);
    ctx.beginPath();
    ctx.moveTo(0, size / 2);
    ctx.lineTo(size, size / 2);
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.stroke();
  });
  for (let i = 0; i < 200; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    aCtx.fillStyle = 'rgba(54,48,40,0.28)';
    aCtx.fillRect(sx, sy, 2 + rng() * 5, 2 + rng() * 4);
    rCtx.fillStyle = 'rgba(52,52,52,0.5)';
    rCtx.fillRect(sx, sy, 3, 2);
  }
  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
    normalMap: heightCanvasToNormalTexture(bumpC, 2.0, 1, 1),
  };
}

/** Off-road heavy military tire tread PBR set with deep chevron lugs & mud grooves. */
export function createTireTreadPBR(): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#18181b';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#242424';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 24) {
    aCtx.fillStyle = '#26262a';
    bCtx.fillStyle = '#eaeaea';
    rCtx.fillStyle = '#9e9e9e';
    [aCtx, bCtx, rCtx].forEach((ctx) => {
      ctx.beginPath();
      ctx.moveTo(0, y + 6);
      ctx.lineTo(size * 0.46, y + 16);
      ctx.lineTo(size * 0.46, y + 26);
      ctx.lineTo(0, y + 16);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(size, y + 14);
      ctx.lineTo(size * 0.54, y + 24);
      ctx.lineTo(size * 0.54, y + 34);
      ctx.lineTo(size, y + 24);
      ctx.closePath();
      ctx.fill();
    });
    aCtx.fillStyle = 'rgba(72, 52, 34, 0.58)';
    aCtx.fillRect(0, y, size, 4);
  }
  return {
    map: finalizeTexture(albedoC, 1, 2, true),
    bumpMap: finalizeTexture(bumpC, 1, 2, false),
    roughnessMap: finalizeTexture(roughC, 1, 2, false),
  };
}

/** Dark segmented steel tank track belt texture with raised grousers & mud caking. */
export function createTrackBeltPBR(): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#1b1d1c';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#404040';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#c4c4c4';
  rCtx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 20) {
    aCtx.fillStyle = '#2d302e';
    aCtx.fillRect(8, y + 4, size - 16, 12);
    // Steel track cleat highlight
    aCtx.fillStyle = '#525754';
    aCtx.fillRect(14, y + 8, size - 28, 3);
    // Mud packed between track links
    aCtx.fillStyle = 'rgba(76, 56, 36, 0.65)';
    aCtx.fillRect(0, y, size, 4);

    bCtx.fillStyle = '#f0f0f0';
    bCtx.fillRect(8, y + 4, size - 16, 12);
    rCtx.fillStyle = '#686868';
    rCtx.fillRect(14, y + 8, size - 28, 3);
  }
  return {
    map: finalizeTexture(albedoC, 1, 4, true),
    bumpMap: finalizeTexture(bumpC, 1, 4, false),
    roughnessMap: finalizeTexture(roughC, 1, 4, false),
  };
}

/** 2x2 twill matte carbon-fiber weave PBR set for 7-inch FPV quadcopter plates & arms. */
export function createCarbonFiberPBR(): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const ix = x / cell;
      const iy = y / cell;
      // 2x2 twill diagonal weave phase
      const phase = (ix + iy) % 4;
      const isHorizontalFiber = phase < 2;

      if (isHorizontalFiber) {
        const gr = aCtx.createLinearGradient(x, y, x, y + cell);
        gr.addColorStop(0, '#111418');
        gr.addColorStop(0.5, '#2b313a');
        gr.addColorStop(1, '#111418');
        aCtx.fillStyle = gr;
        aCtx.fillRect(x, y, cell, cell);

        const bGr = bCtx.createLinearGradient(x, y, x, y + cell);
        bGr.addColorStop(0, '#585858');
        bGr.addColorStop(0.5, '#e6e6e6');
        bGr.addColorStop(1, '#585858');
        bCtx.fillStyle = bGr;
        bCtx.fillRect(x, y, cell, cell);

        rCtx.fillStyle = '#5c5c5c'; // subtle satin sheen on fiber crest
        rCtx.fillRect(x, y, cell, cell);
      } else {
        const gr = aCtx.createLinearGradient(x, y, x + cell, y);
        gr.addColorStop(0, '#0d1014');
        gr.addColorStop(0.5, '#1e232a');
        gr.addColorStop(1, '#0d1014');
        aCtx.fillStyle = gr;
        aCtx.fillRect(x, y, cell, cell);

        const bGr = bCtx.createLinearGradient(x, y, x + cell, y);
        bGr.addColorStop(0, '#444444');
        bGr.addColorStop(0.5, '#c2c2c2');
        bGr.addColorStop(1, '#444444');
        bCtx.fillStyle = bGr;
        bCtx.fillRect(x, y, cell, cell);

        rCtx.fillStyle = '#888888'; // matte cross-weave contrast
        rCtx.fillRect(x, y, cell, cell);
      }
    }
  }
  return {
    map: finalizeTexture(albedoC, 3, 3, true),
    bumpMap: finalizeTexture(bumpC, 3, 3, false),
    roughnessMap: finalizeTexture(roughC, 3, 3, false),
  };
}

/** Woodland combat uniform fabric camouflage texture for articulated 3D soldiers. */
export function createUniformCamoTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#475438';
  ctx.fillRect(0, 0, size, size);
  const rng = createSeededRandom(5512);
  const palette = ['#2d3822', '#6b5c42', '#3a462c', '#574a34', '#262d1e'];
  for (let i = 0; i < 110; i++) {
    ctx.fillStyle = palette[Math.floor(rng() * palette.length)];
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.ellipse(
      rng() * size,
      rng() * size,
      Math.max(3, 8 + rng() * 20),
      Math.max(3, 6 + rng() * 14),
      rng() * Math.PI,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return finalizeTexture(canvas, 1, 1, true);
}

/** Soft elliptical radial ambient occlusion contact shadow decal placed under wheels, tracks, boots & trenches. */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  const gr = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  gr.addColorStop(0, 'rgba(6, 9, 6, 0.78)');
  gr.addColorStop(0.55, 'rgba(8, 10, 7, 0.46)');
  gr.addColorStop(0.84, 'rgba(10, 12, 9, 0.14)');
  gr.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Rusted corrugated shipping container / hangar metal PBR set.
 */
export function createCorrugatedPBR(baseHex: string, rustAmount = 0.5): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  const base = new THREE.Color(baseHex);
  const r = Math.round(base.r * 255);
  const g = Math.round(base.g * 255);
  const b = Math.round(base.b * 255);
  aCtx.fillStyle = `rgb(${r},${g},${b})`;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#9e9e9e';
  rCtx.fillRect(0, 0, size, size);

  // Corrugated steel ribs (strong bump depth!)
  for (let x = 0; x < size; x += 24) {
    aCtx.fillStyle = 'rgba(255,255,255,0.09)';
    aCtx.fillRect(x, 0, 8, size);
    aCtx.fillStyle = 'rgba(0,0,0,0.22)';
    aCtx.fillRect(x + 12, 0, 10, size);

    const bGr = bCtx.createLinearGradient(x, 0, x + 24, 0);
    bGr.addColorStop(0, '#c8c8c8');
    bGr.addColorStop(0.5, '#ffffff');
    bGr.addColorStop(0.55, '#2b2b2b');
    bGr.addColorStop(1, '#585858');
    bCtx.fillStyle = bGr;
    bCtx.fillRect(x, 0, 24, size);
  }

  const rng = createSeededRandom(402);
  // Heavy oxidation rust blotches & runoff
  for (let i = 0; i < Math.round(90 * rustAmount); i++) {
    const rx = rng() * size;
    const ry = rng() * size;
    const rad = 12 + rng() * 38;
    const gr = aCtx.createRadialGradient(rx, ry, 2, rx, ry, rad);
    gr.addColorStop(0, 'rgba(130, 52, 20, 0.72)');
    gr.addColorStop(0.6, 'rgba(92, 42, 18, 0.38)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = gr;
    aCtx.beginPath();
    aCtx.arc(rx, ry, rad, 0, Math.PI * 2);
    aCtx.fill();

    // Rust is rough/matte
    const rGr = rCtx.createRadialGradient(rx, ry, 2, rx, ry, rad);
    rGr.addColorStop(0, 'rgba(242,242,242,0.85)');
    rGr.addColorStop(1, 'rgba(158,158,158,0)');
    rCtx.fillStyle = rGr;
    rCtx.beginPath();
    rCtx.arc(rx, ry, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Mud & algae climb near ground line
  const gr = aCtx.createLinearGradient(0, size, 0, size * 0.56);
  gr.addColorStop(0, 'rgba(48,38,24,0.68)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  aCtx.fillStyle = gr;
  aCtx.fillRect(0, 0, size, size);

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
  };
}

/**
 * Weathered concrete PBR set: cracks, water stains, tie holes, moss base & hazard band.
 */
export function createConcreteWallPBR(): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#8b8f91';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e5e5e5';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(519);
  // Concrete aggregate pores & stains
  for (let i = 0; i < 6500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 98 + Math.floor(rng() * 68);
    aCtx.fillStyle = `rgba(${v},${v + 2},${v + 3},0.35)`;
    aCtx.fillRect(x, y, 2 + rng() * 2, 2 + rng() * 2);
    bCtx.fillStyle = v > 130 ? 'rgba(185,185,185,0.4)' : 'rgba(55,55,55,0.45)';
    bCtx.fillRect(x, y, 2, 2);
  }
  // Vertical rain runoff & rust streaks
  for (let i = 0; i < 36; i++) {
    const sx = rng() * size;
    const gr = aCtx.createLinearGradient(sx, 0, sx, size);
    gr.addColorStop(0, 'rgba(42,38,32,0.45)');
    gr.addColorStop(0.7, 'rgba(42,38,32,0.12)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(sx, 0, 5 + rng() * 14, size * (0.4 + rng() * 0.6));
  }
  // Hairline concrete cracks
  for (let i = 0; i < 18; i++) {
    let cx = rng() * size;
    let cy = rng() * size;
    aCtx.strokeStyle = 'rgba(28,28,28,0.6)';
    aCtx.lineWidth = 1.6;
    bCtx.strokeStyle = '#181818';
    bCtx.lineWidth = 2.4;
    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(cx, cy);
    bCtx.moveTo(cx, cy);
    for (let s = 0; s < 6; s++) {
      cx += (rng() - 0.5) * 44;
      cy += rng() * 38;
      aCtx.lineTo(cx, cy);
      bCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
    bCtx.stroke();
  }
  // Form-tie recessed holes
  for (let x = 64; x < size; x += 128) {
    for (let y = 140; y < size - 80; y += 128) {
      aCtx.fillStyle = '#383a3b';
      aCtx.beginPath();
      aCtx.arc(x, y, 5, 0, Math.PI * 2);
      aCtx.fill();
      bCtx.fillStyle = '#121212';
      bCtx.beginPath();
      bCtx.arc(x, y, 6, 0, Math.PI * 2);
      bCtx.fill();
    }
  }
  // Moss & mud creeping up base
  const gr = aCtx.createLinearGradient(0, size, 0, size * 0.62);
  gr.addColorStop(0, 'rgba(42,54,28,0.68)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  aCtx.fillStyle = gr;
  aCtx.fillRect(0, 0, size, size);

  // Weathered hazard chevron band
  aCtx.save();
  aCtx.beginPath();
  aCtx.rect(0, 32, size, 58);
  aCtx.clip();
  aCtx.fillStyle = '#d9930e';
  aCtx.fillRect(0, 32, size, 58);
  aCtx.fillStyle = '#1b1d1f';
  for (let x = -60; x < size + 60; x += 68) {
    aCtx.beginPath();
    aCtx.moveTo(x, 32);
    aCtx.lineTo(x + 34, 32);
    aCtx.lineTo(x + 4, 90);
    aCtx.lineTo(x - 30, 90);
    aCtx.closePath();
    aCtx.fill();
  }
  // Chipped paint noise over stripes
  for (let i = 0; i < 420; i++) {
    aCtx.fillStyle = 'rgba(139,143,145,0.45)';
    aCtx.fillRect(rng() * size, 32 + rng() * 58, 4 + rng() * 6, 3 + rng() * 5);
  }
  aCtx.restore();

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
  };
}

/** Military wooden crate PBR set with plank seams, grain, nails & corner braces. */
export function createCratePBR(): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#7e5932';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e0e0e0';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(612);
  for (let y = 0; y < size; y += 64) {
    aCtx.fillStyle = y % 128 === 0 ? 'rgba(255,235,200,0.06)' : 'rgba(30,16,6,0.1)';
    aCtx.fillRect(0, y, size, 60);
    aCtx.fillStyle = 'rgba(18,10,4,0.52)';
    aCtx.fillRect(0, y + 60, size, 4);
    bCtx.fillStyle = '#242424';
    bCtx.fillRect(0, y + 59, size, 5);
    // Fine wood grain lines
    for (let g = 0; g < 14; g++) {
      aCtx.strokeStyle = `rgba(42,26,12,${0.12 + rng() * 0.14})`;
      aCtx.lineWidth = 1.4;
      const gy = y + rng() * 58;
      aCtx.beginPath();
      aCtx.moveTo(0, gy);
      aCtx.lineTo(size, gy + (rng() - 0.5) * 6);
      aCtx.stroke();
    }
  }
  // Raised wood frame & diagonal brace
  aCtx.strokeStyle = '#573c20';
  aCtx.lineWidth = 36;
  aCtx.strokeRect(18, 18, size - 36, size - 36);
  bCtx.strokeStyle = '#d8d8d8';
  bCtx.lineWidth = 36;
  bCtx.strokeRect(18, 18, size - 36, size - 36);

  aCtx.lineWidth = 26;
  bCtx.lineWidth = 26;
  aCtx.beginPath();
  aCtx.moveTo(28, 28);
  aCtx.lineTo(size - 28, size - 28);
  aCtx.stroke();
  bCtx.beginPath();
  bCtx.moveTo(28, 28);
  bCtx.lineTo(size - 28, size - 28);
  bCtx.stroke();

  // Yellow weathered military stencil markings
  aCtx.fillStyle = 'rgba(232,188,62,0.55)';
  aCtx.fillRect(72, 92, 118, 20);
  aCtx.fillRect(72, 124, 72, 14);
  aCtx.fillRect(320, 360, 108, 18);

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
  };
}

/** Granular moss-dusted rock PBR set. */
export function createRockPBR(baseHex = '#626861'): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);
  const base = new THREE.Color(baseHex);
  const r0 = Math.round(base.r * 255);
  const g0 = Math.round(base.g * 255);
  const b0 = Math.round(base.b * 255);

  aCtx.fillStyle = `rgb(${r0},${g0},${b0})`;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#eaeaea';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(822);
  for (let i = 0; i < 3800; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 1 + rng() * 4;
    const d = (rng() - 0.5) * 60;
    aCtx.fillStyle = `rgba(${Math.max(0, Math.min(255, r0 + d))},${Math.max(0, Math.min(255, g0 + d))},${Math.max(0, Math.min(255, b0 + d))},0.48)`;
    aCtx.fillRect(x, y, s, s);
    bCtx.fillStyle = d > 0 ? 'rgba(225,225,225,0.5)' : 'rgba(42,42,42,0.5)';
    bCtx.fillRect(x, y, s, s);
  }
  // Subtle green lichen spots
  for (let i = 0; i < 28; i++) {
    aCtx.fillStyle = 'rgba(72,96,52,0.32)';
    aCtx.beginPath();
    aCtx.arc(rng() * size, rng() * size, 6 + rng() * 14, 0, Math.PI * 2);
    aCtx.fill();
  }

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
  };
}

/** Gloomy overcast Eastern European sky dome with layered grey-blue stratus clouds & diffused sun glow. */
export function createSkyDomeTexture(
  zenithHex: string,
  horizonHex: string,
  sunHex: string,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const [canvas, ctx] = makeCanvas(w, h);
  const gr = ctx.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, zenithHex);
  gr.addColorStop(0.36, horizonHex);
  gr.addColorStop(0.55, horizonHex);
  gr.addColorStop(0.68, '#4a5049');
  gr.addColorStop(1, '#2f332e');
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, w, h);

  // Heavy layered overcast stratus & nimbostratus cloud deck
  const rng = createSeededRandom(204);
  for (let i = 0; i < 115; i++) {
    const cx = rng() * w;
    const cy = 12 + rng() * (h * 0.44);
    const rw = 64 + rng() * 165;
    const rh = 12 + rng() * 34;
    const isDarkUnder = rng() < 0.56;
    ctx.fillStyle = isDarkUnder
      ? `rgba(74, 84, 96, ${0.14 + rng() * 0.16})`
      : `rgba(182, 192, 200, ${0.1 + rng() * 0.14})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy + (isDarkUnder ? 5 : 0), rw, rh, (rng() - 0.5) * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  // Broad, soft diffused sun break behind thick overcast cloud cover
  const sx = w * 0.68;
  const sy = h * 0.34;
  const sunGr = ctx.createRadialGradient(sx, sy, 8, sx, sy, 210);
  sunGr.addColorStop(0, sunHex);
  sunGr.addColorStop(0.24, 'rgba(216, 224, 232, 0.28)');
  sunGr.addColorStop(0.6, 'rgba(154, 167, 178, 0.12)');
  sunGr.addColorStop(1, 'rgba(154, 167, 178, 0)');
  ctx.fillStyle = sunGr;
  ctx.beginPath();
  ctx.arc(sx, sy, 210, 0, Math.PI * 2);
  ctx.fill();

  return finalizeTexture(canvas, 1, 1, true);
}

/** Scorched blast crater ground decal texture. */
export function createCraterTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const gr = ctx.createRadialGradient(128, 128, 10, 128, 128, 124);
  gr.addColorStop(0, 'rgba(14,11,8,0.94)');
  gr.addColorStop(0.42, 'rgba(38,28,18,0.72)');
  gr.addColorStop(0.76, 'rgba(62,45,28,0.32)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, size, size);
  return finalizeTexture(canvas, 1, 1, true);
}

/**
 * Soft transparent radial gradient texture for vehicle tire dust puffs.
 * Fades smoothly from a diffuse core to 0 alpha at the edges (no hard shapes).
 */
export function createSoftDustTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  // Soft primary radial cloud fading smoothly to zero alpha at radius 62
  const baseGr = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  baseGr.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
  baseGr.addColorStop(0.32, 'rgba(255, 255, 255, 0.62)');
  baseGr.addColorStop(0.64, 'rgba(255, 255, 255, 0.22)');
  baseGr.addColorStop(0.88, 'rgba(255, 255, 255, 0.04)');
  baseGr.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = baseGr;
  ctx.fillRect(0, 0, size, size);

  // Subtle overlapping wispy lobes for natural billowing tire dust silhouette
  const rng = createSeededRandom(7731);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + rng() * 0.6;
    const dist = 10 + rng() * 14;
    const cx = 64 + Math.cos(ang) * dist;
    const cy = 64 + Math.sin(ang) * dist;
    const rad = Math.max(12, 22 + rng() * 14);
    const lGr = ctx.createRadialGradient(cx, cy, 2, cx, cy, rad);
    lGr.addColorStop(0.0, 'rgba(255, 255, 255, 0.28)');
    lGr.addColorStop(0.65, 'rgba(255, 255, 255, 0.08)');
    lGr.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = lGr;
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Weathered brushed metal PBR set for the cylindrical nose pod visible at the bottom of the frame.
 */
export function createWeatheredCylinderPBR(): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  // Dark olive-slate weathered steel base
  aCtx.fillStyle = '#4e544d';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#a8a8a8';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(1207);

  // Machined lathe brushing lines around cylinder
  for (let y = 0; y < size; y += 2) {
    const d = (rng() - 0.5) * 26;
    aCtx.fillStyle = `rgba(${Math.round(78 + d)},${Math.round(84 + d)},${Math.round(77 + d)},0.38)`;
    aCtx.fillRect(0, y, size, 1.6);
    bCtx.fillStyle = d > 0 ? 'rgba(175,175,175,0.28)' : 'rgba(92,92,92,0.28)';
    bCtx.fillRect(0, y, size, 1.2);
  }

  // Subtle grime & oxidation blotches
  for (let i = 0; i < 65; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 14 + rng() * 42;
    const gr = aCtx.createRadialGradient(x, y, 2, x, y, rad);
    gr.addColorStop(0, rng() > 0.45 ? 'rgba(92,52,26,0.42)' : 'rgba(32,34,30,0.48)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = gr;
    aCtx.beginPath();
    aCtx.arc(x, y, rad, 0, Math.PI * 2);
    aCtx.fill();

    const rGr = rCtx.createRadialGradient(x, y, 2, x, y, rad);
    rGr.addColorStop(0, 'rgba(232,232,232,0.7)');
    rGr.addColorStop(1, 'rgba(168,168,168,0)');
    rCtx.fillStyle = rGr;
    rCtx.beginPath();
    rCtx.arc(x, y, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Two recessed circumferential weld seams
  [168, 344].forEach((sy) => {
    aCtx.fillStyle = 'rgba(26,28,24,0.72)';
    aCtx.fillRect(0, sy - 4, size, 8);
    bCtx.fillStyle = '#323232';
    bCtx.fillRect(0, sy - 5, size, 10);
  });

  // Subtle faded industrial stencil band
  aCtx.fillStyle = 'rgba(218, 178, 86, 0.36)';
  aCtx.fillRect(0, 232, size, 16);
  aCtx.fillRect(0, 256, size, 6);

  // Fine metallic edge scuffs
  for (let i = 0; i < 280; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const len = 6 + rng() * 28;
    const ang = (rng() - 0.5) * 0.6;
    aCtx.strokeStyle = 'rgba(182,188,182,0.34)';
    aCtx.lineWidth = 1;
    aCtx.beginPath();
    aCtx.moveTo(sx, sy);
    aCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    aCtx.stroke();
    rCtx.strokeStyle = 'rgba(42,42,42,0.75)';
    rCtx.beginPath();
    rCtx.moveTo(sx, sy);
    rCtx.lineTo(sx + Math.cos(ang) * len, sy + Math.sin(ang) * len);
    rCtx.stroke();
  }

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
  };
}

/**
 * Semi-transparent woven wire mesh canopy texture for anti-drone protection nets (cope cages).
 */
export function createMeshNetTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(38, 44, 42, 0.92)';
  ctx.lineWidth = 3.5;
  const step = 24;
  for (let i = -size; i < size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, size);
    ctx.lineTo(i + size, 0);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(210, 218, 212, 0.42)';
  ctx.lineWidth = 1.2;
  for (let i = -size; i < size * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i + 1.5, 0);
    ctx.lineTo(i + size + 1.5, size);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 4);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Winter matte snowfield PBR set (roughness ~0.9) with wind-sculpted drifts & subtle frost sparkle. */
export function createSnowTerrainPBR(): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#e5edf5';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e6e6e6'; // ~0.90 roughness
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(8401);
  // Soft cool-blue wind snowdrifts
  for (let i = 0; i < 120; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = 28 + rng() * 68;
    const ry = 14 + rng() * 34;
    const gr = aCtx.createRadialGradient(x, y, 2, x, y, rx);
    gr.addColorStop(0, rng() > 0.4 ? 'rgba(182,202,222,0.42)' : 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(229,237,245,0)');
    aCtx.fillStyle = gr;
    aCtx.beginPath();
    aCtx.ellipse(x, y, Math.max(1, rx), Math.max(1, ry), rng() * 0.4, 0, Math.PI * 2);
    aCtx.fill();

    const bGr = bCtx.createRadialGradient(x, y, 2, x, y, rx * 0.85);
    bGr.addColorStop(0, rng() > 0.5 ? 'rgba(190,190,190,0.48)' : 'rgba(92,92,92,0.42)');
    bGr.addColorStop(1, 'rgba(128,128,128,0)');
    bCtx.fillStyle = bGr;
    bCtx.beginPath();
    bCtx.ellipse(x, y, Math.max(1, rx * 0.85), Math.max(1, ry * 0.85), 0.15, 0, Math.PI * 2);
    bCtx.fill();
  }
  // Fine snow crystal grain
  for (let i = 0; i < 4200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const bright = rng() > 0.35;
    aCtx.fillStyle = bright ? 'rgba(255,255,255,0.5)' : 'rgba(170,188,208,0.28)';
    aCtx.fillRect(x, y, 2, 2);
    if (rng() < 0.08) {
      rCtx.fillStyle = 'rgba(120,120,120,0.45)';
      rCtx.fillRect(x, y, 2, 2);
    }
  }
  return {
    map: finalizeTexture(albedoC, 42, 42, true),
    bumpMap: finalizeTexture(bumpC, 42, 42, false),
    roughnessMap: finalizeTexture(roughC, 42, 42, false),
  };
}

/** Dark frozen winter asphalt road PBR set with slushy ruts, ice sheen & white snowbank edges. */
export function createWinterAsphaltRoadPBR(): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#2d333b';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#8a8a8a';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#9a9a9a';
  rCtx.fillRect(0, 0, size, size);

  // White plowed snowbank shoulders along left & right edges
  const drawSnowBank = (xStart: number, w: number, toRight: boolean) => {
    const gr = aCtx.createLinearGradient(
      toRight ? xStart : xStart + w,
      0,
      toRight ? xStart + w : xStart,
      0,
    );
    gr.addColorStop(0, 'rgba(232, 240, 248, 0.98)');
    gr.addColorStop(0.55, 'rgba(190, 206, 222, 0.88)');
    gr.addColorStop(1, 'rgba(45, 51, 59, 0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(xStart, 0, w, size);
  };
  drawSnowBank(0, 92, true);
  drawSnowBank(size - 92, 92, false);

  // Glossy black-ice tire tracks
  [124, size - 124].forEach((cx) => {
    const rGr = rCtx.createLinearGradient(cx - 42, 0, cx + 42, 0);
    rGr.addColorStop(0, 'rgba(160,160,160,0)');
    rGr.addColorStop(0.5, 'rgba(32,32,32,0.92)');
    rGr.addColorStop(1, 'rgba(160,160,160,0)');
    rCtx.fillStyle = rGr;
    rCtx.fillRect(cx - 42, 0, 84, size);

    aCtx.fillStyle = 'rgba(20, 24, 30, 0.65)';
    aCtx.fillRect(cx - 24, 0, 48, size);
  });

  // Faded icy center median stripe
  aCtx.fillStyle = 'rgba(208, 220, 232, 0.35)';
  for (let y = 16; y < size; y += 64) {
    aCtx.fillRect(size / 2 - 4, y, 8, 36);
  }

  const rng = createSeededRandom(8611);
  for (let i = 0; i < 4200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 1 + rng() * 2.6;
    aCtx.fillStyle = rng() > 0.72 ? 'rgba(215,228,240,0.22)' : 'rgba(18,22,28,0.35)';
    aCtx.fillRect(x, y, s, s);
    bCtx.fillStyle = rng() > 0.5 ? 'rgba(200,200,200,0.35)' : 'rgba(48,48,48,0.35)';
    bCtx.fillRect(x, y, s, s);
  }

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
  };
}

/** Cracked pale-cyan frozen river ice surface texture. */
export function createFrozenRiverTexture(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.fillStyle = '#9ec4d6';
  ctx.fillRect(0, 0, size, size);
  const rng = createSeededRandom(8744);
  for (let i = 0; i < 65; i++) {
    ctx.fillStyle = rng() > 0.45 ? 'rgba(224,242,254,0.38)' : 'rgba(110,152,176,0.34)';
    ctx.beginPath();
    ctx.ellipse(rng() * size, rng() * size, 12 + rng() * 28, 18 + rng() * 44, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(240,249,255,0.68)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 16; i++) {
    let x = rng() * size;
    let y = rng() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rng() - 0.5) * 44;
      y += (rng() - 0.5) * 44;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return finalizeTexture(canvas, 3, 18, true);
}

/** Cracked industrial asphalt / concrete apron PBR set with grime & oil patches. */
export function createIndustrialGroundPBR(): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#5c6062';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#cfcfcf';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(9102);
  // Concrete slab expansion joints
  aCtx.strokeStyle = 'rgba(32,34,36,0.55)';
  aCtx.lineWidth = 2;
  bCtx.strokeStyle = '#303030';
  bCtx.lineWidth = 3;
  for (let p = 0; p < size; p += 128) {
    aCtx.beginPath();
    aCtx.moveTo(p, 0);
    aCtx.lineTo(p, size);
    aCtx.moveTo(0, p);
    aCtx.lineTo(size, p);
    aCtx.stroke();
    bCtx.beginPath();
    bCtx.moveTo(p, 0);
    bCtx.lineTo(p, size);
    bCtx.moveTo(0, p);
    bCtx.lineTo(size, p);
    bCtx.stroke();
  }
  // Dust patches, oil stains & rubble grit
  for (let i = 0; i < 85; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 14 + rng() * 44;
    const isOil = rng() < 0.22;
    const gr = aCtx.createRadialGradient(x, y, 2, x, y, r);
    gr.addColorStop(0, isOil ? 'rgba(26,28,30,0.48)' : 'rgba(116,106,92,0.34)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = gr;
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();
    if (isOil) {
      rCtx.fillStyle = 'rgba(54,54,54,0.65)';
      rCtx.beginPath();
      rCtx.arc(x, y, r * 0.7, 0, Math.PI * 2);
      rCtx.fill();
    }
  }
  for (let i = 0; i < 5200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 72 + Math.floor(rng() * 58);
    aCtx.fillStyle = `rgba(${v},${v},${v - 2},0.34)`;
    aCtx.fillRect(x, y, 2, 2);
    bCtx.fillStyle = v > 100 ? 'rgba(195,195,195,0.4)' : 'rgba(55,55,55,0.4)';
    bCtx.fillRect(x, y, 2, 2);
  }
  return {
    map: finalizeTexture(albedoC, 42, 42, true),
    bumpMap: finalizeTexture(bumpC, 42, 42, false),
    roughnessMap: finalizeTexture(roughC, 42, 42, false),
  };
}

/** Weathered red-brown industrial brick wall PBR set (512x512) with deep mortar relief, grit & dark ground grime. */
export function createBrickWallPBR(): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#8b8f91'; // weathered mortar base
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#242424'; // deeply recessed mortar
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#efefef'; // rough matte masonry (~0.94)
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(9288);
  const rows = 20;
  const cols = 10;
  const bh = size / rows;
  const bw = size / cols;
  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : bw * 0.5;
    for (let c = -1; c <= cols; c++) {
      const bx = c * bw + offset;
      const by = r * bh;
      const shade = (rng() - 0.5) * 42;
      const rr = Math.max(58, Math.min(185, Math.round(138 + shade)));
      const gg = Math.max(36, Math.min(125, Math.round(68 + shade * 0.55)));
      const bb = Math.max(28, Math.min(105, Math.round(52 + shade * 0.45)));
      aCtx.fillStyle = `rgb(${rr},${gg},${bb})`;
      aCtx.fillRect(bx + 2, by + 2, bw - 4, bh - 4);
      const bVal = Math.round(182 + rng() * 56);
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fillRect(bx + 2, by + 2, bw - 4, bh - 4);
      for (let sp = 0; sp < 4; sp++) {
        aCtx.fillStyle = rng() > 0.5 ? 'rgba(30,22,18,0.22)' : 'rgba(205,180,158,0.14)';
        aCtx.fillRect(bx + 4 + rng() * (bw - 10), by + 4 + rng() * (bh - 10), 4, 3);
      }
      const rVal = Math.round(218 + rng() * 30);
      rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rCtx.fillRect(bx + 2, by + 2, bw - 4, bh - 4);
    }
  }
  // Vertical damp rain streaks from roof eaves
  for (let i = 0; i < 36; i++) {
    const sx = rng() * size;
    const gr = aCtx.createLinearGradient(sx, 0, sx, size * (0.35 + rng() * 0.55));
    gr.addColorStop(0, 'rgba(28,24,20,0.46)');
    gr.addColorStop(1, 'rgba(28,24,20,0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(sx, 0, 5 + rng() * 16, size);
  }
  // Heavy dark ground grime & damp moss rising up bottom 44%
  const grime = aCtx.createLinearGradient(0, size, 0, size * 0.56);
  grime.addColorStop(0, 'rgba(20,20,16,0.82)');
  grime.addColorStop(0.55, 'rgba(36,34,26,0.42)');
  grime.addColorStop(1, 'rgba(0,0,0,0)');
  aCtx.fillStyle = grime;
  aCtx.fillRect(0, 0, size, size);

  return {
    map: finalizeTexture(albedoC, 2, 2, true),
    bumpMap: finalizeTexture(bumpC, 2, 2, false),
    roughnessMap: finalizeTexture(roughC, 2, 2, false),
    normalMap: heightCanvasToNormalTexture(bumpC, 3.0, 2, 2),
  };
}

/** Seamless procedural water ripple normal map for animated reflective stream & road puddles. */
export function createWaterNormalMap(): THREE.CanvasTexture {
  const size = 256;
  const [canvas, ctx] = makeCanvas(size, size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      // Layered seamless directional ripple gradients (df/dx, df/dy)
      const dx =
        Math.cos(u * 4 + v * 2) * 0.28 +
        Math.cos(u * 7 - v * 5) * 0.16 +
        Math.sin(u * 11 + v * 9) * 0.09;
      const dy =
        Math.sin(u * 4 + v * 2) * 0.22 -
        Math.cos(u * 7 - v * 5) * 0.18 +
        Math.cos(u * 9 - v * 12) * 0.1;
      const nx = dx;
      const ny = dy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      const idx = (y * size + x) * 4;
      d[idx + 0] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 16);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

/** Dark persistent dual mud tire track / skid mark decal texture. */
export function createMudTrackTexture(): THREE.CanvasTexture {
  const size = 128;
  const [canvas, ctx] = makeCanvas(size, size);
  ctx.clearRect(0, 0, size, size);
  const drawStrip = (x: number, w: number) => {
    const gr = ctx.createLinearGradient(x, 0, x + w, 0);
    gr.addColorStop(0, 'rgba(30,20,12,0)');
    gr.addColorStop(0.25, 'rgba(26,18,10,0.68)');
    gr.addColorStop(0.75, 'rgba(26,18,10,0.68)');
    gr.addColorStop(1, 'rgba(30,20,12,0)');
    ctx.fillStyle = gr;
    ctx.fillRect(x, 0, w, size);
    // Tread chevrons
    ctx.fillStyle = 'rgba(14,10,6,0.58)';
    for (let y = 0; y < size; y += 16) {
      ctx.fillRect(x + 2, y, w - 4, 5);
    }
  };
  drawStrip(14, 24);
  drawStrip(size - 38, 24);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Weathered post-Soviet peeling plaster/stucco over damp masonry PBR set for village houses. */
export function createWeatheredPlasterPBR(baseHex = '#9e9788'): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = baseHex;
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#ececec';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(6104);
  // Damp grime patches & peeled plaster spots revealing bare brick underneath
  for (let i = 0; i < 48; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rad = 10 + rng() * 34;
    if (rng() < 0.24) {
      // Exposed chipped brick patch beneath flaking stucco
      aCtx.fillStyle = 'rgba(116, 68, 56, 0.72)';
      aCtx.beginPath();
      aCtx.ellipse(x, y, rad * 0.85, rad * 0.55, rng() * Math.PI, 0, Math.PI * 2);
      aCtx.fill();
      bCtx.fillStyle = 'rgba(42, 42, 42, 0.72)';
      bCtx.beginPath();
      bCtx.ellipse(x, y, rad * 0.85, rad * 0.55, rng() * Math.PI, 0, Math.PI * 2);
      bCtx.fill();
    } else {
      const gr = aCtx.createRadialGradient(x, y, 2, x, y, rad);
      gr.addColorStop(0, rng() > 0.5 ? 'rgba(66,64,56,0.34)' : 'rgba(130,124,112,0.28)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      aCtx.fillStyle = gr;
      aCtx.beginPath();
      aCtx.arc(x, y, rad, 0, Math.PI * 2);
      aCtx.fill();
    }
  }
  // Vertical rain drips beneath eaves
  for (let i = 0; i < 28; i++) {
    const sx = rng() * size;
    const gr = aCtx.createLinearGradient(sx, 0, sx, size * (0.4 + rng() * 0.55));
    gr.addColorStop(0, 'rgba(44,44,40,0.48)');
    gr.addColorStop(1, 'rgba(44,44,40,0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(sx, 0, 3 + rng() * 8, size);
  }
  // Fine stucco grain & damp moss creeping near foundation
  for (let i = 0; i < 2800; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const dark = rng() > 0.5;
    aCtx.fillStyle = dark ? 'rgba(48,46,42,0.24)' : 'rgba(218,212,202,0.2)';
    aCtx.fillRect(x, y, 2, 2);
    bCtx.fillStyle = dark ? 'rgba(68,68,68,0.4)' : 'rgba(205,205,205,0.4)';
    bCtx.fillRect(x, y, 2, 2);
  }
  const baseGr = aCtx.createLinearGradient(0, size, 0, size * 0.68);
  baseGr.addColorStop(0, 'rgba(46, 52, 38, 0.78)');
  baseGr.addColorStop(1, 'rgba(46, 52, 38, 0)');
  aCtx.fillStyle = baseGr;
  aCtx.fillRect(0, 0, size, size);

  return {
    map: finalizeTexture(albedoC, 2, 1, true),
    bumpMap: finalizeTexture(bumpC, 2, 1, false),
    roughnessMap: finalizeTexture(roughC, 2, 1, false),
  };
}

/** Corrugated grey-green asbestos-cement ("shifer") village roof slate PBR set with moss patches. */
export function createSlateRoofPBR(): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#5c6163';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, size, size);

  // Corrugated wave ribs
  for (let x = 0; x < size; x += 16) {
    aCtx.fillStyle = 'rgba(220,226,228,0.12)';
    aCtx.fillRect(x, 0, 6, size);
    aCtx.fillStyle = 'rgba(24,26,28,0.28)';
    aCtx.fillRect(x + 8, 0, 6, size);
    const bGr = bCtx.createLinearGradient(x, 0, x + 16, 0);
    bGr.addColorStop(0, '#c8c8c8');
    bGr.addColorStop(0.5, '#f2f2f2');
    bGr.addColorStop(0.55, '#303030');
    bGr.addColorStop(1, '#585858');
    bCtx.fillStyle = bGr;
    bCtx.fillRect(x, 0, 16, size);
  }
  // Horizontal slate sheet overlap seams
  for (let y = 0; y < size; y += 64) {
    aCtx.fillStyle = 'rgba(20,22,22,0.52)';
    aCtx.fillRect(0, y, size, 4);
    bCtx.fillStyle = '#202020';
    bCtx.fillRect(0, y, size, 5);
  }
  // Damp lichen & moss patches clinging to slate
  const rng = createSeededRandom(6209);
  for (let i = 0; i < 65; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 8 + rng() * 24;
    aCtx.fillStyle = rng() > 0.35 ? 'rgba(72, 84, 52, 0.38)' : 'rgba(42, 44, 46, 0.32)';
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();
  }
  return {
    map: finalizeTexture(albedoC, 2, 2, true),
    bumpMap: finalizeTexture(bumpC, 2, 2, false),
    roughnessMap: finalizeTexture(roughC, 2, 2, false),
  };
}

/** Heavy rusted metal PBR set for the tall water tower & worn industrial silos. */
export function createRustedMetalPBR(): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#5c4b42';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#cbcbcb';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(6317);
  // Peeling faded blue-grey Soviet industrial paint remnants
  for (let i = 0; i < 38; i++) {
    aCtx.fillStyle = 'rgba(78, 96, 106, 0.56)';
    aCtx.beginPath();
    aCtx.ellipse(rng() * size, rng() * size, 12 + rng() * 34, 8 + rng() * 24, rng() * Math.PI, 0, Math.PI * 2);
    aCtx.fill();
  }
  // Heavy iron-oxide rust streaks
  for (let i = 0; i < 72; i++) {
    const rx = rng() * size;
    const ry = rng() * size;
    const rad = 8 + rng() * 30;
    const gr = aCtx.createRadialGradient(rx, ry, 2, rx, ry, rad);
    gr.addColorStop(0, rng() > 0.4 ? 'rgba(132, 58, 28, 0.78)' : 'rgba(84, 38, 22, 0.68)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = gr;
    aCtx.beginPath();
    aCtx.arc(rx, ry, rad, 0, Math.PI * 2);
    aCtx.fill();
  }
  // Riveted horizontal weld bands
  for (let y = 32; y < size; y += 64) {
    aCtx.fillStyle = 'rgba(28, 22, 18, 0.58)';
    aCtx.fillRect(0, y, size, 4);
    bCtx.fillStyle = '#2c2c2c';
    bCtx.fillRect(0, y, size, 4);
    for (let x = 10; x < size; x += 22) {
      bCtx.fillStyle = '#f0f0f0';
      bCtx.beginPath();
      bCtx.arc(x, y + 6, 2.2, 0, Math.PI * 2);
      bCtx.fill();
    }
  }
  return {
    map: finalizeTexture(albedoC, 2, 2, true),
    bumpMap: finalizeTexture(bumpC, 2, 2, false),
    roughnessMap: finalizeTexture(roughC, 2, 2, false),
  };
}

/** Weathered silver-brown rural wooden plank PBR set for fences & porches. */
export function createWeatheredWoodPBR(): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#625647';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#ececec';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(6421);
  for (let x = 0; x < size; x += 32) {
    const shade = (rng() - 0.5) * 26;
    aCtx.fillStyle = `rgb(${Math.round(98 + shade)},${Math.round(86 + shade * 0.9)},${Math.round(70 + shade * 0.8)})`;
    aCtx.fillRect(x + 1, 0, 30, size);
    aCtx.fillStyle = 'rgba(20, 18, 14, 0.72)';
    aCtx.fillRect(x, 0, 2, size);
    bCtx.fillStyle = '#202020';
    bCtx.fillRect(x, 0, 2, size);
    // Vertical wood grain streaks
    for (let g = 0; g < 10; g++) {
      const gx = x + 3 + rng() * 26;
      aCtx.strokeStyle = 'rgba(42, 34, 24, 0.35)';
      aCtx.lineWidth = 1.2;
      aCtx.beginPath();
      aCtx.moveTo(gx, 0);
      aCtx.lineTo(gx + (rng() - 0.5) * 3, size);
      aCtx.stroke();
    }
  }
  const mossGr = aCtx.createLinearGradient(0, size, 0, size * 0.72);
  mossGr.addColorStop(0, 'rgba(54, 62, 42, 0.75)');
  mossGr.addColorStop(1, 'rgba(54, 62, 42, 0)');
  aCtx.fillStyle = mossGr;
  aCtx.fillRect(0, 0, size, size);

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
  };
}

/** Cracked overcast urban asphalt PBR texture with dark rain dampness & faded grime. */
export function createAsphaltRoadPBR(): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#363b40';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(7301);
  // Aggregate mineral speckle
  for (let i = 0; i < 4200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const v = 38 + Math.floor(rng() * 34);
    aCtx.fillStyle = `rgba(${v},${v + 2},${v + 4},0.48)`;
    aCtx.fillRect(x, y, 2, 2);
    const bv = 90 + Math.floor(rng() * 90);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }
  // Damp oil/rain tire track patches (darker + glossier roughness)
  for (let i = 0; i < 16; i++) {
    const px = rng() * size;
    const py = rng() * size;
    const rw = 16 + rng() * 38;
    const rh = 24 + rng() * 54;
    aCtx.fillStyle = 'rgba(26,30,34,0.36)';
    aCtx.beginPath();
    aCtx.ellipse(px, py, rw, rh, 0, 0, Math.PI * 2);
    aCtx.fill();
    rCtx.fillStyle = 'rgba(42,42,42,0.58)';
    rCtx.beginPath();
    rCtx.ellipse(px, py, rw * 0.85, rh * 0.85, 0, 0, Math.PI * 2);
    rCtx.fill();
  }
  // Tar-sealed cracks
  aCtx.strokeStyle = 'rgba(18,20,22,0.72)';
  bCtx.strokeStyle = '#202020';
  for (let c = 0; c < 10; c++) {
    let cx = rng() * size;
    let cy = rng() * size;
    aCtx.lineWidth = 1.4;
    bCtx.lineWidth = 1.8;
    aCtx.beginPath();
    bCtx.beginPath();
    aCtx.moveTo(cx, cy);
    bCtx.moveTo(cx, cy);
    for (let s = 0; s < 6; s++) {
      cx += (rng() - 0.5) * 34;
      cy += (rng() - 0.5) * 34;
      aCtx.lineTo(cx, cy);
      bCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
    bCtx.stroke();
  }

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
  };
}

/** Prefabricated Soviet concrete apartment panel PBR texture with joint seams & rain streaks. */
export function createPanelConcretePBR(): PBRMapSet {
  const size = 256;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#8b8f8c';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#868686';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#ededed';
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(7411);
  // Subtle aggregate pitting
  for (let i = 0; i < 3200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const d = rng() > 0.5;
    aCtx.fillStyle = d ? 'rgba(60,64,62,0.22)' : 'rgba(205,208,204,0.18)';
    aCtx.fillRect(x, y, 2, 2);
    bCtx.fillStyle = d ? '#646464' : '#a8a8a8';
    bCtx.fillRect(x, y, 2, 2);
  }
  // Recessed panel seam lines around edges
  aCtx.strokeStyle = 'rgba(38,40,39,0.68)';
  aCtx.lineWidth = 6;
  aCtx.strokeRect(3, 3, size - 6, size - 6);
  bCtx.strokeStyle = '#242424';
  bCtx.lineWidth = 8;
  bCtx.strokeRect(3, 3, size - 6, size - 6);

  // Vertical rain weathering stains beneath upper panel joints
  for (let i = 0; i < 18; i++) {
    const sx = rng() * size;
    const gr = aCtx.createLinearGradient(sx, 0, sx, size * (0.35 + rng() * 0.55));
    gr.addColorStop(0, 'rgba(42,44,40,0.42)');
    gr.addColorStop(1, 'rgba(42,44,40,0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(sx, 0, 5 + rng() * 14, size);
  }

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
  };
}

/**
 * Photorealistic deeply rutted dark wet mud & soil road PBR set (#3b332b):
 * deep tire-rut normal/bump relief, chevron track treads, dry matte dirt edges (roughness 0.92),
 * and mirror-wet glossy mud puddles reflecting sky & sun (roughness 0.12 = #1f1f1f).
 */
export function createWetMudRoadPBR(): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#3b332b';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#9c9c9c';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#ebebeb'; // dry rough dirt baseline (~0.92 roughness)
  rCtx.fillRect(0, 0, size, size);

  // Left verge blends into dry golden harvested field (#8c7448); right verge blends into dark forest floor (#324222)
  const leftVerge = aCtx.createLinearGradient(0, 0, 88, 0);
  leftVerge.addColorStop(0, 'rgba(140, 116, 72, 0.96)');
  leftVerge.addColorStop(0.5, 'rgba(92, 74, 48, 0.72)');
  leftVerge.addColorStop(1, 'rgba(59, 51, 43, 0)');
  aCtx.fillStyle = leftVerge;
  aCtx.fillRect(0, 0, 88, size);

  const rightVerge = aCtx.createLinearGradient(size, 0, size - 88, 0);
  rightVerge.addColorStop(0, 'rgba(48, 66, 32, 0.96)');
  rightVerge.addColorStop(0.5, 'rgba(58, 56, 36, 0.74)');
  rightVerge.addColorStop(1, 'rgba(59, 51, 43, 0)');
  aCtx.fillStyle = rightVerge;
  aCtx.fillRect(size - 88, 0, 88, size);

  // Deep recessed twin tire/track ruts with wet reflective sheen (low roughness = dark in roughnessMap)
  const rutCenters = [126, 206, 306, 386];
  rutCenters.forEach((cx, ri) => {
    const rw = ri === 0 || ri === 3 ? 66 : 54;
    const gr = aCtx.createLinearGradient(cx - rw * 0.5, 0, cx + rw * 0.5, 0);
    gr.addColorStop(0, 'rgba(42,35,28,0)');
    gr.addColorStop(0.35, 'rgba(30,24,18,0.88)');
    gr.addColorStop(0.5, 'rgba(20,16,12,0.96)');
    gr.addColorStop(0.65, 'rgba(30,24,18,0.88)');
    gr.addColorStop(1, 'rgba(42,35,28,0)');
    aCtx.fillStyle = gr;
    aCtx.fillRect(cx - rw * 0.5, 0, rw, size);

    const bGr = bCtx.createLinearGradient(cx - rw * 0.5, 0, cx + rw * 0.5, 0);
    bGr.addColorStop(0, 'rgba(146,146,146,0)');
    bGr.addColorStop(0.5, 'rgba(16,16,16,0.96)');
    bGr.addColorStop(1, 'rgba(146,146,146,0)');
    bCtx.fillStyle = bGr;
    bCtx.fillRect(cx - rw * 0.5, 0, rw, size);

    const rGr = rCtx.createLinearGradient(cx - rw * 0.5, 0, cx + rw * 0.5, 0);
    rGr.addColorStop(0, 'rgba(235,235,235,0)');
    rGr.addColorStop(0.5, 'rgba(38,38,38,0.96)'); // glistening damp mud rut (~0.15)
    rGr.addColorStop(1, 'rgba(235,235,235,0)');
    rCtx.fillStyle = rGr;
    rCtx.fillRect(cx - rw * 0.5, 0, rw, size);
  });

  // Prominent chevron tire & steel tank track tread marks stamped down both lanes
  bCtx.strokeStyle = 'rgba(10,10,10,0.82)';
  aCtx.strokeStyle = 'rgba(18,14,10,0.55)';
  bCtx.lineWidth = 4;
  aCtx.lineWidth = 3;
  for (let y = 0; y < size; y += 16) {
    aCtx.fillStyle = 'rgba(22,18,14,0.45)';
    aCtx.fillRect(96, y, 56, 5);
    bCtx.fillStyle = '#141414';
    bCtx.fillRect(96, y, 56, 6);
    [aCtx, bCtx].forEach((ctx) => {
      ctx.beginPath();
      ctx.moveTo(356, y);
      ctx.lineTo(384, y + 9);
      ctx.lineTo(412, y);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(182, y + 8);
      ctx.lineTo(206, y);
      ctx.lineTo(230, y + 8);
      ctx.stroke();
    });
  }

  const rng = createSeededRandom(8842);
  // Glossy sky-reflecting rainwater puddles sitting inside deep mud wheel ruts (roughness = 0.12 -> #1f1f1f)
  for (let i = 0; i < 48; i++) {
    const cx = rutCenters[i % rutCenters.length] + (rng() - 0.5) * 30;
    const py = rng() * size;
    const rx = 12 + rng() * 20;
    const ry = 24 + rng() * 48;
    const aGr = aCtx.createRadialGradient(cx, py, 2, cx, py, Math.max(rx, ry));
    aGr.addColorStop(0, 'rgba(34, 42, 48, 0.62)');
    aGr.addColorStop(0.65, 'rgba(36, 30, 24, 0.4)');
    aGr.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = aGr;
    aCtx.beginPath();
    aCtx.ellipse(cx, py, rx, ry, 0, 0, Math.PI * 2);
    aCtx.fill();

    const rGr = rCtx.createRadialGradient(cx, py, 2, cx, py, Math.max(rx, ry));
    rGr.addColorStop(0, 'rgba(31,31,31,1.0)'); // exact roughness 0.12 mirror puddle
    rGr.addColorStop(0.7, 'rgba(54,54,54,0.86)');
    rGr.addColorStop(1, 'rgba(235,235,235,0)');
    rCtx.fillStyle = rGr;
    rCtx.beginPath();
    rCtx.ellipse(cx, py, rx * 0.96, ry * 0.96, 0, 0, Math.PI * 2);
    rCtx.fill();

    bCtx.fillStyle = 'rgba(28,28,28,0.68)';
    bCtx.beginPath();
    bCtx.ellipse(cx, py, rx * 0.72, ry * 0.72, 0, 0, Math.PI * 2);
    bCtx.fill();
  }
  // Mud clods, crushed gravel stones & damp soil grit
  for (let i = 0; i < 6200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 1 + rng() * 3.0;
    const v = 38 + Math.floor(rng() * 42);
    aCtx.fillStyle = `rgba(${v + 12},${v + 4},${v - 6},0.48)`;
    aCtx.fillRect(x, y, s, s);
    bCtx.fillStyle = rng() > 0.5 ? '#dcdcdc' : '#2a2a2a';
    bCtx.fillRect(x, y, s, s);
  }

  return {
    map: finalizeTexture(albedoC, 1, 1, true),
    bumpMap: finalizeTexture(bumpC, 1, 1, false),
    roughnessMap: finalizeTexture(roughC, 1, 1, false),
    normalMap: heightCanvasToNormalTexture(bumpC, 3.8, 1, 1),
  };
}

/**
 * Neutral grayscale furrow & straw/grass detail PBR texture used WITH vertex colors
 * so left side renders warm dry golden harvested field (#8c7448) with subtle furrows,
 * while right side renders dark damp forest loam (#2f471e - #3d4d2c)!
 */
export function createSplitTerrainDetailPBR(): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#e6e4de';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#ebebeb'; // dry rough grass/soil (roughness: 0.92)
  rCtx.fillRect(0, 0, size, size);

  // Subtle agricultural harvest furrow stripes along V
  for (let x = 0; x < size; x += 16) {
    aCtx.fillStyle = x % 32 === 0 ? 'rgba(255,252,240,0.22)' : 'rgba(130,118,96,0.2)';
    aCtx.fillRect(x, 0, 8, size);
    bCtx.fillStyle = x % 32 === 0 ? 'rgba(195,195,195,0.45)' : 'rgba(62,62,62,0.45)';
    bCtx.fillRect(x, 0, 8, size);
  }

  const rng = createSeededRandom(8911);
  // Straw blades, dry stalks & grit speckles
  for (let i = 0; i < 6500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const light = rng() > 0.45;
    aCtx.fillStyle = light ? 'rgba(255,250,235,0.26)' : 'rgba(108,98,82,0.24)';
    aCtx.fillRect(x, y, 2, 3 + rng() * 4);
    bCtx.fillStyle = light ? 'rgba(218,218,218,0.42)' : 'rgba(72,72,72,0.42)';
    bCtx.fillRect(x, y, 2, 2);
  }
  for (let i = 0; i < 38; i++) {
    const px = rng() * size;
    const py = rng() * size;
    const rad = 18 + rng() * 40;
    const gr = rCtx.createRadialGradient(px, py, 2, px, py, rad);
    gr.addColorStop(0, 'rgba(72,72,72,0.58)');
    gr.addColorStop(1, 'rgba(235,235,235,0)');
    rCtx.fillStyle = gr;
    rCtx.beginPath();
    rCtx.arc(px, py, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  return {
    map: finalizeTexture(albedoC, 46, 46, true),
    bumpMap: finalizeTexture(bumpC, 46, 46, false),
    roughnessMap: finalizeTexture(roughC, 46, 46, false),
    normalMap: heightCanvasToNormalTexture(bumpC, 2.1, 46, 46),
  };
}

/**
 * High-Resolution 1024x1024 Procedural Overcast Ground PBR Set (Squad/UE5 realistic style):
 * Mixes muted olive grass (#4e5938), dry straw (#6e6445), and wet brown mud (#3d3328)
 * with organic multi-scale noise, dense micro-stalks, damp soil pockets & a strong bumpMap.
 */
export function createHighResOvercastGroundPBR(
  repeatX = 36,
  repeatY = 36,
): PBRMapSet {
  const size = 1024;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  // Base muted olive grass (#4e5938)
  aCtx.fillStyle = '#4e5938';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#7e7e7e';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#e0e0e0'; // matte soil/grass default
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(9417);

  // Helper to stamp seamless wrapped blotches across edges
  const stampWrappedPatch = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    innerStyle: string,
    outerStyle: string,
  ) => {
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const px = cx + ox * size;
        const py = cy + oy * size;
        if (px + rx < 0 || px - rx > size || py + ry < 0 || py - ry > size) continue;
        const rad = Math.max(rx, ry);
        const gr = ctx.createRadialGradient(px, py, Math.max(1, rad * 0.08), px, py, rad);
        gr.addColorStop(0, innerStyle);
        gr.addColorStop(0.58, innerStyle);
        gr.addColorStop(1, outerStyle);
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  // Large organic patches blending olive grass (#4e5938), dry straw (#6e6445) & wet brown mud (#3d3328)
  for (let i = 0; i < 240; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const rad = 28 + rng() * 96;
    const roll = rng();
    if (roll < 0.34) {
      // Wet brown mud pocket (#3d3328) -> recessed bump & lower wet roughness
      stampWrappedPatch(
        aCtx,
        cx,
        cy,
        rad,
        rad,
        'rgba(61, 51, 40, 0.56)',
        'rgba(61, 51, 40, 0)',
      );
      stampWrappedPatch(
        bCtx,
        cx,
        cy,
        rad * 0.9,
        rad * 0.9,
        'rgba(48, 48, 48, 0.55)',
        'rgba(126, 126, 126, 0)',
      );
      stampWrappedPatch(
        rCtx,
        cx,
        cy,
        rad * 0.85,
        rad * 0.85,
        'rgba(92, 92, 92, 0.65)',
        'rgba(224, 224, 224, 0)',
      );
    } else if (roll < 0.7) {
      // Dry straw / autumn tuft patch (#6e6445)
      stampWrappedPatch(
        aCtx,
        cx,
        cy,
        rad,
        rad,
        'rgba(110, 100, 69, 0.48)',
        'rgba(110, 100, 69, 0)',
      );
      stampWrappedPatch(
        bCtx,
        cx,
        cy,
        rad,
        rad,
        'rgba(168, 168, 168, 0.32)',
        'rgba(126, 126, 126, 0)',
      );
    } else {
      // Richer damp olive moss patch (#4e5938 darkened)
      stampWrappedPatch(
        aCtx,
        cx,
        cy,
        rad,
        rad,
        'rgba(64, 76, 46, 0.48)',
        'rgba(64, 76, 46, 0)',
      );
    }
  }

  // Medium soil clumps, earthy stones & dark organic noise
  for (let i = 0; i < 6800; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 2 + rng() * 6;
    const h = 2 + rng() * 5;
    const roll = rng();
    if (roll < 0.35) {
      aCtx.fillStyle = `rgba(61, 51, 40, ${0.28 + rng() * 0.34})`;
      bCtx.fillStyle = `rgba(38, 38, 38, ${0.42 + rng() * 0.35})`;
    } else if (roll < 0.68) {
      aCtx.fillStyle = `rgba(110, 100, 69, ${0.26 + rng() * 0.3})`;
      bCtx.fillStyle = `rgba(218, 218, 218, ${0.38 + rng() * 0.35})`;
    } else {
      aCtx.fillStyle = `rgba(78, 89, 56, ${0.28 + rng() * 0.34})`;
      bCtx.fillStyle = `rgba(182, 182, 182, ${0.3 + rng() * 0.32})`;
    }
    aCtx.fillRect(x, y, w, h);
    bCtx.fillRect(x, y, w, h);
  }

  // Dense matted grass blades & dry straw stalks (14,000 fine strokes for crisp UE5 close-up detail!)
  aCtx.lineCap = 'round';
  bCtx.lineCap = 'round';
  for (let i = 0; i < 14000; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const ang = rng() * Math.PI * 2;
    const len = 4 + rng() * 12;
    const x2 = x + Math.cos(ang) * len;
    const y2 = y + Math.sin(ang) * len;
    const isStraw = rng() < 0.38;
    const jitter = Math.round((rng() - 0.5) * 26);
    if (isStraw) {
      aCtx.strokeStyle = `rgba(${Math.min(255, 110 + jitter)},${Math.min(255, 100 + jitter)},${Math.max(20, 69 + Math.round(jitter * 0.6))},0.58)`;
      aCtx.lineWidth = 1.2 + rng() * 0.8;
    } else {
      aCtx.strokeStyle = `rgba(${Math.max(20, 78 + jitter)},${Math.max(25, 89 + jitter)},${Math.max(18, 56 + Math.round(jitter * 0.5))},0.56)`;
      aCtx.lineWidth = 1.1 + rng() * 0.9;
    }
    aCtx.beginPath();
    aCtx.moveTo(x, y);
    aCtx.lineTo(x2, y2);
    aCtx.stroke();

    bCtx.strokeStyle = isStraw ? 'rgba(242,242,242,0.52)' : 'rgba(210,210,210,0.44)';
    bCtx.lineWidth = 1.25;
    bCtx.beginPath();
    bCtx.moveTo(x, y);
    bCtx.lineTo(x2, y2);
    bCtx.stroke();
  }

  return {
    map: finalizeTexture(albedoC, repeatX, repeatY, true),
    bumpMap: finalizeTexture(bumpC, repeatX, repeatY, false),
    roughnessMap: finalizeTexture(roughC, repeatX, repeatY, false),
  };
}

/** High-detail dark wet clay texture (#3b2d22) for steep carved trench walls. */
export function createWetClayTexture(repeatX = 12, repeatY = 3): PBRMapSet {
  const size = 512;
  const [albedoC, aCtx] = makeCanvas(size, size);
  const [bumpC, bCtx] = makeCanvas(size, size);
  const [roughC, rCtx] = makeCanvas(size, size);

  aCtx.fillStyle = '#3b2d22';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#787878';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#7d7d7d'; // damp clay sheen (~0.48)
  rCtx.fillRect(0, 0, size, size);

  const rng = createSeededRandom(4429);
  for (let i = 0; i < 1200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 8 + rng() * 44;
    const h = 4 + rng() * 18;
    const d = Math.round((rng() - 0.5) * 28);
    aCtx.fillStyle = `rgba(${Math.max(16, 59 + d)},${Math.max(12, 45 + d)},${Math.max(10, 34 + Math.round(d * 0.7))},0.42)`;
    aCtx.fillRect(x, y, w, h);
    bCtx.fillStyle = d > 0 ? 'rgba(220,220,220,0.45)' : 'rgba(32,32,32,0.5)';
    bCtx.fillRect(x, y, w, h);
  }
  for (let i = 0; i < 80; i++) {
    const x = rng() * size;
    aCtx.fillStyle = 'rgba(20, 14, 10, 0.42)';
    aCtx.fillRect(x, rng() * 140, 2 + rng() * 5, 90 + rng() * 240);
    rCtx.fillStyle = 'rgba(42, 42, 42, 0.58)';
    rCtx.fillRect(x, 0, 3 + rng() * 4, size);
  }
  return {
    map: finalizeTexture(albedoC, repeatX, repeatY, true),
    bumpMap: finalizeTexture(bumpC, repeatX, repeatY, false),
    roughnessMap: finalizeTexture(roughC, repeatX, repeatY, false),
  };
}
