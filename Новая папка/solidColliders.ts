import * as THREE from 'three';
import type {RefinerySectorLayout, TownSectorLayout} from './types';

export type SolidColliderKind =
  | 'building_wall'
  | 'building_roof'
  | 'building_floor'
  | 'barrier'
  | 'substation'
  | 'bridge_rail'
  | 'parked_vehicle'
  | 'refinery_tank'
  | 'refinery_tower';

export interface SolidColliderEntry {
  id: number;
  box: THREE.Box3;
  kind: SolidColliderKind;
  scope: 'city' | 'forest' | 'refinery';
  buildingId?: number;
  sectionKey?: string;
  normalHint?: THREE.Vector3;
  isRoof?: boolean;
  barrierIndex?: number;
  mesh?: THREE.Object3D;
}

export interface SolidHitResult {
  entry: SolidColliderEntry;
  point: THREE.Vector3;
  normal: THREE.Vector3;
}

/**
 * Primary global collision array of exact world-space THREE.Box3 bounding boxes
 * for every city building, wall panel, roof slab, concrete barrier, substation transformer,
 * bridge guardrail, and parked vehicle.
 */
export const solidColliders: SolidColliderEntry[] = [];

/**
 * Dedicated persistent array of whole-building THREE.Box3 bounding boxes for Map 2 (City).
 * Guarantees that EVERY building ALWAYS has a solid, world-space Box3 that is NEVER
 * accidentally cleared after loading or when an individual wall panel is carved out.
 */
export const cityBuildingColliders: THREE.Box3[] = [];
export const cityBuildingColliderEntries: SolidColliderEntry[] = [];

// Pre-allocated scratch math objects (zero allocations in 60Hz collision loop)
const _tmpSphere = new THREE.Sphere();
const _tmpRay = new THREE.Ray();
const _tmpDir = new THREE.Vector3();
const _tmpHitPt = new THREE.Vector3();
const _tmpClosest = new THREE.Vector3();
const _tmpCenter = new THREE.Vector3();
const _tmpSize = new THREE.Vector3();
const _tmpDelta = new THREE.Vector3();
const _outPoint = new THREE.Vector3();
const _outNormal = new THREE.Vector3();
let _nextColliderId = 1;

/** Remove all solid colliders (optionally scoped to 'city', 'forest' or 'refinery'). */
export function clearSolidColliders(scope?: 'city' | 'forest' | 'refinery'): void {
  if (!scope) {
    solidColliders.length = 0;
    cityBuildingColliders.length = 0;
    cityBuildingColliderEntries.length = 0;
    return;
  }
  for (let i = solidColliders.length - 1; i >= 0; i--) {
    if (solidColliders[i].scope === scope) {
      solidColliders.splice(i, 1);
    }
  }
  if (scope === 'city') {
    cityBuildingColliders.length = 0;
    cityBuildingColliderEntries.length = 0;
  }
}

/**
 * Synchronously compute exact world-space THREE.Box3 colliders for Map 3 (Industrial Oil Refinery):
 * fuel tanks, distillation towers, flare stack, control buildings, and blast containment walls.
 */
