import {useFrame} from '@react-three/fiber';
import React, {useEffect, useMemo, useRef} from 'react';
import * as THREE from 'three';
import {PAYLOAD_PRESETS, SectorTheme} from './constants';
import {sampleTerrainHeight} from './environment';
import {
  createArmorPBR,
  createBirchBarkTexture,
  createCarbonFiberPBR,
  createContactShadowTexture,
  createCratePBR,
  createMeshNetTexture,
  createRockPBR,
  createSkyDomeTexture,
  createSnowTerrainPBR,
  createTireTreadPBR,
  createTrackBeltPBR,
  createUniformCamoTexture,
  createWeatheredCylinderPBR,
  createWinterCamoArmorPBR,
  disposePBRSet,
} from './textures';
import {
  BiomeId,
  BlackboxPoint,
  DetachedPartKind,
  ForestPropInstance,
  ObstacleEntity,
  PayloadId,
  TargetEntity,
  TopplingTreeState,
  TrainingGate,
  VisionMode,
  WarheadId,
  WeatherMode,
} from './types';

const _dummy = new THREE.Object3D();
const _col = new THREE.Color();

/** Shared procedural PBR texture-set cache (albedo + bump + roughness) disposed on unmount. */
export function useSharedMaterials() {
  const materials = useMemo(() => {
    const armor = createArmorPBR('#4b5a3d');
    const winterArmor = createWinterCamoArmorPBR();
    const tireTread = createTireTreadPBR();
    const trackBelt = createTrackBeltPBR();
    const carbonFiber = createCarbonFiberPBR();
    const uniformCamo = createUniformCamoTexture();
    const contactShadow = createContactShadowTexture();
    const crate = createCratePBR();
    const rock = createRockPBR('#61675f');
    const cylinder = createWeatheredCylinderPBR();
    const meshNet = createMeshNetTexture();
    const birchBark = createBirchBarkTexture();
    const snowFloor = createSnowTerrainPBR();
    return {
      armor,
      winterArmor,
      tireTread,
      trackBelt,
      carbonFiber,
      uniformCamo,
      contactShadow,
      crate,
      rock,
      cylinder,
      meshNet,
      birchBark,
      snowFloor,
    };
  }, []);

  useEffect(() => {
    return () => {
      disposePBRSet(materials.armor);
      disposePBRSet(materials.winterArmor);
      disposePBRSet(materials.tireTread);
      disposePBRSet(materials.trackBelt);
      disposePBRSet(materials.carbonFiber);
      materials.uniformCamo.dispose();
      materials.contactShadow.dispose();
      disposePBRSet(materials.crate);
      disposePBRSet(materials.rock);
      disposePBRSet(materials.cylinder);
      disposePBRSet(materials.snowFloor);
      materials.meshNet.dispose();
      materials.birchBark.dispose();
    };
  }, [materials]);

  return materials;
}

/** Grounded soft radial ambient occlusion contact shadow placed beneath wheels, tracks, boots & props. */
export const ContactShadowDisc = React.memo(function ContactShadowDisc({
  texture,
  width,
  length,
  y = 0.04,
  opacity = 0.85,
}: {
  texture: THREE.CanvasTexture;
  width: number;
  length: number;
  y?: number;
  opacity?: number;
}) {
  return (
    <mesh position={[0, y, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={-1}>
      <planeGeometry args={[width, length]} />
      <meshBasicMaterial
        map={texture}
        transparent
        opacity={opacity}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-1}
      />
    </mesh>
  );
});

/** Reusable detailed off-road military tire with treaded PBR rubber, steel rim & axle cap. */
function DetailedOffroadWheel({
  position,
  radius,
  width,
  mats,
  hubColor = '#404c36',
  side = 1,
}: {
  position: [number, number, number];
  radius: number;
  width: number;
  mats: ReturnType<typeof useSharedMaterials>;
  hubColor?: string;
  side?: -1 | 1;
}) {
  return (
    <group position={position}>
      <mesh rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
        <cylinderGeometry args={[radius, radius, width, 16]} />
        <meshStandardMaterial
          map={mats.tireTread.map}
          bumpMap={mats.tireTread.bumpMap}
          bumpScale={0.09}
          roughnessMap={mats.tireTread.roughnessMap}
          roughness={1.0}
          metalness={0.06}
        />
      </mesh>
      <mesh rotation={[0, Math.PI / 2, 0]} position={[side * (width * 0.44), 0, 0]}>
        <torusGeometry args={[radius * 0.82, radius * 0.14, 6, 16]} />
        <meshStandardMaterial color="#191a1c" roughness={0.92} />
      </mesh>
      <mesh position={[side * (width * 0.48), 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[radius * 0.56, radius * 0.58, 0.08, 12]} />
        <meshStandardMaterial color={hubColor} roughness={0.58} metalness={0.52} />
      </mesh>
      <mesh position={[side * (width * 0.54), 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[radius * 0.19, radius * 0.22, 0.1, 8]} />
        <meshStandardMaterial color="#1f2326" roughness={0.4} metalness={0.78} />
      </mesh>
    </group>
  );
}

/**
 * Multi-layered anti-drone mesh cage ("Cope Cage") with steel framing, optional dual-layer grid,
 * angled side skirts, and deliberate tactical entry gaps (open rear overhang).
 */
const CopeCageCanopy = React.memo(function CopeCageCanopy({
  width,
  length,
  height,
  legBottom = 0,
  withSides = false,
  dualLayer = false,
  rearGap = false,
  angledSkirts = false,
  offsetZ = 0,
}: {
  width: number;
  length: number;
  height: number;
  legBottom?: number;
  withSides?: boolean;
  dualLayer?: boolean;
  rearGap?: boolean;
  angledSkirts?: boolean;
  offsetZ?: number;
  meshNet?: THREE.CanvasTexture;
}) {
  const hw = width * 0.5;
  const hl = length * 0.5;
  const legH = Math.max(0.6, height - legBottom);
  const legY = legBottom + legH * 0.5;
  const effectiveLen = rearGap ? length * 0.72 : length;
  const effectiveCenterZ = rearGap ? -length * 0.14 : 0;
  const roofBackZ = effectiveCenterZ + effectiveLen * 0.5;
  const roofFrontZ = effectiveCenterZ - effectiveLen * 0.5;

  return (
    <group position={[0, 0, offsetZ]}>
      {[
        [-hw, roofFrontZ],
        [hw, roofFrontZ],
        [-hw, roofBackZ],
        [hw, roofBackZ],
      ].map(([px, pz], i) => (
        <mesh key={i} position={[px, legY, pz]} castShadow>
          <cylinderGeometry args={[0.075, 0.09, legH, 6]} />
          <meshStandardMaterial color="#475569" metalness={0.76} roughness={0.38} />
        </mesh>
      ))}
      <mesh position={[0, height, roofFrontZ]}>
        <boxGeometry args={[width + 0.18, 0.13, 0.13]} />
        <meshStandardMaterial color="#1f2937" metalness={0.72} roughness={0.4} />
      </mesh>
      <mesh position={[0, height, roofBackZ]}>
        <boxGeometry args={[width + 0.18, 0.13, 0.13]} />
        <meshStandardMaterial color="#1f2937" metalness={0.72} roughness={0.4} />
      </mesh>
      <mesh position={[-hw, height, effectiveCenterZ]}>
        <boxGeometry args={[0.13, 0.13, effectiveLen + 0.18]} />
        <meshStandardMaterial color="#1f2937" metalness={0.72} roughness={0.4} />
      </mesh>
      <mesh position={[hw, height, effectiveCenterZ]}>
        <boxGeometry args={[0.13, 0.13, effectiveLen + 0.18]} />
        <meshStandardMaterial color="#1f2937" metalness={0.72} roughness={0.4} />
      </mesh>
      <mesh position={[0, height, effectiveCenterZ]}>
        <boxGeometry args={[width + 0.1, 0.08, 0.08]} />
        <meshStandardMaterial color="#334155" metalness={0.7} />
      </mesh>
      <mesh
        position={[0, height + 0.05, effectiveCenterZ]}
        rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width, effectiveLen, 9, 11]} />
        <meshBasicMaterial
          color="#cbd5e1"
          wireframe
          transparent
          opacity={0.84}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh
        position={[0, height + 0.03, effectiveCenterZ]}
        rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[width, effectiveLen]} />
        <meshBasicMaterial
          color="#94a3b8"
          transparent
          opacity={0.14}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      {dualLayer && (
        <group>
          <mesh
            position={[0, height + 0.42, effectiveCenterZ]}
            rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[width * 0.96, effectiveLen * 0.94, 7, 9]} />
            <meshBasicMaterial
              color="#f8fafc"
              wireframe
              transparent
              opacity={0.68}
              side={THREE.DoubleSide}
            />
          </mesh>
          {[
            [-hw * 0.94, roofFrontZ + 0.18],
            [hw * 0.94, roofFrontZ + 0.18],
            [-hw * 0.94, roofBackZ - 0.18],
            [hw * 0.94, roofBackZ - 0.18],
          ].map(([sx, sz], i) => (
            <mesh key={`r-${i}`} position={[sx, height + 0.21, sz]}>
              <cylinderGeometry args={[0.04, 0.04, 0.42, 5]} />
              <meshStandardMaterial color="#334155" metalness={0.75} />
            </mesh>
          ))}
        </group>
      )}
      {angledSkirts && (
        <>
          <mesh
            position={[-hw - 0.34, height - 0.65, effectiveCenterZ]}
            rotation={[0, Math.PI / 2, 0.34]}>
            <planeGeometry args={[effectiveLen * 0.88, 1.35, 8, 3]} />
            <meshBasicMaterial
              color="#cbd5e1"
              wireframe
              transparent
              opacity={0.78}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh
            position={[hw + 0.34, height - 0.65, effectiveCenterZ]}
            rotation={[0, Math.PI / 2, -0.34]}>
            <planeGeometry args={[effectiveLen * 0.88, 1.35, 8, 3]} />
            <meshBasicMaterial
              color="#cbd5e1"
              wireframe
              transparent
              opacity={0.78}
              side={THREE.DoubleSide}
            />
          </mesh>
        </>
      )}
      {withSides && (
        <>
          <mesh
            position={[-hw, legY + legH * 0.12, effectiveCenterZ]}
            rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[effectiveLen * 0.9, legH * 0.72, 10, 4]} />
            <meshBasicMaterial
              color="#cbd5e1"
              wireframe
              transparent
              opacity={0.72}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh
            position={[hw, legY + legH * 0.12, effectiveCenterZ]}
            rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[effectiveLen * 0.9, legH * 0.72, 10, 4]} />
            <meshBasicMaterial
              color="#cbd5e1"
              wireframe
              transparent
              opacity={0.72}
              side={THREE.DoubleSide}
            />
          </mesh>
          {!rearGap && (
            <mesh position={[0, legY + legH * 0.12, hl]}>
              <planeGeometry args={[width, legH * 0.72, 8, 4]} />
              <meshBasicMaterial
                color="#cbd5e1"
                wireframe
                transparent
                opacity={0.68}
                side={THREE.DoubleSide}
              />
            </mesh>
          )}
        </>
      )}
    </group>
  );
});

/** Painted overcast sky dome (sized for 2000x2000 world). */
export const SkyDome = React.memo(function SkyDome({
  zenith,
  horizon,
  sunColor,
  visionMode = 'day',
  weather = 'clear',
}: {
  zenith: string;
  horizon: string;
  sunColor: string;
  visionMode?: VisionMode;
  weather?: WeatherMode;
}) {
  const tex = useMemo(
    () => createSkyDomeTexture(zenith, horizon, sunColor),
    [zenith, horizon, sunColor],
  );
  useEffect(() => () => tex.dispose(), [tex]);

  return (
    <mesh position={[0, 0, 0]} scale={[-1, 1, 1]}>
      <sphereGeometry args={[2400, 32, 20]} />
      {visionMode === 'thermal' ? (
        <meshBasicMaterial color="#090e14" side={THREE.BackSide} fog={false} depthWrite={false} />
      ) : visionMode === 'nvg' ? (
        <meshBasicMaterial
          map={tex}
          color="#32a866"
          side={THREE.BackSide}
          fog={false}
          depthWrite={false}
        />
      ) : weather === 'rain' ? (
        <meshBasicMaterial color="#4f5b66" side={THREE.BackSide} fog={false} depthWrite={false} />
      ) : weather === 'fog' ? (
        <meshBasicMaterial color="#9ea8a4" side={THREE.BackSide} fog={false} depthWrite={false} />
      ) : (
        <meshBasicMaterial map={tex} side={THREE.BackSide} fog={false} depthWrite={false} />
      )}
    </mesh>
  );
});

/**
 * Dense green pine, birch & oak InstancedMesh forest belt on the right side of the winding road
 * (strictly >= 15 units clear of the road centerline), plus natural shrubs, logs & boulders.
 */
