import {useFrame} from '@react-three/fiber';
import React, {useRef} from 'react';
import * as THREE from 'three';
import {ContactShadowDisc, useSharedMaterials} from './models';
import type {InfantryStance, InteractiveProp, WarheadId} from './types';

export interface InfantryVisualRef {
  active: boolean;
  slot: 1 | 2;
  recoil: number; // 0..1 weapon kickback
  muzzleFlash: number; // 0..1 flash timer
  bobPhase: number;
  moving: boolean;
  crouching: boolean;
  aimingDownSights: boolean;
  shellEject: number; // incremental trigger counter
}

/**
 * Detailed First-Person 3D M4A1 Carbine Assault Rifle (Slot 2):
 * - Upper/lower receiver, flat-top Picatinny rail & charging handle
 * - Holographic EOTech optic sight with glowing red reticle dot
 * - Free-float rail handguard, vertical foregrip & cylindrical suppressor
 * - 30-round STANAG magazine, pistol grip & collapsible buffer-tube stock
 * - Dynamic recoil kick, walk bob/sway, muzzle flash star & ejecting brass shell casing
 */
export const M4A1CarbineRig = React.forwardRef<
  THREE.Group,
  {visualRef: React.MutableRefObject<InfantryVisualRef>}
>(function M4A1CarbineRig({visualRef}, ref) {
  const gunRef = useRef<THREE.Group>(null);
  const flashRef = useRef<THREE.Mesh>(null);
  const shellRef = useRef<THREE.Mesh>(null);
  const shellState = useRef({
    lastTrigger: 0,
    age: 99,
    vx: 0,
    vy: 0,
    vz: 0,
  });

  useFrame(({clock}, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const vis = visualRef.current;
    const g = gunRef.current;
    if (!g) return;

    const bobX = vis.moving
      ? Math.cos(vis.bobPhase * 0.5) * 0.014
      : Math.sin(clock.elapsedTime * 1.6) * 0.0025;
    const bobY = vis.moving
      ? Math.abs(Math.sin(vis.bobPhase)) * 0.016
      : Math.cos(clock.elapsedTime * 2.1) * 0.0025;

    const baseX = vis.aimingDownSights ? 0.0 : 0.21;
    const baseY = vis.aimingDownSights ? -0.076 : -0.19;
    const baseZ = vis.aimingDownSights ? -0.24 : -0.34;
    const kickZ = vis.recoil * 0.048;
    const kickPitch = vis.recoil * 0.11;

    g.position.set(baseX + bobX, baseY - bobY + kickZ * 0.14, baseZ + kickZ);
    g.rotation.set(kickPitch, vis.aimingDownSights ? 0 : -0.025, -bobX * 0.65);

    if (flashRef.current) {
      flashRef.current.visible = vis.muzzleFlash > 0.01;
      if (flashRef.current.visible) {
        const s = 0.75 + Math.random() * 0.7;
        flashRef.current.scale.set(s, s, s * 1.45);
        flashRef.current.rotation.z = Math.random() * Math.PI;
      }
    }

    // Brass 5.56mm shell casing ejection physics
    const ss = shellState.current;
    if (vis.shellEject !== ss.lastTrigger) {
      ss.lastTrigger = vis.shellEject;
      ss.age = 0;
      ss.vx = 1.45 + Math.random() * 0.5;
      ss.vy = 1.15 + Math.random() * 0.45;
      ss.vz = 0.2 + Math.random() * 0.3;
    }
    if (shellRef.current) {
      if (ss.age < 0.42) {
        ss.age += dt;
        const a = ss.age;
        shellRef.current.visible = true;
        shellRef.current.position.set(
          0.055 + ss.vx * a,
          0.01 + ss.vy * a - 4.8 * a * a,
          -0.02 + ss.vz * a,
        );
        shellRef.current.rotation.set(a * 28, a * 19, a * 24);
      } else {
        shellRef.current.visible = false;
      }
    }
  });

  return (
    <group ref={ref} visible={false}>
      <group ref={gunRef} position={[0.21, -0.19, -0.34]}>
        {/* Upper & Lower Receiver */}
        <mesh position={[0, 0, 0]}>
          <boxGeometry args={[0.048, 0.068, 0.24]} />
          <meshStandardMaterial color="#1f2328" roughness={0.44} metalness={0.68} />
        </mesh>
        {/* Top Picatinny Rail */}
        <mesh position={[0, 0.038, -0.04]}>
          <boxGeometry args={[0.026, 0.012, 0.34]} />
          <meshStandardMaterial color="#14171a" roughness={0.48} metalness={0.75} />
        </mesh>
        {/* Holographic EOTech Optic Sight Housing + Glowing Red Reticle */}
        <group position={[0, 0.062, -0.01]}>
          <mesh position={[0, -0.012, 0]}>
            <boxGeometry args={[0.042, 0.018, 0.088]} />
            <meshStandardMaterial color="#181b1e" roughness={0.45} metalness={0.72} />
          </mesh>
          <mesh position={[-0.019, 0.014, 0]}>
            <boxGeometry args={[0.008, 0.038, 0.072]} />
            <meshStandardMaterial color="#272c32" roughness={0.42} metalness={0.65} />
          </mesh>
          <mesh position={[0.019, 0.014, 0]}>
            <boxGeometry args={[0.008, 0.038, 0.072]} />
            <meshStandardMaterial color="#272c32" roughness={0.42} metalness={0.65} />
          </mesh>
          <mesh position={[0, 0.034, 0]}>
            <boxGeometry args={[0.046, 0.008, 0.072]} />
            <meshStandardMaterial color="#1f2328" roughness={0.42} metalness={0.68} />
          </mesh>
          {/* Glowing holographic sight lens & crisp red center dot */}
          <mesh position={[0, 0.014, 0]}>
            <planeGeometry args={[0.03, 0.03]} />
            <meshBasicMaterial
              color="#7dd3fc"
              transparent
              opacity={0.14}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh position={[0, 0.014, 0]}>
            <sphereGeometry args={[0.0032, 6, 6]} />
            <meshBasicMaterial color="#ef4444" toneMapped={false} />
          </mesh>
        </group>

        {/* Free-Float Quad-Rail Handguard */}
        <mesh position={[0, 0.006, -0.215]}>
          <boxGeometry args={[0.044, 0.052, 0.21]} />
          <meshStandardMaterial color="#2c322b" roughness={0.55} metalness={0.55} />
        </mesh>
        {/* Vertical Foregrip */}
        <mesh position={[0, -0.068, -0.22]} rotation={[0.08, 0, 0]}>
          <cylinderGeometry args={[0.015, 0.017, 0.1, 10]} />
          <meshStandardMaterial color="#181a1c" roughness={0.85} />
        </mesh>

        {/* Exposed Barrel & Tactical Suppressor Cylinder */}
        <mesh position={[0, 0.012, -0.35]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.011, 0.013, 0.1, 10]} />
          <meshStandardMaterial color="#111315" roughness={0.35} metalness={0.85} />
        </mesh>
        <mesh position={[0, 0.012, -0.46]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.022, 0.022, 0.165, 14]} />
          <meshStandardMaterial color="#1c1f22" roughness={0.4} metalness={0.78} />
        </mesh>
        {/* Suppressed Muzzle Flash */}
        <mesh ref={flashRef} visible={false} position={[0, 0.012, -0.57]}>
          <octahedronGeometry args={[0.055, 0]} />
          <meshBasicMaterial color="#fef08a" toneMapped={false} />
        </mesh>

        {/* Curved 30-Round STANAG Magazine */}
        <mesh position={[0, -0.095, -0.065]} rotation={[-0.14, 0, 0]}>
          <boxGeometry args={[0.026, 0.14, 0.062]} />
          <meshStandardMaterial color="#2a2d30" roughness={0.56} metalness={0.5} />
        </mesh>
        {/* Pistol Grip */}
        <mesh position={[0, -0.072, 0.08]} rotation={[0.32, 0, 0]}>
          <boxGeometry args={[0.032, 0.11, 0.044]} />
          <meshStandardMaterial color="#181a1c" roughness={0.86} />
        </mesh>
        {/* Buffer Tube & Collapsible Stock */}
        <mesh position={[0, 0.014, 0.19]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.016, 0.016, 0.16, 10]} />
          <meshStandardMaterial color="#1f2328" roughness={0.48} metalness={0.68} />
        </mesh>
        <mesh position={[0, -0.008, 0.25]}>
          <boxGeometry args={[0.036, 0.095, 0.1]} />
          <meshStandardMaterial color="#282e26" roughness={0.8} />
        </mesh>

        {/* Tactical Gloved Support Hand on Foregrip & Trigger Hand */}
        <mesh position={[-0.022, -0.072, -0.215]} rotation={[0.1, 0.2, 0.15]}>
          <boxGeometry args={[0.055, 0.048, 0.09]} />
          <meshStandardMaterial color="#3c4435" roughness={0.9} />
        </mesh>
        <mesh position={[0.018, -0.065, 0.072]} rotation={[0.1, -0.1, 0]}>
          <boxGeometry args={[0.052, 0.045, 0.082]} />
          <meshStandardMaterial color="#3c4435" roughness={0.9} />
        </mesh>

        {/* Ejecting Brass 5.56mm Shell Casing */}
        <mesh ref={shellRef} visible={false}>
          <cylinderGeometry args={[0.0055, 0.0055, 0.026, 6]} />
          <meshStandardMaterial color="#eab308" metalness={0.92} roughness={0.22} />
        </mesh>
      </group>
    </group>
  );
});