export function populateRefineryCollidersFromLayout(
  refinery: RefinerySectorLayout,
): void {
  clearSolidColliders('refinery');
  for (const tk of refinery.tanks) {
    const r = tk.radius + 0.25;
    solidColliders.push({
      id: _nextColliderId++,
      box: new THREE.Box3(
        new THREE.Vector3(tk.x - r, 0, tk.z - r),
        new THREE.Vector3(tk.x + r, tk.height + 0.8, tk.z + r),
      ),
      kind: 'refinery_tank',
      scope: 'refinery',
      isRoof: true,
      sectionKey: `tank:${tk.id}`,
    });
  }
  for (const tw of refinery.towers) {
    const r = tw.radius + 0.35;
    solidColliders.push({
      id: _nextColliderId++,
      box: new THREE.Box3(
        new THREE.Vector3(tw.x - r, 0, tw.z - r),
        new THREE.Vector3(tw.x + r, tw.height + 0.5, tw.z + r),
      ),
      kind: 'refinery_tower',
      scope: 'refinery',
      sectionKey: `tower:${tw.id}`,
    });
  }
  for (const b of refinery.buildings) {
    const cos = Math.abs(Math.cos(b.rotY));
    const sin = Math.abs(Math.sin(b.rotY));
    const hx = b.width * 0.5 * cos + b.depth * 0.5 * sin + 0.2;
    const hz = b.width * 0.5 * sin + b.depth * 0.5 * cos + 0.2;
    solidColliders.push({
      id: _nextColliderId++,
      box: new THREE.Box3(
        new THREE.Vector3(b.x - hx, 0, b.z - hz),
        new THREE.Vector3(b.x + hx, b.height + 0.3, b.z + hz),
      ),
      kind: 'building_wall',
      scope: 'refinery',
      isRoof: true,
      sectionKey: `refb:${b.id}`,
    });
  }
  for (let i = 0; i < refinery.walls.length; i++) {
    const w = refinery.walls[i];
    const cos = Math.abs(Math.cos(w.rotY));
    const sin = Math.abs(Math.sin(w.rotY));
    const hx = (w.length * 0.5) * cos + 0.55 * sin;
    const hz = (w.length * 0.5) * sin + 0.55 * cos;
    solidColliders.push({
      id: _nextColliderId++,
      box: new THREE.Box3(
        new THREE.Vector3(w.x - hx, 0, w.z - hz),
        new THREE.Vector3(w.x + hx, w.height, w.z + hz),
      ),
      kind: 'barrier',
      scope: 'refinery',
      sectionKey: `refw:${i}`,
    });
  }
}

/**
 * Synchronously compute exact world-space THREE.Box3 for every city building, barrier,
 * substation transformer, and bridge guardrail directly from the Map 2 layout definition.
 * Called immediately on city map load so collisions exist from frame 0.
 */
export function populateCityCollidersFromLayout(
  town: TownSectorLayout,
  forceReset = false,
): void {
  if (forceReset) {
    cityBuildingColliders.length = 0;
    cityBuildingColliderEntries.length = 0;
  }

  const hasSection = (key: string) => {
    for (let j = 0; j < cityBuildingColliderEntries.length; j++) {
      if (cityBuildingColliderEntries[j].sectionKey === key) return true;
    }
    return false;
  };

  // 1) Whole-building exact world-space Box3 for every building in Map 2
  for (let i = 0; i < town.buildings.length; i++) {
    const b = town.buildings[i];
    const key = `${b.id}:whole`;
    if (hasSection(key)) continue;
    // Compute exact rotated AABB extents matching <group position={[b.x, 0.14, b.z]} rotation={[0, b.rotY, 0]}>
    const cos = Math.abs(Math.cos(b.rotY));
    const sin = Math.abs(Math.sin(b.rotY));
    const worldHalfX = (b.width * 0.5) * cos + (b.depth * 0.5) * sin + 0.25;
    const worldHalfZ = (b.width * 0.5) * sin + (b.depth * 0.5) * cos + 0.25;
    const box = new THREE.Box3(
      new THREE.Vector3(b.x - worldHalfX, 0.14, b.z - worldHalfZ),
      new THREE.Vector3(b.x + worldHalfX, 0.14 + b.height + 0.36, b.z + worldHalfZ),
    );
    cityBuildingColliders.push(box);
    cityBuildingColliderEntries.push({
      id: _nextColliderId++,
      box,
      kind: 'building_wall',
      scope: 'city',
      buildingId: b.id,
      sectionKey: key,
    });
  }

  // 2) Concrete roadblocks / Jersey barriers
  for (let i = 0; i < town.barriers.length; i++) {
    const key = `barrier:${i}`;
    if (hasSection(key)) continue;
    const bar = town.barriers[i];
    const cos = Math.abs(Math.cos(bar.rotY));
    const sin = Math.abs(Math.sin(bar.rotY));
    const hx = 0.5 * cos + (bar.length * 0.5) * sin;
    const hz = 0.5 * sin + (bar.length * 0.5) * cos;
    const box = new THREE.Box3(
      new THREE.Vector3(bar.x - hx, 0.08, bar.z - hz),
      new THREE.Vector3(bar.x + hx, 1.22, bar.z + hz),
    );
    cityBuildingColliders.push(box);
    cityBuildingColliderEntries.push({
      id: _nextColliderId++,
      box,
      kind: 'barrier',
      scope: 'city',
      barrierIndex: i,
      sectionKey: key,
    });
  }

  // 3) Power substation transformer blocks
  if (town.substation) {
    const sub = town.substation;
    const txOffsets = [-32, 0, 32];
    for (let i = 0; i < txOffsets.length; i++) {
      const key = `sub-tr-${i}`;
      if (hasSection(key)) continue;
      const tx = sub.x + txOffsets[i];
      const tz = sub.z - 18;
      const box = new THREE.Box3(
        new THREE.Vector3(tx - 6.8, 0.14, tz - 4.4),
        new THREE.Vector3(tx + 6.8, 6.8, tz + 4.4),
      );
      cityBuildingColliders.push(box);
      cityBuildingColliderEntries.push({
        id: _nextColliderId++,
        box,
        kind: 'substation',
        scope: 'city',
        sectionKey: key,
      });
    }
  }
}

