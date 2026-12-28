import {useFrame} from '@react-three/fiber';
import React, {useRef} from 'react';
import * as THREE from 'three';
import {ContactShadowDisc, FinnedMortarMunition, type useSharedMaterials} from './models';
import type {SamBatteryType, UavModelId, UavPartId, VisionMode} from './types';

/** Flickering onboard flame cluster for damaged/burning UAVs & detached debris. */
const OnboardFire = React.memo(function OnboardFire({
  position = [0, 0, 0] as [number, number, number],
  scale = 1.0,
}: {
  position?: [number, number, number];
  scale?: number;
}) {
  const f1 = useRef<THREE.Mesh>(null);
  const f2 = useRef<THREE.Mesh>(null);
  useFrame(({clock}) => {
    const t = clock.elapsedTime;
    if (f1.current) {
      f1.current.scale.set(
        scale * (0.85 + Math.sin(t * 21) * 0.25),
        scale * (1.0 + Math.cos(t * 29) * 0.35),
        scale * (0.85 + Math.cos(t * 17) * 0.25),
      );
      f1.current.rotation.y = t * 4.5;
    }
    if (f2.current) {
      f2.current.scale.set(
        scale * (0.6 + Math.cos(t * 24) * 0.22),
        scale * (0.9 + Math.sin(t * 33) * 0.32),
        scale * (0.6 + Math.sin(t * 19) * 0.22),
      );
    }
  });
  return (
    <group position={position}>
      <mesh ref={f1} position={[0, 0.55 * scale, 0]}>
        <coneGeometry args={[0.72 * scale, 2.0 * scale, 6]} />
        <meshBasicMaterial color="#ff5a1f" toneMapped={false} />
      </mesh>
      <mesh ref={f2} position={[0.18 * scale, 0.45 * scale, 0.1 * scale]}>
        <coneGeometry args={[0.48 * scale, 1.5 * scale, 6]} />
        <meshBasicMaterial color="#fde047" toneMapped={false} />
      </mesh>
    </group>
  );
});

/**
 * ALL 7 DISTINCT MULTI-PART 3D UAV / DRONE MODELS (authored facing -Z!):
 * Every aircraft consists of 4 separate named detachable child groups:
 *   - `fuselage`
 *   - `leftWing`
 *   - `rightWing`
 *   - `tailSection`
 * Passing `detachedPart` hides ONLY the struck part so burning detached wreckage falls separately!
 */
