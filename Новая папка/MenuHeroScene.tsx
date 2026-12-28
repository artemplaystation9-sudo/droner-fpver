import {useFrame, useThree} from '@react-three/fiber';
import React, {useEffect, useMemo, useRef} from 'react';
import * as THREE from 'three';
import type {InputSnapshot} from './input';
import {useSharedMaterials} from './models';
import {
  createConcreteWallPBR,
  createWetMudRoadPBR,
  disposePBRSet,
} from './textures';
import {createSeededRandom} from './utils';

const GRASS_COUNT = 380;
const DUST_MOTE_COUNT = 120;
const BG_TREE_COUNT = 22;

const _dummy = new THREE.Object3D();
const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();

/** Exact detailed FPV Carbon Quadcopter resting on muddy forest ground (blue top LiPo + olive conical warhead). */
const GroundedHeroFpvDrone = React.memo(function GroundedHeroFpvDrone({
  mats,
}: {
  mats: ReturnType<typeof useSharedMaterials>;
}) {
  const armSpan = 0.84;
  const motorOffsets: ReadonlyArray<[number, number]> = [
    [-armSpan, -armSpan],
    [armSpan, -armSpan],
    [-armSpan, armSpan],
    [armSpan, armSpan],
  ];
  const propRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const ledRef = useRef<THREE.Mesh>(null);
  const fcLedRef = useRef<THREE.PointLight>(null);

  useFrame(({clock}) => {
    const t = clock.elapsedTime;
    // Faint idle wind micro-flutter on resting carbon props
    for (let i = 0; i < 4; i++) {
      const pr = propRefs.current[i];
      if (!pr) continue;
      pr.rotation.y = (i * 0.7 + 0.35) + Math.sin(t * 1.4 + i * 1.9) * 0.035;
    }
    const pulse = 0.35 + (Math.sin(t * 3.1) * 0.5 + 0.5) * 0.65;
    if (ledRef.current) {
      const mat = ledRef.current.material as THREE.MeshBasicMaterial;
      mat.color.setRGB(0.15 * pulse, 0.92 * pulse, 0.68 * pulse);
    }
    if (fcLedRef.current) {
      fcLedRef.current.intensity = 1.6 * pulse;
    }
  });

  return (
    <group position={[1.15, 0.24, 1.35]} rotation={[0.04, -0.58, -0.05]} scale={1.12}>
      {/* Contact ground shadow beneath frame & warhead */}
      <mesh position={[0, -0.22, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.6, 20]} />
        <meshBasicMaterial color="#070a0d" transparent opacity={0.62} depthWrite={false} />
      </mesh>

      {/* Bottom & Top Woven Carbon-Fiber Plates (#141414, clearcoat: 0.6) */}
      <mesh position={[0, -0.032, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.44, 0.032, 1.0]} />
        <meshPhysicalMaterial
          color="#1d2126"
          map={mats.carbonFiber.map}
          bumpMap={mats.carbonFiber.bumpMap}
          bumpScale={0.05}
          roughnessMap={mats.carbonFiber.roughnessMap}
          roughness={0.44}
          metalness={0.5}
          clearcoat={0.65}
          clearcoatRoughness={0.18}
        />
      </mesh>
      <mesh position={[0, 0.09, 0.04]} castShadow>
        <boxGeometry args={[0.4, 0.026, 0.92]} />
        <meshPhysicalMaterial
          color="#1d2126"
          map={mats.carbonFiber.map}
          bumpMap={mats.carbonFiber.bumpMap}
          bumpScale={0.05}
          roughnessMap={mats.carbonFiber.roughnessMap}
          roughness={0.44}
          metalness={0.5}
          clearcoat={0.65}
          clearcoatRoughness={0.18}
        />
      </mesh>

      {/* FC/ESC Stack + Subtle Pulsing Armed Status LED */}
      <mesh position={[0, 0.026, 0]}>
        <boxGeometry args={[0.28, 0.072, 0.32]} />
        <meshStandardMaterial color="#181c20" roughness={0.45} metalness={0.52} />
      </mesh>
      <mesh ref={ledRef} position={[0.14, 0.045, -0.08]}>
        <sphereGeometry args={[0.022, 8, 8]} />
        <meshBasicMaterial color="#2dd4bf" toneMapped={false} />
      </mesh>
      <pointLight
        ref={fcLedRef}
        color="#38bdf8"
        intensity={1.5}
        distance={2.8}
        decay={2}
        position={[0.18, 0.1, -0.08]}
      />

      {/* Red Anodized Standoffs (#b91c1c) */}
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
          <meshStandardMaterial color="#b91c1c" roughness={0.25} metalness={0.86} />
        </mesh>
      ))}

      {/* 4 Diagonal Woven Carbon X-Arms */}
      <mesh position={[0, -0.014, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <boxGeometry args={[armSpan * 2.86, 0.048, 0.11]} />
        <meshPhysicalMaterial
          color="#1b1f24"
          map={mats.carbonFiber.map}
          bumpMap={mats.carbonFiber.bumpMap}
          bumpScale={0.045}
          roughness={0.44}
          metalness={0.48}
          clearcoat={0.6}
          clearcoatRoughness={0.2}
        />
      </mesh>
      <mesh position={[0, -0.014, 0]} rotation={[0, -Math.PI / 4, 0]} castShadow>
        <boxGeometry args={[armSpan * 2.86, 0.048, 0.11]} />
        <meshPhysicalMaterial
          color="#1b1f24"
          map={mats.carbonFiber.map}
          bumpMap={mats.carbonFiber.bumpMap}
          bumpScale={0.045}
          roughness={0.44}
          metalness={0.48}
          clearcoat={0.6}
          clearcoatRoughness={0.2}
        />
      </mesh>

      {/* Tilted Front Black Camera & Reflective Wide-Angle Glass Lens */}
      <group position={[0, 0.064, -0.35]}>
        <mesh castShadow>
          <boxGeometry args={[0.2, 0.16, 0.16]} />
          <meshStandardMaterial color="#141618" roughness={0.38} metalness={0.64} />
        </mesh>
        <mesh position={[0, 0, -0.1]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.056, 0.064, 0.056, 14]} />
          <meshStandardMaterial
            color="#0b1117"
            metalness={0.96}
            roughness={0.06}
            envMapIntensity={2.2}
          />
        </mesh>
      </group>

      {/* Rear Angled Black Lollipop VTX Antenna (#111111) */}
      <group position={[0, 0.1, 0.45]} rotation={[-0.48, 0, 0]}>
        <mesh position={[0, 0.02, 0]}>
          <cylinderGeometry args={[0.022, 0.022, 0.038, 6]} />
          <meshStandardMaterial color="#a3a3a3" metalness={0.9} roughness={0.26} />
        </mesh>
        <mesh position={[0, 0.14, 0]}>
          <cylinderGeometry args={[0.016, 0.018, 0.22, 8]} />
          <meshStandardMaterial color="#111111" roughness={0.48} />
        </mesh>
        <mesh position={[0, 0.26, 0]}>
          <cylinderGeometry args={[0.056, 0.048, 0.1, 12]} />
          <meshStandardMaterial color="#111111" roughness={0.38} />
        </mesh>
      </group>

      {/* 4 Brushless Bell Motors (#121212) + Silver Bases (#a3a3a3) + 2-Blade Dark Props (#171717) */}
      {motorOffsets.map(([mx, mz], i) => (
        <group key={i} position={[mx, 0.022, mz]}>
          <mesh position={[0, 0.018, 0]}>
            <cylinderGeometry args={[0.082, 0.086, 0.048, 16]} />
            <meshStandardMaterial color="#a3a3a3" metalness={0.92} roughness={0.22} />
          </mesh>
          <mesh position={[0, 0.052, 0]} castShadow>
            <cylinderGeometry args={[0.095, 0.095, 0.052, 16]} />
            <meshStandardMaterial color="#121212" metalness={0.85} roughness={0.3} />
          </mesh>
          <group
            ref={(el) => {
              propRefs.current[i] = el;
            }}
            position={[0, 0.092, 0]}>
            <mesh position={[0, 0.018, 0]}>
              <cylinderGeometry args={[0.02, 0.03, 0.038, 8]} />
              <meshStandardMaterial color="#b5b5b5" metalness={0.9} roughness={0.22} />
            </mesh>
            <mesh rotation={[0.09, 0, 0]} castShadow>
              <boxGeometry args={[0.078, 0.015, 0.92]} />
              <meshStandardMaterial color="#171717" metalness={0.32} roughness={0.4} />
            </mesh>
          </group>
        </group>
      ))}

      {/* Prominent Royal-Blue Top LiPo Battery (#1d4ed8) + Black Cap + Wide Velcro Strap (#262626) */}
      <group position={[0, 0.175, 0.08]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[0.34, 0.21, 0.6]} />
          <meshStandardMaterial color="#1d4ed8" roughness={0.38} metalness={0.22} />
        </mesh>
        <mesh position={[0, 0, 0.28]}>
          <boxGeometry args={[0.348, 0.218, 0.075]} />
          <meshStandardMaterial color="#111111" roughness={0.78} />
        </mesh>
        <mesh position={[0, 0.002, 0]}>
          <boxGeometry args={[0.365, 0.228, 0.14]} />
          <meshStandardMaterial color="#262626" roughness={0.94} />
        </mesh>
        {/* XT60 yellow power connector peeking out back */}
        <mesh position={[0.03, -0.05, 0.34]}>
          <boxGeometry args={[0.08, 0.05, 0.08]} />
          <meshStandardMaterial color="#eab308" roughness={0.38} />
        </mesh>
      </group>

      {/* Underslung Olive-Brown Tapered Conical Warhead (#6e6238) + Silver Ring (#b5b5b5) + Fuse (#c4c4c4) */}
      <group position={[0, -0.14, -0.22]} scale={1.18}>
        <group rotation={[Math.PI / 2, 0, 0]}>
          <mesh position={[0, 0.24, 0]} castShadow>
            <cylinderGeometry args={[0.052, 0.044, 0.22, 16]} />
            <meshStandardMaterial color="#594f2e" roughness={0.65} metalness={0.38} />
          </mesh>
          <mesh position={[0, 0.09, 0]} castShadow>
            <cylinderGeometry args={[0.104, 0.052, 0.18, 20]} />
            <meshStandardMaterial color="#6e6238" roughness={0.58} metalness={0.38} />
          </mesh>
          <mesh position={[0, -0.015, 0]}>
            <cylinderGeometry args={[0.108, 0.108, 0.042, 20]} />
            <meshStandardMaterial color="#b5b5b5" metalness={0.92} roughness={0.2} />
          </mesh>
          <mesh position={[0, -0.17, 0]} castShadow>
            <cylinderGeometry args={[0.042, 0.104, 0.28, 20]} />
            <meshStandardMaterial color="#6e6238" roughness={0.58} metalness={0.38} />
          </mesh>
          <mesh position={[0, -0.34, 0]}>
            <cylinderGeometry args={[0.036, 0.042, 0.084, 16]} />
            <meshStandardMaterial color="#c4c4c4" metalness={0.92} roughness={0.2} />
          </mesh>
          <mesh position={[0, -0.395, 0]}>
            <cylinderGeometry args={[0.028, 0.032, 0.036, 14]} />
            <meshStandardMaterial color="#161618" metalness={0.8} roughness={0.32} />
          </mesh>
          <mesh position={[0, -0.422, 0]}>
            <cylinderGeometry args={[0.019, 0.024, 0.024, 12]} />
            <meshStandardMaterial color="#c4c4c4" metalness={0.94} roughness={0.18} />
          </mesh>
        </group>
      </group>
    </group>
  );
});