/**
 * Update (or push) a whole city building's exact world-space THREE.Box3 after setting its
 * final (x, y, z) position, rotation, and scale — explicitly calling `updateMatrixWorld(true)`
 * BEFORE `new THREE.Box3().setFromObject(buildingMesh)`.
 */
export function syncCityBuildingMeshBox(
  buildingId: number,
  buildingMesh: THREE.Object3D,
): THREE.Box3 | null {
  // Force full parent-to-child world matrix update before reading bounding box!
  if (buildingMesh.parent) {
    buildingMesh.parent.updateMatrixWorld(true);
  }
  buildingMesh.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(buildingMesh);
  if (
    box.isEmpty() ||
    !Number.isFinite(box.min.x) ||
    !Number.isFinite(box.min.y) ||
    !Number.isFinite(box.min.z) ||
    !Number.isFinite(box.max.x) ||
    !Number.isFinite(box.max.y) ||
    !Number.isFinite(box.max.z)
  ) {
    return null;
  }

  for (let i = 0; i < cityBuildingColliderEntries.length; i++) {
    const entry = cityBuildingColliderEntries[i];
    if (entry.buildingId === buildingId && entry.sectionKey === `${buildingId}:whole`) {
      entry.box.copy(box);
      entry.mesh = buildingMesh;
      if (cityBuildingColliders[i]) {
        cityBuildingColliders[i].copy(box);
      }
      return entry.box;
    }
  }

  cityBuildingColliders.push(box);
  cityBuildingColliderEntries.push({
    id: _nextColliderId++,
    box,
    kind: 'building_wall',
    scope: 'city',
    buildingId,
    sectionKey: `${buildingId}:whole`,
    mesh: buildingMesh,
  });
  return box;
}

/**
 * Compute exact world-space THREE.Box3 from a spawned Three.js mesh/group
 * and register it into the global `solidColliders` array.
 */
export function registerSolidColliderFromObject(
  obj: THREE.Object3D,
  meta: Omit<SolidColliderEntry, 'id' | 'box' | 'mesh'>,
): SolidColliderEntry | null {
  // Explicitly force world matrix refresh from ancestors down through all children
  if (obj.parent) {
    obj.parent.updateWorldMatrix(true, false);
  }
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return null;
  if (
    !Number.isFinite(box.min.x) ||
    !Number.isFinite(box.min.y) ||
    !Number.isFinite(box.min.z) ||
    !Number.isFinite(box.max.x) ||
    !Number.isFinite(box.max.y) ||
    !Number.isFinite(box.max.z)
  ) {
    return null;
  }
  const entry: SolidColliderEntry = {
    id: _nextColliderId++,
    box,
    mesh: obj,
    ...meta,
  };
  solidColliders.push(entry);
  return entry;
}