export const MultiPartUavMesh = React.memo(function MultiPartUavMesh({
  model,
  detachedPart,
  burning = false,
  visionMode = 'day',
  scale = 1.0,
  ammoLeft = 4,
}: {
  model: UavModelId;
  detachedPart?: UavPartId;
  burning?: boolean;
  visionMode?: VisionMode;
  scale?: number;
  ammoLeft?: number;
}) {
  const propRef = useRef<THREE.Group>(null);
  const rotorRefs = useRef<Array<THREE.Group | null>>([]);
  const afterburnerRef = useRef<THREE.Mesh>(null);
  const isThermal = visionMode === 'thermal';
  const hideLeft = detachedPart === 'leftWing';
  const hideRight = detachedPart === 'rightWing';
  const hideTail = detachedPart === 'tailSection';

  useFrame(({clock}, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (propRef.current) propRef.current.rotation.z += dt * 42;
    for (let i = 0; i < rotorRefs.current.length; i++) {
      const r = rotorRefs.current[i];
      if (r) r.rotation.y += (i % 2 === 0 ? 1 : -1) * dt * 48;
    }
    if (afterburnerRef.current) {
      const p = 0.85 + Math.sin(clock.elapsedTime * 42) * 0.28;
      afterburnerRef.current.scale.set(1, p, 1);
    }
  });

  // 1) SHAHED-136 DELTA-WING LOITERING MUNITION
  if (model === 'shahed') {
    const bodyCol = isThermal ? '#ffffff' : burning ? '#4e4842' : '#d2cec4';
    const wingCol = isThermal ? '#f1f5f9' : burning ? '#5d554e' : '#c5c0b5';
    return (
      <group scale={scale}>
        <group name="fuselage">
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.26, 0.42, 4.6, 10]} />
            <meshStandardMaterial color={bodyCol} roughness={0.48} metalness={0.28} />
          </mesh>
          <mesh position={[0, 0, -2.7]} rotation={[-Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.26, 0.9, 10]} />
            <meshStandardMaterial color="#374151" roughness={0.42} metalness={0.45} />
          </mesh>
          {/* Rear piston engine housing */}
          <mesh position={[0, 0.05, 2.25]}>
            <boxGeometry args={[0.56, 0.48, 0.65]} />
            <meshStandardMaterial color="#27272a" metalness={0.72} roughness={0.35} />
          </mesh>
        </group>

        {!hideLeft && (
          <group name="leftWing" position={[-1.4, 0, 0.6]}>
            <mesh rotation={[0, 0.56, 0]} castShadow>
              <boxGeometry args={[3.2, 0.14, 1.9]} />
              <meshStandardMaterial color={wingCol} roughness={0.5} metalness={0.24} />
            </mesh>
            {/* Upturned left delta wingtip stabilizer */}
            <mesh position={[-1.65, 0.35, 1.15]} castShadow>
              <boxGeometry args={[0.1, 0.85, 1.25]} />
              <meshStandardMaterial color="#334155" roughness={0.48} />
            </mesh>
          </group>
        )}

        {!hideRight && (
          <group name="rightWing" position={[1.4, 0, 0.6]}>
            <mesh rotation={[0, -0.56, 0]} castShadow>
              <boxGeometry args={[3.2, 0.14, 1.9]} />
              <meshStandardMaterial color={wingCol} roughness={0.5} metalness={0.24} />
            </mesh>
            {/* Upturned right delta wingtip stabilizer */}
            <mesh position={[1.65, 0.35, 1.15]} castShadow>
              <boxGeometry args={[0.1, 0.85, 1.25]} />
              <meshStandardMaterial color="#334155" roughness={0.48} />
            </mesh>
          </group>
        )}

        {!hideTail && (
          <group name="tailSection" position={[0, 0.04, 2.75]}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.14, 0.22, 0.5, 8]} />
              <meshStandardMaterial color="#1f2937" metalness={0.7} />
            </mesh>
            <group ref={propRef} position={[0, 0, 0.26]}>
              <mesh>
                <boxGeometry args={[1.65, 0.16, 0.05]} />
                <meshStandardMaterial color="#111827" />
              </mesh>
              <mesh rotation={[0, 0, Math.PI / 2]}>
                <boxGeometry args={[1.65, 0.16, 0.05]} />
                <meshStandardMaterial color="#111827" />
              </mesh>
            </group>
          </group>
        )}

        {burning && <OnboardFire position={[0, 0.1, 0.8]} scale={1.15} />}
      </group>
    );
  }

  // 2) HEAVY HEXACOPTER BOMBER ("Baba Yaga" style — 6 rotors + belly 4-mortar drop rack)
  if (model === 'hex_bomber') {
    const armCol = isThermal ? '#e2e8f0' : burning ? '#38322f' : '#1f2329';
    const leftAngles = [Math.PI * 0.68, Math.PI, -Math.PI * 0.68];
    const rightAngles = [Math.PI * 0.32, 0, -Math.PI * 0.32];
    const renderBoom = (ang: number, idx: number) => {
      const r = 1.95;
      const mx = Math.cos(ang) * r;
      const mz = Math.sin(ang) * r;
      return (
        <group key={idx}>
          <mesh
            position={[mx * 0.5, 0.05, mz * 0.5]}
            rotation={[0, -ang, 0]}
            castShadow>
            <boxGeometry args={[r, 0.1, 0.14]} />
            <meshStandardMaterial color={armCol} metalness={0.62} roughness={0.38} />
          </mesh>
          <mesh position={[mx, 0.14, mz]} castShadow>
            <cylinderGeometry args={[0.18, 0.2, 0.16, 10]} />
            <meshStandardMaterial color="#111827" metalness={0.85} roughness={0.28} />
          </mesh>
          <group
            ref={(el) => {
              rotorRefs.current[idx] = el;
            }}
            position={[mx, 0.26, mz]}>
            <mesh>
              <boxGeometry args={[1.65, 0.03, 0.14]} />
              <meshStandardMaterial color="#171717" />
            </mesh>
            <mesh rotation={[0, Math.PI / 2, 0]}>
              <boxGeometry args={[1.65, 0.03, 0.14]} />
              <meshStandardMaterial color="#171717" />
            </mesh>
          </group>
        </group>
      );
    };
    return (
      <group scale={scale}>
        <group name="fuselage">
          <mesh castShadow>
            <cylinderGeometry args={[0.72, 0.86, 0.44, 6]} />
            <meshStandardMaterial
              color={isThermal ? '#ffffff' : '#262b30'}
              roughness={0.44}
              metalness={0.55}
            />
          </mesh>
          {/* Twin LiPo battery bricks mounted on top */}
          <mesh position={[-0.26, 0.34, 0]}>
            <boxGeometry args={[0.42, 0.26, 0.85]} />
            <meshStandardMaterial color="#1d4ed8" roughness={0.42} />
          </mesh>
          <mesh position={[0.26, 0.34, 0]}>
            <boxGeometry args={[0.42, 0.26, 0.85]} />
            <meshStandardMaterial color="#1d4ed8" roughness={0.42} />
          </mesh>
          {/* Underslung steel mortar drop rack (4 finned munitions!) */}
          <mesh position={[0, -0.34, 0]}>
            <boxGeometry args={[1.05, 0.12, 0.92]} />
            <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.35} />
          </mesh>
          {[
            [-0.36, -0.58, -0.22],
            [0.36, -0.58, -0.22],
            [-0.36, -0.58, 0.22],
            [0.36, -0.58, 0.22],
          ].map(([bx, by, bz], bi) =>
            ammoLeft > bi ? (
              <FinnedMortarMunition
                key={bi}
                position={[bx, by, bz]}
                rotation={[0, 0, 0]}
                scale={2.0}
              />
            ) : null,
          )}
          {/* Landing skids */}
          <mesh position={[-0.78, -0.82, 0]}>
            <boxGeometry args={[0.08, 0.08, 1.85]} />
            <meshStandardMaterial color="#1f2937" metalness={0.6} />
          </mesh>
          <mesh position={[0.78, -0.82, 0]}>
            <boxGeometry args={[0.08, 0.08, 1.85]} />
            <meshStandardMaterial color="#1f2937" metalness={0.6} />
          </mesh>
        </group>

        {!hideLeft && (
          <group name="leftWing">
            {leftAngles.map((a, i) => renderBoom(a, i))}
          </group>
        )}
        {!hideRight && (
          <group name="rightWing">
            {rightAngles.map((a, i) => renderBoom(a, i + 3))}
          </group>
        )}
        {!hideTail && (
          <group name="tailSection" position={[0, 0.48, 0.72]}>
            <mesh>
              <cylinderGeometry args={[0.04, 0.04, 0.65, 6]} />
              <meshStandardMaterial color="#111827" />
            </mesh>
            <mesh position={[0, 0.36, 0]}>
              <sphereGeometry args={[0.12, 8, 8]} />
              <meshStandardMaterial color="#38bdf8" />
            </mesh>
          </group>
        )}
        {burning && <OnboardFire position={[0, 0.4, 0]} scale={1.25} />}
      </group>
    );
  }

  // 3) LONG-RANGE STRIKE WING ("Lancet-X" cruciform X-wing aerodynamics)
  if (model === 'lancet_x') {
    const bodyCol = isThermal ? '#ffffff' : burning ? '#47433e' : '#64696e';
    const wingCol = isThermal ? '#e2e8f0' : burning ? '#56514b' : '#737980';
    return (
      <group scale={scale}>
        <group name="fuselage">
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.2, 0.3, 4.2, 10]} />
            <meshStandardMaterial color={bodyCol} roughness={0.38} metalness={0.48} />
          </mesh>
          {/* Nose optical seeker dome */}
          <mesh position={[0, 0, -2.25]}>
            <sphereGeometry args={[0.2, 10, 10]} />
            <meshStandardMaterial color="#0f172a" roughness={0.1} metalness={0.94} />
          </mesh>
        </group>

        {/* Front & Rear X-wing cruciform wings split left/right for realistic breakup */}
        {!hideLeft && (
          <group name="leftWing" position={[-0.95, 0, -0.35]}>
            <mesh rotation={[0, 0.14, 0.72]} castShadow>
              <boxGeometry args={[2.9, 0.08, 0.65]} />
              <meshStandardMaterial color={wingCol} roughness={0.42} metalness={0.38} />
            </mesh>
            <mesh rotation={[0, 0.14, -0.72]} castShadow>
              <boxGeometry args={[2.9, 0.08, 0.65]} />
              <meshStandardMaterial color={wingCol} roughness={0.42} metalness={0.38} />
            </mesh>
          </group>
        )}

        {!hideRight && (
          <group name="rightWing" position={[0.95, 0, -0.35]}>
            <mesh rotation={[0, -0.14, -0.72]} castShadow>
              <boxGeometry args={[2.9, 0.08, 0.65]} />
              <meshStandardMaterial color={wingCol} roughness={0.42} metalness={0.38} />
            </mesh>
            <mesh rotation={[0, -0.14, 0.72]} castShadow>
              <boxGeometry args={[2.9, 0.08, 0.65]} />
              <meshStandardMaterial color={wingCol} roughness={0.42} metalness={0.38} />
            </mesh>
          </group>
        )}

        {!hideTail && (
          <group name="tailSection" position={[0, 0, 1.8]}>
            {/* Smaller cruciform rear tail X-fins */}
            <mesh rotation={[0, 0, 0.78]}>
              <boxGeometry args={[2.35, 0.07, 0.45]} />
              <meshStandardMaterial color="#f59e0b" roughness={0.45} />
            </mesh>
            <mesh rotation={[0, 0, -0.78]}>
              <boxGeometry args={[2.35, 0.07, 0.45]} />
              <meshStandardMaterial color="#f59e0b" roughness={0.45} />
            </mesh>
            <group ref={propRef} position={[0, 0, 0.42]}>
              <mesh>
                <boxGeometry args={[1.25, 0.1, 0.04]} />
                <meshStandardMaterial color="#111827" />
              </mesh>
              <mesh rotation={[0, 0, Math.PI / 2]}>
                <boxGeometry args={[1.25, 0.1, 0.04]} />
                <meshStandardMaterial color="#111827" />
              </mesh>
            </group>
          </group>
        )}

        {burning && <OnboardFire position={[0, 0.2, 0]} scale={0.95} />}
      </group>
    );
  }

  // 4) JET-POWERED CRUISE MISSILE / FAST TARGET DRONE
  if (model === 'cruise_missile') {
    const hullCol = isThermal ? '#ffffff' : burning ? '#3e3a36' : '#57606b';
    return (
      <group scale={scale}>
        <group name="fuselage">
          <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
            <cylinderGeometry args={[0.32, 0.34, 5.4, 12]} />
            <meshStandardMaterial color={hullCol} roughness={0.34} metalness={0.72} />
          </mesh>
          <mesh position={[0, 0, -3.2]} rotation={[-Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.32, 1.1, 12]} />
            <meshStandardMaterial color="#dc2626" roughness={0.38} metalness={0.5} />
          </mesh>
          {/* Dorsal turbojet intake */}
          <mesh position={[0, 0.36, 1.55]} castShadow>
            <boxGeometry args={[0.38, 0.28, 1.6]} />
            <meshStandardMaterial color="#27272a" metalness={0.78} roughness={0.32} />
          </mesh>
          {/* Glowing jet afterburner exhaust cone */}
          <mesh
            ref={afterburnerRef}
            position={[0, 0, 3.35]}
            rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.26, 1.65, 10]} />
            <meshBasicMaterial color="#fb923c" transparent opacity={0.88} toneMapped={false} />
          </mesh>
        </group>

        {!hideLeft && (
          <group name="leftWing" position={[-1.95, 0, 0.35]}>
            <mesh rotation={[0, 0.28, 0]} castShadow>
              <boxGeometry args={[3.5, 0.1, 0.85]} />
              <meshStandardMaterial color={hullCol} roughness={0.38} metalness={0.65} />
            </mesh>
          </group>
        )}

        {!hideRight && (
          <group name="rightWing" position={[1.95, 0, 0.35]}>
            <mesh rotation={[0, -0.28, 0]} castShadow>
              <boxGeometry args={[3.5, 0.1, 0.85]} />
              <meshStandardMaterial color={hullCol} roughness={0.38} metalness={0.65} />
            </mesh>
          </group>
        )}

        {!hideTail && (
          <group name="tailSection" position={[0, 0, 2.35]}>
            <mesh position={[0, 0.65, 0]} castShadow>
              <boxGeometry args={[0.09, 1.15, 0.78]} />
              <meshStandardMaterial color="#b91c1c" roughness={0.42} metalness={0.45} />
            </mesh>
            <mesh position={[-0.78, 0.05, 0.1]}>
              <boxGeometry args={[1.45, 0.08, 0.56]} />
              <meshStandardMaterial color={hullCol} roughness={0.38} metalness={0.65} />
            </mesh>
            <mesh position={[0.78, 0.05, 0.1]}>
              <boxGeometry args={[1.45, 0.08, 0.56]} />
              <meshStandardMaterial color={hullCol} roughness={0.38} metalness={0.65} />
            </mesh>
          </group>
        )}
        {burning && <OnboardFire position={[0, 0.3, 0.5]} scale={1.3} />}
      </group>
    );
  }

  // 5) 7-INCH CARBON FPV QUADCOPTER & 7) HIGH-SPEED INTERCEPTOR FIGHTER FPV
  if (model === 'fpv_carbon' || model === 'interceptor_fpv') {
    const isInterceptor = model === 'interceptor_fpv';
    const frameScale = isInterceptor ? 1.55 : 1.45;
    const armCol = isThermal ? '#ffffff' : '#181a1f';
    const propCol = isInterceptor ? '#0ea5e9' : '#171717';
    return (
      <group scale={scale * frameScale}>
        <group name="fuselage">
          <mesh castShadow>
            <boxGeometry args={[0.48, 0.16, 1.05]} />
            <meshStandardMaterial color={armCol} roughness={0.38} metalness={0.65} />
          </mesh>
          {/* Red anodized standoffs */}
          {[-0.18, 0.18].map((sx, i) => (
            <mesh key={i} position={[sx, 0.08, -0.35]}>
              <cylinderGeometry args={[0.025, 0.025, 0.16, 6]} />
              <meshStandardMaterial color="#b91c1c" metalness={0.85} roughness={0.25} />
            </mesh>
          ))}
          {/* Royal-blue top LiPo battery (twin stacked on Interceptor!) */}
          <mesh position={[0, 0.2, 0.05]} castShadow>
            <boxGeometry args={[0.38, 0.22, 0.68]} />
            <meshStandardMaterial color="#1d4ed8" roughness={0.42} />
          </mesh>
          {isInterceptor && (
            <mesh position={[0, 0.42, 0.08]} castShadow>
              <boxGeometry args={[0.36, 0.18, 0.62]} />
              <meshStandardMaterial color="#0284c7" roughness={0.38} />
            </mesh>
          )}
          {/* Wide black battery strap */}
          <mesh position={[0, 0.22, 0.05]}>
            <boxGeometry args={[0.4, 0.25, 0.15]} />
            <meshStandardMaterial color="#262626" roughness={0.92} />
          </mesh>
          {/* Underslung conical warhead */}
          {!isInterceptor && (
            <mesh position={[0, -0.22, -0.2]} rotation={[-Math.PI / 2, 0, 0]}>
              <coneGeometry args={[0.14, 0.62, 10]} />
              <meshStandardMaterial color="#6e6238" roughness={0.58} metalness={0.36} />
            </mesh>
          )}
          {isInterceptor && (
            <>
              <mesh position={[-0.22, 0.06, 0.56]}>
                <sphereGeometry args={[0.075, 8, 8]} />
                <meshBasicMaterial color="#38bdf8" toneMapped={false} />
              </mesh>
              <mesh position={[0.22, 0.06, 0.56]}>
                <sphereGeometry args={[0.075, 8, 8]} />
                <meshBasicMaterial color="#38bdf8" toneMapped={false} />
              </mesh>
            </>
          )}
        </group>

        {!hideLeft && (
          <group name="leftWing">
            {[
              [-0.85, -0.75, 0],
              [-0.85, 0.75, 1],
            ].map(([mx, mz, ri]) => (
              <group key={ri} position={[mx, 0, mz]}>
                <mesh position={[0.42, 0, -mz * 0.5]} rotation={[0, Math.atan2(mz, -0.85), 0]}>
                  <boxGeometry args={[1.1, 0.06, 0.12]} />
                  <meshStandardMaterial color={armCol} metalness={0.62} />
                </mesh>
                <mesh position={[0, 0.06, 0]}>
                  <cylinderGeometry args={[0.12, 0.12, 0.1, 10]} />
                  <meshStandardMaterial color="#a3a3a3" metalness={0.9} roughness={0.22} />
                </mesh>
                <group
                  ref={(el) => {
                    rotorRefs.current[ri] = el;
                  }}
                  position={[0, 0.14, 0]}>
                  <mesh>
                    <boxGeometry args={[0.92, 0.02, 0.1]} />
                    <meshStandardMaterial color={propCol} />
                  </mesh>
                </group>
              </group>
            ))}
          </group>
        )}

        {!hideRight && (
          <group name="rightWing">
            {[
              [0.85, -0.75, 2],
              [0.85, 0.75, 3],
            ].map(([mx, mz, ri]) => (
              <group key={ri} position={[mx, 0, mz]}>
                <mesh position={[-0.42, 0, -mz * 0.5]} rotation={[0, Math.atan2(mz, 0.85), 0]}>
                  <boxGeometry args={[1.1, 0.06, 0.12]} />
                  <meshStandardMaterial color={armCol} metalness={0.62} />
                </mesh>
                <mesh position={[0, 0.06, 0]}>
                  <cylinderGeometry args={[0.12, 0.12, 0.1, 10]} />
                  <meshStandardMaterial color="#a3a3a3" metalness={0.9} roughness={0.22} />
                </mesh>
                <group
                  ref={(el) => {
                    rotorRefs.current[ri] = el;
                  }}
                  position={[0, 0.14, 0]}>
                  <mesh>
                    <boxGeometry args={[0.92, 0.02, 0.1]} />
                    <meshStandardMaterial color={propCol} />
                  </mesh>
                </group>
              </group>
            ))}
          </group>
        )}

        {!hideTail && (
          <group name="tailSection" position={[0, 0.18, 0.58]} rotation={[-0.4, 0, 0]}>
            <mesh position={[0, 0.16, 0]}>
              <cylinderGeometry args={[0.02, 0.02, 0.34, 6]} />
              <meshStandardMaterial color="#111111" />
            </mesh>
            <mesh position={[0, 0.34, 0]}>
              <cylinderGeometry args={[0.07, 0.06, 0.12, 10]} />
              <meshStandardMaterial color="#111111" />
            </mesh>
          </group>
        )}
        {burning && <OnboardFire position={[0, 0.2, 0]} scale={0.65} />}
      </group>
    );
  }

  // 6) FIXED-WING RECON SCOUT (Orlan / Zala style — high-aspect wings + belly EO/IR optical pod)
  const bodyCol = isThermal ? '#ffffff' : burning ? '#504740' : '#d8dee3';
  const wingCol = isThermal ? '#f1f5f9' : burning ? '#625952' : '#e2e8f0';
  return (
    <group scale={scale}>
      <group name="fuselage">
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow>
          <cylinderGeometry args={[0.28, 0.42, 4.8, 12]} />
          <meshStandardMaterial color={bodyCol} roughness={0.35} metalness={0.4} />
        </mesh>
        <mesh position={[0, 0, -2.75]} rotation={[-Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.28, 0.85, 10]} />
          <meshStandardMaterial color="#334155" roughness={0.35} metalness={0.55} />
        </mesh>
        {/* Belly EO/IR optical reconnaissance camera gimbal pod */}
        <mesh position={[0, -0.36, -1.1]}>
          <sphereGeometry args={[0.26, 10, 8]} />
          <meshStandardMaterial color="#0f172a" roughness={0.18} metalness={0.85} />
        </mesh>
      </group>

      {!hideLeft && (
        <group name="leftWing" position={[-2.9, 0.16, 0.08]}>
          <mesh castShadow>
            <boxGeometry args={[5.4, 0.12, 1.05]} />
            <meshStandardMaterial color={wingCol} roughness={0.38} metalness={0.32} />
          </mesh>
          <mesh position={[-2.1, 0.07, 0]}>
            <boxGeometry args={[0.75, 0.04, 1.02]} />
            <meshStandardMaterial color="#ea580c" roughness={0.48} />
          </mesh>
        </group>
      )}

      {!hideRight && (
        <group name="rightWing" position={[2.9, 0.16, 0.08]}>
          <mesh castShadow>
            <boxGeometry args={[5.4, 0.12, 1.05]} />
            <meshStandardMaterial color={wingCol} roughness={0.38} metalness={0.32} />
          </mesh>
          <mesh position={[2.1, 0.07, 0]}>
            <boxGeometry args={[0.75, 0.04, 1.02]} />
            <meshStandardMaterial color="#ea580c" roughness={0.48} />
          </mesh>
        </group>
      )}

      {!hideTail && (
        <group name="tailSection" position={[0, 0, 2.55]}>
          <mesh position={[-0.72, 0.58, 0.15]} rotation={[0, 0, -0.76]} castShadow>
            <boxGeometry args={[1.95, 0.09, 0.78]} />
            <meshStandardMaterial color={wingCol} roughness={0.38} metalness={0.32} />
          </mesh>
          <mesh position={[0.72, 0.58, 0.15]} rotation={[0, 0, 0.76]} castShadow>
            <boxGeometry args={[1.95, 0.09, 0.78]} />
            <meshStandardMaterial color={wingCol} roughness={0.38} metalness={0.32} />
          </mesh>
          <group ref={propRef} position={[0, 0, 0.5]}>
            <mesh>
              <boxGeometry args={[1.55, 0.12, 0.05]} />
              <meshStandardMaterial color="#1f2937" />
            </mesh>
            <mesh rotation={[0, 0, Math.PI / 2]}>
              <boxGeometry args={[1.55, 0.12, 0.05]} />
              <meshStandardMaterial color="#1f2937" />
            </mesh>
          </group>
        </group>
      )}
      {burning && <OnboardFire position={[0, 0.15, 0.2]} scale={0.95} />}
    </group>
  );
});

