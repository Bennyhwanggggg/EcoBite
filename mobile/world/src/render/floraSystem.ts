import * as THREE from 'three';

import {
  FLORA_CATALOG,
  FLORA_SPECIES_IDS,
  isCoralSpecies,
  type FloraSeason,
  type FloraSpeciesId,
} from '../flora';
import { groundSupportsFlora } from '../environment/ground';
import type { GroundType } from '../environment/rules';
import {
  ASIAN_TREE_SPECIES,
  AUSTRALIAN_PACK_SPECIES,
  DESERT_PACK_SPECIES,
  FERN_MOSS_SPECIES,
  FLORA_SPECIES_SPECS,
  FLOWER_SPECIES,
  FOOD_PLANT_SPECIES,
  GRASS_BAMBOO_SPECIES,
  isFloraSpeciesId,
  MAX_FLORA_STANDS,
  SHRUB_SPECIES,
  TEMPERATE_TREE_SPECIES,
  TROPICAL_PACK_SPECIES,
} from '../sim/flora';
import type { BiomeType, FloraStand } from '../sim/types';
import {
  computeFloraFoliageTint,
  computeSubpartIntensityTint,
  getFloraPrototype,
  type FloraPrototype,
} from './floraPrototypes';
import { RENDER_HORIZONTAL_SCALE, WORLD } from './palette';
import {
  computeSphereTangentBasis,
  coordsToSphereDirection,
  directionToSpherePoint,
  fibonacciSphereDirection,
  orientOnSphereDirection,
  sphereDirectionToCoords,
} from './sphereMath';
import { createTerrainField, type TerrainField, type TerrainSample } from './terrain';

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
  ux: number;
  uy: number;
  uz: number;
  rx: number;
  rz: number;
  isGlobal: boolean;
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
  /** Cached `sampleAtDirection` so a sway frame does not re-noise the globe. */
  hasSample: boolean;
  sampleRevisionSeen: number;
  cacheUx: number;
  cacheUy: number;
  cacheUz: number;
  cachedHeight: number;
  cachedBiome: BiomeType;
  cachedLava: number;
  cachedGround: GroundType;
  foliageVisible: boolean;
  blossomVisible: boolean;
  fruitVisible: boolean;
  foliageColorHex: number;
};

type GlobalSeedStand = {
  id: string;
  speciesId: FloraSpeciesId;
  ux: number;
  uy: number;
  uz: number;
  rx: number;
  rz: number;
  baseGrowth: number;
  baseFlowering: number;
  baseFruiting: number;
  priority: number;
};

type SpeciesBucket = {
  proto: FloraPrototype;
  capacity: number;
  structureMesh: THREE.InstancedMesh | null;
  foliageMesh: THREE.InstancedMesh | null;
  blossomMesh: THREE.InstancedMesh | null;
  fruitMesh: THREE.InstancedMesh | null;
};

/** Parts of one plant as drawn in the last upload. */
export type FloraDrawnParts = {
  id: string;
  speciesId: FloraSpeciesId;
  /** The species has a crown mesh, so a trunk without foliage is a bare tree. */
  hasCrown: boolean;
  /** On the near cap, where crowns are drawn. Past it a plant keeps only its trunk. */
  nearCap: boolean;
  structure: boolean;
  foliage: boolean;
  blossom: boolean;
  fruit: boolean;
};

/** Plants are drawn on the cap in front of the camera, about 52° wide. */
const FLORA_DRAW_COS = 0.62;
/** Foliage, blossom and fruit are drawn on the near cap. Past it, over the horizon, a plant keeps its trunk. */
const FLORA_DETAIL_COS = 0.84;

/**
 * Season the title preview draws. It follows the world's season, except that
 * winter is drawn as the spring after it: bare trunks behind the title read
 * as a broken world, and the preview carries no label that says it is winter.
 * Every season it returns is one Play draws, so the preview costs no more.
 */
export function showcaseFloraSeason(season: FloraSeason): FloraSeason {
  return season === 'winter' ? 'spring' : season;
}

