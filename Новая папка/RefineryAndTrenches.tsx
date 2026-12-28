import {useFrame, useThree} from '@react-three/fiber';
import React, {useEffect, useMemo, useRef} from 'react';
import * as THREE from 'three';
import {
  distanceToRoadSpline,
  getForestTrenchCarveSegments,
  getForestTrenchPatchBounds,
  getLaunchPadForSector,
  getRoadSamples,
  ROAD_HALF_WIDTH,
  sampleRoadSpline,
  sampleTerrainHeight,
  sampleTrenchCarve,
  TRENCH_FLOOR_HALF_W,
  TRENCH_WALL_TOP_HALF_W,
  WORLD_SIZE,
} from './environment';
import {clearSolidColliders, populateRefineryCollidersFromLayout} from './solidColliders';
import {
  applyMaxAnisotropy,
  createHighResOvercastGroundPBR,
  createSplitTerrainDetailPBR,
  disposePBRSet,
} from './textures';
import {createSeededRandom} from './utils';
import type {
  BiomeId,
  ForestPropInstance,
  RefinerySectorLayout,
  TrenchSegment,
  VisionMode,
} from './types';

const _dummy = new THREE.Object3D();
const _col = new THREE.Color();

/** Procedural dark wet mud & timber texture for deep forest trenches. */
function createMudWallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#473626';
  ctx.fillRect(0, 0, 256, 256);
  // Layered wet mud striations & dark earthy clumps
  for (let i = 0; i < 620; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const w = 6 + Math.random() * 28;
    const h = 3 + Math.random() * 14;
    const shade = 44 + Math.floor(Math.random() * 44);
    ctx.fillStyle = `rgb(${shade + 16},${shade},${Math.max(12, shade - 18)})`;
    ctx.globalAlpha = 0.25 + Math.random() * 0.35;
    ctx.fillRect(x, y, w, h);
  }
  ctx.globalAlpha = 1;
  // Subtle dark wet seepage streaks running downward
  for (let i = 0; i < 42; i++) {
    const x = Math.random() * 256;
    ctx.fillStyle = 'rgba(22, 16, 11, 0.38)';
    ctx.fillRect(x, Math.random() * 80, 2 + Math.random() * 5, 60 + Math.random() * 140);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Procedural asphalt highway surface with crisp white edge stripes and dashed yellow center line. */
function createAsphaltHighwayTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#31353a';
  ctx.fillRect(0, 0, 256, 512);
  // Fine weathered asphalt aggregate noise
  for (let i = 0; i < 3200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 512;
    const v = 38 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    ctx.fillRect(x, y, 2, 2);
  }
  // Subtle tire wear ruts along both lanes
  ctx.fillStyle = 'rgba(18, 20, 22, 0.25)';
  ctx.fillRect(46, 0, 32, 512);
  ctx.fillRect(178, 0, 32, 512);
  // Crisp white shoulder edge lines
  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(12, 0, 5, 512);
  ctx.fillRect(239, 0, 5, 512);
  // Dashed yellow/amber centerline
  ctx.fillStyle = '#d9a441';
  for (let y = 16; y < 512; y += 96) {
    ctx.fillRect(124, y, 8, 52);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-Resolution True Terrain-Deformed Zig-Zag Trench Patch (Map 1):
 * Lowers vertices directly along the zig-zag trench path down to y = -2.2 and
 * colors the steep walls & bottom dark wet clay (#3b2d22), blending seamlessly into the
 * 1024x1024 olive grass/dry straw/wet mud texture with strong bumpMap!
 */
export const TrenchTerrainDeformedPatch = React.memo(function TrenchTerrainDeformedPatch({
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
  const bounds = useMemo(() => getForestTrenchPatchBounds(sector), [sector]);
  const isThermal = visionMode === 'thermal';
  const isWinter = biome === 'winter';

  const geometry = useMemo(() => {
    const segX = Math.min(180, Math.max(96, Math.round(bounds.width * 1.15)));
    const segZ = Math.min(240, Math.max(120, Math.round(bounds.depth * 1.05)));
    const geom = new THREE.PlaneGeometry(bounds.width, bounds.depth, segX, segZ);
    geom.rotateX(-Math.PI / 2);

    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i) + bounds.cx;
      const wz = pos.getZ(i) + bounds.cz;
      const h = sampleTerrainHeight(wx, wz, sector, 'forest');
      pos.setY(i, h);
    }
    geom.computeVertexNormals();

    // Color steep walls & trench floor dark wet clay (#3b2d22); outer turf neutral-bright so 1024x1024 texture shines!
    const norm = geom.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const wetClay = new THREE.Color('#3b2d22');
    const deepFloor = new THREE.Color('#2b2017');
    const turfWhite = new THREE.Color('#c8ccc0'); // gentle multiply preserving #4e5938 / #6e6445 / #3d3328
    const rimMud = new THREE.Color('#5a4b3c');
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const wx = pos.getX(i) + bounds.cx;
      const wz = pos.getZ(i) + bounds.cz;
      const wy = pos.getY(i);
      const ny = norm.getY(i);
      const carve = sampleTrenchCarve(wx, wz, sector);
      if (isWinter) {
        tmp.set(carve.dist <= TRENCH_WALL_TOP_HALF_W ? '#58483c' : '#dce6f0');
      } else if (carve.dist <= TRENCH_FLOOR_HALF_W + 0.15) {
        // Damp dark trench floor mud
        tmp.copy(deepFloor).lerp(wetClay, 0.55);
      } else if (carve.dist <= TRENCH_WALL_TOP_HALF_W + 0.25 || ny < 0.86 || wy < -0.25) {
        // Steep carved earthen trench wall: dark wet clay (#3b2d22)!
        const steepness = THREE.MathUtils.clamp((0.95 - ny) * 3.0, 0, 1);
        tmp.copy(rimMud).lerp(wetClay, Math.max(steepness, wy < -0.3 ? 1.0 : 0.45));
      } else if (carve.dist < TRENCH_WALL_TOP_HALF_W + 2.2) {
        // Excavated spoil berm rim blending smoothly back to natural olive/straw ground
        const k = (carve.dist - (TRENCH_WALL_TOP_HALF_W + 0.25)) / 1.95;
        tmp.copy(rimMud).lerp(turfWhite, THREE.MathUtils.clamp(k, 0, 1));
      } else {
        tmp.copy(turfWhite);
      }
      colors[i * 3 + 0] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geom;
  }, [bounds, sector, isWinter]);

  const groundSet = useMemo(
    () =>
      createHighResOvercastGroundPBR(
        Math.max(4, Math.round(bounds.width / 18)),
        Math.max(4, Math.round(bounds.depth / 18)),
      ),
    [bounds.width, bounds.depth],
  );

  useEffect(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();
    applyMaxAnisotropy(groundSet.map, maxAniso);
    applyMaxAnisotropy(groundSet.bumpMap, maxAniso);
    applyMaxAnisotropy(groundSet.roughnessMap, maxAniso);
    applyMaxAnisotropy(groundSet.normalMap, maxAniso);
  }, [gl, groundSet]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      disposePBRSet(groundSet);
    };
  }, [geometry, groundSet]);

  return (
    <mesh
      ref={terrainMeshRef}
      geometry={geometry}
      position={[bounds.cx, 0.018, bounds.cz]}
      receiveShadow
      castShadow>
      {isThermal ? (
        <meshBasicMaterial color="#0d141c" />
      ) : (
        <meshStandardMaterial
          vertexColors
          map={groundSet.map}
          bumpMap={groundSet.bumpMap}
          bumpScale={0.65}
          roughnessMap={groundSet.roughnessMap}
          roughness={0.94}
          metalness={0.05}
          polygonOffset
          polygonOffsetFactor={-1}
        />
      )}
    </mesh>
  );
});