/** Remove a specific collider entry (e.g. when a wall panel is carved out or barrier shatters). */
export function removeSolidCollider(entry: SolidColliderEntry | null | undefined): void {
  if (!entry) return;
  const idx = solidColliders.indexOf(entry);
  if (idx >= 0) solidColliders.splice(idx, 1);
}

/** Remove detailed wall-panel colliders matching a building's carved sectionKey (keeps whole-building fallback solid!). */
export function removeSolidCollidersBySection(buildingId: number, sectionKey: string): void {
  for (let i = solidColliders.length - 1; i >= 0; i--) {
    const c = solidColliders[i];
    if (c.buildingId === buildingId && c.sectionKey === sectionKey) {
      solidColliders.splice(i, 1);
    }
  }
}

/** Remove all colliders belonging to a shattered concrete barrier index. */
export function removeSolidCollidersByBarrier(barrierIndex: number): void {
  for (let i = solidColliders.length - 1; i >= 0; i--) {
    if (solidColliders[i].barrierIndex === barrierIndex) {
      solidColliders.splice(i, 1);
    }
  }
  for (let i = cityBuildingColliderEntries.length - 1; i >= 0; i--) {
    if (cityBuildingColliderEntries[i].barrierIndex === barrierIndex) {
      cityBuildingColliderEntries.splice(i, 1);
      cityBuildingColliders.splice(i, 1);
    }
  }
}

/** Compute an outward unit surface normal pointing out of the nearest face of `box` from `pt`. */
function computeBoxFaceNormal(box: THREE.Box3, pt: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  box.getCenter(_tmpCenter);
  box.getSize(_tmpSize);
  const hx = Math.max(0.05, _tmpSize.x * 0.5);
  const hy = Math.max(0.05, _tmpSize.y * 0.5);
  const hz = Math.max(0.05, _tmpSize.z * 0.5);
  const dx = (pt.x - _tmpCenter.x) / hx;
  const dy = (pt.y - _tmpCenter.y) / hy;
  const dz = (pt.z - _tmpCenter.z) / hz;
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const az = Math.abs(dz);
  if (ay >= ax && ay >= az) {
    out.set(0, dy >= 0 ? 1 : -1, 0);
  } else if (ax >= az) {
    out.set(dx >= 0 ? 1 : -1, 0, 0);
  } else {
    out.set(0, 0, dz >= 0 ? 1 : -1);
  }
  return out;
}