export const ForestInstancedField = React.memo(function ForestInstancedField({
  pineTrees,
  oakTrees = [],
  birchTrees,
  shrubs,
  fallenLogs,
  boulders,
  mats,
  theme,
  biome = 'summer',
  visionMode = 'day',
  snappedTreeKeys = {},
}: {
  pineTrees: ForestPropInstance[];
  oakTrees?: ForestPropInstance[];
  birchTrees: ForestPropInstance[];
  shrubs: ForestPropInstance[];
  fallenLogs: ForestPropInstance[];
  boulders: ForestPropInstance[];
  mats: ReturnType<typeof useSharedMaterials>;
  theme: SectorTheme;
  biome?: BiomeId;
  visionMode?: VisionMode;
  snappedTreeKeys?: Record<string, boolean>;
}) {
  const isThermal = visionMode === 'thermal';
  const pineTrunkRef = useRef<THREE.InstancedMesh>(null);
  const pineTier1Ref = useRef<THREE.InstancedMesh>(null);
  const pineTier2Ref = useRef<THREE.InstancedMesh>(null);
  const pineTier3Ref = useRef<THREE.InstancedMesh>(null);
  const pineTier4Ref = useRef<THREE.InstancedMesh>(null);

  const oakTrunkRef = useRef<THREE.InstancedMesh>(null);
  const oakCrown1Ref = useRef<THREE.InstancedMesh>(null);
  const oakCrown2Ref = useRef<THREE.InstancedMesh>(null);

  const birchTrunkRef = useRef<THREE.InstancedMesh>(null);
  const birchCrown1Ref = useRef<THREE.InstancedMesh>(null);
  const birchCrown2Ref = useRef<THREE.InstancedMesh>(null);

  const shrubRef = useRef<THREE.InstancedMesh>(null);
  const logRef = useRef<THREE.InstancedMesh>(null);
  const boulderRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    for (let i = 0; i < pineTrees.length; i++) {
      const tr = pineTrees[i];
      const snapped = Boolean(snappedTreeKeys[`pine-${i}`]);
      const s = snapped ? 0.0001 : tr.scale;
      _col.set(theme.pineColors[tr.colorIdx % theme.pineColors.length]);

      if (pineTrunkRef.current) {
        _dummy.position.set(tr.x, snapped ? -999 : tr.y + 4.8 * s, tr.z);
        _dummy.rotation.set(tr.leanX, tr.rotY, tr.leanZ);
        _dummy.scale.set(0.56 * s, 10.0 * s, 0.56 * s);
        _dummy.updateMatrix();
        pineTrunkRef.current.setMatrixAt(i, _dummy.matrix);
      }
      const tiers = [
        {ref: pineTier1Ref.current, y: 5.2, r: 4.5, h: 5.1, shade: 0.78},
        {ref: pineTier2Ref.current, y: 8.6, r: 3.7, h: 4.9, shade: 0.9},
        {ref: pineTier3Ref.current, y: 12.1, r: 2.75, h: 4.8, shade: 1.03},
        {ref: pineTier4Ref.current, y: 15.6, r: 1.8, h: 4.6, shade: 1.18},
      ];
      for (let ti = 0; ti < tiers.length; ti++) {
        const tier = tiers[ti];
        if (!tier.ref) continue;
        _dummy.position.set(tr.x, snapped ? -999 : tr.y + tier.y * s, tr.z);
        _dummy.rotation.set(tr.leanX, tr.rotY + ti * 0.65, tr.leanZ);
        _dummy.scale.set(tier.r * s, tier.h * s, tier.r * s);
        _dummy.updateMatrix();
        tier.ref.setMatrixAt(i, _dummy.matrix);
        tier.ref.setColorAt(i, _col.clone().multiplyScalar(tier.shade));
      }
    }
    [
      pineTrunkRef.current,
      pineTier1Ref.current,
      pineTier2Ref.current,
      pineTier3Ref.current,
      pineTier4Ref.current,
    ].forEach((m) => {
      if (!m) return;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    });

    for (let i = 0; i < birchTrees.length; i++) {
      const tr = birchTrees[i];
      const snapped = Boolean(snappedTreeKeys[`birch-${i}`]);
      const s = snapped ? 0.0001 : tr.scale;
      _col.set(theme.birchColors[tr.colorIdx % theme.birchColors.length]);

      if (birchTrunkRef.current) {
        _dummy.position.set(tr.x, snapped ? -999 : tr.y + 6.2 * s, tr.z);
        _dummy.rotation.set(tr.leanX, tr.rotY, tr.leanZ);
        _dummy.scale.set(0.42 * s, 12.4 * s, 0.42 * s);
        _dummy.updateMatrix();
        birchTrunkRef.current.setMatrixAt(i, _dummy.matrix);
      }
      if (birchCrown1Ref.current) {
        _dummy.position.set(tr.x, snapped ? -999 : tr.y + 13.6 * s, tr.z);
        _dummy.rotation.set(0, tr.rotY, 0);
        _dummy.scale.set(3.5 * s, 3.4 * s, 3.5 * s);
        _dummy.updateMatrix();
        birchCrown1Ref.current.setMatrixAt(i, _dummy.matrix);
        birchCrown1Ref.current.setColorAt(i, _col);
      }
      if (birchCrown2Ref.current) {
        _dummy.position.set(
          tr.x + Math.cos(tr.rotY) * 1.35 * s,
          snapped ? -999 : tr.y + 11.4 * s,
          tr.z + Math.sin(tr.rotY) * 1.35 * s,
        );
        _dummy.rotation.set(0, tr.rotY + 0.9, 0);
        _dummy.scale.set(2.6 * s, 2.4 * s, 2.6 * s);
        _dummy.updateMatrix();
        birchCrown2Ref.current.setMatrixAt(i, _dummy.matrix);
        birchCrown2Ref.current.setColorAt(i, _col.clone().multiplyScalar(1.12));
      }
    }
    [birchTrunkRef.current, birchCrown1Ref.current, birchCrown2Ref.current].forEach((m) => {
      if (!m) return;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    });

    const oakPalette = ['#4d6b32', '#3d5a26', '#2f471e'];
    for (let i = 0; i < oakTrees.length; i++) {
      const tr = oakTrees[i];
      const snapped = Boolean(snappedTreeKeys[`oak-${i}`]);
      const s = snapped ? 0.0001 : tr.scale;
      _col.set(oakPalette[tr.colorIdx % oakPalette.length]);
      if (oakTrunkRef.current) {
        _dummy.position.set(tr.x, snapped ? -999 : tr.y + 5.8 * s, tr.z);
        _dummy.rotation.set(tr.leanX, tr.rotY, tr.leanZ);
        _dummy.scale.set(0.75 * s, 11.6 * s, 0.75 * s);
        _dummy.updateMatrix();
        oakTrunkRef.current.setMatrixAt(i, _dummy.matrix);
      }
      if (oakCrown1Ref.current) {
        _dummy.position.set(tr.x, snapped ? -999 : tr.y + 13.0 * s, tr.z);
        _dummy.rotation.set(0.1, tr.rotY, -0.08);
        _dummy.scale.set(4.9 * s, 4.2 * s, 4.7 * s);
        _dummy.updateMatrix();
        oakCrown1Ref.current.setMatrixAt(i, _dummy.matrix);
        oakCrown1Ref.current.setColorAt(i, _col);
      }
      if (oakCrown2Ref.current) {
        _dummy.position.set(
          tr.x + Math.cos(tr.rotY) * 2.1 * s,
          snapped ? -999 : tr.y + 10.9 * s,
          tr.z + Math.sin(tr.rotY) * 2.1 * s,
        );
        _dummy.rotation.set(-0.08, tr.rotY + 1.1, 0.1);
        _dummy.scale.set(3.8 * s, 3.1 * s, 3.6 * s);
        _dummy.updateMatrix();
        oakCrown2Ref.current.setMatrixAt(i, _dummy.matrix);
        oakCrown2Ref.current.setColorAt(i, _col.clone().multiplyScalar(1.14));
      }
    }
    [oakTrunkRef.current, oakCrown1Ref.current, oakCrown2Ref.current].forEach((m) => {
      if (!m) return;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
    });

    for (let i = 0; i < shrubs.length; i++) {
      const sh = shrubs[i];
      const s = sh.scale;
      _col.set(theme.grassColor).multiplyScalar(0.84 + (sh.colorIdx % 3) * 0.14);
      if (shrubRef.current) {
        _dummy.position.set(sh.x, sh.y + 0.68 * s, sh.z);
        _dummy.rotation.set(0, sh.rotY, 0);
        _dummy.scale.set(1.7 * s, 1.0 * s, 1.7 * s);
        _dummy.updateMatrix();
        shrubRef.current.setMatrixAt(i, _dummy.matrix);
        shrubRef.current.setColorAt(i, _col);
      }
    }
    if (shrubRef.current) {
      shrubRef.current.instanceMatrix.needsUpdate = true;
      if (shrubRef.current.instanceColor) shrubRef.current.instanceColor.needsUpdate = true;
      shrubRef.current.computeBoundingSphere();
    }

    for (let i = 0; i < fallenLogs.length; i++) {
      const lg = fallenLogs[i];
      const s = lg.scale;
      if (logRef.current) {
        _dummy.position.set(lg.x, lg.y + 0.42 * s, lg.z);
        _dummy.rotation.set(0, lg.rotY, Math.PI / 2);
        _dummy.scale.set(0.45 * s, 4.8 * s, 0.52 * s);
        _dummy.updateMatrix();
        logRef.current.setMatrixAt(i, _dummy.matrix);
      }
    }
    if (logRef.current) {
      logRef.current.instanceMatrix.needsUpdate = true;
      logRef.current.computeBoundingSphere();
    }

    for (let i = 0; i < boulders.length; i++) {
      const bd = boulders[i];
      const s = bd.scale;
      if (boulderRef.current) {
        _dummy.position.set(bd.x, bd.y + 0.55 * s, bd.z);
        _dummy.rotation.set(bd.leanX, bd.rotY, bd.leanZ);
        _dummy.scale.set(1.4 * s, 0.9 * s, 1.2 * s);
        _dummy.updateMatrix();
        boulderRef.current.setMatrixAt(i, _dummy.matrix);
      }
    }
    if (boulderRef.current) {
      boulderRef.current.instanceMatrix.needsUpdate = true;
      boulderRef.current.computeBoundingSphere();
    }
  }, [pineTrees, oakTrees, birchTrees, shrubs, fallenLogs, boulders, theme, snappedTreeKeys]);

  useFrame(({clock}) => {
    const t = clock.elapsedTime;
    const t3 = pineTier3Ref.current;
    const t4 = pineTier4Ref.current;
    if (!t3 || !t4) return;
    const swayCount = Math.min(pineTrees.length, 380);
    for (let i = 0; i < swayCount; i++) {
      if (snappedTreeKeys[`pine-${i}`]) {
        _dummy.position.set(0, -999, 0);
        _dummy.scale.setScalar(0.0001);
        _dummy.updateMatrix();
        t3.setMatrixAt(i, _dummy.matrix);
        t4.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      const tr = pineTrees[i];
      const s = tr.scale;
      const wave = Math.sin(t * 1.15 + tr.x * 0.03 + tr.z * 0.025);
      const swayX = wave * 0.045;
      const swayZ = Math.cos(t * 0.85 + tr.z * 0.03) * 0.035;

      _dummy.position.set(tr.x + swayX * 2.2 * s, tr.y + 12.1 * s, tr.z + swayZ * 2.2 * s);
      _dummy.rotation.set(tr.leanX + swayZ, tr.rotY + 1.3, tr.leanZ - swayX);
      _dummy.scale.set(2.75 * s, 4.8 * s, 2.75 * s);
      _dummy.updateMatrix();
      t3.setMatrixAt(i, _dummy.matrix);

      _dummy.position.set(tr.x + swayX * 4.4 * s, tr.y + 15.6 * s, tr.z + swayZ * 4.4 * s);
      _dummy.rotation.set(tr.leanX + swayZ * 1.35, tr.rotY + 1.95, tr.leanZ - swayX * 1.35);
      _dummy.scale.set(1.8 * s, 4.6 * s, 1.8 * s);
      _dummy.updateMatrix();
      t4.setMatrixAt(i, _dummy.matrix);
    }
    t3.instanceMatrix.needsUpdate = true;
    t4.instanceMatrix.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh
        ref={pineTrunkRef}
        args={[undefined, undefined, Math.max(1, pineTrees.length)]}
        receiveShadow>
        <cylinderGeometry args={[0.52, 1.0, 1, 6]} />
        <meshStandardMaterial color={isThermal ? '#18202c' : '#4a3525'} roughness={0.95} />
      </instancedMesh>
      {[pineTier1Ref, pineTier2Ref, pineTier3Ref, pineTier4Ref].map((ref, idx) => (
        <instancedMesh
          key={idx}
          ref={ref}
          args={[undefined, undefined, Math.max(1, pineTrees.length)]}
          castShadow={idx <= 1}
          receiveShadow>
          <coneGeometry args={[1, 1, 7]} />
          {isThermal ? (
            <meshBasicMaterial color="#131c26" />
          ) : (
            <meshStandardMaterial
              color={biome === 'winter' ? '#eef5fb' : '#ffffff'}
              roughness={biome === 'winter' ? 0.92 : 0.9}
              flatShading
            />
          )}
        </instancedMesh>
      ))}

      {oakTrees.length > 0 && (
        <>
          <instancedMesh
            ref={oakTrunkRef}
            args={[undefined, undefined, Math.max(1, oakTrees.length)]}
            receiveShadow>
            <cylinderGeometry args={[0.62, 1.05, 1, 6]} />
            <meshStandardMaterial color={isThermal ? '#1a222d' : '#3d2c1e'} roughness={0.95} />
          </instancedMesh>
          {[oakCrown1Ref, oakCrown2Ref].map((ref, idx) => (
            <instancedMesh
              key={`oak-${idx}`}
              ref={ref}
              args={[undefined, undefined, Math.max(1, oakTrees.length)]}
              castShadow={idx === 0}
              receiveShadow>
              <dodecahedronGeometry args={[1, 1]} />
              {isThermal ? (
                <meshBasicMaterial color="#16202a" />
              ) : (
                <meshStandardMaterial roughness={0.9} flatShading />
              )}
            </instancedMesh>
          ))}
        </>
      )}

      <instancedMesh
        ref={birchTrunkRef}
        args={[undefined, undefined, Math.max(1, birchTrees.length)]}
        receiveShadow>
        <cylinderGeometry args={[0.48, 0.92, 1, 6]} />
        {isThermal ? (
          <meshBasicMaterial color="#202936" />
        ) : (
          <meshStandardMaterial map={mats.birchBark} roughness={0.86} />
        )}
      </instancedMesh>
      {[birchCrown1Ref, birchCrown2Ref].map((ref, idx) => (
        <instancedMesh
          key={idx}
          ref={ref}
          args={[undefined, undefined, Math.max(1, birchTrees.length)]}
          castShadow={idx === 0}
          receiveShadow>
          <dodecahedronGeometry args={[1, 0]} />
          {isThermal ? (
            <meshBasicMaterial color="#18222e" />
          ) : (
            <meshStandardMaterial roughness={0.88} flatShading />
          )}
        </instancedMesh>
      ))}

      <instancedMesh
        ref={shrubRef}
        args={[undefined, undefined, Math.max(1, shrubs.length)]}
        receiveShadow>
        <dodecahedronGeometry args={[1, 0]} />
        {isThermal ? (
          <meshBasicMaterial color="#121a22" />
        ) : (
          <meshStandardMaterial roughness={0.92} flatShading />
        )}
      </instancedMesh>

      {fallenLogs.length > 0 && (
        <instancedMesh
          ref={logRef}
          args={[undefined, undefined, fallenLogs.length]}
          castShadow
          receiveShadow>
          <cylinderGeometry args={[0.85, 1.0, 1, 7]} />
          <meshStandardMaterial color={isThermal ? '#18202c' : '#533d28'} roughness={0.95} />
        </instancedMesh>
      )}

      {boulders.length > 0 && (
        <instancedMesh
          ref={boulderRef}
          args={[undefined, undefined, boulders.length]}
          castShadow
          receiveShadow>
          <dodecahedronGeometry args={[1, 1]} />
          {isThermal ? (
            <meshBasicMaterial color="#1c242e" />
          ) : (
            <meshStandardMaterial
              map={mats.rock.map}
              bumpMap={mats.rock.bumpMap}
              bumpScale={0.22}
              roughness={0.94}
              flatShading
            />
          )}
        </instancedMesh>
      )}
    </group>
  );
});

/** Natural forest ground props only (ZERO buildings, houses, ruins, walls, or structures!). */
export const ObstacleMesh = React.memo(function ObstacleMesh({
  obs,
  mats,
}: {
  obs: ObstacleEntity;
  mats: ReturnType<typeof useSharedMaterials>;
  sector?: number;
}) {
  if (obs.kind === 'log') {
    return (
      <group position={[obs.x, obs.y, obs.z]} rotation={[0, obs.rotY, 0]}>
        <mesh position={[0, 0.55, 0]} rotation={[0, 0, Math.PI / 2]} castShadow receiveShadow>
          <cylinderGeometry args={[0.52, 0.65, 5.4, 8]} />
          <meshStandardMaterial color="#4e3824" roughness={0.95} />
        </mesh>
        <mesh position={[0.2, 1.05, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.26, 0.34, 3.2, 6]} />
          <meshStandardMaterial color="#3d5e2c" roughness={0.95} />
        </mesh>
      </group>
    );
  }
  return (
    <group
      position={[obs.x, obs.y, obs.z]}
      rotation={[0, obs.rotY, 0]}
      scale={[obs.scaleX, 1, obs.scaleZ]}>
      <mesh position={[0, obs.height * 0.4, 0]} castShadow receiveShadow>
        <dodecahedronGeometry args={[obs.radius, 1]} />
        <meshStandardMaterial
          map={mats.rock.map}
          bumpMap={mats.rock.bumpMap}
          bumpScale={0.24}
          roughnessMap={mats.rock.roughnessMap}
          roughness={1.0}
          flatShading
        />
      </mesh>
    </group>
  );
});

/** Animated flickering fire cluster mounted on burning wrecked vehicles & crashing UAVs (with warm fire light!). */
function WreckFire({
  y = 2.4,
  scale = 1.0,
  withLight = false,
}: {
  y?: number;
  scale?: number;
  withLight?: boolean;
}) {
  const f1 = useRef<THREE.Mesh>(null);
  const f2 = useRef<THREE.Mesh>(null);
  const f3 = useRef<THREE.Mesh>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  useFrame(({clock}) => {
    const t = clock.elapsedTime;
    if (f1.current) {
      f1.current.scale.set(
        scale * (0.85 + Math.sin(t * 17) * 0.2),
        scale * (1.0 + Math.sin(t * 23) * 0.32),
        scale * (0.85 + Math.cos(t * 15) * 0.2),
      );
      f1.current.rotation.y = t * 1.4;
    }
    if (f2.current) {
      f2.current.scale.set(
        scale * (0.7 + Math.cos(t * 19) * 0.22),
        scale * (0.85 + Math.cos(t * 27) * 0.3),
        scale * (0.7 + Math.sin(t * 13) * 0.22),
      );
      f2.current.rotation.y = -t * 1.9;
    }
    if (f3.current) {
      f3.current.scale.set(
        scale * (0.6 + Math.sin(t * 25) * 0.18),
        scale * (0.95 + Math.sin(t * 31) * 0.28),
        scale * (0.6 + Math.cos(t * 21) * 0.18),
      );
    }
    if (lightRef.current) {
      lightRef.current.intensity = (24 + Math.sin(t * 19) * 9 + Math.cos(t * 31) * 6) * scale;
    }
  });
  return (
    <group position={[0, y, 0]}>
      <mesh ref={f1} position={[0, 1.0 * scale, 0]}>
        <coneGeometry args={[1.15 * scale, 2.8 * scale, 7]} />
        <meshBasicMaterial color="#ff5a1f" toneMapped={false} />
      </mesh>
      <mesh ref={f2} position={[0.45 * scale, 0.78 * scale, 0.35 * scale]}>
        <coneGeometry args={[0.85 * scale, 2.1 * scale, 6]} />
        <meshBasicMaterial color="#fb923c" toneMapped={false} />
      </mesh>
      <mesh ref={f3} position={[-0.35 * scale, 0.65 * scale, -0.25 * scale]}>
        <coneGeometry args={[0.68 * scale, 1.8 * scale, 6]} />
        <meshBasicMaterial color="#fde047" toneMapped={false} />
      </mesh>
      {withLight && (
        <pointLight
          ref={lightRef}
          color="#ff7a26"
          intensity={26}
          distance={34}
          decay={1.8}
          position={[0, 1.8 * scale, 0]}
          castShadow={false}
        />
      )}
    </group>
  );
}