/**
 * Timber Revetment, Duckboards, Sandbag Lip Parapets & Dugout Roofs
 * seated strictly INSIDE the truly carved y = -2.2 terrain-deformed zig-zag trenches
 * (zero flat raised box mud walls!).
 */
export const TrenchNetworkMesh = React.memo(function TrenchNetworkMesh({
  trenches,
  visionMode = 'day',
}: {
  trenches: TrenchSegment[];
  visionMode?: VisionMode;
}) {
  const {gl} = useThree();
  const mudTex = useMemo(() => createMudWallTexture(), []);
  useEffect(() => {
    applyMaxAnisotropy(mudTex, gl.capabilities.getMaxAnisotropy());
  }, [gl, mudTex]);
  useEffect(() => () => mudTex.dispose(), [mudTex]);

  const isThermal = visionMode === 'thermal';
  const INNER_HALF_W = TRENCH_FLOOR_HALF_W - 0.08;
  const WALL_H = 2.45; // rises cleanly from y = -2.2 floor up to y ≈ +0.25 rim lip

  if (trenches.length === 0) return null;

  return (
    <group>
      {trenches.map((tr) => {
        const len = tr.length;
        const postCount = Math.max(4, Math.floor(len / 3.4));
        const plankCount = Math.max(6, Math.floor(len / 1.45));
        const sandbagCount = Math.max(5, Math.floor(len / 2.4));
        return (
          <group key={tr.id} position={[tr.x, tr.y, tr.z]} rotation={[0, tr.rotY, 0]}>
            {/* Wooden slatted duckboard walkways running along the carved y = -2.2 mud bottom */}
            {Array.from({length: plankCount}, (_, pi) => {
              const pz = -len * 0.46 + (pi / Math.max(1, plankCount - 1)) * (len * 0.92);
              return (
                <mesh key={`db-${pi}`} position={[0, 0.06, pz]} receiveShadow>
                  <boxGeometry args={[1.65, 0.07, 0.42]} />
                  <meshStandardMaterial color={isThermal ? '#1f2937' : '#57432e'} roughness={0.95} />
                </mesh>
              );
            })}

            {/* Left & Right Timber Log Shoring Posts + Horizontal Revetment Planks bracing the carved wet clay walls */}
            {([-1, 1] as const).map((side) => (
              <group key={`timber-${side}`}>
                {[0.55, 1.2, 1.85].map((py, ri) => (
                  <mesh
                    key={`revet-${ri}`}
                    position={[side * (INNER_HALF_W + 0.06), py, 0]}
                    receiveShadow>
                    <boxGeometry args={[0.1, 0.3, len - 0.8]} />
                    <meshStandardMaterial
                      color={isThermal ? '#202936' : ri % 2 === 0 ? '#5a442f' : '#4a3725'}
                      roughness={0.95}
                    />
                  </mesh>
                ))}
                {Array.from({length: postCount}, (_, pi) => {
                  const pz = -len * 0.44 + (pi / Math.max(1, postCount - 1)) * (len * 0.88);
                  return (
                    <mesh
                      key={`post-${pi}`}
                      position={[side * (INNER_HALF_W - 0.02), WALL_H * 0.5, pz]}
                      castShadow>
                      <cylinderGeometry args={[0.09, 0.11, WALL_H + 0.15, 6]} />
                      <meshStandardMaterial
                        color={isThermal ? '#263240' : '#423020'}
                        roughness={0.96}
                      />
                    </mesh>
                  );
                })}
                {/* Sandbag parapet row crowning the carved spoil rim lip */}
                {Array.from({length: sandbagCount}, (_, si) => {
                  const sz = -len * 0.42 + (si / Math.max(1, sandbagCount - 1)) * (len * 0.84);
                  return (
                    <mesh
                      key={`sb-${si}`}
                      position={[side * (TRENCH_WALL_TOP_HALF_W - 0.15), WALL_H + 0.24, sz]}
                      rotation={[0, (si % 2 === 0 ? 1 : -1) * 0.09, 0]}
                      castShadow>
                      <boxGeometry args={[0.72, 0.28, 1.18]} />
                      <meshStandardMaterial
                        color={isThermal ? '#24303e' : si % 2 === 0 ? '#786b52' : '#6c6049'}
                        roughness={0.98}
                      />
                    </mesh>
                  );
                })}
              </group>
            ))}

            {/* Cross-brace overhead timber struts */}
            {Array.from({length: Math.max(2, Math.floor(postCount * 0.5))}, (_, bi) => {
              const bz = -len * 0.34 + bi * 6.4;
              if (bz > len * 0.42) return null;
              return (
                <mesh
                  key={`brace-${bi}`}
                  position={[0, WALL_H - 0.12, bz]}
                  rotation={[0, 0, Math.PI / 2]}
                  castShadow>
                  <cylinderGeometry args={[0.08, 0.08, INNER_HALF_W * 2.2, 6]} />
                  <meshStandardMaterial color={isThermal ? '#222c38' : '#4a3624'} roughness={0.95} />
                </mesh>
              );
            })}

            {/* Optional Covered Timber Dugout Bunker Roof flush across carved trench rim */}
            {tr.hasDugout && (
              <group position={[0, WALL_H + 0.22, -len * 0.22]}>
                <mesh castShadow receiveShadow>
                  <boxGeometry args={[INNER_HALF_W * 2.8, 0.34, 6.2]} />
                  <meshStandardMaterial color={isThermal ? '#1e2833' : '#4f3c2a'} roughness={0.95} />
                </mesh>
                <mesh position={[0, 0.28, 0]} receiveShadow>
                  <boxGeometry args={[INNER_HALF_W * 2.55, 0.28, 5.8]} />
                  <meshStandardMaterial
                    color={isThermal ? '#18222c' : '#3d3326'}
                    map={isThermal ? undefined : mudTex}
                    roughness={0.98}
                  />
                </mesh>
              </group>
            )}

            {/* Optional Camouflage Netting draped partially across the trench top */}
            {tr.hasCamoNet && (
              <mesh
                position={[0, WALL_H + 0.45, len * 0.2]}
                rotation={[-Math.PI / 2, 0, 0.06]}>
                <planeGeometry args={[TRENCH_WALL_TOP_HALF_W * 2.1, 6.8, 5, 6]} />
                <meshStandardMaterial
                  color={isThermal ? '#1a2632' : '#3c4a2e'}
                  roughness={0.96}
                  side={THREE.DoubleSide}
                  transparent
                  opacity={0.76}
                />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
});

/**
 * 3,800+ Instanced 3D Grass Blades (InstancedMesh) densely carpeting around the player
 * launch zone, muddy dirt road verges & zig-zag carved trench rims!
 * Zero floating, zero clipping inside the carved trench floor or middle of the road.
 */
export const DenseGrassInstancedField = React.memo(function DenseGrassInstancedField({
  sector,
  biome = 'summer',
  visionMode = 'day',
}: {
  sector: number;
  biome?: BiomeId;
  visionMode?: VisionMode;
}) {
  const GRASS_COUNT = 4000;
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const swayCursorRef = useRef(0);

  // Build crisp tapered curved 3D grass blade BufferGeometry (root flush at y = 0)
  const bladeGeo = useMemo(() => {
    const positions = new Float32Array([
      // Lower segment (two triangles, slightly wider base)
      -0.065, 0.0, 0.0,   0.065, 0.0, 0.0,   -0.048, 0.42, 0.03,
       0.065, 0.0, 0.0,   0.048, 0.42, 0.03, -0.048, 0.42, 0.03,
      // Upper tapered curved tip segment
      -0.048, 0.42, 0.03, 0.048, 0.42, 0.03,  0.0, 0.92, 0.14,
    ]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.computeVertexNormals();
    return g;
  }, []);

  // Precompute 4000 natural grass blade placements around player pad, road edges & trench rims
  const blades = useMemo(() => {
    const rng = createSeededRandom(sector * 7117 + 19);
    const pad = getLaunchPadForSector(sector, 'forest');
    const segs = getForestTrenchCarveSegments(sector);
    const list: Array<{
      x: number;
      y: number;
      z: number;
      rotY: number;
      scaleXZ: number;
      scaleY: number;
      lean: number;
      phase: number;
      colorIdx: number;
    }> = [];

    const tryPush = (x: number, z: number, minHeightOk = -0.25) => {
      if (list.length >= GRASS_COUNT) return;
      // Keep middle of the muddy dirt road clear of blades
      if (distanceToRoadSpline(x, z, sector, 'forest') < ROAD_HALF_WIDTH - 0.6) return;
      // Keep inside carved trench bottom clear (allow grass right up to the upper lip!)
      const carve = sampleTrenchCarve(x, z, sector);
      if (carve.dist < TRENCH_WALL_TOP_HALF_W + 0.15) return;
      const y = sampleTerrainHeight(x, z, sector, 'forest');
      if (y < minHeightOk) return;
      list.push({
        x,
        y: y - 0.02,
        z,
        rotY: rng() * Math.PI * 2,
        scaleXZ: 0.9 + rng() * 1.15,
        scaleY: 0.55 + rng() * 0.95,
        lean: (rng() - 0.5) * 0.34,
        phase: rng() * Math.PI * 2,
        colorIdx: Math.floor(rng() * 4),
      });
    };

    // 1. Thick carpet around the player's starting position & roadside clearing (~1100 blades)
    for (let i = 0; i < 2000 && list.length < 1100; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = 1.0 + Math.pow(rng(), 0.7) * 46;
      tryPush(pad.x + Math.cos(ang) * rad, pad.z + Math.sin(ang) * rad);
    }

    // 2. Dense natural grass framing ALL carved zig-zag trench rims & spoil berms (~1700 blades)
    for (let i = 0; i < 4200 && list.length < 2800; i++) {
      const seg = segs[i % segs.length];
      const u = rng();
      const bx = seg.x0 + (seg.x1 - seg.x0) * u;
      const bz = seg.z0 + (seg.z1 - seg.z0) * u;
      const side = rng() < 0.5 ? -1 : 1;
      const perpX = Math.cos(seg.rotY) * side;
      const perpZ = -Math.sin(seg.rotY) * side;
      const distOut = TRENCH_WALL_TOP_HALF_W + 0.3 + Math.pow(rng(), 0.75) * 24;
      tryPush(bx + perpX * distOut, bz + perpZ * distOut);
    }

    // 3. Natural grass verges stretching continuously along the muddy dirt road (~1200 blades)
    for (let i = 0; i < 3600 && list.length < GRASS_COUNT; i++) {
      const t = 0.22 + rng() * 0.56;
      const sp = sampleRoadSpline(t, sector, 'forest');
      const side = rng() < 0.5 ? -1 : 1;
      const distOut = ROAD_HALF_WIDTH - 0.1 + rng() * 14;
      tryPush(sp.x + sp.nx * side * distOut, sp.z + sp.nz * side * distOut);
    }

    return list;
  }, [sector]);

  useEffect(() => {
    const m = meshRef.current;
    if (!m) return;
    // Authentic muted olive (#4e5938), dark moss, dry straw (#6e6445), faded hay (#7d724e)
    const palette =
      biome === 'winter'
        ? ['#cfd8e2', '#b8c4cf', '#7c7666', '#9eaab5']
        : ['#4e5938', '#3e4a2b', '#6e6445', '#786d4a'];

    for (let i = 0; i < blades.length; i++) {
      const b = blades[i];
      _dummy.position.set(b.x, b.y, b.z);
      _dummy.rotation.set(b.lean, b.rotY, 0);
      _dummy.scale.set(b.scaleXZ, b.scaleY, b.scaleXZ);
      _dummy.updateMatrix();
      m.setMatrixAt(i, _dummy.matrix);
      _col.set(palette[b.colorIdx]);
      m.setColorAt(i, _col);
    }
    m.count = blades.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
  }, [blades, biome]);

  useEffect(() => () => bladeGeo.dispose(), [bladeGeo]);

  // Ultra-lightweight round-robin wind sway across 320 blades per frame (~0.06ms CPU, 60 FPS!)
  useFrame(({clock}) => {
    const m = meshRef.current;
    if (!m || blades.length === 0) return;
    const t = clock.elapsedTime;
    const n = blades.length;
    const batch = Math.min(320, n);
    let idx = swayCursorRef.current;
    for (let k = 0; k < batch; k++) {
      const b = blades[idx];
      const sway = Math.sin(t * 2.1 + b.phase + b.x * 0.08) * 0.14;
      _dummy.position.set(b.x, b.y, b.z);
      _dummy.rotation.set(b.lean + sway, b.rotY, sway * 0.6);
      _dummy.scale.set(b.scaleXZ, b.scaleY, b.scaleXZ);
      _dummy.updateMatrix();
      m.setMatrixAt(idx, _dummy.matrix);
      idx++;
      if (idx >= n) idx = 0;
    }
    swayCursorRef.current = idx;
    m.instanceMatrix.needsUpdate = true;
  });

  if (visionMode === 'thermal') return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[bladeGeo, undefined, GRASS_COUNT]}
      receiveShadow
      frustumCulled={false}>
      <meshStandardMaterial
        roughness={0.88}
        metalness={0.02}
        side={THREE.DoubleSide}
      />
    </instancedMesh>
  );
});

/** Bare dark weathered/charred dead tree trunks mixed among live trees under the overcast sky. */
export const DeadTreesInstancedField = React.memo(function DeadTreesInstancedField({
  deadTrees,
  visionMode = 'day',
}: {
  deadTrees: ForestPropInstance[];
  visionMode?: VisionMode;
}) {
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const limb1Ref = useRef<THREE.InstancedMesh>(null);
  const limb2Ref = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const palette = ['#2d2722', '#3a332c', '#262320'];
    for (let i = 0; i < deadTrees.length; i++) {
      const tr = deadTrees[i];
      const s = tr.scale;
      _col.set(palette[tr.colorIdx % palette.length]);
      if (trunkRef.current) {
        _dummy.position.set(tr.x, tr.y + 5.2 * s, tr.z);
        _dummy.rotation.set(tr.leanX * 1.6, tr.rotY, tr.leanZ * 1.6);
        _dummy.scale.set(0.46 * s, 10.6 * s, 0.46 * s);
        _dummy.updateMatrix();
        trunkRef.current.setMatrixAt(i, _dummy.matrix);
        trunkRef.current.setColorAt(i, _col);
      }
      if (limb1Ref.current) {
        _dummy.position.set(
          tr.x + Math.cos(tr.rotY) * 0.9 * s,
          tr.y + 7.2 * s,
          tr.z + Math.sin(tr.rotY) * 0.9 * s,
        );
        _dummy.rotation.set(0.4, tr.rotY, -1.05);
        _dummy.scale.set(0.14 * s, 2.5 * s, 0.14 * s);
        _dummy.updateMatrix();
        limb1Ref.current.setMatrixAt(i, _dummy.matrix);
        limb1Ref.current.setColorAt(i, _col);
      }
      if (limb2Ref.current) {
        _dummy.position.set(
          tr.x - Math.cos(tr.rotY + 0.8) * 0.75 * s,
          tr.y + 5.5 * s,
          tr.z - Math.sin(tr.rotY + 0.8) * 0.75 * s,
        );
        _dummy.rotation.set(-0.25, tr.rotY + 0.8, 1.12);
        _dummy.scale.set(0.12 * s, 1.9 * s, 0.12 * s);
        _dummy.updateMatrix();
        limb2Ref.current.setMatrixAt(i, _dummy.matrix);
        limb2Ref.current.setColorAt(i, _col);
      }
    }
    [trunkRef.current, limb1Ref.current, limb2Ref.current].forEach((m) => {
      if (!m) return;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    });
  }, [deadTrees]);

  if (deadTrees.length === 0) return null;
  const isThermal = visionMode === 'thermal';

  return (
    <group>
      <instancedMesh
        ref={trunkRef}
        args={[undefined, undefined, deadTrees.length]}
        castShadow
        receiveShadow>
        <cylinderGeometry args={[0.28, 0.95, 1, 6]} />
        {isThermal ? (
          <meshBasicMaterial color="#1a222d" />
        ) : (
          <meshStandardMaterial roughness={0.96} />
        )}
      </instancedMesh>
      <instancedMesh
        ref={limb1Ref}
        args={[undefined, undefined, deadTrees.length]}
        castShadow>
        <cylinderGeometry args={[0.35, 1.0, 1, 5]} />
        {isThermal ? (
          <meshBasicMaterial color="#1a222d" />
        ) : (
          <meshStandardMaterial roughness={0.96} />
        )}
      </instancedMesh>
      <instancedMesh
        ref={limb2Ref}
        args={[undefined, undefined, deadTrees.length]}>
        <cylinderGeometry args={[0.35, 1.0, 1, 5]} />
        {isThermal ? (
          <meshBasicMaterial color="#1a222d" />
        ) : (
          <meshStandardMaterial roughness={0.96} />
        )}
      </instancedMesh>
    </group>
  );
});

/** Industrial Oil Refinery (НПЗ) ground plane + sweeping asphalt highway ribbon. */
export const RefineryGround = React.memo(function RefineryGround({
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
    const geom = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 110, 110);
    geom.rotateX(-Math.PI / 2);
    const pos = geom.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, sampleTerrainHeight(x, z, sector, 'refinery'));
    }
    geom.computeVertexNormals();
    return geom;
  }, [sector]);

  const highwayGeo = useMemo(() => {
    const samples = getRoadSamples(sector, 'refinery');
    const halfW = 11.0;
    const count = samples.length;
    const positions = new Float32Array(count * 2 * 3);
    const uvs = new Float32Array(count * 2 * 2);
    const indices: number[] = [];

    for (let i = 0; i < count; i++) {
      const s = samples[i];
      const lx = s.x - s.nx * halfW;
      const lz = s.z - s.nz * halfW;
      const rx = s.x + s.nx * halfW;
      const rz = s.z + s.nz * halfW;
      const baseY = Math.max(0, sampleTerrainHeight(s.x, s.z, sector, 'refinery')) + 0.14;
      const vIdx = i * 2;
      positions[vIdx * 3 + 0] = lx;
      positions[vIdx * 3 + 1] = baseY;
      positions[vIdx * 3 + 2] = lz;
      positions[(vIdx + 1) * 3 + 0] = rx;
      positions[(vIdx + 1) * 3 + 1] = baseY;
      positions[(vIdx + 1) * 3 + 2] = rz;
      const vCoord = s.arcLen / 28.0;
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

  const groundSet = useMemo(() => createSplitTerrainDetailPBR(), []);
  const asphaltTex = useMemo(() => createAsphaltHighwayTexture(), []);

  useEffect(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();
    applyMaxAnisotropy(asphaltTex, maxAniso);
    applyMaxAnisotropy(groundSet.map, maxAniso);
    applyMaxAnisotropy(groundSet.bumpMap, maxAniso);
    applyMaxAnisotropy(groundSet.roughnessMap, maxAniso);
    applyMaxAnisotropy(groundSet.normalMap, maxAniso);
  }, [gl, asphaltTex, groundSet]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      highwayGeo.dispose();
      disposePBRSet(groundSet);
      asphaltTex.dispose();
    };
  }, [geometry, highwayGeo, groundSet, asphaltTex]);

  return (
    <group>
      <mesh ref={terrainMeshRef} geometry={geometry} receiveShadow>
        {isThermal ? (
          <meshBasicMaterial color="#0b1118" />
        ) : (
          <meshStandardMaterial
            color={isWinter ? '#cfdce8' : '#656962'}
            map={groundSet.map}
            normalMap={groundSet.normalMap}
            roughnessMap={groundSet.roughnessMap}
            roughness={1.0}
            metalness={0.04}
          />
        )}
      </mesh>
      {/* Concrete Industrial Apron slabs flanking the highway */}
      <mesh position={[105, 0.04, 137]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[108, 126]} />
        <meshStandardMaterial color={isThermal ? '#141d26' : '#585c5e'} roughness={0.92} />
      </mesh>
      <mesh position={[114, 0.04, -152]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[112, 132]} />
        <meshStandardMaterial color={isThermal ? '#141d26' : '#585c5e'} roughness={0.92} />
      </mesh>
      <mesh position={[-96, 0.04, -56]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[92, 220]} />
        <meshStandardMaterial color={isThermal ? '#141d26' : '#52575b'} roughness={0.92} />
      </mesh>
      {/* Wide Asphalt Highway */}
      <mesh geometry={highwayGeo} receiveShadow frustumCulled={false}>
        {isThermal ? (
          <meshBasicMaterial
            color="#1f2c3a"
            side={THREE.DoubleSide}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        ) : (
          <meshStandardMaterial
            map={asphaltTex}
            roughness={0.78}
            metalness={0.08}
            side={THREE.DoubleSide}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        )}
      </mesh>
    </group>
  );
});