/** Check a single collider list against sphere, nose point, and swept movement ray. */
function testColliderList(
  list: SolidColliderEntry[],
  dronePos: THREE.Vector3,
  droneRadius: number,
  nosePos: THREE.Vector3 | undefined,
  prevPos: THREE.Vector3 | undefined,
  segLen: number,
  ignoreRoofTouch: boolean,
  onlyKinds: SolidColliderKind[] | undefined,
  bestState: {entry: SolidColliderEntry | null; distSq: number},
): void {
  _tmpSphere.center.copy(dronePos);
  _tmpSphere.radius = droneRadius;

  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (onlyKinds && !onlyKinds.includes(entry.kind)) continue;
    const box = entry.box;

    // 1) Mandatory direct sphere intersection + point & nose warhead checks
    let hit =
      box.intersectsSphere(_tmpSphere) ||
      box.containsPoint(dronePos) ||
      (nosePos ? box.containsPoint(nosePos) : false);

    let candidateDistSq = 0;
    if (hit) {
      box.clampPoint(dronePos, _tmpClosest);
      candidateDistSq = prevPos
        ? prevPos.distanceToSquared(_tmpClosest)
        : dronePos.distanceToSquared(_tmpClosest);
    } else if (segLen > 1e-4) {
      // 2) Swept ray test prevents fast kamikaze drones / missiles from tunneling through walls
      const hitPt = _tmpRay.intersectBox(box, _tmpHitPt);
      if (hitPt) {
        const dSq = prevPos!.distanceToSquared(hitPt);
        if (dSq <= (segLen + droneRadius) * (segLen + droneRadius)) {
          hit = true;
          _tmpClosest.copy(hitPt);
          candidateDistSq = dSq;
        }
      }
    }

    if (!hit) continue;

    // Allow gentle rooftop ambush landing when explicitly requested & approaching top surface from above
    if (
      ignoreRoofTouch &&
      (entry.isRoof || entry.kind === 'building_roof' || entry.kind === 'building_wall') &&
      prevPos &&
      prevPos.y >= box.max.y - 0.35
    ) {
      continue;
    }

    if (candidateDistSq < bestState.distSq) {
      bestState.distSq = candidateDistSq;
      bestState.entry = entry;
      _outPoint.copy(_tmpClosest);
      if (entry.normalHint) {
        _outNormal.copy(entry.normalHint);
      } else {
        computeBoxFaceNormal(box, _tmpClosest, _outNormal);
      }
    }
  }
}

/**
 * Check a drone/aircraft position, bounding sphere (`box.intersectsSphere`), nose warhead point,
 * AND swept movement segment against EVERY exact THREE.Box3 in BOTH:
 * - `cityBuildingColliderEntries` (guaranteed persistent whole-building Box3s)
 * - `solidColliders` (detailed wall panels, roofs, substation, barriers, bridge guardrails, parked cars)
 */
export function checkSolidCollidersHit(
  dronePos: THREE.Vector3,
  droneRadius: number,
  nosePos?: THREE.Vector3,
  prevPos?: THREE.Vector3,
  options?: {
    ignoreRoofTouch?: boolean;
    onlyKinds?: SolidColliderKind[];
  },
): SolidHitResult | null {
  if (solidColliders.length === 0 && cityBuildingColliderEntries.length === 0) {
    return null;
  }

  let segLen = 0;
  if (prevPos) {
    _tmpDelta.subVectors(dronePos, prevPos);
    segLen = _tmpDelta.length();
    if (segLen > 1e-4) {
      _tmpRay.origin.copy(prevPos);
      _tmpDir.copy(_tmpDelta).divideScalar(segLen);
      _tmpRay.direction.copy(_tmpDir);
    }
  }

  const bestState: {entry: SolidColliderEntry | null; distSq: number} = {
    entry: null,
    distSq: Infinity,
  };
  const ignoreRoof = Boolean(options?.ignoreRoofTouch);

  // Check detailed panel/roof/barrier colliders first
  testColliderList(
    solidColliders,
    dronePos,
    droneRadius,
    nosePos,
    prevPos,
    segLen,
    ignoreRoof,
    options?.onlyKinds,
    bestState,
  );
  // ALWAYS also check persistent whole-building THREE.Box3 array so zero buildings can ever be passed through!
  testColliderList(
    cityBuildingColliderEntries,
    dronePos,
    droneRadius,
    nosePos,
    prevPos,
    segLen,
    ignoreRoof,
    options?.onlyKinds,
    bestState,
  );

  if (!bestState.entry) return null;
  return {
    entry: bestState.entry,
    point: _outPoint.clone(),
    normal: _outNormal.clone(),
  };
}