/** Detailed multi-part vehicle & soldier target models (all authored facing -Z, ZERO buildings!). */
export const TargetMesh = React.memo(function TargetMesh({
  target,
  groupRef,
  mats,
  cageIntact,
  wrecked = false,
  biome = 'summer',
  visionMode = 'day',
}: {
  target: TargetEntity;
  groupRef: (el: THREE.Group | null) => void;
  mats: ReturnType<typeof useSharedMaterials>;
  cageIntact?: boolean;
  wrecked?: boolean;
  biome?: BiomeId;
  visionMode?: VisionMode;
}) {
  const showCage = Boolean(
    !wrecked && target.hasCopeCage && (cageIntact ?? target.cageIntact),
  );
  const isWinter = biome === 'winter';
  const isThermal = visionMode === 'thermal';
  const showEwPod = Boolean(!wrecked && target.hasEwJammer);
  const charredColor = '#1c1b19';
  const spinRef = useRef<THREE.Group>(null);
  const turretRef = useRef<THREE.Group>(null);
  const ewDomeRef = useRef<THREE.Group>(null);
  const ewConeRef = useRef<THREE.Group>(null);
  const beaconRef = useRef<THREE.Mesh>(null);
  const leftLegRef = useRef<THREE.Group>(null);
  const rightLegRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const chestRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const leftKneeRef = useRef<THREE.Group>(null);
  const rightKneeRef = useRef<THREE.Group>(null);
  const muzzleRef = useRef<THREE.Mesh>(null);
  const glintRef = useRef<THREE.Mesh>(null);
  const fallProgressRef = useRef(0);

  useFrame(({clock}, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const t = clock.elapsedTime;
    if (spinRef.current && !wrecked) {
      if (target.kind === 'drone') spinRef.current.rotation.y = t * 20;
      else if (target.kind === 'uav') spinRef.current.rotation.z = t * 34;
    }
    if (ewDomeRef.current && !wrecked) ewDomeRef.current.rotation.y = t * 1.9;
    if (ewConeRef.current && !wrecked) ewConeRef.current.rotation.y = t * 0.72;
    if (turretRef.current && !wrecked) {
      const desiredWorldYaw = target.turretYaw ?? target.rotY;
      turretRef.current.rotation.y = desiredWorldYaw - target.rotY;
    }
    if (muzzleRef.current) {
      muzzleRef.current.visible = !wrecked && (target.muzzleFlash ?? 0) > 0;
    }
    if (beaconRef.current) {
      const m = beaconRef.current.material as THREE.MeshBasicMaterial;
      const b = 0.55 + Math.sin(t * 7.5 + target.id) * 0.45;
      if (target.kind === 'barrel') m.color.setRGB(1.0, 0.25 + b * 0.45, 0.1);
      else if (target.kind === 'infantry') m.color.setRGB(0.95, 0.78, 0.32);
      else m.color.setRGB(1.0, 0.55 + b * 0.4, 0.1);
    }
    if (target.kind === 'infantry') {
      if (wrecked) {
        fallProgressRef.current = Math.min(1, fallProgressRef.current + dt * 3.4);
        const f = fallProgressRef.current;
        const ease = 1 - Math.pow(1 - f, 3);
        if (bodyRef.current) {
          bodyRef.current.rotation.x = -ease * (Math.PI * 0.48);
          bodyRef.current.rotation.z = ease * 0.22;
          bodyRef.current.position.y = -ease * 0.14;
        }
        if (leftKneeRef.current) leftKneeRef.current.rotation.x = ease * 0.42;
        if (rightKneeRef.current) rightKneeRef.current.rotation.x = ease * 0.25;
        if (leftArmRef.current) leftArmRef.current.rotation.x = ease * -0.9;
        if (rightArmRef.current) rightArmRef.current.rotation.x = ease * -0.6;
        return;
      }
      fallProgressRef.current = 0;

      if (glintRef.current) {
        const gTimer = target.scopeGlintTimer ?? 0;
        const showGlint = gTimer > 0 && !target.panicDuck;
        glintRef.current.visible = showGlint;
        if (showGlint) {
          const pulse = 0.8 + Math.sin(t * 36) * 0.35;
          glintRef.current.scale.setScalar(pulse * 1.45);
          glintRef.current.rotation.z = t * 5.0;
        }
      }

      if (target.panicDuck) {
        const shiver = Math.sin(t * 28 + target.id) * 0.025;
        if (leftLegRef.current) leftLegRef.current.rotation.x = 0.68;
        if (rightLegRef.current) rightLegRef.current.rotation.x = 0.68;
        if (leftKneeRef.current) leftKneeRef.current.rotation.x = -1.08;
        if (rightKneeRef.current) rightKneeRef.current.rotation.x = -1.08;
        if (bodyRef.current) {
          bodyRef.current.rotation.set(0, 0, shiver);
          bodyRef.current.position.y = -0.28;
        }
        if (chestRef.current) {
          chestRef.current.position.y = 0.96;
          chestRef.current.rotation.x = 0.54;
        }
        if (headRef.current) {
          headRef.current.rotation.y = Math.sin(t * 14 + target.id) * 0.25;
        }
        if (rightArmRef.current) rightArmRef.current.rotation.x = -0.25;
        if (leftArmRef.current) leftArmRef.current.rotation.x = -0.25;
        return;
      }

      const alerted = Boolean(target.alerted);
      const walking = Boolean(target.lineAxis) || alerted;
      const strideSpeed = alerted ? 9.5 : 5.2;
      const strideAmp = walking ? (alerted ? 0.58 : 0.42) : 0;
      const phase = t * strideSpeed + target.id * 1.7;
      const swing = Math.sin(phase) * strideAmp;
      const breath = Math.sin(t * 2.1 + target.id) * 0.018;

      if (leftLegRef.current) leftLegRef.current.rotation.x = swing;
      if (rightLegRef.current) rightLegRef.current.rotation.x = -swing;
      if (leftKneeRef.current) {
        leftKneeRef.current.rotation.x = walking ? Math.max(0, -Math.sin(phase) * 0.45) : 0;
      }
      if (rightKneeRef.current) {
        rightKneeRef.current.rotation.x = walking ? Math.max(0, Math.sin(phase) * 0.45) : 0;
      }
      if (bodyRef.current) {
        bodyRef.current.rotation.set(0, 0, 0);
        bodyRef.current.position.y = walking
          ? Math.abs(Math.sin(phase)) * 0.045
          : breath * 0.6;
      }
      if (chestRef.current) {
        chestRef.current.position.y = 1.02 + breath * 0.5;
        chestRef.current.rotation.x = alerted ? 0.12 : 0.02;
      }
      if (headRef.current) {
        headRef.current.rotation.y = alerted
          ? 0
          : Math.sin(t * 0.9 + target.id * 2.3) * 0.24;
      }
      const recoilKick = (target.muzzleFlash ?? 0) > 0 ? 0.12 : 0;
      if (rightArmRef.current) {
        rightArmRef.current.rotation.x = (alerted ? -0.92 : -0.45) - recoilKick;
      }
      if (leftArmRef.current) {
        leftArmRef.current.rotation.x = (alerted ? -0.82 : -0.36) - recoilKick;
      }
    }
  });

  if (target.kind === 'infantry') {
    const helmet = target.helmetColor ?? '#283122';
    const isThermalSoldier = visionMode === 'thermal';
    return (
      <group
        ref={groupRef}
        position={[target.x, target.y, target.z]}
        rotation={[0, target.rotY, 0]}>
        {/* Realistic human scale: height = 1.80 units, shoulder width = 0.60 units, boots flush at y = 0 */}
        <group>
          <ContactShadowDisc
            texture={mats.contactShadow}
            width={wrecked ? 1.55 : 1.15}
            length={wrecked ? 2.4 : 1.15}
            y={0.03}
            opacity={0.76}
          />
          <group ref={bodyRef}>
            <group position={[-0.115, 0.9, 0]} ref={leftLegRef}>
              <mesh position={[0, -0.21, 0]} castShadow>
                <boxGeometry args={[0.16, 0.42, 0.18]} />
                {isThermalSoldier ? (
                  <meshBasicMaterial color="#e2e8f0" toneMapped={false} />
                ) : (
                  <meshStandardMaterial map={mats.uniformCamo} roughness={0.9} />
                )}
              </mesh>
              <group position={[0, -0.42, 0]} ref={leftKneeRef}>
                <mesh position={[0, 0.0, -0.095]}>
                  <boxGeometry args={[0.13, 0.12, 0.055]} />
                  <meshStandardMaterial color="#181b1a" roughness={0.65} />
                </mesh>
                <mesh position={[0, -0.18, 0]} castShadow>
                  <boxGeometry args={[0.14, 0.36, 0.15]} />
                  {isThermalSoldier ? (
                    <meshBasicMaterial color="#cbd5e1" toneMapped={false} />
                  ) : (
                    <meshStandardMaterial map={mats.uniformCamo} roughness={0.9} />
                  )}
                </mesh>
                <mesh position={[0, -0.42, -0.05]} castShadow>
                  <boxGeometry args={[0.15, 0.12, 0.27]} />
                  <meshStandardMaterial color="#1e1b18" roughness={0.86} />
                </mesh>
              </group>
            </group>
            <group position={[0.115, 0.9, 0]} ref={rightLegRef}>
              <mesh position={[0, -0.21, 0]} castShadow>
                <boxGeometry args={[0.16, 0.42, 0.18]} />
                {isThermalSoldier ? (
                  <meshBasicMaterial color="#e2e8f0" toneMapped={false} />
                ) : (
                  <meshStandardMaterial map={mats.uniformCamo} roughness={0.9} />
                )}
              </mesh>
              <group position={[0, -0.42, 0]} ref={rightKneeRef}>
                <mesh position={[0, 0.0, -0.095]}>
                  <boxGeometry args={[0.13, 0.12, 0.055]} />
                  <meshStandardMaterial color="#181b1a" roughness={0.65} />
                </mesh>
                <mesh position={[0, -0.18, 0]} castShadow>
                  <boxGeometry args={[0.14, 0.36, 0.15]} />
                  {isThermalSoldier ? (
                    <meshBasicMaterial color="#cbd5e1" toneMapped={false} />
                  ) : (
                    <meshStandardMaterial map={mats.uniformCamo} roughness={0.9} />
                  )}
                </mesh>
                <mesh position={[0, -0.42, -0.05]} castShadow>
                  <boxGeometry args={[0.15, 0.12, 0.27]} />
                  <meshStandardMaterial color="#1e1b18" roughness={0.86} />
                </mesh>
              </group>
            </group>
            <mesh position={[0, 0.94, 0]} castShadow>
              <boxGeometry args={[0.4, 0.16, 0.23]} />
              <meshStandardMaterial color="#2c3324" roughness={0.88} />
            </mesh>
            <group ref={chestRef} position={[0, 1.02, 0]}>
              <mesh position={[0, 0.24, 0]} castShadow>
                <boxGeometry args={[0.38, 0.48, 0.22]} />
                {isThermalSoldier ? (
                  <meshBasicMaterial color="#f8fafc" toneMapped={false} />
                ) : (
                  <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
                )}
              </mesh>
              <mesh position={[0, 0.26, 0]} castShadow>
                <boxGeometry args={[0.41, 0.36, 0.27]} />
                <meshStandardMaterial color="#3c4430" roughness={0.84} />
              </mesh>
              {[-0.11, 0, 0.11].map((px, i) => (
                <mesh key={i} position={[px, 0.18, -0.15]}>
                  <boxGeometry args={[0.085, 0.15, 0.055]} />
                  <meshStandardMaterial color="#4e583b" roughness={0.9} />
                </mesh>
              ))}
              <mesh position={[0, 0.25, 0.19]} castShadow>
                <boxGeometry args={[0.32, 0.39, 0.17]} />
                <meshStandardMaterial color="#485038" roughness={0.92} />
              </mesh>
              <mesh position={[0, 0.51, 0]}>
                <cylinderGeometry args={[0.072, 0.085, 0.09, 8]} />
                <meshStandardMaterial color="#c99b70" roughness={0.78} />
              </mesh>
              <group ref={headRef} position={[0, 0.64, 0]}>
                <mesh castShadow>
                  <boxGeometry args={[0.21, 0.22, 0.22]} />
                  {isThermalSoldier ? (
                    <meshBasicMaterial color="#ffffff" toneMapped={false} />
                  ) : (
                    <meshStandardMaterial color="#cfa074" roughness={0.78} />
                  )}
                </mesh>
                <mesh position={[0, 0.015, 0.005]} castShadow>
                  <sphereGeometry args={[0.128, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
                  <meshStandardMaterial color={helmet} roughness={0.72} metalness={0.18} />
                </mesh>
                <mesh position={[0, 0.01, -0.12]}>
                  <boxGeometry args={[0.19, 0.075, 0.048]} />
                  <meshStandardMaterial color="#0f172a" metalness={0.94} roughness={0.08} />
                </mesh>
              </group>
              {/* Shoulder span exactly 0.60 units: pivot ±0.245, arm width 0.11 */}
              <group ref={leftArmRef} position={[-0.245, 0.42, -0.01]} rotation={[-0.4, 0.35, 0]}>
                <mesh position={[0, -0.14, 0]} castShadow>
                  <boxGeometry args={[0.11, 0.28, 0.12]} />
                  <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
                </mesh>
                <mesh position={[0, -0.3, -0.1]} rotation={[0.85, 0, 0]} castShadow>
                  <boxGeometry args={[0.1, 0.24, 0.1]} />
                  <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
                </mesh>
              </group>
              <group ref={rightArmRef} position={[0.245, 0.42, -0.01]} rotation={[-0.5, -0.1, 0]}>
                <mesh position={[0, -0.14, 0]} castShadow>
                  <boxGeometry args={[0.11, 0.28, 0.12]} />
                  <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
                </mesh>
                <mesh position={[0, -0.28, -0.12]} rotation={[1.0, 0, 0]} castShadow>
                  <boxGeometry args={[0.1, 0.24, 0.1]} />
                  <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
                </mesh>
                <group position={[-0.05, -0.28, -0.34]} rotation={[Math.PI * 0.42, 0, 0]}>
                  <mesh castShadow>
                    <boxGeometry args={[0.06, 0.1, 0.62]} />
                    <meshStandardMaterial color="#1b1f24" metalness={0.72} roughness={0.34} />
                  </mesh>
                  {target.hasOptic ? (
                    <mesh position={[0, 0.085, 0.05]} rotation={[Math.PI / 2, 0, 0]}>
                      <cylinderGeometry args={[0.036, 0.032, 0.3, 10]} />
                      <meshStandardMaterial
                        color={target.hasThermalScope ? '#1e293b' : '#334155'}
                        metalness={0.84}
                        roughness={0.24}
                      />
                    </mesh>
                  ) : (
                    <mesh position={[0, 0.07, 0.05]}>
                      <boxGeometry args={[0.052, 0.06, 0.14]} />
                      <meshStandardMaterial color="#334155" metalness={0.78} roughness={0.28} />
                    </mesh>
                  )}
                  <mesh ref={glintRef} visible={false} position={[0, 0.095, -0.16]}>
                    <octahedronGeometry args={[0.56, 0]} />
                    <meshBasicMaterial color="#fffef0" toneMapped={false} />
                  </mesh>
                  <mesh position={[0, 0.02, -0.46]} rotation={[Math.PI / 2, 0, 0]}>
                    <cylinderGeometry args={[0.019, 0.023, 0.44, 8]} />
                    <meshStandardMaterial color="#0f172a" metalness={0.92} roughness={0.18} />
                  </mesh>
                  <mesh ref={muzzleRef} visible={false} position={[0, 0.02, -0.74]}>
                    <octahedronGeometry args={[0.26, 0]} />
                    <meshBasicMaterial color="#fef08a" toneMapped={false} />
                  </mesh>
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
    );
  }

  if (target.kind === 'apc') {
    const armorSet = isWinter ? mats.winterArmor : mats.armor;
    const roadWheelZ = [-2.7, -1.8, -0.9, 0.0, 0.9, 1.8, 2.7];
    const tiltX = wrecked ? (target.wreckTiltX ?? 0.05) : 0;
    const tiltZ = wrecked ? (target.wreckTiltZ ?? -0.09) : 0;
    return (
      <group
        ref={groupRef}
        position={[target.x, target.y, target.z]}
        rotation={[tiltX, target.rotY, tiltZ]}>
        <ContactShadowDisc texture={mats.contactShadow} width={6.8} length={9.8} y={0.03} opacity={0.9} />
        {[-2.02, 2.02].map((tx, side) => {
          const outDir = side === 0 ? -1 : 1;
          return (
            <group key={side}>
              <mesh position={[tx, 0.56, 0]} castShadow receiveShadow>
                <boxGeometry args={[0.96, 0.94, 6.7]} />
                <meshStandardMaterial
                  map={mats.trackBelt.map}
                  bumpMap={mats.trackBelt.bumpMap}
                  bumpScale={0.12}
                  roughnessMap={mats.trackBelt.roughnessMap}
                  roughness={1.0}
                  metalness={0.35}
                />
              </mesh>
              <mesh position={[tx, 0.72, -3.52]} rotation={[0.56, 0, 0]} castShadow>
                <boxGeometry args={[0.94, 0.24, 1.1]} />
                <meshStandardMaterial map={mats.trackBelt.map} roughness={0.9} />
              </mesh>
              <mesh position={[tx, 0.72, 3.52]} rotation={[-0.56, 0, 0]} castShadow>
                <boxGeometry args={[0.94, 0.24, 1.1]} />
                <meshStandardMaterial map={mats.trackBelt.map} roughness={0.9} />
              </mesh>
              {roadWheelZ.map((wz, wi) => (
                <group key={wi} position={[tx + outDir * 0.44, 0.5, wz]}>
                  <mesh rotation={[0, 0, Math.PI / 2]}>
                    <cylinderGeometry args={[0.42, 0.42, 0.24, 14]} />
                    <meshStandardMaterial color="#18181b" roughness={0.92} />
                  </mesh>
                  <mesh position={[outDir * 0.08, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
                    <cylinderGeometry args={[0.31, 0.31, 0.14, 10]} />
                    <meshStandardMaterial color={isWinter ? '#b6c2ce' : '#3d4a33'} roughness={0.62} metalness={0.45} />
                  </mesh>
                  <mesh position={[outDir * 0.14, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
                    <cylinderGeometry args={[0.1, 0.1, 0.08, 8]} />
                    <meshStandardMaterial color="#1f2326" roughness={0.45} metalness={0.7} />
                  </mesh>
                </group>
              ))}
              <mesh position={[tx + outDir * 0.56, 1.18, 0]} castShadow>
                <boxGeometry args={[0.14, 0.56, 7.1]} />
                <meshStandardMaterial
                  color={wrecked ? charredColor : '#ffffff'}
                  map={wrecked ? undefined : armorSet.map}
                  normalMap={wrecked ? undefined : armorSet.normalMap}
                  roughnessMap={armorSet.roughnessMap}
                  roughness={wrecked ? 0.96 : 1.0}
                  metalness={wrecked ? 0.25 : 0.75}
                  envMapIntensity={1.55}
                />
              </mesh>
              {[-2.4, -1.45, -0.5, 0.45, 1.4, 2.35].map((ez, ei) => (
                <mesh key={`era-${ei}`} position={[tx + outDir * 0.66, 1.24, ez]} castShadow>
                  <boxGeometry args={[0.16, 0.48, 0.82]} />
                  <meshStandardMaterial
                    color={wrecked ? charredColor : isWinter ? '#cfd9e2' : '#3a4930'}
                    roughness={wrecked ? 0.95 : 0.35}
                    metalness={wrecked ? 0.25 : 0.75}
                    envMapIntensity={1.55}
                  />
                </mesh>
              ))}
            </group>
          );
        })}
        <mesh position={[0, 1.54, 0]} castShadow receiveShadow>
          <boxGeometry args={[3.42, 1.38, 6.5]} />
          {isThermal ? (
            <meshBasicMaterial color={wrecked ? '#94a3b8' : '#cbd5e1'} toneMapped={false} />
          ) : (
            <meshStandardMaterial
              color={wrecked ? charredColor : '#ffffff'}
              map={wrecked ? undefined : armorSet.map}
              normalMap={wrecked ? undefined : armorSet.normalMap}
              bumpMap={armorSet.normalMap ? undefined : armorSet.bumpMap}
              bumpScale={0.18}
              roughnessMap={armorSet.roughnessMap}
              roughness={wrecked ? 0.96 : 1.0}
              metalness={wrecked ? 0.2 : 0.75}
              envMapIntensity={1.65}
            />
          )}
        </mesh>
        <mesh position={[0, 1.46, -3.55]} rotation={[0.56, 0, 0]} castShadow>
          <boxGeometry args={[3.38, 0.96, 1.45]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : '#ffffff'}
            map={wrecked ? undefined : armorSet.map}
            normalMap={wrecked ? undefined : armorSet.normalMap}
            roughnessMap={armorSet.roughnessMap}
            roughness={wrecked ? 0.96 : 1.0}
            metalness={wrecked ? 0.2 : 0.75}
            envMapIntensity={1.65}
          />
        </mesh>
        {[-0.95, 0.95].map((fx, i) => (
          <group key={i} position={[fx, 1.98, 3.72]}>
            <mesh rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.42, 0.42, 1.38, 14]} />
              <meshStandardMaterial color={wrecked ? charredColor : '#3a4930'} roughness={0.35} metalness={0.75} envMapIntensity={1.5} />
            </mesh>
          </group>
        ))}
        {!wrecked && (
          <group ref={turretRef} position={[0, 2.66, -0.25]}>
            <mesh castShadow>
              <boxGeometry args={[2.58, 0.94, 3.05]} />
              {isThermal ? (
                <meshBasicMaterial color="#e2e8f0" toneMapped={false} />
              ) : (
                <meshStandardMaterial
                  map={armorSet.map}
                  normalMap={armorSet.normalMap}
                  bumpMap={armorSet.normalMap ? undefined : armorSet.bumpMap}
                  bumpScale={0.16}
                  roughnessMap={armorSet.roughnessMap}
                  roughness={1.0}
                  metalness={0.75}
                  envMapIntensity={1.7}
                />
              )}
            </mesh>
            <mesh position={[-1.38, 0.02, -0.78]} rotation={[0, -0.28, 0]} castShadow>
              <boxGeometry args={[0.38, 0.72, 1.32]} />
              <meshStandardMaterial color={isWinter ? '#cfd9e2' : '#34422a'} roughness={0.6} metalness={0.52} />
            </mesh>
            <mesh position={[1.38, 0.02, -0.78]} rotation={[0, 0.28, 0]} castShadow>
              <boxGeometry args={[0.38, 0.72, 1.32]} />
              <meshStandardMaterial color={isWinter ? '#cfd9e2' : '#34422a'} roughness={0.6} metalness={0.52} />
            </mesh>
            <mesh position={[0.48, 0.56, 0.32]} castShadow>
              <cylinderGeometry args={[0.46, 0.5, 0.24, 12]} />
              <meshStandardMaterial color={isWinter ? '#cad4de' : '#374230'} roughness={0.66} />
            </mesh>
            <mesh position={[0, 0.06, -3.2]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.135, 0.21, 4.6, 14]} />
              <meshStandardMaterial color="#23272c" metalness={0.86} roughness={0.24} />
            </mesh>
            <mesh position={[0, 0.06, -3.05]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.245, 0.245, 0.86, 14]} />
              <meshStandardMaterial color="#1f2328" metalness={0.82} roughness={0.28} />
            </mesh>
            <mesh ref={muzzleRef} visible={false} position={[0.56, 0.16, -2.5]}>
              <octahedronGeometry args={[0.52, 0]} />
              <meshBasicMaterial color="#fef08a" toneMapped={false} />
            </mesh>
          </group>
        )}
        {showEwPod && (
          <mesh position={[0, 4.25, 1.6]}>
            <octahedronGeometry args={[0.42, 0]} />
            <meshBasicMaterial color="#c084fc" toneMapped={false} />
          </mesh>
        )}
        {wrecked && <WreckFire y={2.8} scale={1.35} withLight />}
        {showCage && (
          <CopeCageCanopy
            width={4.6}
            length={6.6}
            height={4.75}
            legBottom={2.05}
            dualLayer
            angledSkirts
            rearGap
            meshNet={mats.meshNet}
          />
        )}
      </group>
    );
  }

  // 2) WHEELED APC / BTR (8x8): 8 large rubber tires, angled armored hull, roof MG turret & side anti-drone mesh
  if (target.kind === 'btr') {
    const armorSet = isWinter ? mats.winterArmor : mats.armor;
    const wheelZs = [-2.45, -0.82, 0.82, 2.45];
    const tiltX = wrecked ? (target.wreckTiltX ?? 0.04) : 0;
    const tiltZ = wrecked ? (target.wreckTiltZ ?? 0.11) : 0;
    return (
      <group
        ref={groupRef}
        position={[target.x, target.y, target.z]}
        rotation={[tiltX, target.rotY, tiltZ]}>
        <ContactShadowDisc texture={mats.contactShadow} width={4.8} length={9.4} y={0.03} opacity={0.88} />
        {/* 8 Large Treaded Off-Road Rubber Tires (4 per side, front-left drops off when wrecked!) */}
        {wheelZs.map((wz, i) => (
          <React.Fragment key={i}>
            {!(wrecked && i === 1 && target.wreckWheelMissing) && (
              <DetailedOffroadWheel
                position={[-1.42, 0.62, wz]}
                radius={0.62}
                width={0.48}
                mats={mats}
                hubColor={isWinter ? '#b6c2ce' : '#3a4831'}
                side={-1}
              />
            )}
            <DetailedOffroadWheel
              position={[1.42, 0.62, wz]}
              radius={0.62}
              width={0.48}
              mats={mats}
              hubColor={isWinter ? '#b6c2ce' : '#3a4831'}
              side={1}
            />
          </React.Fragment>
        ))}
        {/* Lower angled boat-shaped armored hull */}
        <mesh position={[0, 1.05, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.46, 0.72, 6.8]} />
          {isThermal ? (
            <meshBasicMaterial color={wrecked ? '#94a3b8' : '#cbd5e1'} toneMapped={false} />
          ) : (
            <meshStandardMaterial
              color={wrecked ? charredColor : '#ffffff'}
              map={wrecked ? undefined : armorSet.map}
              normalMap={wrecked ? undefined : armorSet.normalMap}
              bumpMap={armorSet.normalMap ? undefined : armorSet.bumpMap}
              bumpScale={0.16}
              roughnessMap={armorSet.roughnessMap}
              roughness={wrecked ? 0.96 : 1.0}
              metalness={wrecked ? 0.2 : 0.75}
              envMapIntensity={1.6}
            />
          )}
        </mesh>
        {/* Sloped upper hull roof deck */}
        <mesh position={[0, 1.72, 0.15]} castShadow receiveShadow>
          <boxGeometry args={[2.22, 0.68, 6.1]} />
          {isThermal ? (
            <meshBasicMaterial color={wrecked ? '#94a3b8' : '#d6dee8'} toneMapped={false} />
          ) : (
            <meshStandardMaterial
              color={wrecked ? charredColor : '#ffffff'}
              map={wrecked ? undefined : armorSet.map}
              normalMap={wrecked ? undefined : armorSet.normalMap}
              roughnessMap={armorSet.roughnessMap}
              roughness={wrecked ? 0.96 : 1.0}
              metalness={wrecked ? 0.2 : 0.75}
              envMapIntensity={1.6}
            />
          )}
        </mesh>
        {/* Pointed amphibious front glacis facing -Z */}
        <mesh position={[0, 1.44, -3.5]} rotation={[0.52, 0, 0]} castShadow>
          <boxGeometry args={[2.32, 0.72, 1.45]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : '#ffffff'}
            map={wrecked ? undefined : armorSet.map}
            roughnessMap={armorSet.roughnessMap}
            roughness={1.0}
            metalness={0.46}
          />
        </mesh>
        {/* Twin exhaust pipes & rear trim plate */}
        {[-0.85, 0.85].map((ex, i) => (
          <mesh key={i} position={[ex, 1.92, 3.05]} rotation={[0.25, 0, 0]}>
            <cylinderGeometry args={[0.1, 0.1, 0.72, 8]} />
            <meshStandardMaterial color="#1f2328" metalness={0.78} roughness={0.35} />
          </mesh>
        ))}
        {/* Rotating Roof Machine-Gun Turret */}
        {!wrecked && (
          <group ref={turretRef} position={[0, 2.38, -0.85]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.68, 0.82, 0.62, 10]} />
              <meshStandardMaterial
                map={armorSet.map}
                roughnessMap={armorSet.roughnessMap}
                roughness={1.0}
                metalness={0.5}
              />
            </mesh>
            <mesh position={[0, 0.08, -1.35]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.055, 0.075, 2.2, 10]} />
              <meshStandardMaterial color="#1c1f24" metalness={0.86} roughness={0.22} />
            </mesh>
            <mesh ref={muzzleRef} visible={false} position={[0, 0.08, -2.55]}>
              <octahedronGeometry args={[0.42, 0]} />
              <meshBasicMaterial color="#fef08a" toneMapped={false} />
            </mesh>
          </group>
        )}
        {/* Side Anti-Drone Mesh Skirts (wireframe steel lattice protecting wheel sides & flank armor) */}
        {!wrecked && (
          <>
            <mesh position={[-1.82, 1.68, 0]} rotation={[0, Math.PI / 2, 0]}>
              <planeGeometry args={[6.4, 1.45, 10, 3]} />
              <meshBasicMaterial color="#cbd5e1" wireframe transparent opacity={0.8} side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[1.82, 1.68, 0]} rotation={[0, Math.PI / 2, 0]}>
              <planeGeometry args={[6.4, 1.45, 10, 3]} />
              <meshBasicMaterial color="#cbd5e1" wireframe transparent opacity={0.8} side={THREE.DoubleSide} />
            </mesh>
          </>
        )}
        {showEwPod && (
          <mesh position={[0, 3.65, 1.5]}>
            <octahedronGeometry args={[0.4, 0]} />
            <meshBasicMaterial color="#c084fc" toneMapped={false} />
          </mesh>
        )}
        {wrecked && <WreckFire y={2.15} scale={1.2} withLight />}
        {showCage && (
          <CopeCageCanopy
            width={3.9}
            length={6.2}
            height={4.15}
            legBottom={1.85}
            withSides
            rearGap
            meshNet={mats.meshNet}
          />
        )}
      </group>
    );
  }

  // 3) ARMORED INFANTRY FIGHTING VEHICLE / BMP (IFV): Low tracked hull, autocannon turret, rear troop doors & camo texture
  if (target.kind === 'ifv') {
    const armorSet = isWinter ? mats.winterArmor : mats.armor;
    const roadWheelZ = [-2.25, -1.35, -0.45, 0.45, 1.35, 2.25];
    const tiltX = wrecked ? (target.wreckTiltX ?? -0.04) : 0;
    const tiltZ = wrecked ? (target.wreckTiltZ ?? -0.09) : 0;
    return (
      <group
        ref={groupRef}
        position={[target.x, target.y, target.z]}
        rotation={[tiltX, target.rotY, tiltZ]}>
        <ContactShadowDisc texture={mats.contactShadow} width={5.2} length={8.6} y={0.03} opacity={0.88} />
        {/* Twin tracks & 12 road wheels (6 per side) */}
        {[-1.46, 1.46].map((tx, side) => {
          const outDir = side === 0 ? -1 : 1;
          return (
            <group key={side}>
              <mesh position={[tx, 0.44, 0]} castShadow receiveShadow>
                <boxGeometry args={[0.64, 0.72, 6.0]} />
                <meshStandardMaterial
                  map={mats.trackBelt.map}
                  bumpMap={mats.trackBelt.bumpMap}
                  bumpScale={0.11}
                  roughnessMap={mats.trackBelt.roughnessMap}
                  roughness={1.0}
                  metalness={0.34}
                />
              </mesh>
              {roadWheelZ.map((wz, wi) => (
                <mesh
                  key={wi}
                  position={[tx + outDir * 0.28, 0.4, wz]}
                  rotation={[0, 0, Math.PI / 2]}>
                  <cylinderGeometry args={[0.34, 0.34, 0.18, 12]} />
                  <meshStandardMaterial color={isWinter ? '#b6c2ce' : '#3d4a33'} roughness={0.62} metalness={0.45} />
                </mesh>
              ))}
              {/* Low camo side skirt */}
              <mesh position={[tx + outDir * 0.38, 0.94, 0]} castShadow>
                <boxGeometry args={[0.12, 0.38, 6.2]} />
                <meshStandardMaterial
                  color={wrecked ? charredColor : '#ffffff'}
                  map={wrecked ? undefined : armorSet.map}
                  roughness={1.0}
                  metalness={0.42}
                />
              </mesh>
            </group>
          );
        })}
        {/* Low-profile sloped camo hull */}
        <mesh position={[0, 1.18, 0.1]} castShadow receiveShadow>
          <boxGeometry args={[2.95, 0.98, 6.1]} />
          {isThermal ? (
            <meshBasicMaterial color={wrecked ? '#94a3b8' : '#cbd5e1'} toneMapped={false} />
          ) : (
            <meshStandardMaterial
              color={wrecked ? charredColor : '#ffffff'}
              map={wrecked ? undefined : armorSet.map}
              normalMap={wrecked ? undefined : armorSet.normalMap}
              bumpMap={armorSet.normalMap ? undefined : armorSet.bumpMap}
              bumpScale={0.17}
              roughnessMap={armorSet.roughnessMap}
              roughness={wrecked ? 0.96 : 1.0}
              metalness={wrecked ? 0.2 : 0.75}
              envMapIntensity={1.6}
            />
          )}
        </mesh>
        {/* Sharp sloped front bow glacis */}
        <mesh position={[0, 1.16, -3.22]} rotation={[0.42, 0, 0]} castShadow>
          <boxGeometry args={[2.9, 0.72, 1.38]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : '#ffffff'}
            map={wrecked ? undefined : armorSet.map}
            roughnessMap={armorSet.roughnessMap}
            roughness={1.0}
            metalness={0.46}
          />
        </mesh>
        {/* Dual Rear Troop Doors (+Z rear face) with center seam & locking handles */}
        <group position={[0, 1.14, 3.16]}>
          <mesh position={[-0.48, 0, 0]} castShadow>
            <boxGeometry args={[0.88, 0.86, 0.08]} />
            <meshStandardMaterial color={wrecked ? charredColor : '#3e4d32'} roughness={0.72} metalness={0.42} />
          </mesh>
          <mesh position={[0.48, 0, 0]} castShadow>
            <boxGeometry args={[0.88, 0.86, 0.08]} />
            <meshStandardMaterial color={wrecked ? charredColor : '#3e4d32'} roughness={0.72} metalness={0.42} />
          </mesh>
          <mesh position={[0, 0, 0.045]}>
            <boxGeometry args={[0.04, 0.86, 0.03]} />
            <meshStandardMaterial color="#181b1e" />
          </mesh>
        </group>
        {/* Low-profile Rotating 30mm Autocannon Turret + ATGM rail */}
        {!wrecked && (
          <group ref={turretRef} position={[0, 1.94, -0.35]}>
            <mesh castShadow>
              <boxGeometry args={[1.65, 0.62, 1.85]} />
              <meshStandardMaterial
                map={armorSet.map}
                bumpMap={armorSet.bumpMap}
                bumpScale={0.12}
                roughnessMap={armorSet.roughnessMap}
                roughness={1.0}
                metalness={0.5}
              />
            </mesh>
            {/* 30mm Autocannon barrel */}
            <mesh position={[0, 0.06, -1.95]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.065, 0.095, 2.7, 10]} />
              <meshStandardMaterial color="#1c1f24" metalness={0.86} roughness={0.22} />
            </mesh>
            {/* Side-mounted ATGM missile tube */}
            <mesh position={[0.76, 0.42, -0.15]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.13, 0.13, 1.35, 10]} />
              <meshStandardMaterial color="#374151" metalness={0.62} roughness={0.38} />
            </mesh>
            <mesh ref={muzzleRef} visible={false} position={[0, 0.06, -3.35]}>
              <octahedronGeometry args={[0.45, 0]} />
              <meshBasicMaterial color="#fef08a" toneMapped={false} />
            </mesh>
          </group>
        )}
        {showEwPod && (
          <mesh position={[0, 3.25, 1.6]}>
            <octahedronGeometry args={[0.4, 0]} />
            <meshBasicMaterial color="#c084fc" toneMapped={false} />
          </mesh>
        )}
        {wrecked && <WreckFire y={1.85} scale={1.15} withLight />}
        {showCage && (
          <CopeCageCanopy
            width={3.6}
            length={5.4}
            height={3.85}
            legBottom={1.65}
            angledSkirts
            rearGap
            meshNet={mats.meshNet}
          />
        )}
      </group>
    );
  }

  // 5) FAST RECON MRAP / ARMORED BUGGY (4x4): High-clearance armored truck with roof gunner shield
  if (target.kind === 'buggy') {
    const armorSet = isWinter ? mats.winterArmor : mats.armor;
    const tiltX = wrecked ? (target.wreckTiltX ?? 0.06) : 0;
    const tiltZ = wrecked ? (target.wreckTiltZ ?? -0.12) : 0;
    return (
      <group
        ref={groupRef}
        position={[target.x, target.y, target.z]}
        rotation={[tiltX, target.rotY, tiltZ]}>
        <ContactShadowDisc texture={mats.contactShadow} width={4.2} length={6.6} y={0.03} opacity={0.86} />
        {/* 4 Oversized High-Clearance Off-Road Tires (wheel blows off on wreck!) */}
        {[
          [-1.32, -1.58, -1],
          [1.32, -1.58, 1],
          [-1.32, 1.52, -1],
          [1.32, 1.52, 1],
        ].map(([wx, wz, side], i) => {
          if (wrecked && i === 0 && target.wreckWheelMissing) return null;
          return (
            <DetailedOffroadWheel
              key={i}
              position={[wx, 0.65, wz]}
              radius={0.65}
              width={0.5}
              mats={mats}
              hubColor={isWinter ? '#b6c2ce' : '#3d4a33'}
              side={side as -1 | 1}
            />
          );
        })}
        {/* High-clearance V-hull armored chassis */}
        <mesh position={[0, 1.08, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.22, 0.62, 4.95]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : '#ffffff'}
            map={wrecked ? undefined : armorSet.map}
            normalMap={wrecked ? undefined : armorSet.normalMap}
            roughnessMap={armorSet.roughnessMap}
            roughness={wrecked ? 0.96 : 1.0}
            metalness={wrecked ? 0.2 : 0.75}
            envMapIntensity={1.6}
          />
        </mesh>
        {/* Armored engine hood & grille */}
        <mesh position={[0, 1.52, -1.65]} castShadow>
          <boxGeometry args={[1.9, 0.54, 1.5]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : '#ffffff'}
            map={wrecked ? undefined : armorSet.map}
            normalMap={wrecked ? undefined : armorSet.normalMap}
            roughnessMap={armorSet.roughnessMap}
            roughness={wrecked ? 0.96 : 1.0}
            metalness={wrecked ? 0.2 : 0.75}
            envMapIntensity={1.6}
          />
        </mesh>
        {/* Armored troop cabin */}
        <mesh position={[0, 1.98, 0.25]} castShadow>
          <boxGeometry args={[2.08, 1.18, 2.75]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : '#ffffff'}
            map={wrecked ? undefined : armorSet.map}
            normalMap={wrecked ? undefined : armorSet.normalMap}
            roughnessMap={armorSet.roughnessMap}
            roughness={wrecked ? 0.96 : 1.0}
            metalness={wrecked ? 0.2 : 0.75}
            envMapIntensity={1.6}
          />
        </mesh>
        {/* Split armored bulletproof windshield facing -Z */}
        <mesh position={[-0.45, 2.1, -1.14]}>
          <planeGeometry args={[0.78, 0.48]} />
          <meshStandardMaterial color="#0f172a" metalness={0.94} roughness={0.07} />
        </mesh>
        <mesh position={[0.45, 2.1, -1.14]}>
          <planeGeometry args={[0.78, 0.48]} />
          <meshStandardMaterial color="#0f172a" metalness={0.94} roughness={0.07} />
        </mesh>
        {/* Rear-mounted spare off-road tire */}
        <DetailedOffroadWheel
          position={[0, 1.72, 2.52]}
          radius={0.54}
          width={0.36}
          mats={mats}
          hubColor="#3a4431"
          side={1}
        />
        {/* Rotating Roof Gunner Shield & Heavy Machine Gun */}
        {!wrecked && (
          <group ref={turretRef} position={[0, 2.66, 0.1]}>
            <mesh>
              <cylinderGeometry args={[0.56, 0.58, 0.18, 12]} />
              <meshStandardMaterial color="#27272a" metalness={0.7} roughness={0.38} />
            </mesh>
            {/* Angled armored gunner shield plates */}
            <mesh position={[0, 0.44, -0.45]} castShadow>
              <boxGeometry args={[0.88, 0.72, 0.1]} />
              <meshStandardMaterial color="#3c4932" roughness={0.62} metalness={0.56} />
            </mesh>
            <mesh position={[-0.46, 0.42, -0.18]} rotation={[0, 0.55, 0]}>
              <boxGeometry args={[0.52, 0.68, 0.08]} />
              <meshStandardMaterial color="#3c4932" roughness={0.62} metalness={0.56} />
            </mesh>
            <mesh position={[0.46, 0.42, -0.18]} rotation={[0, -0.55, 0]}>
              <boxGeometry args={[0.52, 0.68, 0.08]} />
              <meshStandardMaterial color="#3c4932" roughness={0.62} metalness={0.56} />
            </mesh>
            <mesh position={[0, 0.46, -0.95]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.052, 0.078, 1.76, 10]} />
              <meshStandardMaterial color="#0f172a" metalness={0.9} roughness={0.2} />
            </mesh>
            <mesh ref={muzzleRef} visible={false} position={[0, 0.46, -1.92]}>
              <octahedronGeometry args={[0.42, 0]} />
              <meshBasicMaterial color="#fef08a" toneMapped={false} />
            </mesh>
          </group>
        )}
        {wrecked && <WreckFire y={1.85} scale={1.0} withLight />}
      </group>
    );
  }

  // 6) OPEN-TOP MILITARY OFF-ROAD JEEP (UAZ style): slatted grille, round headlights, open roll-cage & visible driver!
  if (target.kind === 'jeep') {
    const armorSet = isWinter ? mats.winterArmor : mats.armor;
    const tiltX = wrecked ? (target.wreckTiltX ?? 0.05) : 0;
    const tiltZ = wrecked ? (target.wreckTiltZ ?? -0.1) : 0;
    return (
      <group
        ref={groupRef}
        position={[target.x, target.y, target.z]}
        rotation={[tiltX, target.rotY, tiltZ]}>
        <ContactShadowDisc texture={mats.contactShadow} width={3.6} length={5.4} y={0.03} opacity={0.84} />
        {/* 4 Off-Road Treaded Military Tires */}
        {[
          [-1.08, -1.32, -1],
          [1.08, -1.32, 1],
          [-1.08, 1.24, -1],
          [1.08, 1.24, 1],
        ].map(([wx, wz, side], i) => {
          if (wrecked && i === 0 && target.wreckWheelMissing) return null;
          return (
            <DetailedOffroadWheel
              key={i}
              position={[wx, 0.48, wz]}
              radius={0.48}
              width={0.34}
              mats={mats}
              hubColor={isWinter ? '#b6c2ce' : '#3d4a33'}
              side={side as -1 | 1}
            />
          );
        })}
        {/* Lower open chassis tub */}
        <mesh position={[0, 0.78, 0.05]} castShadow receiveShadow>
          <boxGeometry args={[1.92, 0.56, 4.15]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : isWinter ? '#cfd9e2' : '#4d5b3e'}
            map={wrecked ? undefined : armorSet.map}
            roughness={wrecked ? 0.96 : 0.78}
            metalness={wrecked ? 0.2 : 0.42}
          />
        </mesh>
        {/* Sculpted hood facing -Z */}
        <mesh position={[0, 1.18, -1.25]} castShadow>
          <boxGeometry args={[1.68, 0.36, 1.48]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : isWinter ? '#d4dee6' : '#536243'}
            roughness={wrecked ? 0.96 : 0.72}
            metalness={0.4}
          />
        </mesh>
        {/* Classic UAZ Slatted Front Grille + Twin Round Headlights (-Z) */}
        <mesh position={[0, 1.05, -2.01]}>
          <boxGeometry args={[1.38, 0.48, 0.08]} />
          <meshStandardMaterial color="#1f2421" roughness={0.62} metalness={0.55} />
        </mesh>
        {[-0.48, -0.24, 0, 0.24, 0.48].map((gx, gi) => (
          <mesh key={gi} position={[gx, 1.05, -2.06]}>
            <boxGeometry args={[0.045, 0.42, 0.04]} />
            <meshStandardMaterial color="#3c4932" roughness={0.58} metalness={0.5} />
          </mesh>
        ))}
        {[-0.64, 0.64].map((hx, hi) => (
          <mesh key={hi} position={[hx, 1.06, -2.05]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.14, 0.14, 0.08, 12]} />
            <meshBasicMaterial color={wrecked ? '#18181b' : '#fef9c3'} toneMapped={false} />
          </mesh>
        ))}
        {/* Heavy Front Steel Bumper */}
        <mesh position={[0, 0.68, -2.14]} castShadow>
          <boxGeometry args={[2.08, 0.2, 0.22]} />
          <meshStandardMaterial color="#1c1f22" metalness={0.78} roughness={0.4} />
        </mesh>
        {/* Side Doors (lower waist cut open above) */}
        {[-0.92, 0.92].map((sx, si) => (
          <mesh key={si} position={[sx, 1.18, 0.28]} castShadow>
            <boxGeometry args={[0.1, 0.42, 2.35]} />
            <meshStandardMaterial
              color={wrecked ? charredColor : '#4a573b'}
              roughness={0.8}
              metalness={0.36}
            />
          </mesh>
        ))}
        {/* Low Split Windshield Frame & Tinted Glass */}
        <group position={[0, 1.62, -0.58]} rotation={[0.18, 0, 0]}>
          <mesh castShadow>
            <boxGeometry args={[1.82, 0.68, 0.08]} />
            <meshStandardMaterial color={wrecked ? charredColor : '#3a462e'} roughness={0.65} metalness={0.5} />
          </mesh>
          <mesh position={[-0.42, 0.02, -0.045]}>
            <planeGeometry args={[0.74, 0.52]} />
            <meshStandardMaterial color="#0f172a" roughness={0.12} metalness={0.9} transparent opacity={0.72} />
          </mesh>
          <mesh position={[0.42, 0.02, -0.045]}>
            <planeGeometry args={[0.74, 0.52]} />
            <meshStandardMaterial color="#0f172a" roughness={0.12} metalness={0.9} transparent opacity={0.72} />
          </mesh>
        </group>
        {/* Open Tubular Roll-Cage Frame (4 vertical/angled bars + top crossbars) */}
        {[
          [-0.84, 1.56, 0.42],
          [0.84, 1.56, 0.42],
          [-0.84, 1.56, 1.78],
          [0.84, 1.56, 1.78],
        ].map(([bx, by, bz], bi) => (
          <mesh key={bi} position={[bx, by, bz]} castShadow>
            <cylinderGeometry args={[0.042, 0.042, 1.16, 8]} />
            <meshStandardMaterial color="#1f2326" metalness={0.74} roughness={0.38} />
          </mesh>
        ))}
        <mesh position={[-0.84, 2.12, 0.62]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.042, 0.042, 2.48, 8]} />
          <meshStandardMaterial color="#1f2326" metalness={0.74} roughness={0.38} />
        </mesh>
        <mesh position={[0.84, 2.12, 0.62]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.042, 0.042, 2.48, 8]} />
          <meshStandardMaterial color="#1f2326" metalness={0.74} roughness={0.38} />
        </mesh>
        <mesh position={[0, 2.12, 0.42]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.042, 0.042, 1.72, 8]} />
          <meshStandardMaterial color="#1f2326" metalness={0.74} roughness={0.38} />
        </mesh>
        <mesh position={[0, 2.12, 1.78]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.042, 0.042, 1.72, 8]} />
          <meshStandardMaterial color="#1f2326" metalness={0.74} roughness={0.38} />
        </mesh>
        {/* Front & Rear Seats */}
        <mesh position={[-0.42, 1.16, 0.12]}>
          <boxGeometry args={[0.52, 0.56, 0.48]} />
          <meshStandardMaterial color="#2b2620" roughness={0.95} />
        </mesh>
        <mesh position={[0.42, 1.16, 0.12]}>
          <boxGeometry args={[0.52, 0.56, 0.48]} />
          <meshStandardMaterial color="#2b2620" roughness={0.95} />
        </mesh>
        <mesh position={[0, 1.16, 1.28]}>
          <boxGeometry args={[1.45, 0.46, 0.52]} />
          <meshStandardMaterial color="#2b2620" roughness={0.95} />
        </mesh>
        {/* Visible Camouflaged Driver (torso, shoulders, helmet, arms gripping wheel) */}
        {!wrecked && (
          <group position={[-0.42, 1.05, 0.18]}>
            <mesh position={[0, 0.34, 0]} castShadow>
              <boxGeometry args={[0.38, 0.48, 0.24]} />
              {isThermal ? (
                <meshBasicMaterial color="#ffffff" toneMapped={false} />
              ) : (
                <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
              )}
            </mesh>
            <mesh position={[0, 0.72, 0]} castShadow>
              <boxGeometry args={[0.2, 0.22, 0.2]} />
              <meshStandardMaterial color="#cfa074" roughness={0.78} />
            </mesh>
            <mesh position={[0, 0.76, 0]}>
              <sphereGeometry args={[0.13, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
              <meshStandardMaterial color="#283122" roughness={0.72} metalness={0.18} />
            </mesh>
            {/* Steering Wheel */}
            <mesh position={[0, 0.4, -0.44]} rotation={[0.9, 0, 0]}>
              <torusGeometry args={[0.18, 0.025, 6, 12]} />
              <meshStandardMaterial color="#18181b" roughness={0.7} />
            </mesh>
          </group>
        )}
        {/* Rear-mounted spare tire */}
        <DetailedOffroadWheel
          position={[0, 1.22, 2.22]}
          radius={0.44}
          width={0.28}
          mats={mats}
          hubColor="#3a4431"
          side={1}
        />
        {wrecked && <WreckFire y={1.35} scale={0.92} withLight />}
      </group>
    );
  }

  // 7) MILITARY SIDECAR MOTORCYCLE (3-wheeled Ural-style): bike frame, headlight, handlebars, rider & sidecar tub!
  if (target.kind === 'motorcycle') {
    const tiltX = wrecked ? (target.wreckTiltX ?? 0.08) : 0;
    const tiltZ = wrecked ? (target.wreckTiltZ ?? -0.18) : 0;
    return (
      <group
        ref={groupRef}
        position={[target.x, target.y, target.z]}
        rotation={[tiltX, target.rotY, tiltZ]}>
        <ContactShadowDisc texture={mats.contactShadow} width={2.8} length={3.6} y={0.03} opacity={0.8} />
        {/* 3 Off-Road Wheels: Front (-Z), Rear (+Z), Sidecar Right (+X) */}
        <DetailedOffroadWheel
          position={[-0.35, 0.36, -1.02]}
          radius={0.36}
          width={0.18}
          mats={mats}
          hubColor="#3c4932"
          side={-1}
        />
        <DetailedOffroadWheel
          position={[-0.35, 0.36, 0.92]}
          radius={0.36}
          width={0.2}
          mats={mats}
          hubColor="#3c4932"
          side={-1}
        />
        <DetailedOffroadWheel
          position={[1.18, 0.35, 0.32]}
          radius={0.35}
          width={0.18}
          mats={mats}
          hubColor="#3c4932"
          side={1}
        />
        {/* Motorcycle Main Frame, Engine Block, Fuel Tank & Exhaust */}
        <group position={[-0.35, 0, 0]}>
          <mesh position={[0, 0.62, -0.05]} castShadow>
            <boxGeometry args={[0.34, 0.44, 1.55]} />
            <meshStandardMaterial color={wrecked ? charredColor : '#3e4a32'} roughness={0.72} metalness={0.48} />
          </mesh>
          {/* Fuel tank */}
          <mesh position={[0, 0.96, -0.22]} castShadow>
            <boxGeometry args={[0.42, 0.28, 0.68]} />
            <meshStandardMaterial color={wrecked ? charredColor : '#4c593c'} roughness={0.62} metalness={0.44} />
          </mesh>
          {/* Front fork & round headlight */}
          <mesh position={[0, 0.78, -0.92]} rotation={[0.36, 0, 0]}>
            <cylinderGeometry args={[0.045, 0.055, 0.92, 8]} />
            <meshStandardMaterial color="#1f2326" metalness={0.8} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0.98, -1.04]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.12, 0.1, 0.1, 10]} />
            <meshBasicMaterial color={wrecked ? '#18181b' : '#fef9c3'} toneMapped={false} />
          </mesh>
          {/* Handlebars */}
          <mesh position={[0, 1.15, -0.78]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.025, 0.025, 0.88, 8]} />
            <meshStandardMaterial color="#1f2326" metalness={0.8} />
          </mesh>
          {/* Visible Camouflaged Rider */}
          {!wrecked && (
            <group position={[0, 0.85, 0.2]}>
              <mesh position={[0, 0.34, -0.05]} rotation={[0.18, 0, 0]} castShadow>
                <boxGeometry args={[0.36, 0.48, 0.24]} />
                {isThermal ? (
                  <meshBasicMaterial color="#ffffff" toneMapped={false} />
                ) : (
                  <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
                )}
              </mesh>
              <mesh position={[0, 0.7, -0.1]} castShadow>
                <boxGeometry args={[0.2, 0.22, 0.2]} />
                <meshStandardMaterial color="#cfa074" roughness={0.78} />
              </mesh>
              <mesh position={[0, 0.74, -0.1]}>
                <sphereGeometry args={[0.13, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
                <meshStandardMaterial color="#283122" roughness={0.72} metalness={0.18} />
              </mesh>
            </group>
          )}
        </group>
        {/* Cross-axle chassis bars linking Motorcycle to Sidecar */}
        <mesh position={[0.35, 0.38, -0.12]}>
          <boxGeometry args={[1.45, 0.1, 0.14]} />
          <meshStandardMaterial color="#1f2326" metalness={0.74} roughness={0.4} />
        </mesh>
        <mesh position={[0.35, 0.38, 0.56]}>
          <boxGeometry args={[1.45, 0.1, 0.14]} />
          <meshStandardMaterial color="#1f2326" metalness={0.74} roughness={0.4} />
        </mesh>
        {/* Sidecar Tub on Right (+X) with curved nose & small windshield */}
        <group position={[0.62, 0.62, 0.12]}>
          <mesh castShadow receiveShadow>
            <boxGeometry args={[0.78, 0.52, 1.92]} />
            <meshStandardMaterial color={wrecked ? charredColor : '#4a573b'} roughness={0.76} metalness={0.4} />
          </mesh>
          <mesh position={[0, -0.02, -1.04]} rotation={[0.35, 0, 0]}>
            <boxGeometry args={[0.72, 0.42, 0.42]} />
            <meshStandardMaterial color={wrecked ? charredColor : '#424e35'} roughness={0.78} />
          </mesh>
          <mesh position={[0, 0.44, -0.35]} rotation={[0.3, 0, 0]}>
            <planeGeometry args={[0.64, 0.38]} />
            <meshStandardMaterial color="#0f172a" roughness={0.1} metalness={0.9} transparent opacity={0.68} />
          </mesh>
        </group>
        {wrecked && <WreckFire y={0.9} scale={0.78} withLight />}
      </group>
    );
  }

  if (target.kind === 'truck' || target.kind === 'arv') {
    const armorSet = isWinter ? mats.winterArmor : mats.armor;
    const tiltX = wrecked ? (target.wreckTiltX ?? -0.04) : 0;
    const tiltZ = wrecked ? (target.wreckTiltZ ?? 0.08) : 0;
    return (
      <group
        ref={groupRef}
        position={[target.x, target.y, target.z]}
        rotation={[tiltX, target.rotY, tiltZ]}>
        <ContactShadowDisc texture={mats.contactShadow} width={4.6} length={9.2} y={0.03} opacity={0.88} />
        {[-2.25, 0.55, 2.5].map((wz, i) => (
          <React.Fragment key={i}>
            {!(wrecked && i === 2 && target.wreckWheelMissing) && (
              <DetailedOffroadWheel position={[-1.42, 0.62, wz]} radius={0.62} width={0.5} mats={mats} side={-1} />
            )}
            <DetailedOffroadWheel position={[1.42, 0.62, wz]} radius={0.62} width={0.5} mats={mats} side={1} />
          </React.Fragment>
        ))}
        <mesh position={[0, 1.02, 0]} castShadow>
          <boxGeometry args={[2.35, 0.46, 7.2]} />
          <meshStandardMaterial color="#1f2326" roughness={0.8} metalness={0.45} />
        </mesh>
        <mesh position={[0, 2.15, -2.05]} castShadow>
          <boxGeometry args={[2.54, 1.92, 2.25]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : '#ffffff'}
            map={wrecked ? undefined : armorSet.map}
            normalMap={wrecked ? undefined : armorSet.normalMap}
            roughnessMap={armorSet.roughnessMap}
            roughness={wrecked ? 0.96 : 1.0}
            metalness={wrecked ? 0.2 : 0.75}
            envMapIntensity={1.6}
          />
        </mesh>
        <mesh position={[0, 2.42, -3.19]}>
          <planeGeometry args={[2.12, 0.88]} />
          <meshStandardMaterial color="#0f172a" metalness={0.94} roughness={0.07} />
        </mesh>
        {/* Front armored steel bumper & radiator grille */}
        <mesh position={[0, 1.1, -3.72]} castShadow>
          <boxGeometry args={[2.56, 0.34, 0.28]} />
          <meshStandardMaterial color="#1f2328" metalness={0.76} roughness={0.38} />
        </mesh>
        <mesh position={[0, 1.56, -3.2]}>
          <boxGeometry args={[1.45, 0.56, 0.08]} />
          <meshStandardMaterial color="#272b30" metalness={0.68} roughness={0.45} />
        </mesh>
        {/* Cargo flatbed / fuel tanker cylinder (always remains) + detachable canvas tarp roof */}
        {target.id % 2 === 0 && !wrecked ? (
          <group position={[0, 2.55, 1.35]}>
            {/* Heavy Military Fuel Tanker Cylinder */}
            <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
              <cylinderGeometry args={[1.18, 1.18, 4.45, 14]} />
              <meshStandardMaterial
                color={isWinter ? '#cfd9e2' : '#586145'}
                roughness={0.38}
                metalness={0.68}
              />
            </mesh>
            {/* High-contrast hazard stripe ring */}
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[1.2, 1.2, 0.35, 14]} />
              <meshStandardMaterial color="#eab308" roughness={0.48} />
            </mesh>
            {/* Top access hatches */}
            {[-1.1, 1.1].map((hz, hi) => (
              <mesh key={hi} position={[0, 1.18, hz]}>
                <cylinderGeometry args={[0.32, 0.34, 0.24, 10]} />
                <meshStandardMaterial color="#272b30" metalness={0.75} roughness={0.35} />
              </mesh>
            ))}
          </group>
        ) : !(wrecked && target.wreckTarpLost) ? (
          <mesh position={[0, 2.6, 1.3]} castShadow receiveShadow>
            <boxGeometry args={[2.68, 2.68, 4.3]} />
            <meshStandardMaterial
              color={wrecked ? '#24211d' : isWinter ? '#cfd9e2' : '#736e56'}
              roughness={wrecked ? 0.98 : 0.92}
            />
          </mesh>
        ) : (
          <group position={[0, 1.55, 1.3]}>
            {/* Exposed charred flatbed frame when canvas tarp is blown off! */}
            <mesh castShadow receiveShadow>
              <boxGeometry args={[2.64, 0.42, 4.25]} />
              <meshStandardMaterial color="#24201c" roughness={0.96} metalness={0.35} />
            </mesh>
            {[-1.25, 1.25].map((rx, ri) => (
              <mesh key={ri} position={[rx, 0.65, 0]}>
                <boxGeometry args={[0.12, 0.95, 4.2]} />
                <meshStandardMaterial color="#2c2621" roughness={0.95} metalness={0.38} />
              </mesh>
            ))}
          </group>
        )}
        {showEwPod && (
          <group>
            <group ref={ewDomeRef} position={[0, 4.35, 1.3]}>
              <mesh position={[0, 1.25, 0]}>
                <sphereGeometry args={[0.78, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
                <meshStandardMaterial color="#e2e8f0" roughness={0.35} metalness={0.25} />
              </mesh>
            </group>
            <group ref={ewConeRef} position={[0, 4.9, 1.3]}>
              <mesh position={[0, 0, -14]} rotation={[Math.PI / 2, 0, 0]}>
                <coneGeometry args={[7.5, 26, 12, 1, true]} />
                <meshBasicMaterial color="#a855f7" transparent opacity={0.14} side={THREE.DoubleSide} depthWrite={false} />
              </mesh>
            </group>
          </group>
        )}
        {wrecked && <WreckFire y={2.5} scale={1.35} withLight />}
        {showCage && (
          <CopeCageCanopy
            width={3.65}
            length={7.2}
            height={5.05}
            legBottom={1.8}
            dualLayer={showEwPod}
            rearGap
            meshNet={mats.meshNet}
          />
        )}
      </group>
    );
  }

  // 4) PANTSIR-S1 MOBILE AIR DEFENSE TRUCK (8x8 chassis w/ radar dome & twin missile/30mm gun turret)
  if (target.kind === 'sam_pantsir') {
    const armorSet = isWinter ? mats.winterArmor : mats.armor;
    const tiltX = wrecked ? (target.wreckTiltX ?? 0.04) : 0;
    const tiltZ = wrecked ? (target.wreckTiltZ ?? -0.1) : 0;
    return (
      <group
        ref={groupRef}
        position={[target.x, target.y, target.z]}
        rotation={[tiltX, target.rotY, tiltZ]}>
        <ContactShadowDisc texture={mats.contactShadow} width={5.4} length={10.4} y={0.03} opacity={0.9} />
        {[-3.0, -1.1, 1.1, 2.9].map((wz, i) => (
          <React.Fragment key={i}>
            {!(wrecked && i === 0 && target.wreckWheelMissing) && (
              <DetailedOffroadWheel position={[-1.55, 0.65, wz]} radius={0.65} width={0.5} mats={mats} side={-1} />
            )}
            <DetailedOffroadWheel position={[1.55, 0.65, wz]} radius={0.65} width={0.5} mats={mats} side={1} />
          </React.Fragment>
        ))}
        <mesh position={[0, 1.32, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.75, 1.05, 8.6]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : '#ffffff'}
            map={wrecked ? undefined : armorSet.map}
            normalMap={wrecked ? undefined : armorSet.normalMap}
            roughnessMap={armorSet.roughnessMap}
            roughness={wrecked ? 0.96 : 1.0}
            metalness={wrecked ? 0.2 : 0.72}
          />
        </mesh>
        <mesh position={[0, 2.32, -3.1]} castShadow>
          <boxGeometry args={[2.62, 1.5, 2.25]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : '#ffffff'}
            map={wrecked ? undefined : armorSet.map}
            roughnessMap={armorSet.roughnessMap}
            roughness={wrecked ? 0.96 : 1.0}
            metalness={wrecked ? 0.2 : 0.72}
          />
        </mesh>
        <mesh position={[0, 2.52, -4.24]}>
          <planeGeometry args={[2.16, 0.76]} />
          <meshStandardMaterial color="#0f172a" roughness={0.1} metalness={0.92} />
        </mesh>
        {/* Rotating Pantsir-S1 Combat Module (2×6 SAM pods + twin 30mm guns + radar dome) */}
        {!wrecked && (
          <group ref={turretRef} position={[0, 2.45, 0.85]}>
            <mesh position={[0, 0.65, 0]} castShadow>
              <boxGeometry args={[2.45, 1.3, 2.55]} />
              <meshStandardMaterial
                map={armorSet.map}
                roughnessMap={armorSet.roughnessMap}
                roughness={1.0}
                metalness={0.72}
              />
            </mesh>
            <group position={[0, 0.85, 0]} rotation={[0.38, 0, 0]}>
              {[-1.55, 1.55].map((px, pi) => (
                <group key={pi} position={[px, 0, 0]}>
                  {[0, 0.34, -0.34].map((oy, yi) => (
                    <mesh key={yi} position={[0, oy, -0.6]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                      <cylinderGeometry args={[0.14, 0.16, 2.65, 8]} />
                      <meshStandardMaterial color="#272b30" metalness={0.78} roughness={0.34} />
                    </mesh>
                  ))}
                </group>
              ))}
              {[-0.65, 0.65].map((gx, gi) => (
                <mesh key={gi} position={[gx, 0.1, -2.0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                  <cylinderGeometry args={[0.06, 0.085, 3.2, 8]} />
                  <meshStandardMaterial color="#111827" metalness={0.9} roughness={0.2} />
                </mesh>
              ))}
            </group>
            {/* Spinning Search Radar Bar & Tracking Dome */}
            <group ref={ewDomeRef} position={[0, 1.65, 0.7]}>
              <mesh castShadow>
                <boxGeometry args={[2.2, 0.85, 0.32]} />
                <meshStandardMaterial color="#334155" metalness={0.82} roughness={0.3} />
              </mesh>
            </group>
            <mesh position={[0, 1.65, -0.65]}>
              <sphereGeometry args={[0.45, 10, 8]} />
              <meshStandardMaterial color="#cbd5e1" roughness={0.3} metalness={0.45} />
            </mesh>
          </group>
        )}
        {wrecked && <WreckFire y={2.4} scale={1.45} withLight />}
      </group>
    );
  }

  // 5) PATRIOT SAM LAUNCHER TRAILER & RADAR STATION
  if (target.kind === 'sam_patriot') {
    const armorSet = isWinter ? mats.winterArmor : mats.armor;
    const tiltX = wrecked ? (target.wreckTiltX ?? 0.04) : 0;
    const tiltZ = wrecked ? (target.wreckTiltZ ?? 0.08) : 0;
    return (
      <group
        ref={groupRef}
        position={[target.x, target.y, target.z]}
        rotation={[tiltX, target.rotY, tiltZ]}>
        <ContactShadowDisc texture={mats.contactShadow} width={6.8} length={11.8} y={0.03} opacity={0.9} />
        {[-3.2, -1.6, 2.2, 3.6].map((wz, i) => (
          <React.Fragment key={i}>
            <DetailedOffroadWheel position={[-1.65, 0.62, wz]} radius={0.62} width={0.46} mats={mats} side={-1} />
            <DetailedOffroadWheel position={[1.65, 0.62, wz]} radius={0.62} width={0.46} mats={mats} side={1} />
          </React.Fragment>
        ))}
        {/* Heavy Outrigger Flatbed Launcher Trailer */}
        <mesh position={[0, 1.15, 0.4]} castShadow receiveShadow>
          <boxGeometry args={[3.4, 0.72, 8.8]} />
          <meshStandardMaterial
            color={wrecked ? charredColor : '#ffffff'}
            map={wrecked ? undefined : armorSet.map}
            normalMap={wrecked ? undefined : armorSet.normalMap}
            roughnessMap={armorSet.roughnessMap}
            roughness={wrecked ? 0.96 : 1.0}
            metalness={wrecked ? 0.2 : 0.68}
          />
        </mesh>
        {/* Front Phased-Array Radar Station Panel */}
        <group position={[0, 2.35, -3.1]} rotation={[-0.25, 0, 0]}>
          <mesh castShadow>
            <boxGeometry args={[2.75, 2.2, 0.65]} />
            <meshStandardMaterial color={wrecked ? charredColor : '#536154'} roughness={0.42} metalness={0.65} />
          </mesh>
          <mesh position={[0, 0, -0.34]}>
            <planeGeometry args={[2.35, 1.75]} />
            <meshStandardMaterial color="#1e293b" metalness={0.85} roughness={0.28} />
          </mesh>
        </group>
        {/* Rotating Angled 4-Tube Patriot PAC-3 Canister Array */}
        {!wrecked && (
          <group ref={turretRef} position={[0, 1.65, 1.25]}>
            <group position={[0, 1.15, 0]} rotation={[0.58, 0, 0]}>
              {[
                [-0.85, 0.5],
                [0.85, 0.5],
                [-0.85, -0.5],
                [0.85, -0.5],
              ].map(([cx, cy], ci) => (
                <mesh key={ci} position={[cx, cy, -0.3]} castShadow>
                  <boxGeometry args={[1.18, 0.88, 5.2]} />
                  <meshStandardMaterial
                    color={isWinter ? '#b9c6d4' : '#657363'}
                    roughness={0.42}
                    metalness={0.68}
                  />
                </mesh>
              ))}
            </group>
          </group>
        )}
        {wrecked && <WreckFire y={2.5} scale={1.6} withLight />}
      </group>
    );
  }

  // Multi-Part Reconnaissance UAV built from 4 SEPARATE DETACHABLE CHILD MESHES:
  // fuselage, leftWing, rightWing, tailSection (breaks apart & spirals down in flames when hit!)
  if (target.kind === 'uav') {
    const detached = target.detachedUavPart;
    const hideLeft = detached === 'leftWing';
    const hideRight = detached === 'rightWing' || detached === 'fuselage';
    const hideTail = detached === 'tailSection';
    const isBurning = Boolean(target.crashingSpiral || wrecked);
    const bodyCol = isThermal ? '#ffffff' : isBurning ? '#524943' : '#cfd6db';
    const wingCol = isThermal ? '#f1f5f9' : isBurning ? '#665d56' : '#dbe2e6';
    return (
      <group
        ref={groupRef}
        position={[target.x, target.y, target.z]}
        rotation={[0, target.rotY, 0]}>
        {/* 1. Fuselage */}
        <group name="fuselage">
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.28, 0.44, 5.2, 12]} />
            <meshStandardMaterial color={bodyCol} roughness={0.35} metalness={0.42} />
          </mesh>
          {/* Tapered nose cone facing -Z */}
          <mesh position={[0, 0, -3.0]} rotation={[-Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.28, 0.9, 10]} />
            <meshStandardMaterial color="#374151" roughness={0.32} metalness={0.55} />
          </mesh>
          {/* Underside EO/IR recon gimbal turret */}
          <mesh position={[0, -0.38, -1.65]}>
            <sphereGeometry args={[0.26, 10, 8]} />
            <meshStandardMaterial color="#1f2937" roughness={0.28} metalness={0.7} />
          </mesh>
        </group>

        {/* 2. Detachable Left Wing (-X) */}
        {!hideLeft && (
          <group name="leftWing" position={[-3.35, 0.14, 0.1]}>
            <mesh castShadow>
              <boxGeometry args={[6.1, 0.14, 1.32]} />
              <meshStandardMaterial color={wingCol} roughness={0.38} metalness={0.34} />
            </mesh>
            {/* High-contrast tactical wingtip stripe */}
            <mesh position={[-2.5, 0.08, 0]}>
              <boxGeometry args={[0.65, 0.04, 1.28]} />
              <meshStandardMaterial color="#ea580c" roughness={0.5} />
            </mesh>
          </group>
        )}

        {/* 3. Detachable Right Wing (+X) */}
        {!hideRight && (
          <group name="rightWing" position={[3.35, 0.14, 0.1]}>
            <mesh castShadow>
              <boxGeometry args={[6.1, 0.14, 1.32]} />
              <meshStandardMaterial color={wingCol} roughness={0.38} metalness={0.34} />
            </mesh>
            <mesh position={[2.5, 0.08, 0]}>
              <boxGeometry args={[0.65, 0.04, 1.28]} />
              <meshStandardMaterial color="#ea580c" roughness={0.5} />
            </mesh>
          </group>
        )}

        {/* 4. Detachable Tail Section (+Z: twin-boom V-tail & pusher propeller) */}
        {!hideTail && (
          <group name="tailSection" position={[0, 0, 2.75]}>
            <mesh position={[0, 0, -0.15]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.24, 0.34, 1.35, 10]} />
              <meshStandardMaterial color={bodyCol} roughness={0.38} metalness={0.42} />
            </mesh>
            {/* V-tail stabilizers */}
            <mesh position={[-0.78, 0.65, 0.2]} rotation={[0, 0, -0.78]} castShadow>
              <boxGeometry args={[2.05, 0.1, 0.88]} />
              <meshStandardMaterial color={wingCol} roughness={0.38} metalness={0.34} />
            </mesh>
            <mesh position={[0.78, 0.65, 0.2]} rotation={[0, 0, 0.78]} castShadow>
              <boxGeometry args={[2.05, 0.1, 0.88]} />
              <meshStandardMaterial color={wingCol} roughness={0.38} metalness={0.34} />
            </mesh>
            {/* Rear pusher propeller */}
            <group ref={spinRef} position={[0, 0, 0.68]}>
              <mesh><boxGeometry args={[1.65, 0.14, 0.06]} /><meshBasicMaterial color="#1f2937" /></mesh>
              <mesh rotation={[0, 0, Math.PI / 2]}><boxGeometry args={[1.65, 0.14, 0.06]} /><meshBasicMaterial color="#1f2937" /></mesh>
            </group>
          </group>
        )}

        {/* Burning fire cluster on damaged spiraling UAV */}
        {isBurning && <WreckFire y={-0.1} scale={0.78} />}
      </group>
    );
  }

  if (target.kind === 'netbarrier') {
    return (
      <group ref={groupRef} position={[target.x, target.y, target.z]} rotation={[0, target.rotY, 0]}>
        {[-6.2, 0, 6.2].map((px, i) => (
          <mesh key={i} position={[px, 4.4, 0]} castShadow>
            <cylinderGeometry args={[0.14, 0.18, 8.2, 6]} />
            <meshStandardMaterial color="#334155" metalness={0.72} roughness={0.42} />
          </mesh>
        ))}
        <mesh position={[0, 4.6, 0]}>
          <planeGeometry args={[12.4, 7.4, 16, 10]} />
          <meshBasicMaterial color="#e2e8f0" wireframe transparent opacity={0.86} side={THREE.DoubleSide} />
        </mesh>
      </group>
    );
  }

  // Explosive fuel barrels
  return (
    <group ref={groupRef} position={[target.x, target.y, target.z]} rotation={[0, target.rotY, 0]}>
      {[
        [0, -0.72],
        [-0.85, 0.65],
        [0.85, 0.65],
      ].map(([bx, bz], i) => (
        <mesh key={i} position={[bx, 1.1, bz]} castShadow receiveShadow>
          <cylinderGeometry args={[0.64, 0.64, 2.1, 12]} />
          <meshStandardMaterial color="#c82323" roughness={0.5} metalness={0.32} />
        </mesh>
      ))}
    </group>
  );
});

