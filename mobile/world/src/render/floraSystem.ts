import * as THREE from 'three';

import {
  FLORA_CATALOG,
  FLORA_SPECIES_IDS,
  isCoralSpecies,
  type FloraSeason,
  type FloraSpeciesId,
} from '../flora';
import { isFloraSpeciesId, MAX_FLORA_STANDS } from '../sim/flora';
import type { FloraStand } from '../sim/types';
import {
  computeFloraFoliageTint,
  computeSubpartIntensityTint,
  getFloraPrototype,
  type FloraPrototype,
} from './floraPrototypes';
import { RENDER_HORIZONTAL_SCALE, WORLD } from './palette';
import { createTerrainField, type TerrainField } from './terrain';

const FLOATING_AQUATIC_SPECIES = new Set<FloraSpeciesId>([
  'white_water_lily',
  'sacred_lotus',
  'common_duckweed',
]);

const SUBMERGED_AQUATIC_SPECIES = new Set<FloraSpeciesId>([
  'rigid_hornwort',
  'staghorn_coral',
  'brain_coral',
  'giant_kelp',
  'eelgrass',
]);

const EMERGENT_WETLAND_SPECIES = new Set<FloraSpeciesId>([
  'common_reed',
  'broadleaf_cattail',
  'japanese_iris',
  'lesser_pond_sedge',
]);

export type StandPlacementSnapshot = {
  id: string;
  speciesId: FloraSpeciesId;
  rx: number;
  rz: number;
  elevation: number;
  waterLevel: number;
  scaledHeight: number;
  worldPos: THREE.Vector3;
  radialNormal: THREE.Vector3;
  upAxisWorld: THREE.Vector3;
  growthScale: number;
  health: number;
  season: FloraSeason;
  foliageVisible: boolean;
  blossomVisible: boolean;
  fruitVisible: boolean;
  foliageColorHex: number;
};

type TrackedStand = {
  id: string;
  speciesId: FloraSpeciesId;
  gridX: number;
  gridY: number;
  rx: number;
  rz: number;
  yaw: number;
  jitterScale: number;
  swayPhase: number;
  spawnBlend: number;
  senescing: boolean;
  targetGrowth: number;
  displayGrowth: number;
  targetHealth: number;
  displayHealth: number;
  targetFlowering: number;
  displayFlowering: number;
  targetFruiting: number;
  displayFruiting: number;
  targetBleaching: number;
  displayBleaching: number;
  elevation: number;
  foliageVisible: boolean;
  blossomVisible: boolean;
  fruitVisible: boolean;
  foliageColorHex: number;
};

type SpeciesBucket = {
  proto: FloraPrototype;
  capacity: number;
  structureMesh: THREE.InstancedMesh | null;
  foliageMesh: THREE.InstancedMesh | null;
  blossomMesh: THREE.InstancedMesh | null;
  fruitMesh: THREE.InstancedMesh | null;
};

export type FloraRenderSystem = {
  group: THREE.Group;
  maxStands: number;
  terrain: TerrainField;
  syncStands: (
    stands: readonly FloraStand[],
    options?: { season?: FloraSeason; immediate?: boolean },
  ) => void;
  update: (dt: number, elapsedTime: number, reduceMotion: boolean) => void;
  getVisibleStandCount: (speciesId?: FloraSpeciesId) => number;
  getActiveSpeciesIds: () => FloraSpeciesId[];
  getStandPlacement: (id: string) => StandPlacementSnapshot | undefined;
  dispose: () => void;
};