function pushOutInfantryFromList(
  list: SolidColliderEntry[],
  pos: {x: number; y: number; z: number},
  footY: number,
  headY: number,
  radius: number,
): void {
  for (let i = 0; i < list.length; i++) {
    const entry = list[i];
    if (entry.kind === 'building_roof' || entry.kind === 'building_floor') continue;
    const box = entry.box;
    if (headY <= box.min.y + 0.05 || footY >= box.max.y - 0.05) continue;

    const closestX = THREE.MathUtils.clamp(pos.x, box.min.x, box.max.x);
    const closestZ = THREE.MathUtils.clamp(pos.z, box.min.z, box.max.z);
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const dSq = dx * dx + dz * dz;
    if (dSq >= radius * radius) continue;

    if (dSq > 1e-6) {
      const d = Math.sqrt(dSq);
      const push = radius - d;
      pos.x += (dx / d) * push;
      pos.z += (dz / d) * push;
    } else {
      const penLeft = Math.abs(pos.x - box.min.x);
      const penRight = Math.abs(box.max.x - pos.x);
      const penFront = Math.abs(pos.z - box.min.z);
      const penBack = Math.abs(box.max.z - pos.z);
      const minPen = Math.min(penLeft, penRight, penFront, penBack);
      if (minPen === penLeft) pos.x = box.min.x - radius;
      else if (minPen === penRight) pos.x = box.max.x + radius;
      else if (minPen === penFront) pos.z = box.min.z - radius;
      else pos.z = box.max.z + radius;
    }
  }
}

/**
 * Push a walking infantry cylinder (x, z, footY..headY, radius) cleanly outside all
 * city building Box3s and solid wall/barrier colliders.
 */
export function resolveInfantrySolidCollision(
  pos: {x: number; y: number; z: number},
  footY: number,
  headY: number,
  radius = 0.55,
): void {
  pushOutInfantryFromList(cityBuildingColliderEntries, pos, footY, headY, radius);
  pushOutInfantryFromList(solidColliders, pos, footY, headY, radius);
}

/** Check if a 3D segment (bullet / LOS ray) intersects any solid collider Box3. */
export function segmentHitsSolidColliders(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): SolidHitResult | null {
  if (solidColliders.length === 0 && cityBuildingColliderEntries.length === 0) {
    return null;
  }
  _tmpRay.origin.set(ax, ay, az);
  _tmpDelta.set(bx - ax, by - ay, bz - az);
  const segLen = _tmpDelta.length();
  if (segLen < 1e-5) return null;
  _tmpRay.direction.copy(_tmpDelta).divideScalar(segLen);

  let bestEntry: SolidColliderEntry | null = null;
  let bestDistSq = segLen * segLen;

  const scan = (list: SolidColliderEntry[]) => {
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      const hitPt = _tmpRay.intersectBox(entry.box, _tmpHitPt);
      if (!hitPt) continue;
      const dSq = _tmpRay.origin.distanceToSquared(hitPt);
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        bestEntry = entry;
        _outPoint.copy(hitPt);
        computeBoxFaceNormal(entry.box, hitPt, _outNormal);
      }
    }
  };
  scan(solidColliders);
  scan(cityBuildingColliderEntries);

  if (!bestEntry) return null;
  return {
    entry: bestEntry,
    point: _outPoint.clone(),
    normal: _outNormal.clone(),
  };
}

/** Compute exact world-space roof height directly underneath (x, z) from registered Box3 colliders. */
export function sampleSolidRoofHeight(x: number, y: number, z: number): number | null {
  let highest: number | null = null;
  const scan = (list: SolidColliderEntry[]) => {
    for (let i = 0; i < list.length; i++) {
      const entry = list[i];
      if (!entry.isRoof && entry.kind !== 'building_roof' && entry.kind !== 'building_wall') {
        continue;
      }
      if (entry.kind === 'building_wall' && entry.sectionKey && !entry.sectionKey.endsWith(':whole')) {
        continue;
      }
      const box = entry.box;
      if (x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z) {
        if (y >= box.max.y - 1.8) {
          if (highest === null || box.max.y > highest) {
            highest = box.max.y;
          }
        }
      }
    }
  };
  scan(solidColliders);
  scan(cityBuildingColliderEntries);
  return highest;
}