/**
 * Detailed 3D Air-Defense SAM & AAA Batteries:
 * - 'patriot': Heavy wheeled launcher trailer w/ angled 4-tube PAC-3 canisters & phased-array radar mast
 * - 'pantsir': 8x8 armored carrier w/ rotating twin 6-missile SAM pods, twin 30mm autocannons & radar dome
 * - 'gepard': Tracked armored flak tank w/ twin 35mm autocannons & spinning search radar dish
 */
export const SamBatteryMesh = React.memo(function SamBatteryMesh({
  type,
  position,
  yaw = 0,
  pitch = 0.45,
  isEnemy = false,
  destroyed = false,
  mats,
}: {
  type: SamBatteryType;
  position: [number, number, number];
  yaw?: number;
  pitch?: number;
  isEnemy?: boolean;
  destroyed?: boolean;
  mats: ReturnType<typeof useSharedMaterials>;
}) {
  const dishRef = useRef<THREE.Group>(null);
  useFrame((_, rawDelta) => {
    if (dishRef.current && !destroyed) {
      dishRef.current.rotation.y += Math.min(rawDelta, 0.05) * 2.2;
    }
  });

  const baseColor = destroyed
    ? '#1f1b18'
    : isEnemy
      ? '#4d3a36'
      : type === 'patriot'
        ? '#58685c'
        : '#3d4c37';

  if (type === 'patriot') {
    return (
      <group position={position}>
        <ContactShadowDisc texture={mats.contactShadow} width={8.5} length={11.5} y={0.04} opacity={0.86} />
        {/* Heavy Outrigger Flatbed Launcher Trailer */}
        <mesh position={[0, 1.05, 0]} castShadow receiveShadow>
          <boxGeometry args={[4.4, 0.9, 8.2]} />
          <meshStandardMaterial color={baseColor} roughness={0.62} metalness={0.55} />
        </mesh>
        {/* 4 Heavy Stabilizer Outriggers */}
        {[
          [-2.8, -3.2],
          [2.8, -3.2],
          [-2.8, 3.2],
          [2.8, 3.2],
        ].map(([ox, oz], i) => (
          <mesh key={i} position={[ox, 0.45, oz]} castShadow>
            <boxGeometry args={[1.4, 0.9, 0.7]} />
            <meshStandardMaterial color="#272b30" metalness={0.65} roughness={0.48} />
          </mesh>
        ))}
        {/* Rotating Angled 4-Tube Patriot PAC-3 Canister Array */}
        <group rotation={[0, yaw, 0]} position={[0, 1.65, 0]}>
          <mesh position={[0, 0.45, 0]} castShadow>
            <cylinderGeometry args={[1.45, 1.65, 0.9, 12]} />
            <meshStandardMaterial color="#374151" metalness={0.72} roughness={0.38} />
          </mesh>
          <group position={[0, 1.25, 0]} rotation={[Math.min(1.05, Math.max(0.2, pitch)), 0, 0]}>
            {[
              [-1.05, 0.55],
              [1.05, 0.55],
              [-1.05, -0.55],
              [1.05, -0.55],
            ].map(([cx, cy], ci) => (
              <mesh key={ci} position={[cx, cy, -0.4]} castShadow>
                <boxGeometry args={[1.35, 1.02, 5.4]} />
                <meshStandardMaterial
                  color={destroyed ? '#221e1a' : isEnemy ? '#5c403c' : '#6c7c6d'}
                  roughness={0.45}
                  metalness={0.65}
                />
              </mesh>
            ))}
          </group>
        </group>
        {/* Adjacent Phased-Array Radar Mast */}
        <group position={[5.6, 0, -1.0]} ref={dishRef}>
          <mesh position={[0, 1.6, 0]} castShadow>
            <boxGeometry args={[2.8, 3.2, 1.8]} />
            <meshStandardMaterial color={baseColor} metalness={0.55} roughness={0.45} />
          </mesh>
          <mesh position={[0, 3.4, -0.85]} rotation={[-0.38, 0, 0]} castShadow>
            <boxGeometry args={[2.6, 2.2, 0.28]} />
            <meshStandardMaterial color="#1e293b" metalness={0.82} roughness={0.28} />
          </mesh>
        </group>
        {destroyed && <OnboardFire position={[0, 2.2, 0]} scale={1.8} />}
      </group>
    );
  }

  if (type === 'pantsir') {
    return (
      <group position={position}>
        <ContactShadowDisc texture={mats.contactShadow} width={5.4} length={10.2} y={0.04} opacity={0.88} />
        {/* 8x8 Armored Wheels */}
        {[-3.0, -1.2, 1.0, 2.8].map((wz, i) => (
          <React.Fragment key={i}>
            <mesh position={[-1.55, 0.65, wz]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.65, 0.65, 0.5, 12]} />
              <meshStandardMaterial color="#18181b" roughness={0.94} />
            </mesh>
            <mesh position={[1.55, 0.65, wz]} rotation={[0, 0, Math.PI / 2]} castShadow>
              <cylinderGeometry args={[0.65, 0.65, 0.5, 12]} />
              <meshStandardMaterial color="#18181b" roughness={0.94} />
            </mesh>
          </React.Fragment>
        ))}
        {/* Heavy 8x8 Carrier Chassis + Armored Cab */}
        <mesh position={[0, 1.35, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.8, 1.1, 8.6]} />
          <meshStandardMaterial color={baseColor} roughness={0.5} metalness={0.62} />
        </mesh>
        <mesh position={[0, 2.35, -3.1]} castShadow>
          <boxGeometry args={[2.65, 1.5, 2.2]} />
          <meshStandardMaterial color={baseColor} roughness={0.48} metalness={0.64} />
        </mesh>
        {/* Rotating Pantsir-S1 Combat Module (2×6 SAM pods + twin 30mm autocannons + tracking radar) */}
        <group rotation={[0, yaw, 0]} position={[0, 2.45, 0.85]}>
          <mesh position={[0, 0.65, 0]} castShadow>
            <boxGeometry args={[2.45, 1.3, 2.55]} />
            <meshStandardMaterial color={baseColor} roughness={0.42} metalness={0.68} />
          </mesh>
          {/* Twin 30mm Autocannons + 6-tube missile packs elevating together */}
          <group position={[0, 0.85, 0]} rotation={[pitch, 0, 0]}>
            {[-1.55, 1.55].map((px, pi) => (
              <group key={pi} position={[px, 0, 0]}>
                {[0, 0.35, -0.35].map((oy, yi) => (
                  <mesh key={yi} position={[0, oy, -0.6]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                    <cylinderGeometry args={[0.14, 0.16, 2.65, 8]} />
                    <meshStandardMaterial color="#272b30" metalness={0.78} roughness={0.34} />
                  </mesh>
                ))}
              </group>
            ))}
            {/* Twin 30mm Autocannon barrels */}
            {[-0.65, 0.65].map((gx, gi) => (
              <mesh key={gi} position={[gx, 0.1, -2.0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
                <cylinderGeometry args={[0.06, 0.085, 3.2, 8]} />
                <meshStandardMaterial color="#111827" metalness={0.9} roughness={0.2} />
              </mesh>
            ))}
          </group>
          {/* Spinning Search Radar Bar */}
          <group ref={dishRef} position={[0, 1.65, 0.7]}>
            <mesh castShadow>
              <boxGeometry args={[2.2, 0.85, 0.32]} />
              <meshStandardMaterial color="#334155" metalness={0.8} roughness={0.32} />
            </mesh>
          </group>
        </group>
        {destroyed && <OnboardFire position={[0, 2.4, 0.8]} scale={1.55} />}
      </group>
    );
  }

  // 'gepard' (Tracked Twin 35mm Flak AAA Turret + Search Radar Dish)
  return (
    <group position={position}>
      <ContactShadowDisc texture={mats.contactShadow} width={6.2} length={8.6} y={0.04} opacity={0.88} />
      {[-1.85, 1.85].map((tx, si) => (
        <mesh key={si} position={[tx, 0.56, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.88, 0.94, 6.4]} />
          <meshStandardMaterial color="#1f2326" roughness={0.9} metalness={0.35} />
        </mesh>
      ))}
      <mesh position={[0, 1.38, 0]} castShadow receiveShadow>
        <boxGeometry args={[3.1, 1.15, 6.2]} />
        <meshStandardMaterial color={baseColor} roughness={0.48} metalness={0.68} />
      </mesh>
      <group rotation={[0, yaw, 0]} position={[0, 2.28, -0.2]}>
        <mesh castShadow>
          <boxGeometry args={[2.45, 1.1, 2.65]} />
          <meshStandardMaterial color={baseColor} roughness={0.42} metalness={0.72} />
        </mesh>
        {/* Twin side-mounted 35mm autocannons */}
        <group position={[0, 0.2, 0]} rotation={[pitch, 0, 0]}>
          {[-1.48, 1.48].map((gx, gi) => (
            <mesh key={gi} position={[gx, 0, -2.0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
              <cylinderGeometry args={[0.075, 0.11, 3.8, 10]} />
              <meshStandardMaterial color="#17191c" metalness={0.88} roughness={0.22} />
            </mesh>
          ))}
        </group>
        {/* Rotating parabolic flak search radar dish */}
        <group ref={dishRef} position={[0, 1.15, 0.85]}>
          <mesh rotation={[0.35, 0, 0]} castShadow>
            <cylinderGeometry args={[1.15, 0.35, 0.38, 12]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.82} roughness={0.3} />
          </mesh>
        </group>
      </group>
      {destroyed && <OnboardFire position={[0, 2.2, 0]} scale={1.45} />}
    </group>
  );
});

/**
 * Detailed 3D Ground Launch Catapult Truck for Mode 3 (Ground-Launched Fixed-Wing UAV Operator).
 * Features armored 6x6 carrier truck + pneumatic angled launch rail!
 */
export const GroundCatapultTruckMesh = React.memo(function GroundCatapultTruckMesh({
  position,
  rotY = 0,
  mats,
}: {
  position: [number, number, number];
  rotY?: number;
  mats: ReturnType<typeof useSharedMaterials>;
}) {
  return (
    <group position={position} rotation={[0, rotY, 0]}>
      <ContactShadowDisc texture={mats.contactShadow} width={5.2} length={9.6} y={0.04} opacity={0.86} />
      {[-2.4, 0.6, 2.6].map((wz, i) => (
        <React.Fragment key={i}>
          <mesh position={[-1.4, 0.62, wz]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.62, 0.62, 0.48, 12]} />
            <meshStandardMaterial color="#18181b" roughness={0.94} />
          </mesh>
          <mesh position={[1.4, 0.62, wz]} rotation={[0, 0, Math.PI / 2]} castShadow>
            <cylinderGeometry args={[0.62, 0.62, 0.48, 12]} />
            <meshStandardMaterial color="#18181b" roughness={0.94} />
          </mesh>
        </React.Fragment>
      ))}
      <mesh position={[0, 1.15, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.55, 0.68, 7.6]} />
        <meshStandardMaterial color="#3c4932" roughness={0.48} metalness={0.62} />
      </mesh>
      <mesh position={[0, 2.25, -2.35]} castShadow>
        <boxGeometry args={[2.4, 1.7, 2.1]} />
        <meshStandardMaterial color="#425036" roughness={0.48} metalness={0.62} />
      </mesh>
      {/* Pneumatic Angled Launch Catapult Rail facing -Z */}
      <group position={[0, 2.95, 0.85]} rotation={[0.38, 0, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.92, 0.24, 6.8]} />
          <meshStandardMaterial color="#64748b" metalness={0.82} roughness={0.32} />
        </mesh>
        <mesh position={[-0.5, 0.16, 0]}>
          <boxGeometry args={[0.14, 0.26, 6.8]} />
          <meshStandardMaterial color="#f59e0b" roughness={0.48} metalness={0.45} />
        </mesh>
        <mesh position={[0.5, 0.16, 0]}>
          <boxGeometry args={[0.14, 0.26, 6.8]} />
          <meshStandardMaterial color="#f59e0b" roughness={0.48} metalness={0.45} />
        </mesh>
      </group>
      {/* Adjacent Support Generator & Folded Radio Mast */}
      <mesh position={[2.8, 0.55, 0.8]} castShadow>
        <boxGeometry args={[1.2, 1.1, 1.6]} />
        <meshStandardMaterial color="#b45309" roughness={0.5} metalness={0.42} />
      </mesh>
    </group>
  );
});

/** Sleek 3D Surface-to-Air Interceptor Missile with glowing rocket motor exhaust plume. */
export const AirDefenseMissileMesh = React.memo(function AirDefenseMissileMesh({
  isEnemy = false,
  heavy = true,
}: {
  isEnemy?: boolean;
  heavy?: boolean;
}) {
  const s = heavy ? 1.0 : 0.72;
  return (
    <group scale={s}>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.16, 0.18, 3.6, 8]} />
        <meshStandardMaterial
          color={isEnemy ? '#fca5a5' : '#f1f5f9'}
          roughness={0.3}
          metalness={0.65}
        />
      </mesh>
      <mesh position={[0, 0, -2.2]} rotation={[-Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.16, 0.85, 8]} />
        <meshStandardMaterial color={isEnemy ? '#ef4444' : '#38bdf8'} roughness={0.35} />
      </mesh>
      {/* Exhaust booster flame */}
      <mesh position={[0, 0, 2.55]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.24, 1.85, 8]} />
        <meshBasicMaterial color={isEnemy ? '#f97316' : '#fef08a'} toneMapped={false} />
      </mesh>
    </group>
  );
});