export interface DroneVisualRef {
  rpmNorm: number;
  cameraTiltDeg: number;
  ammoDrops: number;
  damagedMotors: [boolean, boolean, boolean, boolean];
  propwash: number;
  pitchInput: number;
  rollInput: number;
  yawInput: number;
  throttle: number;
  signal: number;
  ewActive: boolean;
}

export function FinnedMortarMunition({
  position = [0, 0, 0] as [number, number, number],
  rotation = [Math.PI / 2, 0, 0] as [number, number, number],
  scale = 1,
}: {
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number;
}) {
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh castShadow>
        <cylinderGeometry args={[0.044, 0.042, 0.22, 12]} />
        <meshStandardMaterial color="#3d4932" roughness={0.62} metalness={0.42} />
      </mesh>
      <mesh position={[0, -0.145, 0]} castShadow>
        <coneGeometry args={[0.044, 0.085, 12]} />
        <meshStandardMaterial color="#4b593c" roughness={0.58} metalness={0.46} />
      </mesh>
      <mesh position={[0, -0.2, 0]}>
        <cylinderGeometry args={[0.014, 0.022, 0.036, 10]} />
        <meshStandardMaterial color="#ca8a04" roughness={0.28} metalness={0.85} />
      </mesh>
      <mesh position={[0, 0.145, 0]}>
        <cylinderGeometry args={[0.018, 0.036, 0.09, 10]} />
        <meshStandardMaterial color="#27272a" roughness={0.55} metalness={0.65} />
      </mesh>
    </group>
  );
}