export type FloraRenderSystem = {
  group: THREE.Group;
  maxStands: number;
  terrain: TerrainField;
  syncStands: (
    stands: readonly FloraStand[],
    options?: { season?: FloraSeason; immediate?: boolean },
  ) => void;
  setViewAnchorNormal: (ux: number, uy: number, uz: number) => void;
  update: (dt: number, elapsedTime: number, reduceMotion: boolean) => void;
  getVisibleStandCount: (speciesId?: FloraSpeciesId) => number;
  /** Count visible stands within a spherical cap (`dot(standDir, capDir) >= cosHalfAngle`) around `(ux, uy, uz)`. */
  getVisibleStandCountInCap: (
    ux: number,
    uy: number,
    uz: number,
    cosHalfAngle?: number,
  ) => number;
  getActiveSpeciesIds: () => FloraSpeciesId[];
  getStandPlacement: (id: string) => StandPlacementSnapshot | undefined;
  /** Parts drawn for each plant on the cap in front of the camera. */
  getDrawnParts: () => FloraDrawnParts[];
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

/** Trees stop below the height where facets start to carry snow. */
const TREELINE_RENDER_HEIGHT = 6.2;
const ALPINE_FLORA_RENDER_HEIGHT = 7.2;

/**
 * Species for a spot on the globe: the biome's usual mix, narrowed to what the
 * ground under it can root. Ash carries only pioneer grass and fern, young
 * scrub has no trees, and nothing is offered for lava, basalt or snow.
 */
export function chooseGlobalFloraSpecies(
  biome: BiomeType,
  ground: GroundType,
  height: number,
  ux: number,
  uy: number,
  uz: number,
  rollA: number,
  rollB: number,
): FloraSpeciesId | null {
  if (ground === 'ash_scree') {
    if (rollA > 0.4) return null;
    return rollB < 0.6 ? 'red_fescue' : 'male_fern';
  }
  // Above the tree line only low plants hold on, and none near the snow.
  if (biome === 'mountain' && height > ALPINE_FLORA_RENDER_HEIGHT) return null;
  const chosen = chooseBiomeFloraSpecies(biome, ux, uy, uz, rollA, rollB);
  if (!chosen) return null;
  const layer = FLORA_SPECIES_SPECS[chosen].layer;
  if (groundSupportsFlora(ground, layer)) {
    return layer === 'canopy' && height > TREELINE_RENDER_HEIGHT ? 'heather' : chosen;
  }
  if (ground === 'pioneer_scrub') return rollB < 0.5 ? 'heather' : 'red_clover';
  if (ground === 'scree') return rollB < 0.5 ? 'male_fern' : null;
  return null;
}

/**
 * The trees and shrubs the globe is planted with: the lists as they were before the food
 * plants joined them. A spot's plant is picked by its place in the list, so a longer list
 * would change the plant at spots all over a planet that already exists. The food plants
 * grow on the home patch, where plants are simulated and can be eaten.
 */
const GLOBE_TREE_SPECIES = TEMPERATE_TREE_SPECIES.filter((id) => !FOOD_PLANT_SPECIES.includes(id));
const GLOBE_SHRUB_SPECIES = SHRUB_SPECIES.filter((id) => !FOOD_PLANT_SPECIES.includes(id));

function chooseBiomeFloraSpecies(
  biome: BiomeType,
  ux: number,
  uy: number,
  uz: number,
  rollA: number,
  rollB: number,
): FloraSpeciesId | null {
  const pick = <T extends FloraSpeciesId>(arr: readonly T[]): T =>
    arr[Math.floor(rollB * arr.length) % arr.length]!;

  switch (biome) {
    case 'coral_reef':
      return rollA < 0.56 ? 'staghorn_coral' : 'brain_coral';
    case 'kelp_forest':
      return rollA < 0.72 ? 'giant_kelp' : 'eelgrass';
    case 'coastal_shelf':
      return rollA < 0.45 ? 'eelgrass' : rollA < 0.7 ? 'giant_kelp' : null;
    case 'water_shallow':
      if (rollA < 0.34) return 'white_water_lily';
      if (rollA < 0.56) return 'sacred_lotus';
      if (rollA < 0.78) return 'common_duckweed';
      return 'rigid_hornwort';
    case 'water_deep':
      return rollA < 0.55 ? 'rigid_hornwort' : null;
    case 'shore':
      if (rollA < 0.55) {
        return pick(['common_reed', 'broadleaf_cattail', 'japanese_iris', 'lesser_pond_sedge']);
      }
      return null;
    case 'forest': {
      if (rollA < 0.62) {
        if (Math.abs(uz) < 0.32 && ux < 0.25) {
          return pick([...TROPICAL_PACK_SPECIES, ...GLOBE_TREE_SPECIES]);
        }
        if (ux > 0.28) {
          return pick([...ASIAN_TREE_SPECIES, ...GLOBE_TREE_SPECIES]);
        }
        if (uy < -0.25 && uz > 0.1) {
          return pick([...AUSTRALIAN_PACK_SPECIES, ...GLOBE_TREE_SPECIES]);
        }
        return pick(GLOBE_TREE_SPECIES);
      }
      if (rollA < 0.82) return pick([...GLOBE_SHRUB_SPECIES, ...FERN_MOSS_SPECIES]);
      return pick([...FLOWER_SPECIES, ...GRASS_BAMBOO_SPECIES]);
    }
    case 'flower_meadow':
      if (rollA < 0.62) return pick(FLOWER_SPECIES);
      if (rollA < 0.86) return pick(GLOBE_SHRUB_SPECIES);
      return pick(GLOBE_TREE_SPECIES);
    case 'grass':
      if (rollA < 0.42) return pick(GRASS_BAMBOO_SPECIES);
      if (rollA < 0.72) return pick(FLOWER_SPECIES);
      if (rollA < 0.9) return pick(GLOBE_SHRUB_SPECIES);
      return pick(uy < -0.2 ? AUSTRALIAN_PACK_SPECIES : GLOBE_TREE_SPECIES);
    case 'mountain':
      if (rollA < 0.55) return pick(['scots_pine', 'japanese_black_pine', 'rowan', 'silver_birch']);
      if (rollA < 0.85) return pick(['heather', 'bilberry', 'male_fern']);
      return null;
    case 'dirt':
      if (rollA < 0.45) return pick(DESERT_PACK_SPECIES);
      return null;
    case 'open_ocean':
    case 'snow_peak':
    case 'lava':
      return null;
  }
}

export function createFloraSystem(options?: {
  seed?: number;
  terrain?: TerrainField;
  maxStands?: number;
  enableGlobalBiosphere?: boolean;
}): FloraRenderSystem {
  const seed = options?.seed ?? 20261128;
  const enableGlobalBiosphere = Boolean(options?.enableGlobalBiosphere);
  const maxStands =
    options?.maxStands ?? (enableGlobalBiosphere ? 4200 : MAX_FLORA_STANDS);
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
  /** Cleared on a full sync (load, restored save, title preview) so the next frame uploads every species before slicing. */
  let floraSliceArmed = false;
  let lastElapsedTime = 0;
  const viewAnchorDir = new THREE.Vector3(0, 1, 0);

  const scratchPos = new THREE.Vector3();
  const scratchDir = new THREE.Vector3();
  const tiltQuat = new THREE.Quaternion();
  const baseQuat = new THREE.Quaternion();
  const subQuat = new THREE.Quaternion();
  const scratchScale = new THREE.Vector3();
  const scratchOffset = new THREE.Vector3();
  const scratchMat = new THREE.Matrix4();
  const scratchColor = new THREE.Color();
  const whiteColor = new THREE.Color(0xffffff);
  const swayEuler = new THREE.Euler();
  const standSample = {
    height: 0,
    biome: 'grass' as TerrainSample['biome'],
    lavaIntensity: 0,
    ground: 'turf' as TerrainSample['ground'],
  };
  const floraSample: TerrainSample = {
    height: 0,
    waterDepth: 0,
    lavaIntensity: 0,
    grassBiomass: 0,
    treeDensity: 0,
    slope: 0,
    biome: 'grass',
    ground: 'turf',
    lavaRing: 0,
  };
  const resolvedOut = {
    ux: 0,
    uy: 0,
    uz: 0,
    rx: 0,
    rz: 0,
    elevation: 0,
    valid: true,
  };

  // 64-Cell Spherical Biosphere Atlas: each cell covers ~13,680 sq ru (matching the 115x115 home patch)
  // and streams ~380 botanical stands into the active camera hemisphere with home-equivalent lush density!
  const GLOBAL_CELL_COUNT = 64;
  const CELL_ACTIVATE_COS = 0.7;
  const CELL_RADIUS_RAD = 0.38;
  const cellCenters: THREE.Vector3[] = [];
  const cellStandCache = new Map<number, GlobalSeedStand[]>();
  const activeCellIds = new Set<number>();
  const cellEast = new THREE.Vector3();
  const cellUp = new THREE.Vector3();
  const cellSouth = new THREE.Vector3();
  let lastFloraStreamAnchor = new THREE.Vector3(0, 1, 0);
  let cachedEcoVigor = {
    validHomeCount: 0,
    meanHealth: 0.9,
    meanGrowth: 0.82,
    meanBleaching: 0,
    activeFraction: 1,
  };

  if (enableGlobalBiosphere) {
    const phase = (seed % 113) * 0.19;
    for (let c = 0; c < GLOBAL_CELL_COUNT; c += 1) {
      cellCenters.push(fibonacciSphereDirection(c, GLOBAL_CELL_COUNT, phase, new THREE.Vector3()));
    }
  }

  function isInsideHomeSimSquare(ux: number, uy: number, uz: number): boolean {
    if (uy <= 0.85) return false;
    const coords = sphereDirectionToCoords(ux, uy, uz, terrain.sphereRadius);
    return Math.max(Math.abs(coords.x), Math.abs(coords.z)) < WORLD.simPatchHalfExtent - 1.5;
  }

  function getOrBuildCellStands(cellIdx: number): GlobalSeedStand[] {
    const hit = cellStandCache.get(cellIdx);
    if (hit) return hit;

    const center = cellCenters[cellIdx]!;
    computeSphereTangentBasis(center.x, center.y, center.z, cellEast, cellUp, cellSouth);
    const standsOut: GlobalSeedStand[] = [];
    const probes = 1100;

    for (let p = 0; p < probes && standsOut.length < 400; p += 1) {
      const h = hashStandId(`cell-flora:${cellIdx}:${p}`, seed);
      const u1 = ((h & 0xffff) + 0.5) / 65536;
      const u2 = (((h >>> 16) & 0xffff) + 0.5) / 65536;
      const rRad = Math.sqrt(u1) * CELL_RADIUS_RAD;
      const ang = u2 * Math.PI * 2;
      const cr = Math.cos(rRad), sr = Math.sin(rRad);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const tx = cellEast.x * ca + cellSouth.x * sa;
      const ty = cellEast.y * ca + cellSouth.y * sa;
      const tz = cellEast.z * ca + cellSouth.z * sa;
      const ux = center.x * cr + tx * sr;
      const uy = center.y * cr + ty * sr;
      const uz = center.z * cr + tz * sr;

      if (isInsideHomeSimSquare(ux, uy, uz)) continue;

      // Voronoi ownership check: keep point only if `cellIdx` is its closest spherical cell -> 0 overlap!
      let closestCell = cellIdx;
      let bestDot = ux * center.x + uy * center.y + uz * center.z;
      for (let other = 0; other < cellCenters.length; other += 1) {
        if (other === cellIdx) continue;
        const oc = cellCenters[other]!;
        const d = ux * oc.x + uy * oc.y + uz * oc.z;
        if (d > bestDot + 1e-6) {
          closestCell = other;
          break;
        }
      }
      if (closestCell !== cellIdx) continue;

      const sample = terrain.sampleAtDirection(ux, uy, uz);
      if (sample.biome === 'lava' || sample.biome === 'snow_peak' || sample.biome === 'open_ocean') {
        continue;
      }
      if (sample.slope > 0.66) continue;

      const h2 = hashStandId(`sp:${cellIdx}:${p}`, seed + 71);
      const rollA = (h2 & 0xffff) / 65535;
      const rollB = ((h2 >>> 16) & 0xffff) / 65535;
      const densityGate =
        sample.biome === 'forest'
          ? 0.90
          : sample.biome === 'flower_meadow' || sample.biome === 'coral_reef' || sample.biome === 'kelp_forest'
            ? 0.84
            : sample.biome === 'grass' || sample.biome === 'water_shallow'
              ? 0.66
              : 0.44;
      if ((((p * 2654435761) ^ cellIdx) >>> 0) / 4294967296 > densityGate) continue;

      const speciesId = chooseGlobalFloraSpecies(
        sample.biome,
        sample.ground,
        sample.height,
        ux,
        uy,
        uz,
        rollA,
        rollB,
      );
      if (!speciesId) continue;

      if (sample.biome === 'shore' && EMERGENT_WETLAND_SPECIES.has(speciesId)) {
        const probeNear = terrain.sampleAtDirection(ux + 0.008, uy, uz - 0.008);
        if (
          probeNear.biome === 'coastal_shelf' ||
          probeNear.biome === 'coral_reef' ||
          probeNear.biome === 'kelp_forest' ||
          probeNear.biome === 'open_ocean'
        ) {
          continue;
        }
      }

      const coords = sphereDirectionToCoords(ux, uy, uz, terrain.sphereRadius);
      standsOut.push({
        id: `globe-flora:${cellIdx}:${p}`,
        speciesId,
        ux,
        uy,
        uz,
        rx: coords.x,
        rz: coords.z,
        baseGrowth: 0.62 + rollA * 0.36,
        baseFlowering: rollB > 0.35 ? 0.42 + rollA * 0.5 : 0,
        baseFruiting: rollA > 0.55 ? 0.35 + rollB * 0.45 : 0,
        priority: ((h2 ^ (h2 >>> 9)) & 0xffff) / 65535,
      });
    }

    cellStandCache.set(cellIdx, standsOut);
    return standsOut;
  }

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

  function rememberStandSample(stand: TrackedStand, sx: number, sy: number, sz: number): void {
    const rev = terrain.sampleRevision;
    if (
      stand.hasSample &&
      stand.sampleRevisionSeen === rev &&
      Math.abs(stand.cacheUx - sx) < 1e-4 &&
      Math.abs(stand.cacheUy - sy) < 1e-4 &&
      Math.abs(stand.cacheUz - sz) < 1e-4
    ) {
      standSample.height = stand.cachedHeight;
      standSample.biome = stand.cachedBiome;
      standSample.lavaIntensity = stand.cachedLava;
      standSample.ground = stand.cachedGround;
      return;
    }
    terrain.fillSampleAtDirection(sx, sy, sz, floraSample);
    stand.hasSample = true;
    stand.sampleRevisionSeen = rev;
    stand.cacheUx = sx;
    stand.cacheUy = sy;
    stand.cacheUz = sz;
    stand.cachedHeight = floraSample.height;
    stand.cachedBiome = floraSample.biome;
    stand.cachedLava = floraSample.lavaIntensity;
    stand.cachedGround = floraSample.ground;
    standSample.height = floraSample.height;
    standSample.biome = floraSample.biome;
    standSample.lavaIntensity = floraSample.lavaIntensity;
    standSample.ground = floraSample.ground;
  }

  function finishStand(
    ux: number,
    uy: number,
    uz: number,
    rx: number,
    rz: number,
    elevation: number,
    valid: boolean,
  ) {
    resolvedOut.ux = ux;
    resolvedOut.uy = uy;
    resolvedOut.uz = uz;
    resolvedOut.rx = rx;
    resolvedOut.rz = rz;
    resolvedOut.elevation = elevation;
    resolvedOut.valid = valid;
    return resolvedOut;
  }

  function resolveStandElevation(
    stand: TrackedStand,
    growthScale: number,
    elapsedTime: number,
    reduceMotion: boolean,
  ): { ux: number; uy: number; uz: number; rx: number; rz: number; elevation: number; valid: boolean } {
    if (!stand.isGlobal) {
      const simGrid = terrain.getSimGrid();
      if (
        stand.gridX >= 0 &&
        stand.gridX < simGrid.width &&
        stand.gridY >= 0 &&
        stand.gridY < simGrid.height
      ) {
        const tile = simGrid.tiles[stand.gridY * simGrid.width + stand.gridX];
        if (tile && tile.biome === 'lava') {
          return finishStand(stand.ux, stand.uy, stand.uz, stand.rx, stand.rz, 0, false);
        }
        if (tile && tile.biome === 'snow_peak' && !stand.senescing) {
          return finishStand(stand.ux, stand.uy, stand.uz, stand.rx, stand.rz, 0, false);
        }
      }
    }

    let ux = stand.ux, uy = stand.uy, uz = stand.uz;
    let rx = stand.rx, rz = stand.rz;
    rememberStandSample(stand, ux, uy, uz);
    const sample = standSample;

    if (
      sample.biome === 'lava' ||
      sample.lavaIntensity >= 0.32 ||
      (sample.biome === 'snow_peak' && !stand.senescing)
    ) {
      return finishStand(ux, uy, uz, rx, rz, 0, false);
    }
    // Off the home patch nothing simulates decline, so a plant leaves once its ground cannot root it.
    if (
      stand.isGlobal &&
      !groundSupportsFlora(sample.ground, FLORA_SPECIES_SPECS[stand.speciesId].layer)
    ) {
      return finishStand(ux, uy, uz, rx, rz, 0, false);
    }

    const spec = FLORA_CATALOG[stand.speciesId];
    const scaledHeight = spec.worldRenderScale * growthScale;

    if (FLOATING_AQUATIC_SPECIES.has(stand.speciesId)) {
      if (!stand.isGlobal && sample.height > terrain.waterLevel - 0.01) {
        const simGrid = terrain.getSimGrid();
        const tile = simGrid.tiles[stand.gridY * simGrid.width + stand.gridX];
        if (tile) {
          rx = tile.x * RENDER_HORIZONTAL_SCALE;
          rz = tile.z * RENDER_HORIZONTAL_SCALE;
          coordsToSphereDirection(rx, rz, terrain.sphereRadius, scratchDir);
          ux = scratchDir.x; uy = scratchDir.y; uz = scratchDir.z;
          rememberStandSample(stand, ux, uy, uz);
        }
      }
      const wave = reduceMotion
        ? 0
        : Math.sin(ux * 88 + elapsedTime * 1.85) *
          Math.cos(uz * 82 - elapsedTime * 1.45) *
          0.018;
      return finishStand(
        ux,
        uy,
        uz,
        rx,
        rz,
        terrain.waterLevel + 0.026 + wave,
        String(standSample.biome) !== 'lava' && (!stand.isGlobal || standSample.height <= terrain.waterLevel + 0.05),
      );
    }

    if (SUBMERGED_AQUATIC_SPECIES.has(stand.speciesId)) {
      if (!stand.isGlobal && sample.height > terrain.waterLevel - 0.06) {
        const simGrid = terrain.getSimGrid();
        const tile = simGrid.tiles[stand.gridY * simGrid.width + stand.gridX];
        if (tile) {
          rx = tile.x * RENDER_HORIZONTAL_SCALE;
          rz = tile.z * RENDER_HORIZONTAL_SCALE;
          coordsToSphereDirection(rx, rz, terrain.sphereRadius, scratchDir);
          ux = scratchDir.x; uy = scratchDir.y; uz = scratchDir.z;
          rememberStandSample(stand, ux, uy, uz);
        }
      }
      if (stand.isGlobal && sample.height > terrain.waterLevel - 0.08) {
        return finishStand(ux, uy, uz, rx, rz, 0, false);
      }
      const maxBase = terrain.waterLevel - scaledHeight - 0.06;
      const bedBase = sample.height + 0.04;
      const depthFloor = stand.speciesId === 'giant_kelp' ? 2.6 : 1.35;
      const elevation = Math.min(maxBase, Math.max(bedBase, terrain.waterLevel - depthFloor));
      return finishStand(ux, uy, uz, rx, rz, elevation, elevation < terrain.waterLevel - 0.08);
    }

    if (EMERGENT_WETLAND_SPECIES.has(stand.speciesId)) {
      const elevation =
        sample.height >= terrain.waterLevel
          ? sample.height - 0.02
          : Math.max(sample.height, terrain.waterLevel - scaledHeight * 0.35);
      return finishStand(ux, uy, uz, rx, rz, elevation, true);
    }

    if (stand.isGlobal && sample.height < terrain.waterLevel + 0.02) {
      return finishStand(ux, uy, uz, rx, rz, 0, false);
    }
    const elevation = Math.max(terrain.waterLevel - 0.01, sample.height - 0.03);
    return finishStand(ux, uy, uz, rx, rz, elevation, true);
  }

  const groupedStands = new Map<FloraSpeciesId, TrackedStand[]>();
  const standIdScratch: string[] = [];
  const collectStandId = (_stand: TrackedStand, id: string): void => {
    standIdScratch.push(id);
  };

  function uploadInstances(
    elapsedTime: number,
    reduceMotion: boolean,
    speciesIncluded: ((id: FloraSpeciesId) => boolean) | null = null,
  ): void {
    for (const list of groupedStands.values()) list.length = 0;
    standIdScratch.length = 0;
    activeStands.forEach(collectStandId);

    for (let standI = 0; standI < standIdScratch.length; standI += 1) {
      const id = standIdScratch[standI]!;
      const stand = activeStands.get(id);
      if (!stand) continue;
      if (speciesIncluded && !speciesIncluded(stand.speciesId)) continue;
      const growthScale =
        (0.22 + 0.78 * stand.displayGrowth) *
        stand.jitterScale *
        stand.spawnBlend;
      const resolved = resolveStandElevation(
        stand,
        growthScale,
        elapsedTime,
        reduceMotion,
      );
      if (!resolved.valid) {
        activeStands.delete(id);
        continue;
      }
      stand.ux = resolved.ux;
      stand.uy = resolved.uy;
      stand.uz = resolved.uz;
      stand.rx = resolved.rx;
      stand.rz = resolved.rz;
      stand.elevation = resolved.elevation;

      let list = groupedStands.get(stand.speciesId);
      if (!list) {
        list = [];
        groupedStands.set(stand.speciesId, list);
      }
      list.push(stand);
    }

    for (const [speciesId, bucket] of buckets.entries()) {
      if (speciesIncluded && !speciesIncluded(speciesId)) continue;
      if (!groupedStands.has(speciesId)) {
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

    const vx = viewAnchorDir.x, vy = viewAnchorDir.y, vz = viewAnchorDir.z;

    for (const [speciesId, list] of groupedStands) {
      if (speciesIncluded && !speciesIncluded(speciesId)) continue;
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

        // Stands past the drawn cap stay in memory, keep swaying phase, and
        // come back when the globe turns.
        const facing = stand.ux * vx + stand.uy * vy + stand.uz * vz;
        if (facing < FLORA_DRAW_COS) continue;
        const detailed = facing >= FLORA_DETAIL_COS;

        directionToSpherePoint(
          stand.ux,
          stand.uy,
          stand.uz,
          terrain.sphereRadius,
          stand.elevation,
          scratchPos,
        );
        orientOnSphereDirection(stand.ux, stand.uy, stand.uz, stand.yaw, baseQuat);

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

        stand.foliageVisible = Boolean(detailed && bucket.foliageMesh && !winterBare);
        if (bucket.foliageMesh && !winterBare && detailed) {
          subQuat.copy(baseQuat);
          if (stress > 0.02 && !isFloating && !isCoralSpecies(speciesId)) {
            swayEuler.set(stress * 0.14, 0, -stress * 0.18);
            tiltQuat.setFromEuler(swayEuler);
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
          detailed &&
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
          detailed &&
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

  function upsertStand(
    id: string,
    speciesId: FloraSpeciesId,
    gridX: number,
    gridY: number,
    ux: number,
    uy: number,
    uz: number,
    rx: number,
    rz: number,
    isGlobal: boolean,
    clampedGrowth: number,
    clampedHealth: number,
    clampedFlowering: number,
    clampedFruiting: number,
    clampedBleaching: number,
    immediate: boolean,
  ): void {
    let tracked = activeStands.get(id);
    if (!tracked || tracked.speciesId !== speciesId) {
      const h = hashStandId(id, seed);
      const normA = (h & 0xffff) / 65535;
      const normB = ((h >>> 16) & 0xffff) / 65535;
      tracked = {
        id,
        speciesId,
        gridX,
        gridY,
        ux,
        uy,
        uz,
        rx,
        rz,
        isGlobal,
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
        hasSample: false,
        sampleRevisionSeen: -1,
        cacheUx: 0,
        cacheUy: 0,
        cacheUz: 0,
        cachedHeight: 0,
        cachedBiome: 'grass',
        cachedLava: 0,
        cachedGround: 'turf',
        foliageVisible: true,
        blossomVisible: false,
        fruitVisible: false,
        foliageColorHex: FLORA_CATALOG[speciesId].palette.foliagePrimary,
      };
      activeStands.set(id, tracked);
    } else {
      tracked.gridX = gridX;
      tracked.gridY = gridY;
      tracked.ux = ux;
      tracked.uy = uy;
      tracked.uz = uz;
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

  const syncStands: FloraRenderSystem['syncStands'] = (stands, syncOpts) => {
    if (syncOpts?.season) {
      currentSeason = syncOpts.season;
    }
    const immediate = (syncOpts?.immediate ?? false) || !hasSyncedOnce;
    hasSyncedOnce = true;
    // Load, a restored save, and the title preview all sync with immediate.
    // The next frame must upload every species before any slice, or a crown
    // can be missing while the trunk is already drawn.
    if (immediate) floraSliceArmed = false;

    const seenIds = new Set<string>();
    const homeLimit = Math.min(stands.length, maxStands);

    let healthSum = 0;
    let growthSum = 0;
    let coralBleachSum = 0;
    let coralCount = 0;
    let validHomeCount = 0;

    for (let i = 0; i < homeLimit; i += 1) {
      const s = stands[i]!;
      if (!isFloraSpeciesId(s.speciesId)) continue;
      if (!Number.isFinite(s.health) || s.health <= 0.01) continue;

      seenIds.add(s.id);
      const rx = s.x * RENDER_HORIZONTAL_SCALE;
      const rz = s.z * RENDER_HORIZONTAL_SCALE;
      coordsToSphereDirection(rx, rz, terrain.sphereRadius, scratchDir);

      const clampedGrowth = THREE.MathUtils.clamp(s.growth, 0, 1);
      const clampedHealth = THREE.MathUtils.clamp(s.health, 0, 1);
      const clampedFlowering = THREE.MathUtils.clamp(s.flowering, 0, 1);
      const clampedFruiting = THREE.MathUtils.clamp(s.fruiting, 0, 1);
      const clampedBleaching = THREE.MathUtils.clamp(s.bleaching ?? 0, 0, 1);

      healthSum += clampedHealth;
      growthSum += clampedGrowth;
      validHomeCount += 1;
      if (isCoralSpecies(s.speciesId)) {
        coralBleachSum += clampedBleaching;
        coralCount += 1;
      }

      upsertStand(
        s.id,
        s.speciesId,
        s.gridX,
        s.gridY,
        scratchDir.x,
        scratchDir.y,
        scratchDir.z,
        rx,
        rz,
        false,
        clampedGrowth,
        clampedHealth,
        clampedFlowering,
        clampedFruiting,
        clampedBleaching,
        immediate,
      );
    }

    function syncGlobalCellsForCurrentAnchor(immediateFlag: boolean, seenSet?: Set<string>): void {
      if (!enableGlobalBiosphere || cachedEcoVigor.validHomeCount <= 0) return;

      lastFloraStreamAnchor.copy(viewAnchorDir);
      const vx = viewAnchorDir.x, vy = viewAnchorDir.y, vz = viewAnchorDir.z;
      const desiredCells = new Set<number>();
      for (let c = 0; c < cellCenters.length; c += 1) {
        const cc = cellCenters[c]!;
        const dot = cc.x * vx + cc.y * vy + cc.z * vz;
        const keepCos = activeCellIds.has(c) ? 0.64 : CELL_ACTIVATE_COS;
        if (dot >= keepCos) {
          desiredCells.add(c);
        }
      }

      // Drop global stands belonging to cells now well behind the planet horizon
      for (const prevCell of [...activeCellIds]) {
        if (!desiredCells.has(prevCell)) {
          activeCellIds.delete(prevCell);
          const cellList = cellStandCache.get(prevCell);
          if (cellList) {
            for (const g of cellList) {
              activeStands.delete(g.id);
            }
          }
        }
      }

      const { meanHealth, meanGrowth, meanBleaching, activeFraction } = cachedEcoVigor;
      const seasonFlowerBoost =
        currentSeason === 'spring' ? 1.15 : currentSeason === 'summer' ? 1.0 : currentSeason === 'autumn' ? 0.35 : 0.05;
      const seasonFruitBoost =
        currentSeason === 'autumn' ? 1.25 : currentSeason === 'summer' ? 0.85 : 0.15;

      for (const c of desiredCells) {
        const isNewlyActivated = !activeCellIds.has(c);
        activeCellIds.add(c);
        const cellList = getOrBuildCellStands(c);
        for (let i = 0; i < cellList.length && activeStands.size < maxStands; i += 1) {
          const g = cellList[i]!;
          if (g.priority > activeFraction) {
            if (!seenSet) activeStands.delete(g.id);
            continue;
          }
          if (seenSet) seenSet.add(g.id);
          const bleach = isCoralSpecies(g.speciesId) ? meanBleaching : 0;
          upsertStand(
            g.id,
            g.speciesId,
            -1,
            -1,
            g.ux,
            g.uy,
            g.uz,
            g.rx,
            g.rz,
            true,
            THREE.MathUtils.clamp(g.baseGrowth * (0.55 + meanGrowth * 0.65), 0.18, 1),
            THREE.MathUtils.clamp(meanHealth * (0.9 + g.priority * 0.12), 0.15, 1),
            THREE.MathUtils.clamp(g.baseFlowering * seasonFlowerBoost * meanHealth, 0, 1),
            THREE.MathUtils.clamp(g.baseFruiting * seasonFruitBoost * meanHealth, 0, 1),
            bleach,
            immediateFlag || isNewlyActivated,
          );
        }
      }
    }

    // Populate active spherical cells around `viewAnchorDir` proportionally to live ecosystem vigor!
    cachedEcoVigor = {
      validHomeCount,
      meanHealth: validHomeCount > 0 ? THREE.MathUtils.clamp(healthSum / validHomeCount, 0.2, 1) : 0,
      meanGrowth: validHomeCount > 0 ? THREE.MathUtils.clamp(growthSum / validHomeCount, 0.25, 1) : 0,
      meanBleaching: coralCount > 0 ? coralBleachSum / coralCount : 0,
      activeFraction: validHomeCount > 0 ? THREE.MathUtils.clamp(validHomeCount / 460, 0.18, 1) : 0,
    };
    if (enableGlobalBiosphere && validHomeCount > 0) {
      syncGlobalCellsForCurrentAnchor(immediate, seenIds);
    } else {
      activeCellIds.clear();
    }

    const simGrid = terrain.getSimGrid();
    for (const [id, tracked] of activeStands) {
      if (seenIds.has(id)) continue;

      const tile =
        !tracked.isGlobal &&
        tracked.gridX >= 0 &&
        tracked.gridX < simGrid.width &&
        tracked.gridY >= 0 &&
        tracked.gridY < simGrid.height
          ? simGrid.tiles[tracked.gridY * simGrid.width + tracked.gridX]
          : undefined;
      let sampledLava = tracked.cachedBiome === 'lava' || tracked.cachedLava >= 0.32;
      const sampleFresh =
        !tracked.hasSample ||
        tracked.sampleRevisionSeen !== terrain.sampleRevision ||
        Math.abs(tracked.cacheUx - tracked.ux) > 1e-4 ||
        Math.abs(tracked.cacheUy - tracked.uy) > 1e-4 ||
        Math.abs(tracked.cacheUz - tracked.uz) > 1e-4;
      if (sampleFresh) {
        const fresh = terrain.sampleAtDirection(tracked.ux, tracked.uy, tracked.uz);
        tracked.hasSample = true;
        tracked.sampleRevisionSeen = terrain.sampleRevision;
        tracked.cacheUx = tracked.ux;
        tracked.cacheUy = tracked.uy;
        tracked.cacheUz = tracked.uz;
        tracked.cachedHeight = fresh.height;
        tracked.cachedBiome = fresh.biome;
        tracked.cachedLava = fresh.lavaIntensity;
        tracked.cachedGround = fresh.ground;
        sampledLava = fresh.biome === 'lava' || fresh.lavaIntensity >= 0.32;
      }
      const onLava = Boolean(tile && tile.biome === 'lava') || sampledLava;

      if (immediate || onLava) {
        activeStands.delete(id);
      } else {
        tracked.senescing = true;
        tracked.targetHealth = 0;
        tracked.targetGrowth = 0;
        tracked.targetFlowering = 0;
        tracked.targetFruiting = 0;
      }
    }

    uploadInstances(lastElapsedTime, Boolean(syncOpts?.immediate));
  };

  let floraBacklog = false;

  function streamFloraToAnchor(): void {
    if (!enableGlobalBiosphere || cachedEcoVigor.validHomeCount <= 0) return;
    const anchorJump = lastFloraStreamAnchor.dot(viewAnchorDir);
    const fillNow = anchorJump < 0.92;
    lastFloraStreamAnchor.copy(viewAnchorDir);
    const vx = viewAnchorDir.x, vy = viewAnchorDir.y, vz = viewAnchorDir.z;
    const desiredCells = new Set<number>();
    for (let c = 0; c < cellCenters.length; c += 1) {
      const cc = cellCenters[c]!;
      const dot = cc.x * vx + cc.y * vy + cc.z * vz;
      const keepCos = activeCellIds.has(c) ? 0.64 : CELL_ACTIVATE_COS;
      if (dot >= keepCos) desiredCells.add(c);
    }

    let changed = false;
    for (const prevCell of [...activeCellIds]) {
      if (!desiredCells.has(prevCell)) {
        activeCellIds.delete(prevCell);
        changed = true;
        const cellList = cellStandCache.get(prevCell);
        if (cellList) {
          for (const g of cellList) activeStands.delete(g.id);
        }
      }
    }

    const { meanHealth, meanGrowth, meanBleaching, activeFraction } = cachedEcoVigor;
    const seasonFlowerBoost =
      currentSeason === 'spring' ? 1.15 : currentSeason === 'summer' ? 1.0 : currentSeason === 'autumn' ? 0.35 : 0.05;
    const seasonFruitBoost =
      currentSeason === 'autumn' ? 1.25 : currentSeason === 'summer' ? 0.85 : 0.15;

    floraBacklog = false;
    let builtCells = 0;
    const cellBudget = fillNow ? 8 : 1;
    const nearestFirst = [...desiredCells].sort((a, b) => {
      const ca = cellCenters[a]!;
      const cb = cellCenters[b]!;
      const da = ca.x * vx + ca.y * vy + ca.z * vz;
      const db = cb.x * vx + cb.y * vy + cb.z * vz;
      return db - da;
    });
    for (const c of nearestFirst) {
      if (activeCellIds.has(c)) continue;
      if (!cellStandCache.has(c)) {
        if (builtCells >= cellBudget) {
          floraBacklog = true;
          continue;
        }
        builtCells += 1;
      }
      activeCellIds.add(c);
      changed = true;
      const cellList = getOrBuildCellStands(c);
      for (let i = 0; i < cellList.length && activeStands.size < maxStands; i += 1) {
        const g = cellList[i]!;
        if (g.priority > activeFraction) continue;
        const bleach = isCoralSpecies(g.speciesId) ? meanBleaching : 0;
        upsertStand(
          g.id,
          g.speciesId,
          -1,
          -1,
          g.ux,
          g.uy,
          g.uz,
          g.rx,
          g.rz,
          true,
          THREE.MathUtils.clamp(g.baseGrowth * (0.55 + meanGrowth * 0.65), 0.18, 1),
          THREE.MathUtils.clamp(meanHealth * (0.9 + g.priority * 0.12), 0.15, 1),
          THREE.MathUtils.clamp(g.baseFlowering * seasonFlowerBoost * meanHealth, 0, 1),
          THREE.MathUtils.clamp(g.baseFruiting * seasonFruitBoost * meanHealth, 0, 1),
          bleach,
          true,
        );
      }
    }

    if (changed) {
      uploadInstances(lastElapsedTime, false);
    }
  }

  const setViewAnchorNormal = (ux: number, uy: number, uz: number) => {
    const len = Math.hypot(ux, uy, uz);
    if (len > 1e-6) {
      viewAnchorDir.set(ux / len, uy / len, uz / len);
      if (enableGlobalBiosphere && viewAnchorDir.dot(lastFloraStreamAnchor) < 0.996) {
        streamFloraToAnchor();
      }
    }
  };

  /**
   * Species are spread across this many frames. A plant is damped with
   * `dt * FLORA_FRAME_SLICES`, so three quiet frames cover the same growth
   * as one frame that touched every stand.
   */
  const FLORA_FRAME_SLICES = 3;
  let floraSlice = 0;

  const speciesInFloraSlice = (id: string): boolean => {
    let hash = 2166136261;
    for (let i = 0; i < id.length; i += 1) {
      hash ^= id.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) % FLORA_FRAME_SLICES === floraSlice;
  };

  const update: FloraRenderSystem['update'] = (dt, elapsedTime, reduceMotion) => {
    if (floraBacklog) streamFloraToAnchor();
    lastElapsedTime = elapsedTime;
    let anyDamped = false;

    standIdScratch.length = 0;
    activeStands.forEach(collectStandId);
    for (let standI = 0; standI < standIdScratch.length; standI += 1) {
      const id = standIdScratch[standI]!;
      const stand = activeStands.get(id);
      if (!stand) continue;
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

      const catchUp = !floraSliceArmed;
      if (!catchUp && !speciesInFloraSlice(stand.speciesId)) continue;

      const prevBlend = stand.spawnBlend;
      const prevG = stand.displayGrowth;
      const prevH = stand.displayHealth;
      const prevFl = stand.displayFlowering;
      const prevFr = stand.displayFruiting;
      const prevBl = stand.displayBleaching;

      const stepDt = catchUp ? dt : dt * FLORA_FRAME_SLICES;
      const targetBlend = stand.senescing ? 0 : 1;
      stand.spawnBlend = THREE.MathUtils.damp(prevBlend, targetBlend, 3.2, stepDt);
      stand.displayGrowth = THREE.MathUtils.damp(prevG, stand.targetGrowth, 3.8, stepDt);
      stand.displayHealth = THREE.MathUtils.damp(prevH, stand.targetHealth, 3.6, stepDt);
      stand.displayFlowering = THREE.MathUtils.damp(prevFl, stand.targetFlowering, 4.8, stepDt);
      stand.displayFruiting = THREE.MathUtils.damp(prevFr, stand.targetFruiting, 4.8, stepDt);
      stand.displayBleaching = THREE.MathUtils.damp(prevBl, stand.targetBleaching, 2.8, stepDt);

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

    // The frame after load, a restored save, or the title preview uploads
    // every species (trunk and crown together). Slicing starts the frame after.
    if (!floraSliceArmed) {
      uploadInstances(elapsedTime, false);
      floraSliceArmed = true;
      return;
    }

    // One species slice per frame. Sync and cell streaming still upload the
    // stands they just changed. `anyDamped` used to rebuild every matrix on
    // every frame, because a 10 Hz snapshot keeps some stand damping forever.
    uploadInstances(elapsedTime, false, speciesInFloraSlice);
    floraSlice = (floraSlice + 1) % FLORA_FRAME_SLICES;
  };

  const getVisibleStandCount = (speciesId?: FloraSpeciesId): number => {
    if (!speciesId) return activeStands.size;
    let count = 0;
    for (const stand of activeStands.values()) {
      if (stand.speciesId === speciesId) count += 1;
    }
    return count;
  };

  const getVisibleStandCountInCap = (
    ux: number,
    uy: number,
    uz: number,
    cosHalfAngle = 0.75,
  ): number => {
    const inv = 1 / (Math.hypot(ux, uy, uz) || 1);
    const nx = ux * inv, ny = uy * inv, nz = uz * inv;
    let count = 0;
    for (const stand of activeStands.values()) {
      if (stand.ux * nx + stand.uy * ny + stand.uz * nz >= cosHalfAngle) {
        count += 1;
      }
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
    const worldPos = directionToSpherePoint(
      stand.ux,
      stand.uy,
      stand.uz,
      terrain.sphereRadius,
      stand.elevation,
    );
    const radialNormal = new THREE.Vector3(stand.ux, stand.uy, stand.uz).normalize();
    const q = orientOnSphereDirection(stand.ux, stand.uy, stand.uz, stand.yaw);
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

  const getDrawnParts = (): FloraDrawnParts[] => {
    const out: FloraDrawnParts[] = [];
    const vx = viewAnchorDir.x, vy = viewAnchorDir.y, vz = viewAnchorDir.z;
    for (const stand of activeStands.values()) {
      const facing = stand.ux * vx + stand.uy * vy + stand.uz * vz;
      if (facing < FLORA_DRAW_COS) continue;
      const bucket = buckets.get(stand.speciesId);
      if (!bucket) continue;
      out.push({
        id: stand.id,
        speciesId: stand.speciesId,
        hasCrown: bucket.foliageMesh !== null,
        nearCap: facing >= FLORA_DETAIL_COS,
        structure: bucket.structureMesh !== null,
        foliage: stand.foliageVisible,
        blossom: stand.blossomVisible,
        fruit: stand.fruitVisible,
      });
    }
    return out;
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
    setViewAnchorNormal,
    update,
    getVisibleStandCount,
    getVisibleStandCountInCap,
    getActiveSpeciesIds,
    getStandPlacement,
    getDrawnParts,
    dispose,
  };
}