/** Rugged olive/multicam Tactical Drone Backpack held in Slot 1 before deploying onto the forest floor. */
export const TacticalBackpackRig = React.forwardRef<
  THREE.Group,
  {visualRef: React.MutableRefObject<InfantryVisualRef>}
>(function TacticalBackpackRig({visualRef}, ref) {
  const packRef = useRef<THREE.Group>(null);

  useFrame(({clock}) => {
    const p = packRef.current;
    if (!p) return;
    const vis = visualRef.current;
    const bob = vis.moving
      ? Math.abs(Math.sin(vis.bobPhase)) * 0.022
      : Math.sin(clock.elapsedTime * 1.8) * 0.005;
    p.position.set(0.0, -0.23 - bob, -0.44);
    p.rotation.set(0.16, Math.sin(clock.elapsedTime * 1.1) * 0.02, 0);
  });

  return (
    <group ref={ref} visible={false}>
      <group ref={packRef} position={[0, -0.23, -0.44]}>
        {/* Main rugged olive/multicam pack body */}
        <mesh castShadow>
          <boxGeometry args={[0.34, 0.28, 0.19]} />
          <meshStandardMaterial color="#4a5338" roughness={0.92} />
        </mesh>
        {/* Front MOLLE webbing pouches */}
        <mesh position={[-0.08, -0.02, -0.1]}>
          <boxGeometry args={[0.13, 0.16, 0.04]} />
          <meshStandardMaterial color="#3c442d" roughness={0.95} />
        </mesh>
        <mesh position={[0.08, -0.02, -0.1]}>
          <boxGeometry args={[0.13, 0.16, 0.04]} />
          <meshStandardMaterial color="#615a42" roughness={0.95} />
        </mesh>
        {/* Orange safety zipper pull & top handle */}
        <mesh position={[0, 0.145, 0]}>
          <boxGeometry args={[0.18, 0.02, 0.04]} />
          <meshStandardMaterial color="#27272a" roughness={0.85} />
        </mesh>
        <mesh position={[0.16, 0.09, -0.02]}>
          <boxGeometry args={[0.025, 0.045, 0.025]} />
          <meshBasicMaterial color="#f59e0b" />
        </mesh>
        {/* Strapped folded FPV frame peeking out top flap */}
        <mesh position={[0, 0.16, -0.03]}>
          <boxGeometry args={[0.24, 0.03, 0.08]} />
          <meshStandardMaterial color="#181c22" metalness={0.62} roughness={0.45} />
        </mesh>
        {/* Gloved operator hands cradling backpack */}
        <mesh position={[-0.19, -0.04, 0.02]} rotation={[0.2, 0.3, 0]}>
          <boxGeometry args={[0.06, 0.06, 0.14]} />
          <meshStandardMaterial color="#3c4435" roughness={0.9} />
        </mesh>
        <mesh position={[0.19, -0.04, 0.02]} rotation={[0.2, -0.3, 0]}>
          <boxGeometry args={[0.06, 0.06, 0.14]} />
          <meshStandardMaterial color="#3c4435" roughness={0.9} />
        </mesh>
      </group>
    </group>
  );
});