function WarheadAssembly({
  warheadId,
  scale = 1,
  showWires = true,
  mun1Ref,
  mun2Ref,
}: {
  warheadId: WarheadId;
  mats: ReturnType<typeof useSharedMaterials>;
  ammoLeft?: number;
  scale?: number;
  showWires?: boolean;
  mun1Ref?: React.RefObject<THREE.Group | null>;
  mun2Ref?: React.RefObject<THREE.Group | null>;
}) {
  if (warheadId === 'bomber') {
    return (
      <group scale={scale}>
        <mesh position={[0, 0.06, 0]} castShadow>
          <boxGeometry args={[0.18, 0.03, 0.34]} />
          <meshStandardMaterial color="#181b20" roughness={0.45} metalness={0.68} />
        </mesh>
        <group ref={mun1Ref}>
          <FinnedMortarMunition position={[-0.068, -0.065, -0.01]} />
        </group>
        <group ref={mun2Ref}>
          <FinnedMortarMunition position={[0.068, -0.065, -0.01]} />
        </group>
      </group>
    );
  }
  return (
    <group scale={scale} rotation={[Math.PI / 2, 0, 0]}>
      <mesh position={[0, 0.25, 0]} castShadow>
        <cylinderGeometry args={[0.052, 0.044, 0.24, 18]} />
        <meshStandardMaterial color="#594f2e" roughness={0.68} metalness={0.35} />
      </mesh>
      <mesh position={[0, 0.09, 0]} castShadow>
        <cylinderGeometry args={[0.106, 0.052, 0.18, 22]} />
        <meshStandardMaterial color="#8a7538" roughness={0.58} metalness={0.34} />
      </mesh>
      <mesh position={[0, -0.015, 0]}>
        <cylinderGeometry args={[0.109, 0.109, 0.044, 22]} />
        <meshStandardMaterial color="#9ca3af" roughness={0.24} metalness={0.9} />
      </mesh>
      <mesh position={[0, -0.175, 0]} castShadow>
        <cylinderGeometry args={[0.042, 0.106, 0.3, 22]} />
        <meshStandardMaterial color="#8a7538" roughness={0.56} metalness={0.36} />
      </mesh>
      <mesh position={[0, -0.36, 0]} castShadow>
        <cylinderGeometry args={[0.036, 0.042, 0.092, 18]} />
        <meshStandardMaterial color="#9ca3af" roughness={0.22} metalness={0.92} />
      </mesh>
      <mesh position={[0, -0.415, 0]}>
        <cylinderGeometry args={[0.028, 0.032, 0.038, 16]} />
        <meshStandardMaterial color="#1f2328" roughness={0.34} metalness={0.78} />
      </mesh>
      <mesh position={[0, -0.442, 0]}>
        <cylinderGeometry args={[0.019, 0.024, 0.026, 14]} />
        <meshStandardMaterial color="#9ca3af" roughness={0.2} metalness={0.94} />
      </mesh>
      {showWires && (
        <mesh position={[0, -0.455, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.0032, 0.0032, 0.075, 6]} />
          <meshStandardMaterial color="#d4d4d8" roughness={0.24} metalness={0.92} />
        </mesh>
      )}
    </group>
  );
}