/** Live atmospheric moody dusk Main Menu scene: grounded FPV drone, open tactical backpack, tripod antenna,
 *  swaying grass, overgrown concrete ruins, hanging wires, pine silhouettes & volumetric dusk light beams. */
export const MenuHeroScene = React.memo(function MenuHeroScene({
  inputRef,
}: {
  inputRef: React.MutableRefObject<InputSnapshot>;
}) {
  const {camera, size} = useThree();
  const mats = useSharedMaterials();
  const grassRef = useRef<THREE.InstancedMesh>(null);
  const dustRef = useRef<THREE.InstancedMesh>(null);
  const beaconRef = useRef<THREE.Mesh>(null);
  const beamMatRefs = useRef<Array<THREE.MeshBasicMaterial | null>>([]);
  const wireGroupRef = useRef<THREE.Group>(null);

  const {mudSet, concreteSet, mudMat, concreteMat, wireGeos, wireMat} = useMemo(() => {
    const mSet = createWetMudRoadPBR();
    mSet.map.repeat.set(3.5, 3.5);
    mSet.bumpMap.repeat.set(3.5, 3.5);
    mSet.roughnessMap.repeat.set(3.5, 3.5);
    if (mSet.normalMap) mSet.normalMap.repeat.set(3.5, 3.5);
    const cSet = createConcreteWallPBR();
    cSet.map.repeat.set(2, 1.5);
    cSet.bumpMap.repeat.set(2, 1.5);

    const mMat = new THREE.MeshStandardMaterial({
      color: '#463f36',
      map: mSet.map,
      normalMap: mSet.normalMap ?? null,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: mSet.roughnessMap,
      roughness: 0.78,
      metalness: 0.22,
      envMapIntensity: 1.9,
    });
    const cMat = new THREE.MeshStandardMaterial({
      color: '#5a6164',
      map: cSet.map,
      bumpMap: cSet.bumpMap,
      bumpScale: 0.34,
      roughnessMap: cSet.roughnessMap,
      roughness: 0.94,
    });

    // Hanging catenary slack wires draped between leaning poles & overgrown concrete ruins
    const w1 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.2, 5.2, -5.4),
      new THREE.Vector3(-0.2, 3.5, -5.1),
      new THREE.Vector3(3.6, 2.8, -4.6),
      new THREE.Vector3(6.6, 4.9, -4.9),
    ]);
    const w2 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.2, 4.7, -5.2),
      new THREE.Vector3(0.4, 2.9, -4.7),
      new THREE.Vector3(4.1, 3.6, -4.5),
      new THREE.Vector3(6.6, 4.4, -4.7),
    ]);
    const w3 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(6.6, 4.6, -4.8),
      new THREE.Vector3(4.9, 2.5, -2.5),
      new THREE.Vector3(2.8, 0.9, -1.0),
      new THREE.Vector3(2.3, 0.18, -0.45),
    ]);
    const wg = [
      new THREE.TubeGeometry(w1, 24, 0.028, 5, false),
      new THREE.TubeGeometry(w2, 24, 0.022, 5, false),
      new THREE.TubeGeometry(w3, 20, 0.018, 5, false),
    ];
    const wm = new THREE.MeshStandardMaterial({
      color: '#181c20',
      roughness: 0.72,
      metalness: 0.35,
    });
    return {
      mudSet: mSet,
      concreteSet: cSet,
      mudMat: mMat,
      concreteMat: cMat,
      wireGeos: wg,
      wireMat: wm,
    };
  }, []);

  useEffect(() => {
    return () => {
      disposePBRSet(mudSet);
      disposePBRSet(concreteSet);
      mudMat.dispose();
      concreteMat.dispose();
      wireGeos.forEach((g) => g.dispose());
      wireMat.dispose();
    };
  }, [mudSet, concreteSet, mudMat, concreteMat, wireGeos, wireMat]);

  const grassData = useMemo(() => {
    const rng = createSeededRandom(4409);
    const items: Array<{x: number; z: number; h: number; ry: number; phase: number; shade: number}> = [];
    for (let i = 0; i < GRASS_COUNT; i++) {
      const ang = rng() * Math.PI * 2;
      const dist = 1.6 + Math.pow(rng(), 0.72) * 10.5;
      const x = 1.2 + Math.cos(ang) * dist;
      const z = 0.2 + Math.sin(ang) * dist * 0.92;
      // Keep direct tiny clear pad right under the hero drone so blades frame it without hiding the warhead
      if (Math.hypot(x - 1.15, z - 1.35) < 1.18) continue;
      items.push({
        x,
        z,
        h: 0.32 + rng() * 0.62,
        ry: rng() * Math.PI * 2,
        phase: rng() * 6.28,
        shade: 0.7 + rng() * 0.45,
      });
    }
    return items;
  }, []);

  const dustData = useMemo(() => {
    const rng = createSeededRandom(9137);
    return Array.from({length: DUST_MOTE_COUNT}, () => ({
      x: -3.5 + rng() * 11.5,
      y: 0.4 + rng() * 5.8,
      z: -6.0 + rng() * 9.5,
      vx: (rng() - 0.5) * 0.22,
      vy: 0.08 + rng() * 0.14,
      vz: (rng() - 0.5) * 0.18,
      s: 0.018 + rng() * 0.032,
      phase: rng() * 6.28,
    }));
  }, []);

  const bgTrees = useMemo(() => {
    const rng = createSeededRandom(2831);
    return Array.from({length: BG_TREE_COUNT}, (_, i) => {
      const spread = -14 + (i / (BG_TREE_COUNT - 1)) * 30 + (rng() - 0.5) * 2.2;
      const z = -9.5 - rng() * 15;
      return {
        x: spread,
        z,
        scale: 0.75 + rng() * 0.55,
        lean: (rng() - 0.5) * 0.06,
      };
    });
  }, []);

  useEffect(() => {
    const gMesh = grassRef.current;
    if (!gMesh) return;
    const col = new THREE.Color();
    for (let i = 0; i < grassData.length; i++) {
      const g = grassData[i];
      col.setRGB(0.22 * g.shade, 0.3 * g.shade, 0.18 * g.shade);
      gMesh.setColorAt(i, col);
    }
    if (gMesh.instanceColor) gMesh.instanceColor.needsUpdate = true;
  }, [grassData]);

  useFrame(({clock}, rawDelta) => {
    const t = clock.elapsedTime;
    const dt = Math.min(rawDelta, 0.05);

    // Subtle slow cinematic breathing camera sway focused on grounded FPV drone on right-of-center foreground
    const aspect = size.width / Math.max(1, size.height);
    const narrowOffsetX = aspect < 0.85 ? 1.15 : 0.0;
    const ptr = inputRef.current?.pointer;
    const parallaxX = ptr?.active ? ptr.nx * 0.28 : 0;
    const parallaxY = ptr?.active ? -ptr.ny * 0.14 : 0;

    _camPos.set(
      0.08 + narrowOffsetX + Math.sin(t * 0.24) * 0.34 + parallaxX,
      1.38 + Math.sin(t * 0.34) * 0.08 + parallaxY,
      4.55 + Math.cos(t * 0.2) * 0.22,
    );
    // Aim slightly left of the drone so the drone sits cleanly in the open right 60% of the frame!
    _camLook.set(
      0.42 + narrowOffsetX * 0.75 + Math.sin(t * 0.18) * 0.1,
      0.56 + Math.cos(t * 0.27) * 0.04,
      0.4,
    );
    camera.position.lerp(_camPos, Math.min(1, dt * 3.2));
    camera.lookAt(_camLook);
    if (camera instanceof THREE.PerspectiveCamera) {
      const targetFov = aspect < 0.85 ? 58 : 48;
      if (Math.abs(camera.fov - targetFov) > 0.2) {
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
      }
    }

    // Gentle wind sway across grass tufts
    if (grassRef.current) {
      for (let i = 0; i < grassData.length; i++) {
        const g = grassData[i];
        const sway = Math.sin(t * 1.45 + g.phase + g.x * 0.35) * 0.14;
        _dummy.position.set(g.x, g.h * 0.42, g.z);
        _dummy.rotation.set(sway * 0.65, g.ry, sway);
        _dummy.scale.set(0.06, g.h, 0.02);
        _dummy.updateMatrix();
        grassRef.current.setMatrixAt(i, _dummy.matrix);
      }
      grassRef.current.instanceMatrix.needsUpdate = true;
    }

    // Slowly drifting atmospheric dust particles floating through volumetric dusk beams
    if (dustRef.current) {
      for (let i = 0; i < DUST_MOTE_COUNT; i++) {
        const p = dustData[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y > 6.4) {
          p.y = 0.35;
          p.x = -3.0 + ((i * 1.37) % 10.5);
        }
        if (p.x > 8) p.x = -3.5;
        if (p.x < -3.5) p.x = 8;
        const twinkle = 0.65 + Math.sin(t * 1.8 + p.phase) * 0.35;
        _dummy.position.set(p.x + Math.sin(t * 0.7 + p.phase) * 0.18, p.y, p.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(p.s * twinkle);
        _dummy.updateMatrix();
        dustRef.current.setMatrixAt(i, _dummy.matrix);
      }
      dustRef.current.instanceMatrix.needsUpdate = true;
    }

    // Subtle tripod antenna beacon pulse
    if (beaconRef.current) {
      const bPulse = 0.45 + (Math.sin(t * 2.6) * 0.5 + 0.5) * 0.55;
      (beaconRef.current.material as THREE.MeshBasicMaterial).color.setRGB(
        0.15 * bPulse,
        0.95 * bPulse,
        0.72 * bPulse,
      );
    }

    // Soft breathing shimmer in volumetric dusk light beams
    for (let i = 0; i < beamMatRefs.current.length; i++) {
      const bm = beamMatRefs.current[i];
      if (!bm) continue;
      bm.opacity = (i === 0 ? 0.085 : 0.055) + Math.sin(t * 0.45 + i * 1.2) * 0.015;
    }

    // Faint breeze sway on hanging wires
    if (wireGroupRef.current) {
      wireGroupRef.current.rotation.x = Math.sin(t * 0.9) * 0.008;
    }
  });

  return (
    <group>
      {/* Moody Dusk Atmospheric Fog (#1b242b) */}
      <color attach="background" args={['#1b242b']} />
      <fogExp2 attach="fog" args={['#1b242b', 0.042]} />

      {/* Cool Dusk Blue-Grey Rim + Misty Key Outdoor Lighting Rig */}
      <ambientLight color="#384c5c" intensity={1.55} />
      <hemisphereLight color="#6c8aa3" groundColor="#241f19" intensity={1.5} />
      {/* Primary cool blue-grey volumetric rim directional light raking across drone & puddle */}
      <directionalLight
        color="#bcd9f0"
        intensity={3.6}
        position={[7.5, 9.2, -6.5]}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={1}
        shadow-camera-far={34}
        shadow-camera-left={-10}
        shadow-camera-right={10}
        shadow-camera-top={10}
        shadow-camera-bottom={-10}
        shadow-bias={-0.0003}
        shadow-normalBias={0.025}
      />
      {/* Subtle warm-neutral dusk fill catching the blue battery & olive warhead nose */}
      <directionalLight
        color="#9db2c4"
        intensity={1.1}
        position={[-6, 4.5, 5]}
        castShadow={false}
      />
      <pointLight
        color="#b8d8f0"
        intensity={14}
        distance={14}
        decay={1.8}
        position={[2.4, 3.4, 1.8]}
      />

      {/* Wet Muddy Forest Ground Plane */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow material={mudMat}>
        <planeGeometry args={[64, 64]} />
      </mesh>
      {/* Mirror-wet reflective puddle beside drone catching the cool misty rim light */}
      <mesh position={[0.25, 0.014, 1.55]} rotation={[-Math.PI / 2, 0, 0.25]} receiveShadow>
        <circleGeometry args={[1.65, 24]} />
        <meshStandardMaterial
          color="#263440"
          roughness={0.09}
          metalness={0.62}
          envMapIntensity={2.6}
        />
      </mesh>

      {/* HERO FOREGROUND: Detailed Carbon FPV Drone (blue top LiPo + olive conical warhead) */}
      <GroundedHeroFpvDrone mats={mats} />

      {/* Open Tactical Drone Backpack & Spare LiPo Pack beside the drone */}
      <group position={[2.65, 0, -0.15]} rotation={[0, -0.78, 0]}>
        <mesh position={[0, 0.14, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.45, 0.28, 1.18]} />
          <meshStandardMaterial map={mats.uniformCamo} roughness={0.94} />
        </mesh>
        {/* Opened top flap propped upward */}
        <mesh position={[0, 0.44, 0.65]} rotation={[-0.68, 0, 0]} castShadow>
          <boxGeometry args={[1.38, 0.72, 0.12]} />
          <meshStandardMaterial color="#3c442d" roughness={0.94} />
        </mesh>
        {/* Extra folded blue battery brick resting inside pack */}
        <mesh position={[-0.25, 0.31, -0.1]} rotation={[0, 0.2, 0]}>
          <boxGeometry args={[0.28, 0.14, 0.48]} />
          <meshStandardMaterial color="#1d4ed8" roughness={0.42} />
        </mesh>
        {/* Spare prop blades & coiled straps */}
        <mesh position={[0.28, 0.3, 0.08]} rotation={[0.1, 0.55, 0]}>
          <boxGeometry args={[0.07, 0.02, 0.68]} />
          <meshStandardMaterial color="#171717" roughness={0.45} />
        </mesh>
      </group>

      {/* Rugged Portable Yellow Field Generator beside pack */}
      <group position={[3.95, 0, 0.45]} rotation={[0, 0.42, 0]}>
        <mesh position={[0, 0.32, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.68, 0.64, 0.88]} />
          <meshStandardMaterial color="#8c6818" roughness={0.62} metalness={0.35} />
        </mesh>
        <mesh position={[0.18, 0.7, -0.2]}>
          <cylinderGeometry args={[0.05, 0.05, 0.2, 8]} />
          <meshStandardMaterial color="#23272c" metalness={0.78} />
        </mesh>
      </group>

      {/* Folding Tripod Signal Antenna Mast */}
      <group position={[1.45, 0, -1.25]} rotation={[0, 0.35, 0]}>
        {[0, (Math.PI * 2) / 3, (Math.PI * 4) / 3].map((ang, i) => (
          <mesh
            key={i}
            position={[Math.cos(ang) * 0.45, 0.66, Math.sin(ang) * 0.45]}
            rotation={[Math.sin(ang) * 0.48, 0, -Math.cos(ang) * 0.48]}
            castShadow>
            <cylinderGeometry args={[0.032, 0.038, 1.55, 6]} />
            <meshStandardMaterial color="#2e3942" metalness={0.76} roughness={0.38} />
          </mesh>
        ))}
        <mesh position={[0, 2.55, 0]} castShadow>
          <cylinderGeometry args={[0.026, 0.05, 3.8, 8]} />
          <meshStandardMaterial color="#42505c" metalness={0.78} roughness={0.35} />
        </mesh>
        {/* Crossbar directional dipole */}
        <mesh position={[0, 4.15, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.018, 0.018, 0.92, 6]} />
          <meshStandardMaterial color="#0f172a" metalness={0.72} />
        </mesh>
        {/* Pulsing tactical link status beacon */}
        <mesh ref={beaconRef} position={[0, 4.48, 0]}>
          <sphereGeometry args={[0.085, 10, 10]} />
          <meshBasicMaterial color="#2dd4bf" toneMapped={false} />
        </mesh>
      </group>

      {/* Overgrown Concrete Ruins & Broken Rebar Slabs framing midground */}
      <group position={[-1.4, 0, -5.8]} rotation={[0, 0.28, 0]}>
        <mesh position={[0, 2.2, 0]} castShadow receiveShadow material={concreteMat}>
          <boxGeometry args={[4.4, 4.6, 0.65]} />
        </mesh>
        <mesh position={[1.8, 1.2, 1.2]} rotation={[0.14, -0.42, 0.08]} castShadow material={concreteMat}>
          <boxGeometry args={[2.2, 2.5, 0.55]} />
        </mesh>
        {/* Exposed rusted rebar rods */}
        {[-1.5, -0.6, 0.5, 1.4].map((rx, ri) => (
          <mesh key={ri} position={[rx, 4.85, 0]} rotation={[0.18, 0, (ri % 2 === 0 ? 1 : -1) * 0.25]}>
            <cylinderGeometry args={[0.04, 0.04, 1.2, 5]} />
            <meshStandardMaterial color="#4d3222" metalness={0.7} roughness={0.62} />
          </mesh>
        ))}
      </group>
      <group position={[5.6, 0, -5.2]} rotation={[0, -0.45, 0]}>
        <mesh position={[0, 2.6, 0]} castShadow receiveShadow material={concreteMat}>
          <boxGeometry args={[3.6, 5.2, 0.65]} />
        </mesh>
        <mesh position={[-1.2, 0.45, 1.4]} rotation={[0.3, 0.5, 0.12]} material={concreteMat}>
          <boxGeometry args={[1.6, 0.8, 1.2]} />
        </mesh>
      </group>
      {/* Leaning concrete utility poles carrying slack hanging cables */}
      <mesh position={[-4.2, 2.6, -5.3]} rotation={[0.05, 0, -0.08]} castShadow material={concreteMat}>
        <cylinderGeometry args={[0.14, 0.2, 5.8, 8]} />
      </mesh>
      <mesh position={[6.6, 2.5, -4.8]} rotation={[-0.04, 0, 0.09]} castShadow material={concreteMat}>
        <cylinderGeometry args={[0.14, 0.2, 5.4, 8]} />
      </mesh>

      {/* Hanging Slack Wires */}
      <group ref={wireGroupRef}>
        {wireGeos.map((g, i) => (
          <mesh key={i} geometry={g} material={wireMat} />
        ))}
      </group>

      {/* Background Silhouette Pine Trees ringing the misty horizon */}
      {bgTrees.map((tr, idx) => (
        <group key={idx} position={[tr.x, 0, tr.z]} rotation={[0, idx * 1.1, tr.lean]}>
          <mesh position={[0, 4.2 * tr.scale, 0]}>
            <cylinderGeometry args={[0.26 * tr.scale, 0.38 * tr.scale, 8.6 * tr.scale, 6]} />
            <meshStandardMaterial color="#1a2124" roughness={0.96} />
          </mesh>
          {[4.5, 7.2, 9.8].map((ty, ti) => (
            <mesh key={ti} position={[0, ty * tr.scale, 0]}>
              <coneGeometry args={[(3.2 - ti * 0.72) * tr.scale, 4.4 * tr.scale, 7]} />
              <meshStandardMaterial color="#172421" roughness={0.94} flatShading />
            </mesh>
          ))}
        </group>
      ))}

      {/* Swaying Forest Grass Tufts (InstancedMesh) */}
      <instancedMesh
        ref={grassRef}
        args={[undefined, undefined, grassData.length]}
        frustumCulled={false}>
        <coneGeometry args={[1, 1, 4]} />
        <meshStandardMaterial roughness={0.9} side={THREE.DoubleSide} />
      </instancedMesh>

      {/* Volumetric Misty Dusk Light Beams filtering from upper-right across the drone */}
      {[
        {pos: [3.2, 5.8, -1.8] as [number, number, number], rot: [0.22, 0.15, 0.48] as [number, number, number], r: 3.4, h: 14},
        {pos: [0.9, 5.4, -2.5] as [number, number, number], rot: [0.2, 0.08, 0.52] as [number, number, number], r: 2.6, h: 13},
        {pos: [5.4, 5.6, -2.2] as [number, number, number], rot: [0.26, -0.1, 0.44] as [number, number, number], r: 2.8, h: 14},
      ].map((bm, i) => (
        <mesh key={i} position={bm.pos} rotation={bm.rot}>
          <coneGeometry args={[bm.r, bm.h, 18, 1, true]} />
          <meshBasicMaterial
            ref={(el) => {
              beamMatRefs.current[i] = el;
            }}
            color="#a9cce6"
            transparent
            opacity={i === 0 ? 0.085 : 0.055}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            toneMapped={false}
          />
        </mesh>
      ))}

      {/* Slow Drifting Atmospheric Dust Motes illuminated inside the dusk beams */}
      <instancedMesh ref={dustRef} args={[undefined, undefined, DUST_MOTE_COUNT]} frustumCulled={false}>
        <sphereGeometry args={[1, 6, 6]} />
        <meshBasicMaterial color="#cde4f7" transparent opacity={0.48} depthWrite={false} toneMapped={false} />
      </instancedMesh>
    </group>
  );
});