/**
 * Grounded Field Deployment Station:
 * - Opened olive/multicam tactical drone backpack on the forest floor
 * - Folding tripod portable signal antenna mast + humming field generator box
 * - Crisp animated 3D FPV drone assembly rig driven by assemblyProgress (0..1):
 *   0.00–0.28: Attach 4 propellers onto brushless bells
 *   0.28–0.56: Strap top 6S LiPo battery pack
 *   0.56–0.84: Arm warhead & pull copper safety pin out
 *   0.84–1.00: Lift goggles onto face & seamless transition into FPV flight!
 */
export const FieldDeploymentStation = React.memo(function FieldDeploymentStation({
  position,
  rotY,
  visible,
  warheadId,
  assemblyProgressRef,
  mats,
}: {
  position: [number, number, number];
  rotY: number;
  visible: boolean;
  warheadId: WarheadId;
  assemblyProgressRef: React.MutableRefObject<number>;
  mats: ReturnType<typeof useSharedMaterials>;
}) {
  const propRefs = useRef<Array<THREE.Group | null>>([null, null, null, null]);
  const batRef = useRef<THREE.Group>(null);
  const warheadRef = useRef<THREE.Group>(null);
  const pinRef = useRef<THREE.Mesh>(null);
  const ledRef = useRef<THREE.Mesh>(null);
  const droneRootRef = useRef<THREE.Group>(null);

  useFrame(({clock}) => {
    const p = assemblyProgressRef.current; // 0..1 (1 when ready/idle)
    const t = clock.elapsedTime;

    // Stage 1 (0..0.28): 4 3-blade propellers fly down onto brushless motor hubs
    const propK = THREE.MathUtils.clamp(p / 0.28, 0, 1);
    const propLift = (1 - propK) * 0.65;
    for (let i = 0; i < 4; i++) {
      const pr = propRefs.current[i];
      if (!pr) continue;
      pr.position.y = 0.088 + propLift;
      pr.rotation.y = propK < 1 ? (1 - propK) * 12.0 : t * (i % 2 === 0 ? 1.4 : -1.4);
    }

    // Stage 2 (0.28..0.56): 6S LiPo battery pack w/ Velcro straps & XT60 lowers onto top plate
    const batK = THREE.MathUtils.clamp((p - 0.28) / 0.28, 0, 1);
    if (batRef.current) {
      batRef.current.position.y = 0.165 + (1 - batK) * 0.56;
      batRef.current.visible = p >= 0.18 || p === 0;
    }

    // Stage 3 (0.56..0.84): PG-7V Warhead arms under nose & red/copper safety pin slides outward
    const whK = THREE.MathUtils.clamp((p - 0.56) / 0.28, 0, 1);
    if (warheadRef.current) {
      warheadRef.current.position.z = -0.15 - (1 - whK) * 0.36;
    }
    if (pinRef.current) {
      const pinPull = THREE.MathUtils.clamp((p - 0.68) / 0.18, 0, 1);
      pinRef.current.position.x = 0.08 + pinPull * 0.36;
      pinRef.current.visible = pinPull < 0.99;
    }

    // Stage 4 (0.84..1.0): Armed rotors idle spin & status LED pulses emerald
    if (droneRootRef.current) {
      droneRootRef.current.position.y = p > 0.86 ? 0.5 + Math.sin(t * 9) * 0.025 : 0.44;
    }
    if (ledRef.current) {
      const blink = Math.sin(t * 5.0) > 0.1 ? 1.0 : 0.25;
      (ledRef.current.material as THREE.MeshBasicMaterial).color.setRGB(
        0.15 * blink,
        0.95 * blink,
        0.4 * blink,
      );
    }
  });

  if (!visible) return null;

  const armSpan = 0.82;
  const motorOffsets: Array<[number, number]> = [
    [-armSpan, -armSpan],
    [armSpan, -armSpan],
    [-armSpan, armSpan],
    [armSpan, armSpan],
  ];

  return (
    <group position={position} rotation={[0, rotY, 0]}>
      <ContactShadowDisc texture={mats.contactShadow} width={4.8} length={3.6} y={0.025} opacity={0.78} />

      {/* Open Rugged Olive/Multicam Tactical Backpack resting on forest floor */}
      <mesh position={[0, 0.12, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.65, 0.24, 1.35]} />
        <meshStandardMaterial map={mats.uniformCamo} roughness={0.94} />
      </mesh>
      <mesh position={[0, 0.38, 0.78]} rotation={[-0.65, 0, 0]} castShadow>
        <boxGeometry args={[1.58, 0.78, 0.14]} />
        <meshStandardMaterial color="#3c442d" roughness={0.94} />
      </mesh>

      {/* Portable Field Generator Box beside the backpack */}
      <group position={[-1.55, 0, 0.35]} rotation={[0, 0.35, 0]}>
        <mesh position={[0, 0.32, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.72, 0.64, 0.92]} />
          <meshStandardMaterial color="#ca8a04" roughness={0.58} metalness={0.28} />
        </mesh>
        <mesh position={[0.18, 0.72, -0.22]}>
          <cylinderGeometry args={[0.06, 0.06, 0.22, 8]} />
          <meshStandardMaterial color="#27272a" metalness={0.75} />
        </mesh>
      </group>

      {/* Folding Tripod Portable Signal Antenna Mast (3.6m tall) */}
      <group position={[1.55, 0, 0.25]}>
        {[0, (Math.PI * 2) / 3, (Math.PI * 4) / 3].map((ang, i) => (
          <mesh
            key={i}
            position={[Math.cos(ang) * 0.42, 0.62, Math.sin(ang) * 0.42]}
            rotation={[Math.sin(ang) * 0.48, 0, -Math.cos(ang) * 0.48]}>
            <cylinderGeometry args={[0.035, 0.04, 1.5, 6]} />
            <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.4} />
          </mesh>
        ))}
        <mesh position={[0, 2.35, 0]} castShadow>
          <cylinderGeometry args={[0.03, 0.055, 3.6, 8]} />
          <meshStandardMaterial color="#475569" metalness={0.78} roughness={0.35} />
        </mesh>
        <mesh position={[0, 4.18, 0]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.02, 0.02, 0.95, 6]} />
          <meshStandardMaterial color="#0f172a" metalness={0.7} />
        </mesh>
        <mesh ref={ledRef} position={[0, 4.35, 0]}>
          <sphereGeometry args={[0.1, 8, 8]} />
          <meshBasicMaterial color="#4ade80" toneMapped={false} />
        </mesh>
      </group>

      {/* Exact Carbon-Fiber FPV Quadcopter Assembly Rig (#141414 X-frame, #b91c1c standoffs, #1d4ed8 blue LiPo + #262626 strap, #6e6238 warhead) */}
      <group ref={droneRootRef} position={[0, 0.46, 0]}>
        {/* Matte Black Woven Carbon-Fiber Plates (#141414) */}
        <mesh position={[0, -0.032, 0]} castShadow>
          <boxGeometry args={[0.42, 0.03, 0.96]} />
          <meshStandardMaterial
            color="#141414"
            bumpMap={mats.carbonFiber.bumpMap}
            bumpScale={0.04}
            roughnessMap={mats.carbonFiber.roughnessMap}
            roughness={1.0}
            metalness={0.48}
          />
        </mesh>
        <mesh position={[0, 0.088, 0.02]} castShadow>
          <boxGeometry args={[0.38, 0.024, 0.88]} />
          <meshStandardMaterial
            color="#141414"
            bumpMap={mats.carbonFiber.bumpMap}
            bumpScale={0.04}
            roughnessMap={mats.carbonFiber.roughnessMap}
            roughness={1.0}
            metalness={0.48}
          />
        </mesh>
        {/* Flight Controller / ESC Stack */}
        <mesh position={[0, 0.024, 0]}>
          <boxGeometry args={[0.26, 0.068, 0.28]} />
          <meshStandardMaterial color="#1f2328" roughness={0.48} metalness={0.42} />
        </mesh>
        {/* Red Anodized Aluminum Standoffs (#b91c1c) */}
        {[
          [-0.145, -0.32],
          [0.145, -0.32],
          [-0.145, 0.02],
          [0.145, 0.02],
          [-0.145, 0.34],
          [0.145, 0.34],
        ].map(([sx, sz], i) => (
          <mesh key={i} position={[sx, 0.024, sz]}>
            <cylinderGeometry args={[0.016, 0.016, 0.098, 8]} />
            <meshStandardMaterial color="#b91c1c" roughness={0.26} metalness={0.86} />
          </mesh>
        ))}
        {/* 4 Diagonal Carbon-Fiber X-Arms (#141414) */}
        <mesh position={[0, -0.012, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
          <boxGeometry args={[armSpan * 2.86, 0.044, 0.098]} />
          <meshStandardMaterial
            color="#141414"
            bumpMap={mats.carbonFiber.bumpMap}
            bumpScale={0.04}
            roughnessMap={mats.carbonFiber.roughnessMap}
            roughness={1.0}
            metalness={0.48}
          />
        </mesh>
        <mesh position={[0, -0.012, 0]} rotation={[0, -Math.PI / 4, 0]} castShadow>
          <boxGeometry args={[armSpan * 2.86, 0.044, 0.098]} />
          <meshStandardMaterial
            color="#141414"
            bumpMap={mats.carbonFiber.bumpMap}
            bumpScale={0.04}
            roughnessMap={mats.carbonFiber.roughnessMap}
            roughness={1.0}
            metalness={0.48}
          />
        </mesh>

        {/* Tilted Front Black Camera Lens Housing */}
        <group position={[0, 0.062, -0.34]}>
          <mesh castShadow>
            <boxGeometry args={[0.18, 0.14, 0.15]} />
            <meshStandardMaterial color="#141416" roughness={0.4} metalness={0.62} />
          </mesh>
          <mesh position={[0, 0, -0.095]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.048, 0.056, 0.05, 14]} />
            <meshStandardMaterial color="#09090b" metalness={0.92} roughness={0.08} envMapIntensity={1.9} />
          </mesh>
        </group>

        {/* Angled Rear Black Lollipop VTX Antenna (#111111) */}
        <group position={[0, 0.1, 0.44]} rotation={[-0.48, 0, 0]}>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.02, 0.02, 0.036, 6]} />
            <meshStandardMaterial color="#a3a3a3" metalness={0.9} roughness={0.28} />
          </mesh>
          <mesh position={[0, 0.12, 0]}>
            <cylinderGeometry args={[0.015, 0.017, 0.18, 8]} />
            <meshStandardMaterial color="#111111" />
          </mesh>
          <mesh position={[0, 0.22, 0]}>
            <cylinderGeometry args={[0.052, 0.046, 0.095, 12]} />
            <meshStandardMaterial color="#111111" roughness={0.38} />
          </mesh>
        </group>

        {/* 4 Black Brushless Bell Motors (#121212) + Silver Stator Bases (#a3a3a3) + Dark 2-Blade Props (#171717) */}
        {motorOffsets.map(([mx, mz], i) => (
          <group key={i} position={[mx, 0.022, mz]}>
            <mesh position={[0, 0.018, 0]}>
              <cylinderGeometry args={[0.078, 0.082, 0.046, 14]} />
              <meshStandardMaterial color="#a3a3a3" metalness={0.92} roughness={0.24} />
            </mesh>
            <mesh position={[0, 0.048, 0]} castShadow>
              <cylinderGeometry args={[0.09, 0.09, 0.048, 14]} />
              <meshStandardMaterial color="#121212" metalness={0.82} roughness={0.32} />
            </mesh>
            <group
              ref={(el) => {
                propRefs.current[i] = el;
              }}
              position={[0, 0.088, 0]}>
              <mesh position={[0, 0.018, 0]}>
                <cylinderGeometry args={[0.018, 0.028, 0.036, 8]} />
                <meshStandardMaterial color="#b5b5b5" metalness={0.9} roughness={0.22} />
              </mesh>
              <mesh rotation={[0.08, 0, 0]}>
                <boxGeometry args={[0.074, 0.014, 0.86]} />
                <meshStandardMaterial color="#171717" metalness={0.28} roughness={0.42} />
              </mesh>
            </group>
          </group>
        ))}

        {/* Stage-2 Prominent Royal-Blue LiPo Battery (#1d4ed8) + Black End-Cap + Wide Velcro Strap (#262626) */}
        <group ref={batRef} position={[0, 0.165, 0.08]}>
          <mesh castShadow>
            <boxGeometry args={[0.32, 0.19, 0.56]} />
            <meshStandardMaterial color="#1d4ed8" roughness={0.44} metalness={0.16} />
          </mesh>
          <mesh position={[0, 0, 0.26]}>
            <boxGeometry args={[0.328, 0.198, 0.07]} />
            <meshStandardMaterial color="#111111" roughness={0.78} />
          </mesh>
          <mesh position={[0, 0.002, 0]}>
            <boxGeometry args={[0.344, 0.208, 0.13]} />
            <meshStandardMaterial color="#262626" roughness={0.94} />
          </mesh>
          <mesh position={[0.02, -0.05, 0.32]}>
            <boxGeometry args={[0.076, 0.046, 0.076]} />
            <meshStandardMaterial color="#eab308" roughness={0.38} />
          </mesh>
        </group>

        {/* Stage-3 Large Long Olive-Brown Tapered Conical Warhead (#6e6238) + Silver Band (#b5b5b5) + Silver/Black Nose Fuse (#c4c4c4) */}
        <group ref={warheadRef} position={[0, -0.2, -0.14]} scale={1.18}>
          <group rotation={[Math.PI / 2, 0, 0]}>
            <mesh position={[0, 0.24, 0]} castShadow>
              <cylinderGeometry args={[0.052, 0.044, 0.22, 16]} />
              <meshStandardMaterial color="#594f2e" roughness={0.68} metalness={0.35} />
            </mesh>
            <mesh position={[0, 0.09, 0]} castShadow>
              <cylinderGeometry args={[0.104, 0.052, 0.18, 20]} />
              <meshStandardMaterial color="#6e6238" roughness={0.62} metalness={0.34} />
            </mesh>
            <mesh position={[0, -0.015, 0]}>
              <cylinderGeometry args={[0.108, 0.108, 0.042, 20]} />
              <meshStandardMaterial color="#b5b5b5" metalness={0.92} roughness={0.22} />
            </mesh>
            <mesh position={[0, -0.17, 0]} castShadow>
              <cylinderGeometry args={[0.042, 0.104, 0.28, 20]} />
              <meshStandardMaterial color="#6e6238" roughness={0.6} metalness={0.36} />
            </mesh>
            <mesh position={[0, -0.34, 0]}>
              <cylinderGeometry args={[0.036, 0.042, 0.084, 16]} />
              <meshStandardMaterial color="#c4c4c4" metalness={0.92} roughness={0.2} />
            </mesh>
            <mesh position={[0, -0.395, 0]}>
              <cylinderGeometry args={[0.028, 0.032, 0.036, 14]} />
              <meshStandardMaterial color="#161618" metalness={0.78} roughness={0.34} />
            </mesh>
            <mesh position={[0, -0.422, 0]}>
              <cylinderGeometry args={[0.019, 0.024, 0.024, 12]} />
              <meshStandardMaterial color="#c4c4c4" metalness={0.94} roughness={0.18} />
            </mesh>
          </group>
          <mesh ref={pinRef} position={[0.08, 0.04, -0.12]}>
            <torusGeometry args={[0.045, 0.008, 6, 12]} />
            <meshBasicMaterial color="#ef4444" toneMapped={false} />
          </mesh>
        </group>
      </group>
    </group>
  );
});