function hashStandId(id: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function createFloraSystem(options?: {
  seed?: number;
  terrain?: TerrainField;
  maxStands?: number;
}): FloraRenderSystem {
  const seed = options?.seed ?? 20261128;
  const maxStands = options?.maxStands ?? MAX_FLORA_STANDS;
  const terrain =
    options?.terrain ??
    createTerrainField(seed, undefined, WORLD.sphereRadius, WORLD.worldRadius);

  const group = new THREE.Group();
  group.name = 'flora';

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    flatShading: true,
    roughness: 0.89,
    metalness: 0.02,
  });
  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    flatShading: true,
    roughness: 0.81,
    metalness: 0.02,
  });
  const waxyFoliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    flatShading: true,
    roughness: 0.62,
    metalness: 0.03,
  });
  const blossomMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    flatShading: true,
    roughness: 0.68,
    metalness: 0.02,
  });
  const fruitMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    flatShading: true,
    roughness: 0.75,
    metalness: 0.02,
  });

  const buckets = new Map<FloraSpeciesId, SpeciesBucket>();
  const activeStands = new Map<string, TrackedStand>();
  let currentSeason: FloraSeason = 'spring';
  let needsMatrixUpload = false;
  let hasSyncedOnce = false;
  let lastElapsedTime = 0;

  const upAxis = new THREE.Vector3(0, 1, 0);
  const scratchPos = new THREE.Vector3();
  const scratchNormal = new THREE.Vector3();
  const alignQuat = new THREE.Quaternion();
  const yawQuat = new THREE.Quaternion();
  const tiltQuat = new THREE.Quaternion();
  const baseQuat = new THREE.Quaternion();
  const subQuat = new THREE.Quaternion();
  const scratchScale = new THREE.Vector3();
  const scratchOffset = new THREE.Vector3();
  const scratchMat = new THREE.Matrix4();
  const scratchColor = new THREE.Color();
  const whiteColor = new THREE.Color(0xffffff);

  function ensureBucket(speciesId: FloraSpeciesId, minCapacity: number): SpeciesBucket {
    const existing = buckets.get(speciesId);
    if (existing && existing.capacity >= minCapacity) {
      return existing;
    }

    const proto = existing?.proto ?? getFloraPrototype(speciesId);
    const capacity = Math.min(
      maxStands,
      Math.max(16, minCapacity, existing ? existing.capacity * 2 : 24),
    );

    if (existing) {
      for (const m of [
        existing.structureMesh,
        existing.foliageMesh,
        existing.blossomMesh,
        existing.fruitMesh,
      ]) {
        if (m) {
          group.remove(m);
          m.dispose();
        }
      }
    }

    const makeInstanced = (
      geo: THREE.BufferGeometry | null,
      mat: THREE.MeshStandardMaterial,
      suffix: string,
      tinted: boolean,
    ): THREE.InstancedMesh | null => {
      if (!geo) return null;
      const mesh = new THREE.InstancedMesh(geo, mat, capacity);
      mesh.name = `flora:${speciesId}:${suffix}`;
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      if (tinted) {
        for (let i = 0; i < capacity; i += 1) {
          mesh.setColorAt(i, whiteColor);
        }
      }
      group.add(mesh);
      return mesh;
    };

    const next: SpeciesBucket = {
      proto,
      capacity,
      structureMesh: makeInstanced(proto.structureGeo, barkMat, 'structure', false),
      foliageMesh: makeInstanced(
        proto.foliageGeo,
        proto.waxy ? waxyFoliageMat : foliageMat,
        'foliage',
        true,
      ),
      blossomMesh: makeInstanced(proto.blossomGeo, blossomMat, 'blossom', true),
      fruitMesh: makeInstanced(proto.fruitGeo, fruitMat, 'fruit', true),
    };

    buckets.set(speciesId, next);
    return next;
  }

  function resolveStandCoordsAndElevation(
    stand: TrackedStand,
    growthScale: number,
    elapsedTime: number,
    reduceMotion: boolean,
  ): { rx: number; rz: number; elevation: number; valid: boolean } {
    const simGrid = terrain.getSimGrid();
    if (
      stand.gridX >= 0 &&
      stand.gridX < simGrid.width &&
      stand.gridY >= 0 &&
      stand.gridY < simGrid.height
    ) {
      const tile = simGrid.tiles[stand.gridY * simGrid.width + stand.gridX];
      if (tile && tile.biome === 'lava') {
        return { rx: stand.rx, rz: stand.rz, elevation: 0, valid: false };
      }
      if (tile && tile.biome === 'snow_peak' && !stand.senescing) {
        return { rx: stand.rx, rz: stand.rz, elevation: 0, valid: false };
      }
    }

    let rx = stand.rx;
    let rz = stand.rz;
    let sample = terrain.sample(rx, rz);

    if (
      sample.biome === 'lava' ||
      sample.lavaIntensity >= 0.32 ||
      (sample.biome === 'snow_peak' && !stand.senescing)
    ) {
      return { rx, rz, elevation: 0, valid: false };
    }

    const spec = FLORA_CATALOG[stand.speciesId];
    const scaledHeight = spec.worldRenderScale * growthScale;

    if (FLOATING_AQUATIC_SPECIES.has(stand.speciesId)) {
      if (sample.height > terrain.waterLevel - 0.01) {
        const tile = simGrid.tiles[stand.gridY * simGrid.width + stand.gridX];
        if (tile) {
          rx = tile.x * RENDER_HORIZONTAL_SCALE;
          rz = tile.z * RENDER_HORIZONTAL_SCALE;
          sample = terrain.sample(rx, rz);
        }
      }
      const wave = reduceMotion
        ? 0
        : Math.sin(rx * 0.42 + elapsedTime * 1.85) *
          Math.cos(rz * 0.38 - elapsedTime * 1.45) *
          0.018;
      return {
        rx,
        rz,
        elevation: terrain.waterLevel + 0.026 + wave,
        valid: sample.biome !== 'lava',
      };
    }

    if (SUBMERGED_AQUATIC_SPECIES.has(stand.speciesId)) {
      if (sample.height > terrain.waterLevel - 0.06) {
        const tile = simGrid.tiles[stand.gridY * simGrid.width + stand.gridX];
        if (tile) {
          rx = tile.x * RENDER_HORIZONTAL_SCALE;
          rz = tile.z * RENDER_HORIZONTAL_SCALE;
          sample = terrain.sample(rx, rz);
        }
      }
      const maxBase = terrain.waterLevel - scaledHeight - 0.06;
      const bedBase = sample.height + 0.04;
      const depthFloor = stand.speciesId === 'giant_kelp' ? 2.6 : 1.35;
      const elevation = Math.min(maxBase, Math.max(bedBase, terrain.waterLevel - depthFloor));
      return { rx, rz, elevation, valid: elevation < terrain.waterLevel - 0.08 };
    }

    if (EMERGENT_WETLAND_SPECIES.has(stand.speciesId)) {
      const elevation =
        sample.height >= terrain.waterLevel
          ? sample.height - 0.02
          : Math.max(sample.height, terrain.waterLevel - scaledHeight * 0.35);
      return { rx, rz, elevation, valid: true };
    }

    const elevation = Math.max(terrain.waterLevel - 0.01, sample.height - 0.03);
    return { rx, rz, elevation, valid: true };
  }

  function uploadInstances(elapsedTime: number, reduceMotion: boolean): void {
    const grouped = new Map<FloraSpeciesId, TrackedStand[]>();

    for (const [id, stand] of [...activeStands.entries()]) {
      const growthScale =
        (0.22 + 0.78 * stand.displayGrowth) *
        stand.jitterScale *
        stand.spawnBlend;
      const resolved = resolveStandCoordsAndElevation(
        stand,
        growthScale,
        elapsedTime,
        reduceMotion,
      );
      if (!resolved.valid) {
        // Burn/clear encroached lava stands immediately without visual orphans.
        activeStands.delete(id);
        continue;
      }
      stand.rx = resolved.rx;
      stand.rz = resolved.rz;
      stand.elevation = resolved.elevation;

      const list = grouped.get(stand.speciesId);
      if (list) list.push(stand);
      else grouped.set(stand.speciesId, [stand]);
    }

    // Hide any previously allocated species bucket that now has 0 stands.
    for (const [speciesId, bucket] of buckets.entries()) {
      if (!grouped.has(speciesId)) {
        for (const m of [
          bucket.structureMesh,
          bucket.foliageMesh,
          bucket.blossomMesh,
          bucket.fruitMesh,
        ]) {
          if (m) {
            m.count = 0;
            m.visible = false;
          }
        }
      }
    }

    for (const [speciesId, list] of grouped.entries()) {
      const bucket = ensureBucket(speciesId, list.length);
      const { proto } = bucket;
      const { spec } = proto;

      let structureIdx = 0;
      let foliageIdx = 0;
      let blossomIdx = 0;
      let fruitIdx = 0;

      const winterBare =
        currentSeason === 'winter' && spec.leafPersistence === 'deciduous';
      const winterCompact =
        currentSeason === 'winter' && spec.leafPersistence === 'herbaceous_perennial'
          ? 0.48
          : 1;
      const isFloating = FLOATING_AQUATIC_SPECIES.has(speciesId);

      for (let i = 0; i < list.length; i += 1) {
        const stand = list[i]!;
        const growthScale =
          (0.22 + 0.78 * stand.displayGrowth) *
          stand.jitterScale *
          stand.spawnBlend;
        const stress = Math.min(
          1,
          1 - stand.displayHealth + (stand.senescing ? (1 - stand.spawnBlend) * 0.45 : 0),
        );

        terrain.spherePoint(stand.rx, stand.rz, stand.elevation, scratchPos);
        terrain.sphereNormal(stand.rx, stand.rz, scratchNormal);

        alignQuat.setFromUnitVectors(upAxis, scratchNormal);
        yawQuat.setFromAxisAngle(upAxis, stand.yaw);
        baseQuat.copy(alignQuat).multiply(yawQuat);

        if (!reduceMotion && !isFloating && !isCoralSpecies(speciesId)) {
          const swayAmp = SUBMERGED_AQUATIC_SPECIES.has(speciesId) ? 0.042 : 0.016;
          const sway = Math.sin(elapsedTime * 1.4 + stand.swayPhase) * swayAmp;
          tiltQuat.setFromAxisAngle(
            scratchOffset.set(1, 0, 0),
            sway,
          );
          baseQuat.multiply(tiltQuat);
        }

        if (bucket.structureMesh) {
          scratchScale.setScalar(growthScale);
          scratchMat.compose(scratchPos, baseQuat, scratchScale);
          bucket.structureMesh.setMatrixAt(structureIdx++, scratchMat);
        }

        stand.foliageVisible = Boolean(bucket.foliageMesh && !winterBare);
        if (bucket.foliageMesh && !winterBare) {
          subQuat.copy(baseQuat);
          if (stress > 0.02 && !isFloating && !isCoralSpecies(speciesId)) {
            tiltQuat.setFromEuler(
              new THREE.Euler(stress * 0.14, 0, -stress * 0.18),
            );
            subQuat.multiply(tiltQuat);
          }
          const yScale =
            growthScale *
            winterCompact *
            (1 - (isFloating || isCoralSpecies(speciesId) ? 0 : stress * 0.18));
          scratchScale.set(growthScale, yScale, growthScale);
          scratchMat.compose(scratchPos, subQuat, scratchScale);
          bucket.foliageMesh.setMatrixAt(foliageIdx, scratchMat);

          computeFloraFoliageTint(
            spec,
            currentSeason,
            stand.displayHealth,
            scratchColor,
            stand.displayBleaching,
          );
          stand.foliageColorHex = scratchColor.getHex();
          bucket.foliageMesh.setColorAt(foliageIdx, scratchColor);
          foliageIdx += 1;
        }

        const showBlossom = Boolean(
          bucket.blossomMesh &&
            spec.palette.blossom !== null &&
            stand.displayFlowering >= 0.08 &&
            !winterBare,
        );
        stand.blossomVisible = showBlossom;
        if (bucket.blossomMesh && showBlossom) {
          const subScale = 0.45 + 0.55 * Math.min(1, stand.displayFlowering / 0.65);
          scratchOffset
            .copy(proto.blossomCentroid)
            .multiplyScalar(growthScale * (1 - subScale))
            .applyQuaternion(baseQuat)
            .add(scratchPos);
          scratchScale.setScalar(growthScale * subScale);
          scratchMat.compose(scratchOffset, baseQuat, scratchScale);
          bucket.blossomMesh.setMatrixAt(blossomIdx, scratchMat);
          bucket.blossomMesh.setColorAt(
            blossomIdx,
            computeSubpartIntensityTint(stand.displayFlowering, stand.displayHealth, scratchColor),
          );
          blossomIdx += 1;
        }

        const showFruit = Boolean(
          bucket.fruitMesh &&
            spec.palette.fruitSeed !== null &&
            stand.displayFruiting >= 0.08,
        );
        stand.fruitVisible = showFruit;
        if (bucket.fruitMesh && showFruit) {
          const subScale = 0.45 + 0.55 * Math.min(1, stand.displayFruiting / 0.65);
          scratchOffset
            .copy(proto.fruitCentroid)
            .multiplyScalar(growthScale * (1 - subScale))
            .applyQuaternion(baseQuat)
            .add(scratchPos);
          scratchScale.setScalar(growthScale * subScale);
          scratchMat.compose(scratchOffset, baseQuat, scratchScale);
          bucket.fruitMesh.setMatrixAt(fruitIdx, scratchMat);
          bucket.fruitMesh.setColorAt(
            fruitIdx,
            computeSubpartIntensityTint(stand.displayFruiting, stand.displayHealth, scratchColor),
          );
          fruitIdx += 1;
        }
      }

      const finalizeMesh = (
        mesh: THREE.InstancedMesh | null,
        count: number,
        colored: boolean,
      ) => {
        if (!mesh) return;
        mesh.count = count;
        mesh.visible = count > 0;
        if (count > 0) {
          mesh.instanceMatrix.needsUpdate = true;
          if (colored && mesh.instanceColor) {
            mesh.instanceColor.needsUpdate = true;
          }
        }
      };

      finalizeMesh(bucket.structureMesh, structureIdx, false);
      finalizeMesh(bucket.foliageMesh, foliageIdx, true);
      finalizeMesh(bucket.blossomMesh, blossomIdx, true);
      finalizeMesh(bucket.fruitMesh, fruitIdx, true);
    }

    needsMatrixUpload = false;
  }

  const syncStands: FloraRenderSystem['syncStands'] = (stands, syncOpts) => {
    if (syncOpts?.season) {
      currentSeason = syncOpts.season;
    }
    const immediate = (syncOpts?.immediate ?? false) || !hasSyncedOnce;
    hasSyncedOnce = true;

    const seenIds = new Set<string>();
    const limit = Math.min(stands.length, maxStands);

    for (let i = 0; i < limit; i += 1) {
      const s = stands[i]!;
      if (!isFloraSpeciesId(s.speciesId)) continue;
      if (!Number.isFinite(s.health) || s.health <= 0.01) continue;

      seenIds.add(s.id);
      const rx = s.x * RENDER_HORIZONTAL_SCALE;
      const rz = s.z * RENDER_HORIZONTAL_SCALE;
      const clampedGrowth = THREE.MathUtils.clamp(s.growth, 0, 1);
      const clampedHealth = THREE.MathUtils.clamp(s.health, 0, 1);
      const clampedFlowering = THREE.MathUtils.clamp(s.flowering, 0, 1);
      const clampedFruiting = THREE.MathUtils.clamp(s.fruiting, 0, 1);
      const clampedBleaching = THREE.MathUtils.clamp(s.bleaching ?? 0, 0, 1);

      let tracked = activeStands.get(s.id);
      if (!tracked || tracked.speciesId !== s.speciesId) {
        const h = hashStandId(s.id, seed);
        const normA = (h & 0xffff) / 65535;
        const normB = ((h >>> 16) & 0xffff) / 65535;
        tracked = {
          id: s.id,
          speciesId: s.speciesId,
          gridX: s.gridX,
          gridY: s.gridY,
          rx,
          rz,
          yaw: normA * Math.PI * 2,
          jitterScale: 0.92 + normB * 0.16,
          swayPhase: normA * Math.PI * 4,
          spawnBlend: immediate ? 1 : 0.05,
          senescing: false,
          targetGrowth: clampedGrowth,
          displayGrowth: immediate ? clampedGrowth : Math.min(clampedGrowth, 0.06),
          targetHealth: clampedHealth,
          displayHealth: clampedHealth,
          targetFlowering: clampedFlowering,
          displayFlowering: immediate ? clampedFlowering : 0,
          targetFruiting: clampedFruiting,
          displayFruiting: immediate ? clampedFruiting : 0,
          targetBleaching: clampedBleaching,
          displayBleaching: clampedBleaching,
          elevation: 0,
          foliageVisible: true,
          blossomVisible: false,
          fruitVisible: false,
          foliageColorHex: FLORA_CATALOG[s.speciesId].palette.foliagePrimary,
        };
        activeStands.set(s.id, tracked);
      } else {
        tracked.gridX = s.gridX;
        tracked.gridY = s.gridY;
        tracked.rx = rx;
        tracked.rz = rz;
        tracked.senescing = false;
        tracked.targetGrowth = clampedGrowth;
        tracked.targetHealth = clampedHealth;
        tracked.targetFlowering = clampedFlowering;
        tracked.targetFruiting = clampedFruiting;
        tracked.targetBleaching = clampedBleaching;
        if (immediate) {
          tracked.spawnBlend = 1;
          tracked.displayGrowth = tracked.targetGrowth;
          tracked.displayHealth = tracked.targetHealth;
          tracked.displayFlowering = tracked.targetFlowering;
          tracked.displayFruiting = tracked.targetFruiting;
          tracked.displayBleaching = tracked.targetBleaching;
        }
      }
    }

    const simGrid = terrain.getSimGrid();
    for (const [id, tracked] of [...activeStands.entries()]) {
      if (seenIds.has(id)) continue;

      const tile =
        tracked.gridX >= 0 &&
        tracked.gridX < simGrid.width &&
        tracked.gridY >= 0 &&
        tracked.gridY < simGrid.height
          ? simGrid.tiles[tracked.gridY * simGrid.width + tracked.gridX]
          : undefined;
      const onLava = Boolean(tile && tile.biome === 'lava');

      if (immediate || onLava) {
        activeStands.delete(id);
      } else {
        // Senesce smoothly: droop, discolor, and shrink before removal.
        tracked.senescing = true;
        tracked.targetHealth = 0;
        tracked.targetGrowth = 0;
        tracked.targetFlowering = 0;
        tracked.targetFruiting = 0;
      }
    }

    uploadInstances(lastElapsedTime, Boolean(syncOpts?.immediate));
  };

  let animAccum = 0;

  const update: FloraRenderSystem['update'] = (dt, elapsedTime, reduceMotion) => {
    lastElapsedTime = elapsedTime;
    let anyDamped = false;

    for (const [id, stand] of [...activeStands.entries()]) {
      if (reduceMotion) {
        if (stand.senescing) {
          activeStands.delete(id);
          anyDamped = true;
          continue;
        }
        if (
          stand.spawnBlend !== 1 ||
          stand.displayGrowth !== stand.targetGrowth ||
          stand.displayHealth !== stand.targetHealth ||
          stand.displayFlowering !== stand.targetFlowering ||
          stand.displayFruiting !== stand.targetFruiting ||
          stand.displayBleaching !== stand.targetBleaching
        ) {
          stand.spawnBlend = 1;
          stand.displayGrowth = stand.targetGrowth;
          stand.displayHealth = stand.targetHealth;
          stand.displayFlowering = stand.targetFlowering;
          stand.displayFruiting = stand.targetFruiting;
          stand.displayBleaching = stand.targetBleaching;
          anyDamped = true;
        }
        continue;
      }

      const prevBlend = stand.spawnBlend;
      const prevG = stand.displayGrowth;
      const prevH = stand.displayHealth;
      const prevFl = stand.displayFlowering;
      const prevFr = stand.displayFruiting;
      const prevBl = stand.displayBleaching;

      const targetBlend = stand.senescing ? 0 : 1;
      stand.spawnBlend = THREE.MathUtils.damp(prevBlend, targetBlend, 3.2, dt);
      stand.displayGrowth = THREE.MathUtils.damp(prevG, stand.targetGrowth, 3.8, dt);
      stand.displayHealth = THREE.MathUtils.damp(prevH, stand.targetHealth, 3.6, dt);
      stand.displayFlowering = THREE.MathUtils.damp(prevFl, stand.targetFlowering, 4.8, dt);
      stand.displayFruiting = THREE.MathUtils.damp(prevFr, stand.targetFruiting, 4.8, dt);
      stand.displayBleaching = THREE.MathUtils.damp(prevBl, stand.targetBleaching, 2.8, dt);

      if (stand.senescing && stand.spawnBlend <= 0.03) {
        activeStands.delete(id);
        anyDamped = true;
        continue;
      }

      if (
        Math.abs(stand.spawnBlend - prevBlend) > 1e-4 ||
        Math.abs(stand.displayGrowth - prevG) > 1e-4 ||
        Math.abs(stand.displayHealth - prevH) > 1e-4 ||
        Math.abs(stand.displayFlowering - prevFl) > 1e-4 ||
        Math.abs(stand.displayFruiting - prevFr) > 1e-4 ||
        Math.abs(stand.displayBleaching - prevBl) > 1e-4
      ) {
        anyDamped = true;
      }
    }

    if (reduceMotion) {
      if (anyDamped || needsMatrixUpload) {
        uploadInstances(elapsedTime, true);
      }
      return;
    }

    animAccum += dt;
    if (anyDamped || needsMatrixUpload || animAccum >= 0.045) {
      animAccum = 0;
      uploadInstances(elapsedTime, false);
    }
  };

  const getVisibleStandCount = (speciesId?: FloraSpeciesId): number => {
    if (!speciesId) return activeStands.size;
    let count = 0;
    for (const stand of activeStands.values()) {
      if (stand.speciesId === speciesId) count += 1;
    }
    return count;
  };

  const getActiveSpeciesIds = (): FloraSpeciesId[] => {
    const present = new Set<FloraSpeciesId>();
    for (const stand of activeStands.values()) {
      present.add(stand.speciesId);
    }
    return FLORA_SPECIES_IDS.filter((id) => present.has(id));
  };

  const getStandPlacement = (id: string): StandPlacementSnapshot | undefined => {
    const stand = activeStands.get(id);
    if (!stand) return undefined;
    const growthScale =
      (0.22 + 0.78 * stand.displayGrowth) *
      stand.jitterScale *
      stand.spawnBlend;
    const spec = FLORA_CATALOG[stand.speciesId];
    const worldPos = terrain.spherePoint(stand.rx, stand.rz, stand.elevation);
    const radialNormal = terrain.sphereNormal(stand.rx, stand.rz);
    const q = new THREE.Quaternion().setFromUnitVectors(upAxis, radialNormal);
    const upAxisWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize();

    return {
      id: stand.id,
      speciesId: stand.speciesId,
      rx: stand.rx,
      rz: stand.rz,
      elevation: stand.elevation,
      waterLevel: terrain.waterLevel,
      scaledHeight: spec.worldRenderScale * growthScale,
      worldPos,
      radialNormal,
      upAxisWorld,
      growthScale,
      health: stand.displayHealth,
      season: currentSeason,
      foliageVisible: stand.foliageVisible,
      blossomVisible: stand.blossomVisible,
      fruitVisible: stand.fruitVisible,
      foliageColorHex: stand.foliageColorHex,
    };
  };

  const dispose = () => {
    for (const bucket of buckets.values()) {
      for (const m of [
        bucket.structureMesh,
        bucket.foliageMesh,
        bucket.blossomMesh,
        bucket.fruitMesh,
      ]) {
        if (m) m.dispose();
      }
    }
    buckets.clear();
    activeStands.clear();
    barkMat.dispose();
    foliageMat.dispose();
    waxyFoliageMat.dispose();
    blossomMat.dispose();
    fruitMat.dispose();
    group.clear();
  };

  return {
    group,
    maxStands,
    terrain,
    syncStands,
    update,
    getVisibleStandCount,
    getActiveSpeciesIds,
    getStandPlacement,
    dispose,
  };
}
