import {useFrame} from '@react-three/fiber';
import React, {useEffect, useLayoutEffect, useMemo, useRef} from 'react';
import * as THREE from 'three';
import {
  populateCityCollidersFromLayout,
  registerSolidColliderFromObject,
  removeSolidCollider,
  syncCityBuildingMeshBox,
  type SolidColliderEntry,
  type SolidColliderKind,
} from './solidColliders';
import {
  SMOKE_MAX_LIFE_SEC,
  SMOKE_MAX_OPACITY,
  SoftSmokeSpritePool,
  TACTICAL_SMOKE_COLOR,
} from './SoftSmokeSprites';
import {
  createAsphaltRoadPBR,
  createBrickWallPBR,
  createConcreteWallPBR,
  createSoftDustTexture,
  disposePBRSet,
} from './textures';
import type {
  BiomeId,
  SkylineFireSpec,
  TimeOfDayId,
  TownBarrierSpec,
  TownBridgeSpec,
  TownBuildingSpec,
  TownCourtyardSpec,
  TownParkedVehicleSpec,
  TownSectorLayout,
  TownSubstationSpec,
  VisionMode,
  WallBreachDecal,
} from './types';

/** Helper React hook: register a mesh/group's exact world THREE.Box3 into global `solidColliders` on mount and remove on unmount. */
function useSolidCollider(
  ref: React.RefObject<THREE.Object3D | null>,
  meta: {
    kind: SolidColliderKind;
    buildingId?: number;
    sectionKey?: string;
    isRoof?: boolean;
    barrierIndex?: number;
    active?: boolean;
  },
  deps: React.DependencyList,
) {
  useLayoutEffect(() => {
    const obj = ref.current;
    if (!obj || meta.active === false) return;
    if (obj.parent) obj.parent.updateMatrixWorld(true);
    obj.updateMatrixWorld(true);
    const entry: SolidColliderEntry | null = registerSolidColliderFromObject(obj, {
      kind: meta.kind,
      scope: 'city',
      buildingId: meta.buildingId,
      sectionKey: meta.sectionKey,
      isRoof: meta.isRoof,
      barrierIndex: meta.barrierIndex,
    });
    return () => {
      removeSolidCollider(entry);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Wrapper that automatically computes & registers THREE.Box3().setFromObject(mesh) for any solid wall/roof/prop. */
const SolidBoxGroup = React.memo(function SolidBoxGroup({
  kind,
  buildingId,
  sectionKey,
  isRoof,
  barrierIndex,
  active = true,
  children,
}: {
  kind: SolidColliderKind;
  buildingId?: number;
  sectionKey?: string;
  isRoof?: boolean;
  barrierIndex?: number;
  active?: boolean;
  children: React.ReactNode;
}) {
  const grpRef = useRef<THREE.Group>(null);
  useSolidCollider(
    grpRef,
    {kind, buildingId, sectionKey, isRoof, barrierIndex, active},
    [kind, buildingId, sectionKey, isRoof, barrierIndex, active],
  );
  if (!active) return null;
  return <group ref={grpRef}>{children}</group>;
});

/** Flickering street-level / rooftop fire with warm glow light & soft semi-transparent radial smoke Sprites! */
const SkylineFireColumn = React.memo(function SkylineFireColumn({
  fire,
}: {
  fire: SkylineFireSpec;
}) {
  const f1 = useRef<THREE.Mesh>(null);
  const f2 = useRef<THREE.Mesh>(null);
  const lightRef = useRef<THREE.PointLight>(null);
  const smokeRefs = useRef<Array<THREE.Sprite | null>>([]);
  const smokeTex = useMemo(() => createSoftDustTexture(), []);
  useEffect(() => () => smokeTex.dispose(), [smokeTex]);
  const s = fire.scale;

  useFrame(({clock}) => {
    const t = clock.elapsedTime + fire.id * 1.73;
    if (f1.current) {
      f1.current.scale.set(
        s * (0.85 + Math.sin(t * 14) * 0.2),
        s * (1.0 + Math.cos(t * 19) * 0.3),
        s * (0.85 + Math.cos(t * 12) * 0.2),
      );
      f1.current.rotation.y = t * 2.2;
    }
    if (f2.current) {
      f2.current.scale.set(
        s * (0.65 + Math.cos(t * 17) * 0.22),
        s * (0.88 + Math.sin(t * 23) * 0.26),
        s * (0.65 + Math.sin(t * 15) * 0.22),
      );
    }
    if (lightRef.current) {
      lightRef.current.intensity = (38 + Math.sin(t * 18) * 14) * s;
    }
    // Soft radial-gradient Sprite smoke column (#3a3a3a, opacity <= 0.22, depthWrite: false)
    for (let i = 0; i < smokeRefs.current.length; i++) {
      const sp = smokeRefs.current[i];
      if (!sp) continue;
      const cycle = (t * 0.16 + i * 0.2) % 1;
      sp.position.set(
        Math.sin(t * 0.6 + i) * (2.0 + cycle * 9) * s + cycle * 11 * s,
        (3.5 + cycle * 64) * s,
        Math.cos(t * 0.5 + i) * (2.0 + cycle * 7) * s,
      );
      const puffR = (5.5 + cycle * 14.5) * s;
      sp.scale.set(puffR, puffR, 1);
      const fadeIn = Math.min(1, cycle / 0.12);
      const fadeOut = Math.pow(1 - cycle, 1.35);
      (sp.material as THREE.SpriteMaterial).opacity = SMOKE_MAX_OPACITY * fadeIn * fadeOut;
    }
  });

  return (
    <group position={[fire.x, fire.y, fire.z]}>
      <mesh ref={f1} position={[0, 1.8 * s, 0]}>
        <coneGeometry args={[1.9 * s, 4.4 * s, 7]} />
        <meshBasicMaterial color="#ff5a1f" toneMapped={false} />
      </mesh>
      <mesh ref={f2} position={[0.6 * s, 1.4 * s, -0.4 * s]}>
        <coneGeometry args={[1.25 * s, 3.2 * s, 6]} />
        <meshBasicMaterial color="#fde047" toneMapped={false} />
      </mesh>
      <pointLight
        ref={lightRef}
        color="#ff7a26"
        intensity={42}
        distance={58}
        decay={1.6}
        position={[0, 3.2 * s, 0]}
        castShadow={false}
      />
      {[0, 1, 2, 3, 4].map((idx) => (
        <sprite
          key={idx}
          ref={(el) => {
            smokeRefs.current[idx] = el;
          }}
          position={[0, 8 + idx * 12, 0]}
          renderOrder={4}>
          <spriteMaterial
            map={smokeTex}
            color={TACTICAL_SMOKE_COLOR}
            transparent
            opacity={SMOKE_MAX_OPACITY}
            depthWrite={false}
          />
        </sprite>
      ))}
    </group>
  );
});

/** Shared falling concrete debris chunks (`debrisList`), shattering glass, rising dark smoke & fire glow visible in ALL 3 game modes! */
const FallingCityDebris = React.memo(function FallingCityDebris({
  wallBreaches,
}: {
  wallBreaches: WallBreachDecal[];
}) {
  const slabMeshRef = useRef<THREE.InstancedMesh>(null);
  const glassMeshRef = useRef<THREE.InstancedMesh>(null);
  const smokeSprites = useMemo(() => new SoftSmokeSpritePool(96), []);
  useEffect(() => () => smokeSprites.dispose(), [smokeSprites]);
  const MAX_SL = 192;
  const MAX_GL = 140;
  const lastCountRef = useRef(0);
  const writeSlabIdxRef = useRef(0);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // Physical concrete debris chunks (`debrisList`) with real gravity (vy -= 9.8 * dt), angular spin & bounce!
  const debrisListRef = useRef(
    Array.from({length: MAX_SL}, () => ({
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
      sx: 1.4,
      sy: 0.45,
      sz: 1.1,
      settled: false,
      smokeTimer: 0,
      bounced: 0,
    })),
  );
  const glassRef = useRef(
    Array.from({length: MAX_GL}, () => ({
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
      s: 0.4,
      life: 0,
    })),
  );
  useEffect(() => {
    if (wallBreaches.length <= lastCountRef.current) {
      lastCountRef.current = wallBreaches.length;
      return;
    }
    const fresh = wallBreaches.slice(lastCountRef.current);
    lastCountRef.current = wallBreaches.length;
    for (const wb of fresh) {
      // Spawn 18 physical concrete debris chunks per impact with real gravity & bounce!
      for (let sSpawn = 0; sSpawn < 18; sSpawn++) {
        const idx = writeSlabIdxRef.current % MAX_SL;
        writeSlabIdxRef.current++;
        const sl = debrisListRef.current[idx];
        sl.active = true;
        sl.settled = false;
        sl.bounced = 0;
        sl.smokeTimer = Math.random() * 0.12;
        sl.x = wb.x + wb.nx * 0.9 + (Math.random() - 0.5) * 3.6;
        sl.y = wb.y + (Math.random() - 0.5) * 3.0;
        sl.z = wb.z + wb.nz * 0.9 + (Math.random() - 0.5) * 3.6;
        const out = 4.5 + Math.random() * 14;
        sl.vx = wb.nx * out + (Math.random() - 0.5) * 11;
        sl.vy = 2.5 + Math.random() * 9.5;
        sl.vz = wb.nz * out + (Math.random() - 0.5) * 11;
        sl.rx = Math.random() * 6.28;
        sl.ry = Math.random() * 6.28;
        sl.rz = Math.random() * 6.28;
        sl.vrx = (Math.random() - 0.5) * 8.5;
        sl.vry = (Math.random() - 0.5) * 7.5;
        sl.vrz = (Math.random() - 0.5) * 8.5;
        sl.sx = 0.75 + Math.random() * 1.9;
        sl.sy = 0.35 + Math.random() * 0.65;
        sl.sz = 0.65 + Math.random() * 1.6;
      }
      // Spawn 16 shattering glass shards
      let gSpawn = 0;
      for (let i = 0; i < MAX_GL && gSpawn < 16; i++) {
        const gl = glassRef.current[i];
        if (gl.active) continue;
        gl.active = true;
        gl.life = 0;
        gl.x = wb.x + wb.nx * 1.0 + (Math.random() - 0.5) * 4.8;
        gl.y = wb.y + (Math.random() - 0.5) * 3.8;
        gl.z = wb.z + wb.nz * 1.0 + (Math.random() - 0.5) * 4.8;
        const out = 6 + Math.random() * 16;
        gl.vx = wb.nx * out + (Math.random() - 0.5) * 12;
        gl.vy = 2 + Math.random() * 9;
        gl.vz = wb.nz * out + (Math.random() - 0.5) * 12;
        gl.rx = Math.random() * 6;
        gl.ry = Math.random() * 6;
        gl.vrx = (Math.random() - 0.5) * 14;
        gl.vry = (Math.random() - 0.5) * 14;
        gl.s = 0.28 + Math.random() * 0.38;
        gSpawn++;
      }
      // Spawn soft semi-transparent dark smoke Sprite billboards at exact impact point (#3a3a3a, opacity 0.22, 2.0s)
      for (let k = 0; k < 8; k++) {
        smokeSprites.spawn({
          x: wb.x + wb.nx * 1.1 + (Math.random() - 0.5) * 3.2,
          y: wb.y + (Math.random() - 0.5) * 2.2,
          z: wb.z + wb.nz * 1.1 + (Math.random() - 0.5) * 3.2,
          vx: wb.nx * (0.9 + Math.random() * 1.5) + (Math.random() - 0.5) * 1.6,
          vy: 1.4 + Math.random() * 1.6,
          vz: wb.nz * (0.9 + Math.random() * 1.5) + (Math.random() - 0.5) * 1.6,
          startScale: 2.4 + Math.random() * 1.4,
          endScale: 6.2 + Math.random() * 2.0,
          color: k < 2 ? '#d97706' : TACTICAL_SMOKE_COLOR,
          opacity: SMOKE_MAX_OPACITY,
          maxLife: k < 2 ? 0.9 : SMOKE_MAX_LIFE_SEC,
        });
      }
    }
  }, [wallBreaches, smokeSprites]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (slabMeshRef.current) {
      let dirty = false;
      for (let i = 0; i < MAX_SL; i++) {
        const sl = debrisListRef.current[i];
        if (!sl.active) continue;
        dirty = true;
        if (!sl.settled) {
          // Real gravity (vy -= 9.8 * dt) + random angular tumble + ground bounce!
          sl.vy -= 9.8 * dt;
          sl.x += sl.vx * dt;
          sl.y += sl.vy * dt;
          sl.z += sl.vz * dt;
          sl.rx += sl.vrx * dt;
          sl.ry += sl.vry * dt;
          sl.rz += sl.vrz * dt;
          sl.smokeTimer -= dt;
          if (sl.smokeTimer <= 0 && i % 2 === 0) {
            sl.smokeTimer = 0.24;
            smokeSprites.spawn({
              x: sl.x,
              y: sl.y,
              z: sl.z,
              vx: (Math.random() - 0.5) * 0.9,
              vy: 1.1 + Math.random() * 0.9,
              vz: (Math.random() - 0.5) * 0.9,
              startScale: 1.2,
              endScale: 3.4,
              color: TACTICAL_SMOKE_COLOR,
              opacity: SMOKE_MAX_OPACITY,
              maxLife: SMOKE_MAX_LIFE_SEC,
            });
          }
          if (sl.y <= 0.32) {
            sl.y = 0.32;
            if (Math.abs(sl.vy) > 1.8 && sl.bounced < 3) {
              sl.vy = Math.abs(sl.vy) * 0.36;
              sl.vx *= 0.62;
              sl.vz *= 0.62;
              sl.vrx *= 0.6;
              sl.vry *= 0.6;
              sl.vrz *= 0.6;
              sl.bounced++;
            } else {
              sl.vy = 0;
              sl.vx = 0;
              sl.vz = 0;
              sl.vrx = 0;
              sl.vry = 0;
              sl.vrz = 0;
              sl.settled = true;
            }
          }
        }
        dummy.position.set(sl.x, sl.y, sl.z);
        dummy.rotation.set(sl.rx, sl.ry, sl.rz);
        dummy.scale.set(sl.sx, sl.sy, sl.sz);
        dummy.updateMatrix();
        slabMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      if (dirty) slabMeshRef.current.instanceMatrix.needsUpdate = true;
    }
    if (glassMeshRef.current) {
      let dirty = false;
      for (let i = 0; i < MAX_GL; i++) {
        const gl = glassRef.current[i];
        if (!gl.active) continue;
        dirty = true;
        gl.life += dt;
        gl.vy -= 9.8 * dt;
        gl.x += gl.vx * dt;
        gl.y += gl.vy * dt;
        gl.z += gl.vz * dt;
        gl.rx += gl.vrx * dt;
        gl.ry += gl.vry * dt;
        if (gl.y <= 0.2 || gl.life > 3.6) {
          gl.active = false;
          dummy.position.set(0, -999, 0);
          dummy.scale.setScalar(0.001);
        } else {
          dummy.position.set(gl.x, gl.y, gl.z);
          dummy.rotation.set(gl.rx, gl.ry, 0);
          dummy.scale.set(gl.s, gl.s * 0.14, gl.s * 1.4);
        }
        dummy.updateMatrix();
        glassMeshRef.current.setMatrixAt(i, dummy.matrix);
      }
      if (dirty) glassMeshRef.current.instanceMatrix.needsUpdate = true;
    }
    smokeSprites.update(dt);
  });

  return (
    <group>
      <instancedMesh ref={slabMeshRef} args={[undefined, undefined, MAX_SL]} castShadow receiveShadow frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#706d6a" roughness={0.96} metalness={0.12} />
      </instancedMesh>
      <instancedMesh ref={glassMeshRef} args={[undefined, undefined, MAX_GL]} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color="#b8e3ff" transparent opacity={0.85} toneMapped={false} />
      </instancedMesh>
      <primitive object={smokeSprites.group} />
    </group>
  );
});

/** Sweeping dramatic night air-defense searchlight beams rising across the city skyline. */
const NightSearchlights = React.memo(function NightSearchlights({
  active,
}: {
  active: boolean;
}) {
  const beamRefs = useRef<Array<THREE.Group | null>>([]);
  const sources: ReadonlyArray<[number, number, number]> = [
    [-165, 0.2, 215],
    [0, 0.2, 235],
    [165, 0.2, 205],
    [-75, 24.5, -85],
    [75, 21.0, -85],
    [225, 0.2, -255],
  ];

  useFrame(({clock}) => {
    if (!active) return;
    const t = clock.elapsedTime;
    for (let i = 0; i < beamRefs.current.length; i++) {
      const grp = beamRefs.current[i];
      if (!grp) continue;
      grp.rotation.z = Math.sin(t * (0.28 + i * 0.05) + i * 1.4) * 0.52;
      grp.rotation.x = Math.cos(t * (0.22 + i * 0.04) + i * 0.9) * 0.42;
    }
  });

  if (!active) return null;
  return (
    <group>
      {sources.map(([sx, sy, sz], i) => (
        <group
          key={i}
          position={[sx, sy, sz]}
          ref={(el) => {
            beamRefs.current[i] = el;
          }}>
          <mesh position={[0, 175, 0]} rotation={[Math.PI, 0, 0]}>
            <coneGeometry args={[28, 350, 14, 1, true]} />
            <meshBasicMaterial
              color="#d8f0ff"
              transparent
              opacity={0.14}
              side={THREE.DoubleSide}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
            />
          </mesh>
          <mesh position={[0, 0.5, 0]}>
            <sphereGeometry args={[1.6, 8, 8]} />
            <meshBasicMaterial color="#e0f2fe" toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  );
});

/** Urban river canal with concrete embankments and 5 wide multi-lane asphalt bridges. */
const CityRiverAndBridge = React.memo(function CityRiverAndBridge({
  bridge,
  asphaltMat,
  concreteMat,
  isThermal,
  isWinter,
}: {
  bridge: TownBridgeSpec;
  asphaltMat: THREE.MeshStandardMaterial;
  concreteMat: THREE.MeshStandardMaterial;
  isThermal: boolean;
  isWinter: boolean;
}) {
  return (
    <group position={[0, 0, bridge.z]}>
      {/* Sky-reflecting river water / frozen winter ice */}
      <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[bridge.spanWidth, bridge.riverWidth]} />
        {isThermal ? (
          <meshBasicMaterial color="#0b1524" />
        ) : (
          <meshStandardMaterial
            color={isWinter ? '#b6d2e8' : '#254a5c'}
            roughness={isWinter ? 0.35 : 0.12}
            metalness={isWinter ? 0.18 : 0.45}
            envMapIntensity={2.2}
          />
        )}
      </mesh>
      {/* Concrete embankment walls flanking North & South banks */}
      {[-bridge.riverWidth * 0.5, bridge.riverWidth * 0.5].map((ez, i) => (
        <mesh
          key={i}
          position={[0, 0.55, ez]}
          castShadow
          receiveShadow
          material={isThermal ? undefined : concreteMat}>
          <boxGeometry args={[bridge.spanWidth, 1.15, 2.2]} />
          {isThermal && <meshBasicMaterial color="#2a3440" />}
        </mesh>
      ))}
      {/* Multi-Lane Asphalt Bridges spanning cleanly on every NS avenue */}
      {bridge.roadXs.map((rx, idx) => (
        <group key={idx} position={[rx, 0, 0]}>
          <mesh
            position={[0, bridge.deckY - 0.04, 0]}
            receiveShadow
            material={isThermal ? undefined : asphaltMat}>
            <boxGeometry args={[26, 0.4, bridge.riverWidth + 8]} />
            {isThermal && <meshBasicMaterial color="#1f2b38" />}
          </mesh>
          {/* Steel/Concrete Bridge Guardrails (solid Box3 colliders!) */}
          {[-13.2, 13.2].map((gx, gi) => (
            <SolidBoxGroup key={gi} kind="bridge_rail" sectionKey={`br-${idx}-${gi}`}>
              <mesh
                position={[gx, bridge.deckY + 0.72, 0]}
                castShadow
                material={isThermal ? undefined : concreteMat}>
                <boxGeometry args={[0.9, 1.25, bridge.riverWidth + 8]} />
                {isThermal && <meshBasicMaterial color="#384452" />}
              </mesh>
            </SolidBoxGroup>
          ))}
          {/* Underwater concrete support piers */}
          {[-14, 14].map((pz, pi) => (
            <mesh
              key={pi}
              position={[0, -0.35, pz]}
              material={isThermal ? undefined : concreteMat}>
              <boxGeometry args={[22, 1.1, 3.6]} />
              {isThermal && <meshBasicMaterial color="#26313d" />}
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
});

/** High-voltage Power Substation compound with 3 large transformers, bushings, gantries & perimeter fence. */
const PowerSubstationCompound = React.memo(function PowerSubstationCompound({
  sub,
  concreteMat,
  isThermal,
}: {
  sub: TownSubstationSpec;
  concreteMat: THREE.MeshStandardMaterial;
  isThermal: boolean;
}) {
  return (
    <group position={[sub.x, 0.14, sub.z]}>
      {/* Gravel/concrete industrial pad */}
      <mesh position={[0, 0.06, 0]} receiveShadow material={isThermal ? undefined : concreteMat}>
        <boxGeometry args={[sub.width, 0.12, sub.depth]} />
        {isThermal && <meshBasicMaterial color="#1c2734" />}
      </mesh>
      {/* 3 Large Ribbed Power Transformers w/ Oil Tanks & Ceramic Insulator Bushings (solid Box3 colliders!) */}
      {[-32, 0, 32].map((tx, i) => (
        <group key={i} position={[tx, 0, -18]}>
          {/* Blast separator wall */}
          {i < 2 && (
            <SolidBoxGroup kind="substation" sectionKey={`sub-wall-${i}`}>
              <mesh position={[16, 4.2, 0]} castShadow material={isThermal ? undefined : concreteMat}>
                <boxGeometry args={[0.9, 8.4, 24]} />
                {isThermal && <meshBasicMaterial color="#323d4a" />}
              </mesh>
            </SolidBoxGroup>
          )}
          {/* Main Transformer Steel Tank */}
          <SolidBoxGroup kind="substation" sectionKey={`sub-tr-${i}`}>
            <mesh position={[0, 3.2, 0]} castShadow receiveShadow>
              <boxGeometry args={[12.5, 6.2, 8.2]} />
              <meshStandardMaterial
                color={isThermal ? '#cbd5e1' : '#535c66'}
                roughness={0.42}
                metalness={0.72}
              />
            </mesh>
          </SolidBoxGroup>
          {/* Side Cooling Fin Radiators */}
          {[-6.8, 6.8].map((fx, fi) => (
            <mesh key={fi} position={[fx, 3.0, 0]}>
              <boxGeometry args={[1.1, 4.8, 6.4]} />
              <meshStandardMaterial color="#3c434a" metalness={0.76} roughness={0.38} />
            </mesh>
          ))}
          {/* Overhead Oil Conservator Cylinder */}
          <mesh position={[0, 7.2, 1.8]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[1.1, 1.1, 7.8, 10]} />
            <meshStandardMaterial color="#4b5563" metalness={0.68} roughness={0.4} />
          </mesh>
          {/* 3 Ceramic High-Voltage Insulator Bushings */}
          {[-3.2, 0, 3.2].map((bx, bi) => (
            <mesh key={bi} position={[bx, 7.6, -1.6]}>
              <cylinderGeometry args={[0.38, 0.56, 3.4, 8]} />
              <meshStandardMaterial color="#94a3b8" roughness={0.28} metalness={0.25} />
            </mesh>
          ))}
        </group>
      ))}
      {/* Steel High-Voltage Gantry Towers & Crossbeams */}
      {[-34, 34].map((gx, gi) => (
        <group key={gi} position={[gx, 0, 32]}>
          <mesh position={[-8, 9, 0]} castShadow>
            <boxGeometry args={[0.9, 18, 0.9]} />
            <meshStandardMaterial color="#475569" metalness={0.78} roughness={0.38} />
          </mesh>
          <mesh position={[8, 9, 0]} castShadow>
            <boxGeometry args={[0.9, 18, 0.9]} />
            <meshStandardMaterial color="#475569" metalness={0.78} roughness={0.38} />
          </mesh>
          <mesh position={[0, 17.5, 0]}>
            <boxGeometry args={[20, 0.9, 0.9]} />
            <meshStandardMaterial color="#475569" metalness={0.78} roughness={0.38} />
          </mesh>
        </group>
      ))}
      {/* Perimeter wireframe steel fence */}
      {[
        [0, -sub.depth * 0.49, sub.width, 0],
        [0, sub.depth * 0.49, sub.width, 0],
        [-sub.width * 0.49, 0, sub.depth, Math.PI / 2],
        [sub.width * 0.49, 0, sub.depth, Math.PI / 2],
      ].map(([fx, fz, flen, ry], fi) => (
        <mesh key={fi} position={[fx, 2.2, fz]} rotation={[0, ry, 0]}>
          <planeGeometry args={[flen, 4.2, 16, 2]} />
          <meshBasicMaterial color="#94a3b8" wireframe transparent opacity={0.55} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
});

/** Paved residential courtyard w/ planter beds, greenery strips & park benches. */
const ResidentialCourtyard = React.memo(function ResidentialCourtyard({
  cy,
  isThermal,
}: {
  cy: TownCourtyardSpec;
  isThermal: boolean;
}) {
  return (
    <group position={[cy.x, 0.145, cy.z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[cy.width, cy.depth]} />
        <meshStandardMaterial
          color={isThermal ? '#121b26' : '#737673'}
          roughness={0.94}
        />
      </mesh>
      {/* Central lawn planter bed */}
      <mesh position={[0, 0.16, 0]} receiveShadow>
        <boxGeometry args={[cy.width * 0.48, 0.32, cy.depth * 0.44]} />
        <meshStandardMaterial
          color={isThermal ? '#182430' : '#415931'}
          roughness={0.94}
        />
      </mesh>
      {/* Park benches facing courtyard square */}
      {[-cy.width * 0.34, cy.width * 0.34].map((bx, i) => (
        <mesh key={i} position={[bx, 0.36, 0]} castShadow>
          <boxGeometry args={[0.9, 0.52, 4.2]} />
          <meshStandardMaterial color="#6e5339" roughness={0.86} />
        </mesh>
      ))}
      {/* Warm courtyard lamp */}
      <mesh position={[0, 3.2, 0]}>
        <cylinderGeometry args={[0.1, 0.14, 6.2, 6]} />
        <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.4} />
      </mesh>
      <mesh position={[0, 6.45, 0]}>
        <sphereGeometry args={[0.38, 8, 8]} />
        <meshBasicMaterial color="#fef08a" toneMapped={false} />
      </mesh>
    </group>
  );
});

/**
 * Multi-story weathered building with TRUE hollow walls, open window bays,
 * open doorways, balconies/colonnades AND multi-stage structural destruction:
 *   - stage 0: intact
 *   - stage 1: shattered glass breach marks + dark soot streaks
 *   - stage 2: blown-out blackened upper floor, missing corner chunks & exposed steel rebar!
 */
const CityBuildingMesh = React.memo(function CityBuildingMesh({
  b,
  brickMat,
  panelMat,
  adminMat,
  concreteMat,
  roofMat,
  isThermal,
  damageStage = 0,
  carvedSections = {},
}: {
  b: TownBuildingSpec;
  brickMat: THREE.MeshStandardMaterial;
  panelMat: THREE.MeshStandardMaterial;
  adminMat: THREE.MeshStandardMaterial;
  concreteMat: THREE.MeshStandardMaterial;
  roofMat: THREE.MeshStandardMaterial;
  isThermal: boolean;
  damageStage?: number;
  carvedSections?: Record<string, boolean>;
}) {
  const style =
    b.style ?? (b.stories >= 4 ? 'panel' : 'brick_house');
  const wallMat =
    style === 'panel'
      ? panelMat
      : style === 'administrative'
        ? adminMat
        : brickMat;
  const wallT = 0.6;
  const hw = b.width * 0.5;
  const hd = b.depth * 0.5;
  const floorH = b.height / b.stories;
  const windowCols =
    style === 'brick_warehouse'
      ? Math.max(3, Math.floor((b.width - 4) / 7.2))
      : Math.max(3, Math.floor((b.width - 4) / 5.4));
  const colSpan = b.width / windowCols;
  const intactStories =
    damageStage >= 2 && b.stories >= 3 ? b.stories - 1 : b.stories;

  const renderWindowedWall = (zPos: number, isFront: boolean) => {
    const faceTag = isFront ? 'front' : 'back';
    return (
      <group position={[0, 0, zPos]}>
        {Array.from({length: intactStories}, (_, st) => {
          const sectionKey = `${b.id}:${faceTag}:${st}`;
          if (carvedSections[sectionKey]) return null;
          const yBase = st * floorH;
          const sillH = st === 0 ? 0.95 : 1.05;
          const winH = Math.max(1.45, floorH - sillH - 0.85);
          const lintelH = floorH - sillH - winH;
          const isWarehouseBay = style === 'brick_warehouse' && st === 0 && isFront;
          const doorCol = Math.floor(windowCols / 2);

          return (
            <SolidBoxGroup
              key={st}
              kind="building_wall"
              buildingId={b.id}
              sectionKey={sectionKey}>
              <group position={[0, yBase, 0]}>
                {!(isFront && st === 0) ? (
                  <mesh
                    position={[0, sillH * 0.5, 0]}
                    castShadow
                    receiveShadow
                    material={isThermal ? undefined : wallMat}>
                    <boxGeometry args={[b.width, sillH, wallT]} />
                    {isThermal && <meshBasicMaterial color="#25303d" />}
                  </mesh>
                ) : (
                  <>
                    <mesh
                      position={[-hw * (isWarehouseBay ? 0.62 : 0.56), sillH * 0.5, 0]}
                      castShadow
                      receiveShadow
                      material={isThermal ? undefined : wallMat}>
                      <boxGeometry args={[b.width * (isWarehouseBay ? 0.36 : 0.44), sillH, wallT]} />
                      {isThermal && <meshBasicMaterial color="#25303d" />}
                    </mesh>
                    <mesh
                      position={[hw * (isWarehouseBay ? 0.62 : 0.56), sillH * 0.5, 0]}
                      castShadow
                      receiveShadow
                      material={isThermal ? undefined : wallMat}>
                      <boxGeometry args={[b.width * (isWarehouseBay ? 0.36 : 0.44), sillH, wallT]} />
                      {isThermal && <meshBasicMaterial color="#25303d" />}
                    </mesh>
                  </>
                )}
                <mesh
                  position={[0, floorH - lintelH * 0.5, 0]}
                  castShadow
                  receiveShadow
                  material={isThermal ? undefined : wallMat}>
                  <boxGeometry args={[b.width, lintelH, wallT]} />
                  {isThermal && <meshBasicMaterial color="#25303d" />}
                </mesh>
                {Array.from({length: windowCols + 1}, (_, ci) => {
                  if (isWarehouseBay && ci === doorCol) return null;
                  const px = -hw + ci * colSpan;
                  const pw =
                    ci === 0 || ci === windowCols
                      ? 1.55
                      : style === 'administrative'
                        ? 2.1
                        : style === 'panel'
                          ? 1.9
                          : 1.7;
                  const clampedX =
                    ci === 0 ? -hw + pw * 0.5 : ci === windowCols ? hw - pw * 0.5 : px;
                  return (
                    <mesh
                      key={ci}
                      position={[clampedX, sillH + winH * 0.5, 0]}
                      castShadow
                      receiveShadow
                      material={isThermal ? undefined : wallMat}>
                      <boxGeometry args={[pw, winH, wallT]} />
                      {isThermal && <meshBasicMaterial color="#25303d" />}
                    </mesh>
                  );
                })}
                {/* Reflective blue-gray glass strips on Administrative buildings (shattered when damaged!) */}
                {style === 'administrative' &&
                  damageStage === 0 &&
                  Array.from({length: windowCols}, (_, wi) => {
                    if (isFront && st === 0 && wi === doorCol) return null;
                    const wx = -hw + (wi + 0.5) * colSpan;
                    return (
                      <mesh
                        key={`gl-${wi}`}
                        position={[wx, sillH + winH * 0.5, isFront ? -0.1 : 0.1]}>
                        <planeGeometry args={[colSpan - 1.9, winH - 0.1]} />
                        <meshStandardMaterial
                          color="#1e3a5f"
                          roughness={0.1}
                          metalness={0.88}
                          side={THREE.DoubleSide}
                        />
                      </mesh>
                    );
                  })}
                {/* Exterior sills & panel apartment balcony ledges */}
                {Array.from({length: windowCols}, (_, wi) => {
                  if (
                    isFront &&
                    st === 0 &&
                    (wi === doorCol || (isWarehouseBay && wi === doorCol - 1))
                  ) {
                    return null;
                  }
                  const wx = -hw + (wi + 0.5) * colSpan;
                  const hasBalcony = style === 'panel' && st >= 1 && wi % 2 === 1;
                  return (
                    <group key={`sill-${wi}`}>
                      <mesh
                        position={[wx, sillH + 0.04, isFront ? -wallT * 0.56 : wallT * 0.56]}
                        material={isThermal ? undefined : concreteMat}>
                        <boxGeometry args={[colSpan - 1.45, 0.14, 0.24]} />
                        {isThermal && <meshBasicMaterial color="#384452" />}
                      </mesh>
                      {hasBalcony && (
                        <group
                          position={[wx, 0.18, isFront ? -wallT * 0.5 - 0.65 : wallT * 0.5 + 0.65]}>
                          <mesh castShadow material={isThermal ? undefined : concreteMat}>
                            <boxGeometry args={[colSpan - 1.35, 0.2, 1.3]} />
                            {isThermal && <meshBasicMaterial color="#333e4b" />}
                          </mesh>
                          <mesh
                            position={[0, 0.52, isFront ? -0.58 : 0.58]}
                            material={isThermal ? undefined : concreteMat}>
                            <boxGeometry args={[colSpan - 1.35, 0.85, 0.14]} />
                            {isThermal && <meshBasicMaterial color="#2d3845" />}
                          </mesh>
                        </group>
                      )}
                    </group>
                  );
                })}
              </group>
            </SolidBoxGroup>
          );
        })}
      </group>
    );
  };

  const curHeight = intactStories * floorH;
  const buildingMeshRef = useRef<THREE.Group>(null);

  // Immediately after React sets this building's final (x, y, z) position, rotation & scale,
  // call updateMatrixWorld(true) and push new THREE.Box3().setFromObject(buildingMesh) into cityBuildingColliders!
  useLayoutEffect(() => {
    const mesh = buildingMeshRef.current;
    if (!mesh) return;
    mesh.updateMatrixWorld(true);
    syncCityBuildingMeshBox(b.id, mesh);
  }, [b.id, b.x, b.z, b.rotY, b.width, b.depth, b.height, damageStage, intactStories]);

  return (
    <group ref={buildingMeshRef} position={[b.x, 0.14, b.z]} rotation={[0, b.rotY, 0]}>
      {/* Dark interior floor slab visible through open windows & doorways */}
      <mesh position={[0, 0.1, 0]} receiveShadow>
        <boxGeometry args={[b.width - 0.6, 0.2, b.depth - 0.6]} />
        <meshStandardMaterial color="#1a1a18" roughness={0.96} />
      </mesh>
      <mesh position={[0, 0.24, 0]} receiveShadow material={isThermal ? undefined : concreteMat}>
        <boxGeometry args={[b.width + 0.5, 0.48, b.depth + 0.5]} />
        {isThermal && <meshBasicMaterial color="#303b48" />}
      </mesh>

      {/* Interior floor dividers (solid slabs so drones/bombs stop on concrete floors!) */}
      {intactStories >= 2 &&
        Array.from({length: intactStories - 1}, (_, fi) => (
          <SolidBoxGroup
            key={fi}
            kind="building_floor"
            buildingId={b.id}
            sectionKey={`${b.id}:floor:${fi}`}>
            <mesh position={[0, (fi + 1) * floorH, 0]} receiveShadow>
              <boxGeometry args={[b.width - 0.8, 0.3, b.depth - 0.8]} />
              <meshStandardMaterial color="#32302d" roughness={0.96} />
            </mesh>
          </SolidBoxGroup>
        ))}

      {renderWindowedWall(-hd + wallT * 0.5, true)}
      {renderWindowedWall(hd - wallT * 0.5, false)}

      {/* Side Solid Walls split per story so drones can carve out any impacted side wall section! */}
      {[-hw + wallT * 0.5, hw - wallT * 0.5].map((sx, si) =>
        Array.from({length: intactStories}, (_, st) => {
          const sKey = `${b.id}:${si === 0 ? 'left' : 'right'}:${st}`;
          if (carvedSections[sKey]) return null;
          return (
            <SolidBoxGroup
              key={`${si}-${st}`}
              kind="building_wall"
              buildingId={b.id}
              sectionKey={sKey}>
              <mesh
                position={[sx, st * floorH + floorH * 0.5, 0]}
                castShadow
                receiveShadow
                material={isThermal ? undefined : wallMat}>
                <boxGeometry args={[wallT, floorH, b.depth - wallT * 2]} />
                {isThermal && <meshBasicMaterial color="#212b36" />}
              </mesh>
            </SolidBoxGroup>
          );
        }),
      )}

      {/* Administrative front colonnade pillars */}
      {style === 'administrative' &&
        [-hw * 0.72, -hw * 0.36, hw * 0.36, hw * 0.72].map((cx, ci) => (
          <mesh
            key={ci}
            position={[cx, floorH * 0.55, -hd - 1.2]}
            castShadow
            material={isThermal ? undefined : concreteMat}>
            <cylinderGeometry args={[0.58, 0.65, floorH * 1.1, 10]} />
            {isThermal && <meshBasicMaterial color="#3c4957" />}
          </mesh>
        ))}

      {/* Stage 1 & 2 Scorched Upper Facade Soot Band */}
      {damageStage >= 1 && (
        <mesh position={[0, curHeight - floorH * 0.5, -hd - 0.08]}>
          <planeGeometry args={[b.width * 0.72, floorH * 1.15]} />
          <meshBasicMaterial color="#12100f" transparent opacity={0.78} side={THREE.DoubleSide} />
        </mesh>
      )}

      {/* Stage 2 BLOWN-OUT UPPER FLOOR: exposed blackened slab, jagged concrete stubs & steel rebar rods! */}
      {damageStage >= 2 ? (
        <group position={[0, curHeight, 0]}>
          <SolidBoxGroup
            kind="building_roof"
            buildingId={b.id}
            sectionKey={`${b.id}:damaged_roof`}
            isRoof>
            <mesh position={[0, 0.16, 0]} receiveShadow>
              <boxGeometry args={[b.width - 0.2, 0.34, b.depth - 0.2]} />
              <meshStandardMaterial color="#1e1b18" roughness={0.96} />
            </mesh>
          </SolidBoxGroup>
          {/* Broken jagged corner stubs */}
          <mesh position={[-hw + 2.8, 1.3, -hd + 1.8]} castShadow>
            <boxGeometry args={[5.4, 2.4, 2.8]} />
            <meshStandardMaterial color="#2b2623" roughness={0.96} />
          </mesh>
          <mesh position={[hw - 2.6, 1.0, hd - 2.0]} castShadow>
            <boxGeometry args={[4.8, 1.9, 3.2]} />
            <meshStandardMaterial color="#2b2623" roughness={0.96} />
          </mesh>
          {/* Twisted exposed steel rebar rods jutting skyward */}
          {[-hw * 0.6, -hw * 0.2, hw * 0.15, hw * 0.55].map((rx, ri) => (
            <mesh
              key={ri}
              position={[rx, 1.45, -hd + 0.5]}
              rotation={[0.25 - ri * 0.12, 0, (ri % 2 === 0 ? 1 : -1) * 0.32]}>
              <cylinderGeometry args={[0.08, 0.08, 2.9, 5]} />
              <meshStandardMaterial color="#4a3123" metalness={0.72} roughness={0.55} />
            </mesh>
          ))}
        </group>
      ) : (
        <>
          {!carvedSections[`${b.id}:roof:0`] && (
            <SolidBoxGroup
              kind="building_roof"
              buildingId={b.id}
              sectionKey={`${b.id}:roof:0`}
              isRoof>
              <mesh
                position={[0, b.height + 0.16, 0]}
                receiveShadow
                castShadow
                material={isThermal ? undefined : roofMat}>
                <boxGeometry args={[b.width + 0.4, 0.34, b.depth + 0.4]} />
                {isThermal && <meshBasicMaterial color="#2c3846" />}
              </mesh>
            </SolidBoxGroup>
          )}
          <mesh position={[0, b.height + 0.68, -hd + 0.25]} material={isThermal ? undefined : wallMat}>
            <boxGeometry args={[b.width + 0.3, 0.72, 0.45]} />
            {isThermal && <meshBasicMaterial color="#283340" />}
          </mesh>
          <mesh position={[0, b.height + 0.68, hd - 0.25]} material={isThermal ? undefined : wallMat}>
            <boxGeometry args={[b.width + 0.3, 0.72, 0.45]} />
            {isThermal && <meshBasicMaterial color="#283340" />}
          </mesh>
          <mesh position={[-hw + 0.25, b.height + 0.68, 0]} material={isThermal ? undefined : wallMat}>
            <boxGeometry args={[0.45, 0.72, b.depth - 0.6]} />
            {isThermal && <meshBasicMaterial color="#283340" />}
          </mesh>
          <mesh position={[hw - 0.25, b.height + 0.68, 0]} material={isThermal ? undefined : wallMat}>
            <boxGeometry args={[0.45, 0.72, b.depth - 0.6]} />
            {isThermal && <meshBasicMaterial color="#283340" />}
          </mesh>
          {(style === 'panel' || style === 'administrative') && (
            <SolidBoxGroup
              kind="building_wall"
              buildingId={b.id}
              sectionKey={`${b.id}:penthouse`}>
              <mesh
                position={[hw * 0.35, b.height + 1.45, hd * 0.28]}
                castShadow
                material={isThermal ? undefined : concreteMat}>
                <boxGeometry args={[5.4, 2.3, 4.4]} />
                {isThermal && <meshBasicMaterial color="#3c4957" />}
              </mesh>
              <mesh position={[hw * 0.35, b.height + 4.4, hd * 0.28]}>
                <cylinderGeometry args={[0.05, 0.08, 4.2, 6]} />
                <meshStandardMaterial color="#334155" metalness={0.8} roughness={0.35} />
              </mesh>
            </SolidBoxGroup>
          )}
          {style === 'brick_warehouse' &&
            [-hw * 0.42, 0, hw * 0.42].map((vx, vi) => (
              <mesh key={vi} position={[vx, b.height + 0.95, 0]} castShadow>
                <cylinderGeometry args={[0.75, 0.85, 1.3, 10]} />
                <meshStandardMaterial color="#4b5563" metalness={0.72} roughness={0.42} />
              </mesh>
            ))}
        </>
      )}
    </group>
  );
});

const ConcreteBarrierMesh = React.memo(function ConcreteBarrierMesh({
  bar,
  barrierIndex,
  concreteMat,
  isThermal,
  broken = false,
}: {
  bar: TownBarrierSpec;
  barrierIndex: number;
  concreteMat: THREE.MeshStandardMaterial;
  isThermal: boolean;
  broken?: boolean;
}) {
  if (broken) {
    return (
      <group position={[bar.x, 0.08, bar.z]} rotation={[0, bar.rotY, 0]}>
        <mesh position={[-0.2, 0.14, -bar.length * 0.28]} rotation={[0.1, 0.2, 0.18]} receiveShadow>
          <boxGeometry args={[0.78, 0.28, bar.length * 0.38]} />
          <meshStandardMaterial color="#5c5e60" roughness={0.96} />
        </mesh>
        <mesh position={[0.25, 0.12, bar.length * 0.24]} rotation={[-0.08, -0.35, -0.14]} receiveShadow>
          <boxGeometry args={[0.68, 0.24, bar.length * 0.34]} />
          <meshStandardMaterial color="#4e5052" roughness={0.96} />
        </mesh>
      </group>
    );
  }
  return (
    <group position={[bar.x, 0.08, bar.z]} rotation={[0, bar.rotY, 0]}>
      <SolidBoxGroup kind="barrier" barrierIndex={barrierIndex} sectionKey={`barrier:${barrierIndex}`}>
        <mesh position={[0, 0.28, 0]} castShadow receiveShadow material={isThermal ? undefined : concreteMat}>
          <boxGeometry args={[0.92, 0.56, bar.length]} />
          {isThermal && <meshBasicMaterial color="#2a3440" />}
        </mesh>
        <mesh position={[0, 0.78, 0]} castShadow receiveShadow material={isThermal ? undefined : concreteMat}>
          <boxGeometry args={[0.42, 0.54, bar.length]} />
          {isThermal && <meshBasicMaterial color="#2a3440" />}
        </mesh>
      </SolidBoxGroup>
      <mesh position={[0, 0.9, -bar.length * 0.34]}>
        <boxGeometry args={[0.45, 0.14, 0.74]} />
        <meshBasicMaterial color="#f59e0b" />
      </mesh>
      <mesh position={[0, 0.9, bar.length * 0.34]}>
        <boxGeometry args={[0.45, 0.14, 0.74]} />
        <meshBasicMaterial color="#ef4444" />
      </mesh>
    </group>
  );
});

const ParkedVehicleMesh = React.memo(function ParkedVehicleMesh({
  pv,
  pvIdx,
  isThermal,
}: {
  pv: TownParkedVehicleSpec;
  pvIdx: number;
  isThermal: boolean;
}) {
  const isBurned = pv.kind === 'burned_car' || pv.burned;
  const wheelY = isBurned ? 0.28 : 0.36;
  const wheelCoords: Array<[number, number]> =
    pv.kind === 'cargo'
      ? [
          [-0.95, -2.0],
          [0.95, -2.0],
          [-0.95, 1.4],
          [0.95, 1.4],
          [-0.95, 2.35],
          [0.95, 2.35],
        ]
      : [
          [-0.86, -1.42],
          [0.86, -1.42],
          [-0.86, 1.42],
          [0.86, 1.42],
        ];
  return (
    <group
      position={[pv.x, 0.08, pv.z]}
      rotation={[isBurned ? 0.035 : 0, pv.rotY, isBurned ? 0.06 : 0]}>
      {wheelCoords.map(([wx, wz], i) => (
        <mesh key={i} position={[wx, wheelY, wz]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[wheelY, wheelY, isBurned ? 0.16 : 0.28, 12]} />
          <meshStandardMaterial
            color={isBurned ? '#1f1a18' : '#18181b'}
            roughness={isBurned ? 0.96 : 0.9}
            metalness={isBurned ? 0.5 : 0.05}
          />
        </mesh>
      ))}
      <SolidBoxGroup kind="parked_vehicle" sectionKey={`pv:${pvIdx}`}>
        {isBurned && (
          <>
            <mesh position={[0, 0.68, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.82, 0.62, 4.35]} />
              <meshStandardMaterial color={isThermal ? '#202935' : '#26211f'} roughness={0.94} metalness={0.42} />
            </mesh>
            <mesh position={[0, 1.0, -1.35]} rotation={[0.06, 0, 0]}>
              <boxGeometry args={[1.66, 0.08, 1.38]} />
              <meshStandardMaterial color="#4a3123" roughness={0.95} metalness={0.32} />
            </mesh>
            <mesh position={[0, 1.46, 0.14]} castShadow>
              <boxGeometry args={[1.54, 0.12, 1.98]} />
              <meshStandardMaterial color="#24201e" roughness={0.95} metalness={0.38} />
            </mesh>
          </>
        )}
        {pv.kind === 'sedan' && (
          <>
            <mesh position={[0, 0.78, 0]} castShadow receiveShadow>
              <boxGeometry args={[1.82, 0.68, 4.4]} />
              <meshStandardMaterial color={isThermal ? '#2d3748' : pv.color} roughness={0.45} metalness={0.55} />
            </mesh>
            <mesh position={[0, 1.32, 0.12]} castShadow>
              <boxGeometry args={[1.58, 0.52, 2.15]} />
              <meshStandardMaterial color={isThermal ? '#2d3748' : pv.color} roughness={0.45} metalness={0.52} />
            </mesh>
          </>
        )}
        {pv.kind === 'van' && (
          <mesh position={[0, 1.18, 0]} castShadow receiveShadow>
            <boxGeometry args={[2.0, 1.65, 4.8]} />
            <meshStandardMaterial color={isThermal ? '#2d3748' : pv.color} roughness={0.52} metalness={0.42} />
          </mesh>
        )}
        {pv.kind === 'cargo' && (
          <>
            <mesh position={[0, 1.35, -2.0]} castShadow>
              <boxGeometry args={[2.15, 1.65, 1.85]} />
              <meshStandardMaterial color={isThermal ? '#2d3748' : pv.color} roughness={0.48} metalness={0.55} />
            </mesh>
            <mesh position={[0, 1.6, 1.2]} castShadow receiveShadow>
              <boxGeometry args={[2.28, 2.0, 4.1]} />
              <meshStandardMaterial color={isThermal ? '#24303e' : '#736c58'} roughness={0.92} />
            </mesh>
          </>
        )}
      </SolidBoxGroup>
    </group>
  );
});

/**
 * MASSIVE EXPANDED URBAN CITY SECTOR (MAP 2 — ~880×980):
 * - 5×5 wide asphalt avenue grid (24u wide), river canal & 5 bridges
 * - Power substation w/ 3 transformers, residential courtyards & 28 buildings
 * - Multi-stage building damage (shattered glass, blown-out upper floors, rebar, fires & skyline smoke columns!)
 * - Dramatic night air-defense searchlight beams!
 */
export const TownSectorMesh = React.memo(function TownSectorMesh({
  town,
  biome = 'summer',
  visionMode = 'day',
  timeOfDay = 'day',
  brokenBarrierMask = {},
  wallBreaches = [],
  buildingDamage = {},
  skylineFires = [],
  carvedSections = {},
}: {
  town: TownSectorLayout;
  biome?: BiomeId;
  visionMode?: VisionMode;
  timeOfDay?: TimeOfDayId;
  brokenBarrierMask?: Record<number, boolean>;
  wallBreaches?: WallBreachDecal[];
  buildingDamage?: Record<number, number>;
  skylineFires?: SkylineFireSpec[];
  carvedSections?: Record<string, boolean>;
}) {
  const isThermal = visionMode === 'thermal';
  const isWinter = biome === 'winter';
  const isNight = timeOfDay === 'night';
  const cityRootRef = useRef<THREE.Group>(null);

  // Populate guaranteed world-space Box3 colliders synchronously when Map 2 mounts.
  // DO NOT clear on unmount/re-render here — Game.tsx clears ONLY when switching away from Map 2!
  useLayoutEffect(() => {
    populateCityCollidersFromLayout(town);
    if (cityRootRef.current) {
      cityRootRef.current.updateMatrixWorld(true);
    }
  }, [town]);

  const {
    asphaltSet,
    brickSet,
    panelSet,
    concreteSet,
    asphaltMat,
    brickMat,
    panelMat,
    adminMat,
    concreteMat,
    sidewalkMat,
    roofMat,
  } = useMemo(() => {
    const aSet = createAsphaltRoadPBR();
    aSet.map.repeat.set(2, 24);
    aSet.bumpMap.repeat.set(2, 24);
    aSet.roughnessMap.repeat.set(2, 24);
    const bSet = createBrickWallPBR();
    bSet.map.repeat.set(3, 2);
    bSet.bumpMap.repeat.set(3, 2);
    bSet.roughnessMap.repeat.set(3, 2);
    const pSet = createConcreteWallPBR();
    pSet.map.repeat.set(4, 3);
    pSet.bumpMap.repeat.set(4, 3);
    pSet.roughnessMap.repeat.set(4, 3);
    const cSet = createConcreteWallPBR();

    return {
      asphaltSet: aSet,
      brickSet: bSet,
      panelSet: pSet,
      concreteSet: cSet,
      asphaltMat: new THREE.MeshStandardMaterial({
        color: isWinter ? '#aeb9c4' : '#4a5057',
        map: aSet.map,
        bumpMap: aSet.bumpMap,
        bumpScale: 0.24,
        roughnessMap: aSet.roughnessMap,
        roughness: 0.9,
        metalness: 0.16,
        envMapIntensity: 1.5,
      }),
      brickMat: new THREE.MeshStandardMaterial({
        color: '#c9a696',
        map: bSet.map,
        normalMap: bSet.normalMap ?? null,
        normalScale: new THREE.Vector2(0.85, 0.85),
        bumpMap: bSet.normalMap ? null : bSet.bumpMap,
        bumpScale: 0.28,
        roughnessMap: bSet.roughnessMap,
        roughness: 1.0,
        envMapIntensity: 0.95,
      }),
      panelMat: new THREE.MeshStandardMaterial({
        color: '#b2b6b2',
        map: pSet.map,
        bumpMap: pSet.bumpMap,
        bumpScale: 0.3,
        roughnessMap: pSet.roughnessMap,
        roughness: 0.96,
      }),
      adminMat: new THREE.MeshStandardMaterial({
        color: '#c5ccd2',
        map: cSet.map,
        bumpMap: cSet.bumpMap,
        bumpScale: 0.2,
        roughnessMap: cSet.roughnessMap,
        roughness: 0.86,
        metalness: 0.12,
      }),
      concreteMat: new THREE.MeshStandardMaterial({
        color: '#959b9e',
        map: cSet.map,
        bumpMap: cSet.bumpMap,
        bumpScale: 0.26,
        roughnessMap: cSet.roughnessMap,
        roughness: 0.94,
      }),
      sidewalkMat: new THREE.MeshStandardMaterial({
        color: isWinter ? '#cbd5e1' : '#808482',
        map: cSet.map,
        bumpMap: cSet.bumpMap,
        bumpScale: 0.14,
        roughness: 0.94,
      }),
      roofMat: new THREE.MeshStandardMaterial({
        color: isWinter ? '#cfd9e2' : '#404346',
        map: cSet.map,
        bumpMap: cSet.bumpMap,
        bumpScale: 0.22,
        roughness: 0.92,
      }),
    };
  }, [isWinter]);

  useEffect(() => {
    return () => {
      disposePBRSet(asphaltSet);
      disposePBRSet(brickSet);
      disposePBRSet(panelSet);
      disposePBRSet(concreteSet);
      asphaltMat.dispose();
      brickMat.dispose();
      panelMat.dispose();
      adminMat.dispose();
      concreteMat.dispose();
      sidewalkMat.dispose();
      roofMat.dispose();
    };
  }, [
    asphaltSet,
    brickSet,
    panelSet,
    concreteSet,
    asphaltMat,
    brickMat,
    panelMat,
    adminMat,
    concreteMat,
    sidewalkMat,
    roofMat,
  ]);

  const nsAvenues = [-300, -150, 0, 150, 300];
  const ewAvenues = [-340, -170, 0, 170, 340];

  return (
    <group ref={cityRootRef}>
      {/* Massive urban concrete sub-apron keeping avenues flush */}
      <mesh position={[town.centerX, 0.015, town.centerZ]} receiveShadow>
        <boxGeometry args={[town.halfWidth * 2.04, 0.03, town.halfDepth * 2.04]} />
        <meshStandardMaterial
          color={isThermal ? '#0f1620' : isWinter ? '#bcc8d4' : '#42464a'}
          roughness={0.96}
        />
      </mesh>

      {/* 5×5 Wide Asphalt Avenues (24u wide) */}
      {nsAvenues.map((ax, i) => (
        <group key={`ns-${i}`} position={[ax, 0, 0]}>
          <mesh position={[0, 0.06, 0]} receiveShadow material={isThermal ? undefined : asphaltMat}>
            <boxGeometry args={[24, 0.06, 920]} />
            {isThermal && <meshBasicMaterial color="#1d2835" />}
          </mesh>
          {Array.from({length: 52}, (_, di) => (
            <mesh key={di} position={[0, 0.095, -430 + di * 16.8]}>
              <boxGeometry args={[0.32, 0.015, 6.0]} />
              <meshBasicMaterial color="#cbd5e1" transparent opacity={0.55} />
            </mesh>
          ))}
        </group>
      ))}
      {ewAvenues.map((az, i) => (
        <group key={`ew-${i}`} position={[0, 0, az]}>
          <mesh position={[0, 0.062, 0]} receiveShadow material={isThermal ? undefined : asphaltMat}>
            <boxGeometry args={[820, 0.06, 24]} />
            {isThermal && <meshBasicMaterial color="#1d2835" />}
          </mesh>
          {Array.from({length: 46}, (_, di) => (
            <mesh key={di} position={[-380 + di * 16.8, 0.097, 0]}>
              <boxGeometry args={[6.0, 0.015, 0.32]} />
              <meshBasicMaterial color="#cbd5e1" transparent opacity={0.55} />
            </mesh>
          ))}
        </group>
      ))}

      {/* River Canal & 5 Multi-Lane Concrete Bridges */}
      {town.bridge && (
        <CityRiverAndBridge
          bridge={town.bridge}
          asphaltMat={asphaltMat}
          concreteMat={concreteMat}
          isThermal={isThermal}
          isWinter={isWinter}
        />
      )}

      {/* Raised Concrete Sidewalk Blocks */}
      {town.sidewalks.map((sw, idx) => (
        <mesh
          key={`sw-${idx}`}
          position={[sw.x, 0.09, sw.z]}
          receiveShadow
          material={isThermal ? undefined : sidewalkMat}>
          <boxGeometry args={[sw.width, 0.1, sw.depth]} />
          {isThermal && <meshBasicMaterial color="#151f2b" />}
        </mesh>
      ))}

      {/* Residential Courtyards w/ planters, benches & warm lamps */}
      {town.courtyards.map((cy, idx) => (
        <ResidentialCourtyard key={`cy-${idx}`} cy={cy} isThermal={isThermal} />
      ))}

      {/* High-Voltage Power Substation Compound */}
      {town.substation && (
        <PowerSubstationCompound
          sub={town.substation}
          concreteMat={concreteMat}
          isThermal={isThermal}
        />
      )}

      {/* Avenue Streetlights (glow softly with Bloom at night!) */}
      {[-150, 0, 150].map((ax, ai) =>
        [-280, -120, 40, 190, 380].map((az, zi) => (
          <group key={`lamp-${ai}-${zi}`} position={[ax + 12.8, 0.14, az]}>
            <mesh position={[0, 4.4, 0]} castShadow>
              <cylinderGeometry args={[0.1, 0.16, 8.8, 6]} />
              <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.4} />
            </mesh>
            <mesh position={[-1.0, 8.75, 0]}>
              <boxGeometry args={[2.0, 0.14, 0.18]} />
              <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.4} />
            </mesh>
            <mesh position={[-1.8, 8.62, 0]}>
              <boxGeometry args={[0.6, 0.12, 0.36]} />
              <meshBasicMaterial color={isNight ? '#fff2b0' : '#fef08a'} toneMapped={false} />
            </mesh>
          </group>
        )),
      )}

      {/* 28 Multi-Stage Destructible City Buildings (exact Box3 colliders per wall panel & roof!) */}
      {town.buildings.map((b) => (
        <CityBuildingMesh
          key={b.id}
          b={b}
          brickMat={brickMat}
          panelMat={panelMat}
          adminMat={adminMat}
          concreteMat={concreteMat}
          roofMat={roofMat}
          isThermal={isThermal}
          damageStage={buildingDamage[b.id] ?? 0}
          carvedSections={carvedSections}
        />
      ))}

      {/* Concrete Jersey Roadblocks */}
      {town.barriers.map((bar, idx) => (
        <ConcreteBarrierMesh
          key={idx}
          bar={bar}
          barrierIndex={idx}
          concreteMat={concreteMat}
          isThermal={isThermal}
          broken={Boolean(brokenBarrierMask[idx])}
        />
      ))}

      {/* Local Scorched Wall & Roof Breach Holes */}
      {wallBreaches.map((wb, bi) => {
        const up = Math.abs(wb.ny) > 0.7;
        return (
          <group
            key={`breach-${bi}`}
            position={[wb.x + wb.nx * 0.14, wb.y + wb.ny * 0.14, wb.z + wb.nz * 0.14]}
            rotation={up ? [-Math.PI / 2, 0, 0] : [0, Math.atan2(wb.nx, wb.nz), 0]}>
            <mesh>
              <circleGeometry args={[wb.scale, 9]} />
              <meshBasicMaterial color="#141210" transparent opacity={0.92} side={THREE.DoubleSide} />
            </mesh>
            <mesh position={[0, 0, -0.02]}>
              <ringGeometry args={[wb.scale * 0.85, wb.scale * 1.32, 9]} />
              <meshStandardMaterial color="#5c5652" roughness={0.96} side={THREE.DoubleSide} />
            </mesh>
          </group>
        );
      })}

      {/* Burned-Out Cars & Parked Civilian/Utility Vehicles */}
      {town.parkedVehicles.map((pv, idx) => (
        <ParkedVehicleMesh key={idx} pv={pv} pvIdx={idx} isThermal={isThermal} />
      ))}

      {/* Persistent Skyline Fires & Rising Thick Black Smoke Columns from Damaged Buildings & Crashes */}
      {skylineFires.map((fire) => (
        <SkylineFireColumn key={`sf-${fire.id}`} fire={fire} />
      ))}

      {/* Falling Concrete Slabs & Shattering Glass Shards (visible across ALL 3 game modes!) */}
      <FallingCityDebris wallBreaches={wallBreaches} />

      {/* Dramatic Sweeping Night Air-Defense Searchlights */}
      <NightSearchlights active={isNight && visionMode !== 'thermal'} />
    </group>
  );
});