/** Interactive destructible Fuel Drums, Ammo Crates & Floodlights. */
export const InteractiveWorldProps = React.memo(function InteractiveWorldProps({
  propsList,
  mats,
}: {
  propsList: InteractiveProp[];
  mats: ReturnType<typeof useSharedMaterials>;
}) {
  return (
    <group>
      {propsList.map((pr) => {
        if (pr.destroyed && pr.kind !== 'floodlight') return null;

        if (pr.kind === 'fuel_drum') {
          return (
            <group key={pr.id} position={[pr.x, pr.y, pr.z]} rotation={[0, pr.rotY, 0]}>
              <ContactShadowDisc texture={mats.contactShadow} width={2.1} length={2.1} y={0.025} opacity={0.76} />
              <mesh position={[0, 0.88, 0]} castShadow receiveShadow>
                <cylinderGeometry args={[0.52, 0.52, 1.76, 12]} />
                <meshStandardMaterial color="#b91c1c" roughness={0.48} metalness={0.36} />
              </mesh>
              <mesh position={[0, 0.88, 0]}>
                <cylinderGeometry args={[0.54, 0.54, 0.28, 12]} />
                <meshStandardMaterial color="#fde68a" roughness={0.5} />
              </mesh>
              {pr.leaking && (
                <mesh position={[0.45, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <circleGeometry args={[1.3, 12]} />
                  <meshBasicMaterial color="#18120c" transparent opacity={0.85} />
                </mesh>
              )}
            </group>
          );
        }

        if (pr.kind === 'ammo_crate') {
          return (
            <group key={pr.id} position={[pr.x, pr.y, pr.z]} rotation={[0, pr.rotY, 0]}>
              <ContactShadowDisc texture={mats.contactShadow} width={2.6} length={1.9} y={0.025} opacity={0.78} />
              <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
                <boxGeometry args={[1.45, 0.9, 0.95]} />
                <meshStandardMaterial map={mats.crate.map} roughness={0.9} />
              </mesh>
              <mesh position={[0, 0.46, 0]}>
                <boxGeometry args={[1.48, 0.14, 0.98]} />
                <meshStandardMaterial color="#3f4f32" roughness={0.85} />
              </mesh>
            </group>
          );
        }

        // Destructible Floodlight Pole (shatters dark when shot by M4A1!)
        return (
          <group key={pr.id} position={[pr.x, pr.y, pr.z]} rotation={[0, pr.rotY, 0]}>
            <mesh position={[0, 2.8, 0]} castShadow>
              <cylinderGeometry args={[0.09, 0.14, 5.6, 8]} />
              <meshStandardMaterial color="#334155" metalness={0.72} roughness={0.4} />
            </mesh>
            <mesh position={[0, 5.55, -0.2]} rotation={[0.32, 0, 0]}>
              <boxGeometry args={[0.92, 0.48, 0.34]} />
              <meshStandardMaterial color="#1f2937" metalness={0.65} />
            </mesh>
            <mesh position={[0, 5.5, -0.38]} rotation={[0.32, 0, 0]}>
              <planeGeometry args={[0.78, 0.36]} />
              <meshBasicMaterial
                color={pr.destroyed ? '#111827' : '#fef9c3'}
                toneMapped={false}
              />
            </mesh>
            {!pr.destroyed && (
              <pointLight
                position={[0, 5.2, -1.0]}
                color="#fef08a"
                intensity={26}
                distance={30}
                decay={1.8}
                castShadow={false}
              />
            )}
          </group>
        );
      })}
    </group>
  );
});

/**
 * Detailed articulated 3D body of the player's FPV operator anchored in cover (standing, crouched, or prone)
 * next to the deployed tripod antenna mast while the player is inside FPV goggles.
 */
export const OperatorSoldierBody = React.memo(function OperatorSoldierBody({
  position,
  rotY,
  stance,
  visible,
  mats,
}: {
  position: [number, number, number];
  rotY: number;
  stance: InfantryStance;
  visible: boolean;
  mats: ReturnType<typeof useSharedMaterials>;
}) {
  const chestRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);

  useFrame(({clock}) => {
    if (!visible) return;
    const t = clock.elapsedTime;
    const breath = Math.sin(t * 2.0) * 0.015;
    if (chestRef.current) {
      chestRef.current.position.y = (stance === 'crouch' ? 0.68 : 1.06) + breath;
    }
    if (headRef.current) {
      headRef.current.rotation.x = 0.22 + Math.sin(t * 1.1) * 0.04;
    }
  });

  if (!visible) return null;

  const isProne = stance === 'prone';
  const isCrouch = stance === 'crouch';

  return (
    <group position={position} rotation={[0, rotY, 0]}>
      {/* Realistic human scale: height = 1.80 units, shoulder width = 0.60 units, boots flush at y = 0 */}
      <group>
        <ContactShadowDisc
          texture={mats.contactShadow}
          width={isProne ? 1.5 : 1.15}
          length={isProne ? 2.4 : 1.15}
          y={0.03}
          opacity={0.78}
        />
        <group
          position={[0, isProne ? 0.18 : 0, 0]}
          rotation={[isProne ? -Math.PI * 0.45 : 0, 0, 0]}>
          {/* Left & Right Articulated Legs: Cargo Pants + Molded Knee Pads + Combat Boots (bottom at y = 0) */}
          {[-0.115, 0.115].map((lx, i) => (
            <group
              key={i}
              position={[lx, isCrouch ? 0.56 : 0.9, isCrouch ? 0.07 : 0]}
              rotation={[isCrouch ? 0.62 : 0, 0, 0]}>
              {/* Thigh (0.42 tall: y=0 down to -0.42) */}
              <mesh position={[0, -0.21, 0]} castShadow>
                <boxGeometry args={[0.16, 0.42, 0.18]} />
                <meshStandardMaterial map={mats.uniformCamo} roughness={0.9} />
              </mesh>
              {/* Knee Pad & Lower Leg (0.36 tall + boot 0.12 = 0.48 below knee -> bottom at y=0) */}
              <group position={[0, -0.42, 0]} rotation={[isCrouch ? -0.92 : 0, 0, 0]}>
                <mesh position={[0, 0.0, -0.095]}>
                  <boxGeometry args={[0.13, 0.12, 0.055]} />
                  <meshStandardMaterial color="#181b1a" roughness={0.62} />
                </mesh>
                <mesh position={[0, -0.18, 0]} castShadow>
                  <boxGeometry args={[0.14, 0.36, 0.15]} />
                  <meshStandardMaterial map={mats.uniformCamo} roughness={0.9} />
                </mesh>
                {/* Laced Combat Boot (center -0.42, height 0.12 -> bottom -0.48 = world y 0.00) */}
                <mesh position={[0, -0.42, -0.05]} castShadow>
                  <boxGeometry args={[0.15, 0.12, 0.27]} />
                  <meshStandardMaterial color="#1e1b18" roughness={0.86} />
                </mesh>
              </group>
            </group>
          ))}

          {/* Pelvis & Tactical Utility Belt with Pouches */}
          <mesh position={[0, isCrouch ? 0.6 : 0.94, isCrouch ? 0.05 : 0]} castShadow>
            <boxGeometry args={[0.4, 0.16, 0.23]} />
            <meshStandardMaterial color="#2c3324" roughness={0.88} />
          </mesh>
          <mesh position={[0.22, isCrouch ? 0.58 : 0.91, isCrouch ? 0.07 : 0.02]}>
            <boxGeometry args={[0.07, 0.17, 0.12]} />
            <meshStandardMaterial color="#18181b" roughness={0.78} />
          </mesh>

          {/* Breathing Upper Torso / Plate Carrier / Backpack / Head / Arms (shoulder span = 0.60u) */}
          <group
            ref={chestRef}
            position={[0, isCrouch ? 0.68 : 1.02, isCrouch ? 0.04 : 0]}
            rotation={[isCrouch ? 0.18 : 0.05, 0, 0]}>
            {/* Camo Uniform Torso (width 0.38, top at local 0.48 = world 1.50) */}
            <mesh position={[0, 0.24, 0]} castShadow>
              <boxGeometry args={[0.38, 0.48, 0.22]} />
              <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
            </mesh>
            {/* Tactical Plate Carrier Vest */}
            <mesh position={[0, 0.26, 0]} castShadow>
              <boxGeometry args={[0.41, 0.36, 0.27]} />
              <meshStandardMaterial color="#3c4430" roughness={0.84} />
            </mesh>
            {/* Triple Rifle Magazine Pouches & Admin Pouch */}
            {[-0.11, 0, 0.11].map((px, i) => (
              <mesh key={i} position={[px, 0.18, -0.15]}>
                <boxGeometry args={[0.085, 0.15, 0.055]} />
                <meshStandardMaterial color="#4e583b" roughness={0.9} />
              </mesh>
            ))}
            <mesh position={[0, 0.34, -0.145]}>
              <boxGeometry args={[0.2, 0.09, 0.04]} />
              <meshStandardMaterial color="#2f3624" roughness={0.88} />
            </mesh>
            {/* Rugged Drone Backpack & Folded Radio Antenna */}
            <mesh position={[0, 0.25, 0.19]} castShadow>
              <boxGeometry args={[0.34, 0.4, 0.18]} />
              <meshStandardMaterial color="#485038" roughness={0.94} />
            </mesh>
            <mesh position={[0.12, 0.6, 0.18]}>
              <cylinderGeometry args={[0.01, 0.01, 0.56, 5]} />
              <meshStandardMaterial color="#111827" metalness={0.68} />
            </mesh>

            {/* Neck & Head with FAST Combat Helmet (top crest at world y = 1.80) */}
            <mesh position={[0, 0.51, 0]}>
              <cylinderGeometry args={[0.072, 0.085, 0.09, 8]} />
              <meshStandardMaterial color="#c99b70" roughness={0.78} />
            </mesh>
            <group ref={headRef} position={[0, 0.64, 0]} rotation={[0.2, 0, 0]}>
              <mesh castShadow>
                <boxGeometry args={[0.21, 0.22, 0.22]} />
                <meshStandardMaterial color="#cfa074" roughness={0.78} />
              </mesh>
              {/* FAST Combat Helmet Dome (top at 0.64 + 0.015 + 0.125 = 0.78 -> world 1.80!) */}
              <mesh position={[0, 0.015, 0.005]} castShadow>
                <sphereGeometry args={[0.128, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
                <meshStandardMaterial color="#2d3624" roughness={0.72} metalness={0.18} />
              </mesh>
              {/* NVG Shroud Mount */}
              <mesh position={[0, 0.08, -0.125]}>
                <boxGeometry args={[0.07, 0.06, 0.045]} />
                <meshStandardMaterial color="#181b1e" metalness={0.6} />
              </mesh>
              {/* Rugged Reflective FPV Goggles over eyes */}
              <mesh position={[0, 0.01, -0.125]}>
                <boxGeometry args={[0.2, 0.09, 0.065]} />
                <meshStandardMaterial
                  color="#111827"
                  metalness={0.94}
                  roughness={0.08}
                  envMapIntensity={2.15}
                />
              </mesh>
              {/* Goggle Status LED */}
              <mesh position={[0.075, 0.035, -0.165]}>
                <sphereGeometry args={[0.01, 6, 6]} />
                <meshBasicMaterial color="#4ade80" toneMapped={false} />
              </mesh>
              {/* Comms Headset Ear Cups */}
              <mesh position={[-0.125, -0.01, 0]}>
                <boxGeometry args={[0.045, 0.095, 0.09]} />
                <meshStandardMaterial color="#1f2421" roughness={0.6} />
              </mesh>
              <mesh position={[0.125, -0.01, 0]}>
                <boxGeometry args={[0.045, 0.095, 0.09]} />
                <meshStandardMaterial color="#1f2421" roughness={0.6} />
              </mesh>
            </group>

            {/* Articulated Operator Arms (pivot ±0.245, width 0.11 -> exact 0.60u shoulder span!) */}
            <group position={[-0.245, 0.42, -0.01]} rotation={[-0.65, 0.32, 0]}>
              <mesh position={[0, -0.14, 0]} castShadow>
                <boxGeometry args={[0.11, 0.28, 0.12]} />
                <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
              </mesh>
              <mesh position={[0, -0.29, -0.1]} rotation={[0.95, 0, 0]} castShadow>
                <boxGeometry args={[0.1, 0.25, 0.1]} />
                <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
              </mesh>
              <mesh position={[0.035, -0.32, -0.22]}>
                <boxGeometry args={[0.085, 0.08, 0.11]} />
                <meshStandardMaterial color="#272b24" roughness={0.9} />
              </mesh>
            </group>
            <group position={[0.245, 0.42, -0.01]} rotation={[-0.65, -0.32, 0]}>
              <mesh position={[0, -0.14, 0]} castShadow>
                <boxGeometry args={[0.11, 0.28, 0.12]} />
                <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
              </mesh>
              <mesh position={[0, -0.29, -0.1]} rotation={[0.95, 0, 0]} castShadow>
                <boxGeometry args={[0.1, 0.25, 0.1]} />
                <meshStandardMaterial map={mats.uniformCamo} roughness={0.88} />
              </mesh>
              <mesh position={[-0.035, -0.32, -0.22]}>
                <boxGeometry args={[0.085, 0.08, 0.11]} />
                <meshStandardMaterial color="#272b24" roughness={0.9} />
              </mesh>
            </group>

            {/* Rugged Radio Transmitter with Antenna & Glowing Link LED */}
            <group position={[0, 0.08, -0.38]} rotation={[-0.38, 0, 0]}>
              <mesh castShadow>
                <boxGeometry args={[0.24, 0.07, 0.16]} />
                <meshStandardMaterial color="#1f2429" roughness={0.5} metalness={0.45} />
              </mesh>
              <mesh position={[0, 0.038, -0.015]}>
                <planeGeometry args={[0.1, 0.042]} />
                <meshBasicMaterial color="#0284c7" />
              </mesh>
              <mesh position={[0, 0.035, -0.095]} rotation={[0, 0, Math.PI / 2]}>
                <cylinderGeometry args={[0.007, 0.007, 0.19, 6]} />
                <meshStandardMaterial color="#0f172a" metalness={0.7} />
              </mesh>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
});