/**
 * Exact FPV Camera Foreground Rig:
 * - Prominent angled tapered ochre-olive warhead cone (#8a7538) with grey metallic nose cap (#9ca3af)
 *   at bottom-center pointing straight toward the center crosshair
 * - Subtle motion-blurred dark propeller tips & carbon arm ends at outer left and right frame edges
 */
export const DroneFrameRig = React.forwardRef<
  THREE.Group,
  {
    landedRef: React.MutableRefObject<boolean>;
    mats: ReturnType<typeof useSharedMaterials>;
    payloadId?: PayloadId;
    warheadId?: WarheadId;
    visualRef?: React.MutableRefObject<DroneVisualRef>;
  }
>(function DroneFrameRig(
  {mats, payloadId = 'standard', warheadId = 'thermobaric', visualRef},
  ref,
) {
  const preset = PAYLOAD_PRESETS.find((p) => p.id === payloadId) ?? PAYLOAD_PRESETS[1];
  const warheadGroupRef = useRef<THREE.Group>(null);
  const leftPropBlurRef = useRef<THREE.Mesh>(null);
  const rightPropBlurRef = useRef<THREE.Mesh>(null);
  const mun1Ref = useRef<THREE.Group>(null);
  const mun2Ref = useRef<THREE.Group>(null);
  const scaleMod = preset.id === 'heavy' ? 1.18 : preset.id === 'light' ? 0.96 : 1.05;

  useFrame(({clock}) => {
    const g = warheadGroupRef.current;
    const vis = visualRef?.current;
    const t = clock.elapsedTime;
    const rpm = vis ? vis.rpmNorm : 0.6;
    if (g && vis) {
      const vib =
        (vis.rpmNorm * 0.002 + vis.propwash * 0.008) *
        (vis.damagedMotors.some(Boolean) ? 2.2 : 1);
      g.position.set(Math.sin(t * 72) * vib, -0.255 + Math.cos(t * 64) * vib, -0.49);
    }
    if (leftPropBlurRef.current) {
      leftPropBlurRef.current.rotation.z = t * (48 + rpm * 44);
      (leftPropBlurRef.current.material as THREE.MeshBasicMaterial).opacity =
        0.14 + rpm * 0.24;
    }
    if (rightPropBlurRef.current) {
      rightPropBlurRef.current.rotation.z = -t * (48 + rpm * 44);
      (rightPropBlurRef.current.material as THREE.MeshBasicMaterial).opacity =
        0.14 + rpm * 0.24;
    }
    if (mun1Ref.current && vis) mun1Ref.current.visible = vis.ammoDrops >= 1;
    if (mun2Ref.current && vis) mun2Ref.current.visible = vis.ammoDrops >= 2;
  });

  return (
    <group ref={ref}>
      {/* Red anodized front camera standoffs framing bottom corners */}
      <mesh position={[-0.27, -0.27, -0.34]} rotation={[0.14, 0.2, 0.1]}>
        <cylinderGeometry args={[0.014, 0.014, 0.28, 8]} />
        <meshStandardMaterial color="#b91c1c" roughness={0.28} metalness={0.86} />
      </mesh>
      <mesh position={[0.27, -0.27, -0.34]} rotation={[0.14, -0.2, -0.1]}>
        <cylinderGeometry args={[0.014, 0.014, 0.28, 8]} />
        <meshStandardMaterial color="#b91c1c" roughness={0.28} metalness={0.86} />
      </mesh>

      {/* Subtle Outer Left & Right Carbon Arm Tips + Motion-Blurred Dark Propeller Tips */}
      <mesh position={[-0.56, 0.06, -0.48]} rotation={[0, 0.45, 0.08]}>
        <boxGeometry args={[0.24, 0.022, 0.048]} />
        <meshStandardMaterial color="#141416" roughness={0.55} metalness={0.45} />
      </mesh>
      <mesh position={[0.56, 0.06, -0.48]} rotation={[0, -0.45, -0.08]}>
        <boxGeometry args={[0.24, 0.022, 0.048]} />
        <meshStandardMaterial color="#141416" roughness={0.55} metalness={0.45} />
      </mesh>
      <mesh ref={leftPropBlurRef} position={[-0.64, 0.09, -0.5]} rotation={[Math.PI * 0.42, 0.1, 0]}>
        <ringGeometry args={[0.06, 0.22, 20]} />
        <meshBasicMaterial color="#111315" transparent opacity={0.28} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh ref={rightPropBlurRef} position={[0.64, 0.09, -0.5]} rotation={[Math.PI * 0.42, -0.1, 0]}>
        <ringGeometry args={[0.06, 0.22, 20]} />
        <meshBasicMaterial color="#111315" transparent opacity={0.28} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>

      {/* Prominent Angled Tapered Ochre-Olive Warhead Cone (#8a7538) + Grey Metallic Nose Cap (#9ca3af) pointing toward center crosshair */}
      <group
        ref={warheadGroupRef}
        position={[0, -0.255, -0.49]}
        rotation={[warheadId === 'bomber' ? 0.08 : 0.22, 0, 0]}>
        <WarheadAssembly
          warheadId={warheadId}
          mats={mats}
          scale={scaleMod * 1.24}
          showWires
          mun1Ref={mun1Ref}
          mun2Ref={mun2Ref}
        />
      </group>
    </group>
  );
});