/** Animated flickering flame capping industrial flare stacks on Map 3. */
function FlareFlame({position}: {position: [number, number, number]}) {
  const f1 = useRef<THREE.Mesh>(null);
  const f2 = useRef<THREE.Mesh>(null);
  const lightRef = useRef<THREE.PointLight>(null);

  useFrame(({clock}) => {
    const t = clock.elapsedTime;
    if (f1.current) {
      f1.current.scale.set(
        1.0 + Math.sin(t * 14) * 0.25,
        1.2 + Math.sin(t * 21) * 0.4,
        1.0 + Math.cos(t * 17) * 0.25,
      );
    }
    if (f2.current) {
      f2.current.scale.set(
        0.7 + Math.cos(t * 19) * 0.22,
        1.0 + Math.cos(t * 25) * 0.35,
        0.7 + Math.sin(t * 15) * 0.22,
      );
    }
    if (lightRef.current) {
      lightRef.current.intensity = 42 + Math.sin(t * 18) * 14;
    }
  });

  return (
    <group position={position}>
      <mesh ref={f1} position={[0, 3.2, 0]}>
        <coneGeometry args={[2.1, 6.8, 8]} />
        <meshBasicMaterial color="#ff6a1a" toneMapped={false} />
      </mesh>
      <mesh ref={f2} position={[0.4, 2.4, -0.3]}>
        <coneGeometry args={[1.3, 4.4, 7]} />
        <meshBasicMaterial color="#fde047" toneMapped={false} />
      </mesh>
      <pointLight
        ref={lightRef}
        color="#ff8c2a"
        intensity={45}
        distance={95}
        decay={1.6}
        castShadow={false}
      />
    </group>
  );
}