export const ThirdPersonDroneModel = React.forwardRef<
  THREE.Group,
  {
    landedRef: React.MutableRefObject<boolean>;
    mats: ReturnType<typeof useSharedMaterials>;
    payloadId?: PayloadId;
    warheadId?: WarheadId;
    linkMode?: 'radio' | 'fiber';
    visionMode?: VisionMode;
    visualRef?: React.MutableRefObject<DroneVisualRef>;
  }
>(function ThirdPersonDroneModel(
  {
    landedRef,
    mats,
    payloadId = 'standard',
    warheadId = 'thermobaric',
    linkMode = 'radio',
    visionMode = 'day',
    visualRef,
  },
  ref,
) {
  const propsRef = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const blurDiscsRef = useRef<Array<THREE.Mesh | null>>([null, null, null, null]);
  const camPodRef = useRef<THREE.Group>(null);
  const irStrobeRef = useRef<THREE.Mesh>(null);
  const mun1Ref = useRef<THREE.Group>(null);
  const mun2Ref = useRef<THREE.Group>(null);

  const isHeavy = payloadId === 'heavy';
  const isLight = payloadId === 'light';
  const armSpan = isHeavy ? 1.02 : isLight ? 0.78 : 0.92;
  const propRadius = isHeavy ? 0.62 : isLight ? 0.48 : 0.56;

  useFrame(({clock}, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const vis = visualRef?.current;
    const baseRpm = landedRef.current ? 0 : Math.max(0.18, vis?.rpmNorm ?? 0.6);

    for (let i = 0; i < 4; i++) {
      const dmg = vis?.damagedMotors[i] ?? false;
      const motorRpm = landedRef.current ? 0 : dmg ? baseRpm * 0.28 : baseRpm;
      const p = propsRef.current[i];
      if (p) p.rotation.y += (i % 2 === 0 ? 1 : -1) * motorRpm * 86 * dt;
      const disc = blurDiscsRef.current[i];
      if (disc) {
        (disc.material as THREE.MeshBasicMaterial).opacity = landedRef.current
          ? 0.0
          : Math.min(0.42, 0.08 + motorRpm * 0.34);
      }
    }
    if (irStrobeRef.current) {
      irStrobeRef.current.visible = visionMode === 'nvg' && Math.sin(clock.elapsedTime * 11.0) > 0.55;
    }
    if (camPodRef.current && vis) {
      camPodRef.current.rotation.x = THREE.MathUtils.degToRad(vis.cameraTiltDeg * 0.7);
    }
    if (mun1Ref.current && vis) mun1Ref.current.visible = vis.ammoDrops >= 1;
    if (mun2Ref.current && vis) mun2Ref.current.visible = vis.ammoDrops >= 2;
  });

  const motorPositions: Array<[number, number]> = [
    [-armSpan, -armSpan],
    [armSpan, -armSpan],
    [-armSpan, armSpan],
    [armSpan, armSpan],
  ];

  return (
    <group ref={ref} visible={false}>
      <mesh position={[0, -0.032, 0]} castShadow>
        <boxGeometry args={[0.44, 0.032, 1.0]} />
        <meshPhysicalMaterial
          color="#262930"
          map={mats.carbonFiber.map}
          bumpMap={mats.carbonFiber.bumpMap}
          bumpScale={0.055}
          roughnessMap={mats.carbonFiber.roughnessMap}
          roughness={0.48}
          metalness={0.45}
          clearcoat={0.6}
          clearcoatRoughness={0.18}
          envMapIntensity={1.65}
        />
      </mesh>
      <mesh position={[0, 0.09, 0.04]} castShadow>
        <boxGeometry args={[0.4, 0.026, 0.92]} />
        <meshPhysicalMaterial
          color="#262930"
          map={mats.carbonFiber.map}
          bumpMap={mats.carbonFiber.bumpMap}
          bumpScale={0.055}
          roughnessMap={mats.carbonFiber.roughnessMap}
          roughness={0.48}
          metalness={0.45}
          clearcoat={0.6}
          clearcoatRoughness={0.18}
          envMapIntensity={1.65}
        />
      </mesh>
      {[
        [-0.17, -0.36],
        [0.17, -0.36],
        [-0.17, 0.02],
        [0.17, 0.02],
        [-0.17, 0.38],
        [0.17, 0.38],
      ].map(([sx, sz], i) => (
        <mesh key={i} position={[sx, 0.03, sz]}>
          <cylinderGeometry args={[0.017, 0.017, 0.118, 8]} />
          <meshStandardMaterial color="#b91c1c" roughness={0.26} metalness={0.86} />
        </mesh>
      ))}
      <mesh position={[0, -0.014, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <boxGeometry args={[armSpan * 2.86, 0.05, 0.115]} />
        <meshPhysicalMaterial
          color="#262930"
          map={mats.carbonFiber.map}
          bumpMap={mats.carbonFiber.bumpMap}
          bumpScale={0.05}
          roughness={0.45}
          metalness={0.45}
          clearcoat={0.6}
          clearcoatRoughness={0.18}
        />
      </mesh>
      <mesh position={[0, -0.014, 0]} rotation={[0, -Math.PI / 4, 0]} castShadow>
        <boxGeometry args={[armSpan * 2.86, 0.05, 0.115]} />
        <meshPhysicalMaterial
          color="#262930"
          map={mats.carbonFiber.map}
          bumpMap={mats.carbonFiber.bumpMap}
          bumpScale={0.05}
          roughness={0.45}
          metalness={0.45}
          clearcoat={0.6}
          clearcoatRoughness={0.18}
        />
      </mesh>
      <group position={[0, 0.215, 0.08]}>
        <mesh castShadow>
          <boxGeometry args={[0.35, 0.22, 0.64]} />
          <meshStandardMaterial color="#1d4ed8" roughness={0.44} metalness={0.16} />
        </mesh>
        <mesh position={[0, 0, 0.3]}>
          <boxGeometry args={[0.358, 0.226, 0.078]} />
          <meshStandardMaterial color="#111111" roughness={0.78} />
        </mesh>
        <mesh position={[0, 0.002, 0]}>
          <boxGeometry args={[0.376, 0.242, 0.145]} />
          <meshStandardMaterial color="#262626" roughness={0.94} />
        </mesh>
      </group>
      <group ref={camPodRef} position={[0, 0.062, -0.35]}>
        <mesh castShadow>
          <boxGeometry args={[0.17, 0.14, 0.14]} />
          <meshStandardMaterial color="#141416" roughness={0.4} metalness={0.62} />
        </mesh>
      </group>
      <group position={[0.0, 0.11, 0.5]} rotation={[-0.46, 0, 0]}>
        <mesh position={[0, 0.145, 0]}>
          <cylinderGeometry args={[0.018, 0.02, 0.24, 8]} />
          <meshStandardMaterial color="#111111" />
        </mesh>
        <mesh position={[0, 0.28, 0]}>
          <cylinderGeometry args={[0.058, 0.05, 0.11, 14]} />
          <meshStandardMaterial color="#111111" roughness={0.38} />
        </mesh>
      </group>
      {motorPositions.map(([mx, mz], i) => (
        <group key={i} position={[mx, 0.028, mz]}>
          <mesh position={[0, -0.024, 0]}>
            <cylinderGeometry args={[0.112, 0.12, 0.034, 16]} />
            <meshStandardMaterial color="#a3a3a3" roughness={0.24} metalness={0.92} />
          </mesh>
          <mesh position={[0, 0.056, 0]} castShadow>
            <cylinderGeometry args={[0.108, 0.108, 0.056, 16]} />
            <meshStandardMaterial color="#121212" roughness={0.32} metalness={0.82} />
          </mesh>
          <group
            ref={(el) => {
              propsRef.current[i] = el;
            }}
            position={[0, 0.092, 0]}>
            <mesh rotation={[0.08, 0, 0]}>
              <boxGeometry args={[0.082, 0.014, propRadius * 1.98]} />
              <meshStandardMaterial color="#171717" roughness={0.42} />
            </mesh>
          </group>
          <mesh
            ref={(el) => {
              blurDiscsRef.current[i] = el;
            }}
            position={[0, 0.096, 0]}
            rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.11, propRadius, 24]} />
            <meshBasicMaterial color="#9ca3af" transparent opacity={0.2} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        </group>
      ))}
      {linkMode === 'fiber' && (
        <mesh position={[0, -0.05, 0.52]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.095, 0.105, 0.34, 14]} />
          <meshStandardMaterial color="#334155" roughness={0.38} metalness={0.72} />
        </mesh>
      )}
      <mesh ref={irStrobeRef} visible={false} position={[0, 0.14, 0.48]}>
        <sphereGeometry args={[0.065, 8, 8]} />
        <meshBasicMaterial color="#d9f99d" toneMapped={false} />
      </mesh>
      <group position={[0, warheadId === 'bomber' ? -0.16 : -0.21, warheadId === 'bomber' ? 0.0 : -0.14]}>
        <WarheadAssembly
          warheadId={warheadId}
          mats={mats}
          scale={isHeavy ? 1.38 : 1.22}
          showWires
          mun1Ref={mun1Ref}
          mun2Ref={mun2Ref}
        />
      </group>
    </group>
  );
});