/**
 * Full Industrial Oil Refinery (НПЗ) & Highway 3D Environment (Map 3):
 * Cylindrical white/weathered steel storage tanks, distillation columns, overhead pipe racks,
 * flare stacks, bund containment walls & control houses — all registering solid Box3 colliders!
 */
export const RefinerySectorMesh = React.memo(function RefinerySectorMesh({
  refinery,
  visionMode = 'day',
}: {
  refinery: RefinerySectorLayout;
  visionMode?: VisionMode;
}) {
  const isThermal = visionMode === 'thermal';

  useEffect(() => {
    populateRefineryCollidersFromLayout(refinery);
    return () => {
      clearSolidColliders('refinery');
    };
  }, [refinery]);

  return (
    <group>
      {/* Large Cylindrical Fuel Storage Tanks */}
      {refinery.tanks.map((tk) => (
        <group key={`tank-${tk.id}`} position={[tk.x, 0, tk.z]}>
          {/* Concrete ring foundation */}
          <mesh position={[0, 0.35, 0]} receiveShadow>
            <cylinderGeometry args={[tk.radius + 0.65, tk.radius + 0.9, 0.7, 28]} />
            <meshStandardMaterial color={isThermal ? '#1b242f' : '#5e6266'} roughness={0.95} />
          </mesh>
          {/* Main white/grey weathered steel cylinder body */}
          <mesh position={[0, 0.7 + tk.height * 0.5, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[tk.radius, tk.radius, tk.height, 28]} />
            <meshStandardMaterial
              color={isThermal ? '#cbd5e1' : tk.color}
              roughness={0.48}
              metalness={0.44}
            />
          </mesh>
          {/* Hazard identification stripe ring */}
          <mesh position={[0, tk.height * 0.76, 0]}>
            <cylinderGeometry args={[tk.radius + 0.12, tk.radius + 0.12, 1.35, 28]} />
            <meshStandardMaterial
              color={isThermal ? '#f59e0b' : tk.stripeColor}
              roughness={0.55}
              metalness={0.22}
            />
          </mesh>
          {/* Slight domed steel roof cap + rooftop handrail ring */}
          <mesh position={[0, 0.7 + tk.height + 0.45, 0]} castShadow>
            <cylinderGeometry args={[tk.radius * 0.72, tk.radius + 0.15, 0.9, 28]} />
            <meshStandardMaterial
              color={isThermal ? '#94a3b8' : '#7b8288'}
              roughness={0.5}
              metalness={0.55}
            />
          </mesh>
          <mesh
            position={[0, 0.7 + tk.height + 1.0, 0]}
            rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[tk.radius * 0.97, 0.14, 6, 28]} />
            <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.35} />
          </mesh>
          {/* External steel access stair/ladder spine */}
          <mesh position={[tk.radius + 0.45, 0.7 + tk.height * 0.5, 0]}>
            <boxGeometry args={[0.75, tk.height + 0.4, 1.1]} />
            <meshStandardMaterial color="#475569" metalness={0.7} roughness={0.4} />
          </mesh>
        </group>
      ))}

      {/* Tall Distillation Towers & Flare Stacks */}
      {refinery.towers.map((tw) => (
        <group key={`tower-${tw.id}`} position={[tw.x, 0, tw.z]}>
          <mesh position={[0, tw.height * 0.5, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[tw.radius * 0.88, tw.radius, tw.height, 20]} />
            <meshStandardMaterial
              color={isThermal ? '#e2e8f0' : tw.isFlare ? '#475059' : '#8b9298'}
              roughness={0.42}
              metalness={0.68}
            />
          </mesh>
          {/* Multi-level steel catwalk collars */}
          {[0.32, 0.58, 0.82].map((frac, ci) => (
            <group key={`cat-${ci}`} position={[0, tw.height * frac, 0]}>
              <mesh>
                <cylinderGeometry args={[tw.radius + 1.25, tw.radius + 1.25, 0.45, 16]} />
                <meshStandardMaterial color="#334155" metalness={0.76} roughness={0.38} />
              </mesh>
              <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.95, 0]}>
                <torusGeometry args={[tw.radius + 1.18, 0.1, 6, 18]} />
                <meshStandardMaterial color="#ca8a04" roughness={0.55} />
              </mesh>
            </group>
          ))}
          {tw.isFlare ? (
            <FlareFlame position={[0, tw.height + 0.4, 0]} />
          ) : (
            <mesh position={[0, tw.height + 0.9, 0]}>
              <sphereGeometry args={[0.45, 8, 8]} />
              <meshBasicMaterial color="#ef4444" toneMapped={false} />
            </mesh>
          )}
        </group>
      ))}

      {/* Elevated Overhead Steel Pipe Bridges spanning the highway & complex */}
      {refinery.pipes.map((pp, pi) => {
        const dx = pp.x1 - pp.x0;
        const dz = pp.z1 - pp.z0;
        const len = Math.hypot(dx, dz);
        const mx = (pp.x0 + pp.x1) * 0.5;
        const mz = (pp.z0 + pp.z1) * 0.5;
        const rotY = Math.atan2(dx, dz);
        return (
          <group key={`pipe-${pi}`} position={[mx, 0, mz]} rotation={[0, rotY, 0]}>
            {/* Twin horizontal steel pipeline cylinders */}
            {[-0.85, 0.85].map((ox, oi) => (
              <mesh
                key={oi}
                position={[ox, pp.y, 0]}
                rotation={[Math.PI / 2, 0, 0]}
                castShadow>
                <cylinderGeometry args={[pp.radius, pp.radius, len, 12]} />
                <meshStandardMaterial
                  color={isThermal ? '#cbd5e1' : oi === 0 ? '#7a8289' : '#9ca3af'}
                  metalness={0.72}
                  roughness={0.36}
                />
              </mesh>
            ))}
            {/* Support portal legs safely positioned outside highway width */}
            {[-len * 0.45, len * 0.45].map((lz, li) => (
              <group key={li} position={[0, 0, lz]}>
                <mesh position={[-1.4, pp.y * 0.5, 0]} castShadow>
                  <boxGeometry args={[0.45, pp.y, 0.45]} />
                  <meshStandardMaterial color="#334155" metalness={0.78} roughness={0.4} />
                </mesh>
                <mesh position={[1.4, pp.y * 0.5, 0]} castShadow>
                  <boxGeometry args={[0.45, pp.y, 0.45]} />
                  <meshStandardMaterial color="#334155" metalness={0.78} roughness={0.4} />
                </mesh>
              </group>
            ))}
          </group>
        );
      })}

      {/* Concrete Bund Containment Walls & Highway Blast Barriers */}
      {refinery.walls.map((w, wi) => (
        <mesh
          key={`wall-${wi}`}
          position={[w.x, w.height * 0.5, w.z]}
          rotation={[0, w.rotY, 0]}
          castShadow
          receiveShadow>
          <boxGeometry args={[w.length, w.height, 1.1]} />
          <meshStandardMaterial color={isThermal ? '#202935' : '#6c7075'} roughness={0.94} />
        </mesh>
      ))}

      {/* Control Houses & Pump Stations */}
      {refinery.buildings.map((b) => (
        <group key={`rb-${b.id}`} position={[b.x, 0, b.z]} rotation={[0, b.rotY, 0]}>
          <mesh position={[0, b.height * 0.5, 0]} castShadow receiveShadow>
            <boxGeometry args={[b.width, b.height, b.depth]} />
            <meshStandardMaterial
              color={isThermal ? '#475569' : b.color}
              roughness={0.86}
              metalness={0.18}
            />
          </mesh>
          {/* Roof parapet & industrial HVAC boxes */}
          <mesh position={[0, b.height + 0.3, 0]}>
            <boxGeometry args={[b.width + 0.4, 0.6, b.depth + 0.4]} />
            <meshStandardMaterial color="#3f464d" roughness={0.8} />
          </mesh>
          <mesh position={[-b.width * 0.2, b.height + 1.1, 0]}>
            <boxGeometry args={[3.2, 1.2, 2.6]} />
            <meshStandardMaterial color="#64748b" metalness={0.55} roughness={0.45} />
          </mesh>
        </group>
      ))}
    </group>
  );
});