export const RelayUavModel = React.forwardRef<THREE.Group>(function RelayUavModel(_, ref) {
  const rotorRefs = useRef<Array<THREE.Mesh | null>>([null, null, null, null]);
  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    for (let i = 0; i < 4; i++) {
      const m = rotorRefs.current[i];
      if (m) m.rotation.y += (i % 2 === 0 ? 1 : -1) * 34 * dt;
    }
  });
  return (
    <group ref={ref} visible={false}>
      <mesh castShadow>
        <boxGeometry args={[2.2, 0.9, 3.2]} />
        <meshStandardMaterial color="#e2e8f0" roughness={0.35} metalness={0.45} />
      </mesh>
      {[
        [-2.5, -2.5],
        [2.5, -2.5],
        [-2.5, 2.5],
        [2.5, 2.5],
      ].map(([rx, rz], i) => (
        <mesh
          key={i}
          ref={(el) => {
            rotorRefs.current[i] = el;
          }}
          position={[rx, 0.3, rz]}>
          <boxGeometry args={[2.4, 0.08, 0.22]} />
          <meshBasicMaterial color="#38bdf8" transparent opacity={0.78} />
        </mesh>
      ))}
    </group>
  );
});

const RAIN_COUNT = 380;
export const RainStreaks = React.memo(function RainStreaks({active}: {active: boolean}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const drops = useMemo(
    () =>
      Array.from({length: RAIN_COUNT}, () => ({
        ox: (Math.random() - 0.5) * 90,
        oy: Math.random() * 55,
        oz: (Math.random() - 0.5) * 90,
        speed: 44 + Math.random() * 24,
      })),
    [],
  );

  useFrame(({camera}, rawDelta) => {
    const m = meshRef.current;
    if (!m || !active) return;
    const dt = Math.min(rawDelta, 0.05);
    for (let i = 0; i < RAIN_COUNT; i++) {
      const d = drops[i];
      d.oy -= d.speed * dt;
      d.ox += 4.5 * dt;
      if (d.oy < -22) d.oy = 32;
      if (d.ox > 45) d.ox = -45;
      _dummy.position.set(camera.position.x + d.ox, camera.position.y + d.oy, camera.position.z + d.oz);
      _dummy.rotation.set(0, 0, -0.09);
      _dummy.scale.set(0.045, 2.8, 0.045);
      _dummy.updateMatrix();
      m.setMatrixAt(i, _dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  if (!active) return null;
  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, RAIN_COUNT]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color="#cbd5e1" transparent opacity={0.42} depthWrite={false} />
    </instancedMesh>
  );
});

export function FlyingTurretDebris() {
  return (
    <group>
      <mesh castShadow>
        <boxGeometry args={[2.35, 0.92, 2.85]} />
        <meshStandardMaterial color="#1f1c19" roughness={0.94} metalness={0.35} />
      </mesh>
      <mesh position={[0, 0.06, -2.9]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.13, 0.2, 4.1, 10]} />
        <meshStandardMaterial color="#272421" roughness={0.8} metalness={0.55} />
      </mesh>
    </group>
  );
}

/** Realistic tumbling detached component mesh (UAV wings/tail, cope cages, wheels, hatches, tarps, sandbags & plates). */
export const DetachedPartDebrisMesh = React.memo(function DetachedPartDebrisMesh({
  kind,
}: {
  kind: DetachedPartKind;
}) {
  switch (kind) {
    case 'uav_wing':
      return (
        <group>
          <mesh castShadow>
            <boxGeometry args={[5.8, 0.14, 1.3]} />
            <meshStandardMaterial color="#8f867f" roughness={0.55} metalness={0.35} />
          </mesh>
          <mesh position={[-2.3, 0.08, 0]}>
            <boxGeometry args={[0.62, 0.04, 1.25]} />
            <meshStandardMaterial color="#c2410c" roughness={0.6} />
          </mesh>
        </group>
      );
    case 'uav_tail':
      return (
        <group>
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.24, 0.34, 1.35, 8]} />
            <meshStandardMaterial color="#736a63" roughness={0.55} metalness={0.4} />
          </mesh>
          <mesh position={[-0.7, 0.6, 0.15]} rotation={[0, 0, -0.78]}>
            <boxGeometry args={[1.9, 0.1, 0.82]} />
            <meshStandardMaterial color="#857c75" roughness={0.55} />
          </mesh>
          <mesh position={[0.7, 0.6, 0.15]} rotation={[0, 0, 0.78]}>
            <boxGeometry args={[1.9, 0.1, 0.82]} />
            <meshStandardMaterial color="#857c75" roughness={0.55} />
          </mesh>
        </group>
      );
    case 'wheel':
      return (
        <group rotation={[0, 0, Math.PI / 2]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.62, 0.62, 0.48, 12]} />
            <meshStandardMaterial color="#18181b" roughness={0.94} />
          </mesh>
          <mesh>
            <cylinderGeometry args={[0.34, 0.34, 0.52, 8]} />
            <meshStandardMaterial color="#374151" roughness={0.5} metalness={0.6} />
          </mesh>
        </group>
      );
    case 'cage_panel':
      return (
        <group>
          <mesh>
            <boxGeometry args={[3.4, 0.12, 3.2]} />
            <meshBasicMaterial color="#94a3b8" wireframe />
          </mesh>
          <mesh position={[0, 0, -1.6]}>
            <boxGeometry args={[3.5, 0.12, 0.12]} />
            <meshStandardMaterial color="#334155" metalness={0.78} roughness={0.38} />
          </mesh>
          <mesh position={[0, 0, 1.6]}>
            <boxGeometry args={[3.5, 0.12, 0.12]} />
            <meshStandardMaterial color="#334155" metalness={0.78} roughness={0.38} />
          </mesh>
        </group>
      );
    case 'hatch':
      return (
        <mesh castShadow>
          <cylinderGeometry args={[0.52, 0.52, 0.14, 10]} />
          <meshStandardMaterial color="#2a2d28" metalness={0.72} roughness={0.48} />
        </mesh>
      );
    case 'tarp':
      return (
        <mesh castShadow>
          <boxGeometry args={[2.7, 0.22, 3.8]} />
          <meshStandardMaterial color="#5c5642" roughness={0.96} />
        </mesh>
      );
    case 'sandbag':
      return (
        <mesh castShadow>
          <boxGeometry args={[0.72, 0.34, 0.44]} />
          <meshStandardMaterial color="#a8946e" roughness={0.96} />
        </mesh>
      );
    case 'metal_plate':
    default:
      return (
        <mesh castShadow>
          <boxGeometry args={[1.25, 0.08, 0.85]} />
          <meshStandardMaterial color="#3b3e42" metalness={0.76} roughness={0.42} />
        </mesh>
      );
  }
});

/** Toppling roadside pine / birch / oak tree snapped by nearby blast (pivots cleanly from splintered stump!). */
export const TopplingTreeMesh = React.memo(function TopplingTreeMesh({
  tree,
  groupRef,
  mats,
  biome = 'summer',
}: {
  tree: TopplingTreeState;
  groupRef: (el: THREE.Group | null) => void;
  mats: ReturnType<typeof useSharedMaterials>;
  biome?: BiomeId;
}) {
  const s = tree.scale;
  const foliageColor = biome === 'winter' ? '#e5eef6' : tree.color;
  return (
    <group position={[tree.x, tree.y, tree.z]}>
      {/* Splintered remaining tree stump anchored permanently at ground level */}
      <mesh position={[0, 0.6 * s, 0]} castShadow>
        <cylinderGeometry args={[0.45 * s, 0.72 * s, 1.3 * s, 6]} />
        <meshStandardMaterial color="#8c6d4a" roughness={0.95} />
      </mesh>
      {/* Articulated pivoting upper tree trunk + crown accelerating under gravity! */}
      <group
        ref={groupRef}
        position={[0, 1.0 * s, 0]}
        rotation={[0, tree.fallDirAngle, tree.angle]}>
        {tree.species === 'pine' && (
          <>
            <mesh position={[0, 4.4 * s, 0]} castShadow>
              <cylinderGeometry args={[0.42 * s, 0.56 * s, 9.0 * s, 6]} />
              <meshStandardMaterial color="#4a3525" roughness={0.95} />
            </mesh>
            {[
              {y: 4.5, r: 4.2, h: 4.9},
              {y: 7.9, r: 3.4, h: 4.7},
              {y: 11.4, r: 2.5, h: 4.5},
              {y: 14.8, r: 1.65, h: 4.2},
            ].map((ti, i) => (
              <mesh key={i} position={[0, ti.y * s, 0]} castShadow>
                <coneGeometry args={[ti.r * s, ti.h * s, 7]} />
                <meshStandardMaterial color={foliageColor} roughness={0.9} flatShading />
              </mesh>
            ))}
          </>
        )}
        {tree.species === 'birch' && (
          <>
            <mesh position={[0, 5.4 * s, 0]} castShadow>
              <cylinderGeometry args={[0.3 * s, 0.42 * s, 11.2 * s, 6]} />
              <meshStandardMaterial map={mats.birchBark} roughness={0.86} />
            </mesh>
            <mesh position={[0, 12.2 * s, 0]} castShadow>
              <dodecahedronGeometry args={[3.2 * s, 0]} />
              <meshStandardMaterial color={foliageColor} roughness={0.88} flatShading />
            </mesh>
          </>
        )}
        {tree.species === 'oak' && (
          <>
            <mesh position={[0, 5.0 * s, 0]} castShadow>
              <cylinderGeometry args={[0.52 * s, 0.72 * s, 10.4 * s, 6]} />
              <meshStandardMaterial color="#3d2c1e" roughness={0.95} />
            </mesh>
            <mesh position={[0, 11.8 * s, 0]} castShadow>
              <dodecahedronGeometry args={[4.4 * s, 1]} />
              <meshStandardMaterial color={foliageColor} roughness={0.9} flatShading />
            </mesh>
          </>
        )}
      </group>
    </group>
  );
});

export const BlackboxFlightPathLine = React.memo(function BlackboxFlightPathLine({
  points,
}: {
  points: BlackboxPoint[];
}) {
  const {lineObj, geo, mat} = useMemo(() => {
    const pos = new Float32Array(Math.max(2, points.length) * 3);
    const col = new Float32Array(Math.max(2, points.length) * 3);
    const tmp = new THREE.Color();
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      pos[i * 3 + 0] = p.x;
      pos[i * 3 + 1] = p.y;
      pos[i * 3 + 2] = p.z;
      const spdNorm = Math.min(1, p.speedKmh / 150);
      tmp.setHSL(0.36 - spdNorm * 0.36, 0.92, 0.56);
      col[i * 3 + 0] = tmp.r;
      col[i * 3 + 1] = tmp.g;
      col[i * 3 + 2] = tmp.b;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.LineBasicMaterial({vertexColors: true, transparent: true, opacity: 0.92});
    return {lineObj: new THREE.Line(g, m), geo: g, mat: m};
  }, [points]);

  useEffect(() => () => {
    geo.dispose();
    mat.dispose();
  }, [geo, mat]);

  if (points.length < 2) return null;
  return <primitive object={lineObj} />;
});

export const TrainingGates = React.memo(function TrainingGates({
  gates,
  passedMask,
  nextGateId,
  sector,
}: {
  gates: TrainingGate[];
  passedMask: Record<number, boolean>;
  nextGateId: number;
  sector: number;
}) {
  return (
    <group>
      {gates.map((g) => {
        const isPassed = Boolean(passedMask[g.id]);
        const isNext = g.id === nextGateId && !isPassed;
        const groundY = Math.max(0, sampleTerrainHeight(g.x, g.z, sector));
        const poleH = Math.max(2, g.y - groundY - g.radius * 0.65);
        const color = isPassed ? '#10b981' : isNext ? '#38bdf8' : '#f59e0b';
        return (
          <group key={g.id} position={[g.x, g.y, g.z]} rotation={[0, g.rotY, 0]}>
            <mesh>
              <torusGeometry args={[g.radius, isNext ? 0.34 : 0.24, 10, 32]} />
              <meshBasicMaterial color={color} transparent opacity={isPassed ? 0.45 : isNext ? 0.95 : 0.72} toneMapped={false} />
            </mesh>
            <mesh position={[-g.radius * 0.72, -g.radius * 0.65 - poleH * 0.5, 0]}>
              <cylinderGeometry args={[0.16, 0.22, poleH, 6]} />
              <meshStandardMaterial color="#334155" metalness={0.6} />
            </mesh>
            <mesh position={[g.radius * 0.72, -g.radius * 0.65 - poleH * 0.5, 0]}>
              <cylinderGeometry args={[0.16, 0.22, poleH, 6]} />
              <meshStandardMaterial color="#334155" metalness={0.6} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
});

export const OperatorGcsRig = React.forwardRef<
  THREE.Group,
  {visualRef: React.MutableRefObject<DroneVisualRef>; mats: ReturnType<typeof useSharedMaterials>}
>(function OperatorGcsRig({visualRef}, ref) {
  const leftStickRef = useRef<THREE.Group>(null);
  const rightStickRef = useRef<THREE.Group>(null);
  useFrame(() => {
    const vis = visualRef.current;
    if (leftStickRef.current) {
      leftStickRef.current.rotation.set((vis.throttle - 0.5) * 0.72, 0, -vis.yawInput * 0.42);
    }
    if (rightStickRef.current) {
      rightStickRef.current.rotation.set(-vis.pitchInput * 0.45, 0, -vis.rollInput * 0.45);
    }
  });
  return (
    <group ref={ref} visible={false}>
      <group position={[0, 0, -0.38]}>
        <mesh position={[0, 0.255, 0.006]}>
          <boxGeometry args={[0.84, 0.056, 0.045]} />
          <meshStandardMaterial color="#181b1f" roughness={0.62} metalness={0.38} />
        </mesh>
        <mesh position={[0, -0.172, 0.006]}>
          <boxGeometry args={[0.84, 0.056, 0.045]} />
          <meshStandardMaterial color="#181b1f" roughness={0.62} metalness={0.38} />
        </mesh>
        <mesh position={[-0.39, 0.042, 0.006]}>
          <boxGeometry args={[0.062, 0.48, 0.045]} />
          <meshStandardMaterial color="#181b1f" roughness={0.62} metalness={0.38} />
        </mesh>
        <mesh position={[0.39, 0.042, 0.006]}>
          <boxGeometry args={[0.062, 0.48, 0.045]} />
          <meshStandardMaterial color="#181b1f" roughness={0.62} metalness={0.38} />
        </mesh>
        <group position={[0, -0.258, 0.125]} rotation={[-0.62, 0, 0]}>
          <mesh>
            <boxGeometry args={[0.215, 0.052, 0.155]} />
            <meshStandardMaterial color="#1f2429" roughness={0.52} />
          </mesh>
          <group ref={leftStickRef} position={[-0.062, 0.028, 0.015]}>
            <mesh position={[0, 0.02, 0]}>
              <cylinderGeometry args={[0.0045, 0.0055, 0.042, 8]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.88} />
            </mesh>
          </group>
          <group ref={rightStickRef} position={[0.062, 0.028, 0.015]}>
            <mesh position={[0, 0.02, 0]}>
              <cylinderGeometry args={[0.0045, 0.0055, 0.042, 8]} />
              <meshStandardMaterial color="#e2e8f0" metalness={0.88} />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
});

export const ParkedSquadDrone = React.memo(function ParkedSquadDrone({
  position,
  rotY,
  payloadId = 'standard',
  warheadId = 'thermobaric',
  mats,
}: {
  position: [number, number, number];
  rotY: number;
  payloadId?: PayloadId;
  warheadId?: WarheadId;
  mats?: ReturnType<typeof useSharedMaterials>;
}) {
  const armSpan = payloadId === 'heavy' ? 1.0 : payloadId === 'light' ? 0.78 : 0.9;
  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {mats && (
        <ContactShadowDisc texture={mats.contactShadow} width={1.9} length={1.9} y={0.02} opacity={0.72} />
      )}
      <mesh position={[0, 0.16, 0]} castShadow>
        <boxGeometry args={[0.42, 0.08, 0.94]} />
        <meshPhysicalMaterial
          color="#262930"
          map={mats?.carbonFiber.map}
          bumpMap={mats?.carbonFiber.bumpMap}
          bumpScale={0.05}
          roughness={0.45}
          metalness={0.45}
          clearcoat={0.6}
          clearcoatRoughness={0.18}
        />
      </mesh>
      <mesh position={[0, 0.27, 0.08]} castShadow>
        <boxGeometry args={[0.34, 0.2, 0.6]} />
        <meshStandardMaterial color="#1d4ed8" roughness={0.42} metalness={0.18} />
      </mesh>
      <mesh position={[0, 0.27, 0.08]}>
        <boxGeometry args={[0.365, 0.222, 0.14]} />
        <meshStandardMaterial color="#262626" roughness={0.94} />
      </mesh>
      <mesh position={[0, 0.14, 0]} rotation={[0, Math.PI / 4, 0]}>
        <boxGeometry args={[armSpan * 2.84, 0.048, 0.11]} />
        <meshPhysicalMaterial
          color="#262930"
          map={mats?.carbonFiber.map}
          roughness={0.45}
          metalness={0.45}
          clearcoat={0.6}
          clearcoatRoughness={0.18}
        />
      </mesh>
      <mesh position={[0, 0.14, 0]} rotation={[0, -Math.PI / 4, 0]}>
        <boxGeometry args={[armSpan * 2.84, 0.048, 0.11]} />
        <meshPhysicalMaterial
          color="#262930"
          map={mats?.carbonFiber.map}
          roughness={0.45}
          metalness={0.45}
          clearcoat={0.6}
          clearcoatRoughness={0.18}
        />
      </mesh>
      {mats && (
        <group position={[0, 0.06, -0.15]}>
          <WarheadAssembly warheadId={warheadId} mats={mats} scale={1.16} showWires />
        </group>
      )}
    </group>
  );
});
