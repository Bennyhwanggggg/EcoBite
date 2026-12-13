import * as THREE from 'three';

import {
  computeIndividualLifeExpectancyDays,
  computeSeededInitialAgeDays,
} from '../sim/lifeHistory';
import {
  computeMediumSpeedMultiplier,
  getSpeciesLocomotionProfile,
  renderSpeedToMetersPerSec,
  stepHeadingAndBank,
  stepStrideAnimationPhase,
} from '../sim/locomotion';
import { SPECIES_BEHAVIOUR, type AnimalActivity } from '../sim/behaviour';
import {
  ANIMAL_SPECIES,
  LAND_FAUNA_HEAD_COUNT,
  SPECIES_DEFS,
  type AnimalSpeciesId,
  type LandFaunaId,
} from '../sim/species';
import type { AnimalEntity } from '../sim/types';
import {
  RENDER_ELEVATION_SCALE,
  RENDER_HORIZONTAL_SCALE,
  WORLD,
} from './palette';
import {
  computeSphereTangentBasis,
  coordsToSphereDirection,
  directionToSpherePoint,
  fibonacciSphereDirection,
  orientOnSphere,
  orientOnSphereWithForward,
  rotateTangentAroundNormal,
  sphereDirectionToCoords,
  stepAlongGreatCircle,
} from './sphereMath';
import {
  buildAnimalRig,
  buildRigAnimationClips,
  isRenderAnimalSpecies,
  ModelResourcePool,
  poseAnimalRig,
  RENDER_ANIMAL_SPECIES,
  SPECIES_RENDER_SPECS,
  type AnimalActionState,
  type AnimalRig,
  type RenderAnimalSpeciesId,
  type RigPosture,
} from './speciesModels';
import type { VisualCarcass } from './simAdapter';
import { createTerrainField, type TerrainField } from './terrain';

export {
  buildAnimalRig,
  isRenderAnimalSpecies,
  ModelResourcePool,
  poseAnimalRig,
  RENDER_ANIMAL_SPECIES,
  SPECIES_RENDER_SPECS,
  type AnimalActionState,
  type AnimalRig,
  type RenderAnimalSpeciesId,
};

/** All 14+ low-poly species aligned 1:1 with `sim/species.ts`. */
export const ANIMAL_TYPES = ANIMAL_SPECIES;

export type AnimalType = AnimalSpeciesId;

/** Flexible entity input supporting both `sim/types.ts` `AnimalEntity` and lightweight test inputs. */
export type SimpleEntityInput = {
  id: string;
  speciesId: string;
  x: number;
  z: number;
  y?: number;
  vx?: number;
  vz?: number;
  heading?: number;
  state?: string;
  animState?: string;
  scale?: number;
  juvenile?: boolean;
  alive?: boolean;
  health?: number;
  hunger?: number;
  satiety?: number;
  ageDays?: number;
  lifeExpectancyDays?: number;
};

export type AgentBiologicalTelemetry = {
  health: number;
  hunger: number;
  satiety: number;
  ageDays: number;
  lifeExpectancyDays: number;
  simState: string;
  /** What the simulation says it is doing. Absent for wildlife beyond the home patch. */
  activity?: AnimalActivity;
};

export type RenderEntityInput = AnimalEntity | SimpleEntityInput;

/**
 * Exact integer agent count for a species stock:
 * - `< 0.5` or non-finite → `0` (never invent meshes when count is 0!)
 * - `>= 0.5` → exact `Math.round(count)` without artificial clamping (unless an explicit `cap` is passed).
 */
export function representativeAgentCount(count: number, cap?: number): number {
  if (!Number.isFinite(count) || count < 0.5) return 0;
  const exact = Math.max(1, Math.round(count));
  return typeof cap === 'number' ? Math.min(cap, exact) : exact;
}

export type AnimalAgent = {
  id: string;
  speciesId: AnimalType;
  rig: AnimalRig;
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  idleAction: THREE.AnimationAction;
  walkAction: THREE.AnimationAction;
  /** Current position in render spherical patch coordinates `(x, z)`. */
  x: number;
  z: number;
  targetX: number;
  targetZ: number;
  /** Singularity-free 3D unit sphere radial direction & tangent forward vector (exact at poles & antipode). */
  dir: THREE.Vector3;
  fwd: THREE.Vector3;
  homeDir: THREE.Vector3;
  targetDir: THREE.Vector3;
  useIntrinsicSphereMotion: boolean;
  /** Optional explicit flight/swim altitude in render units above sea level. */
  targetAltitude: number | null;
  currentAltitude: number | null;
  vx: number;
  vz: number;
  heading: number;
  desiredHeading: number;
  turnRate: number;
  bankRad: number;
  actionState: AnimalActionState;
  juvenile: boolean;
  scaleFactor: number;
  displayScaleFactor: number;
  spawnScaleBlend: number;
  dyingProgress: number;
  home: THREE.Vector3;
  /** Stride-locked `[0, 2π)` locomotion cycle angle (`speed / strideLength`). */
  phase: number;
  /** Calm `[0, 2π)` breathing / ear-twitch / head-scan phase. */
  idlePhase: number;
  speed: number;
  liveDriven: boolean;
  stateTimer: number;
  /** Height the last pose lifted the body by (a hop, a breach), kept while the rig is out of view. */
  poseLift: number;
  bio: AgentBiologicalTelemetry;
  /** Pose on top of the gait: creeping, leaping, fleeing, browsing, or pulling at a kill. */
  posture: RigPosture | undefined;
  /** Progress of a leap onto prey, 0 to 1. */
  pounceT: number;
};

/** The pose that goes with what the simulation says an animal is doing. */
export function postureForActivity(activity: AnimalActivity | undefined): RigPosture | undefined {
  switch (activity) {
    case 'stalking':
      return 'stalk';
    case 'pouncing':
      return 'pounce';
    case 'fleeing':
      return 'flee';
    case 'browsing':
      return 'browse';
    case 'feeding':
      return 'tear';
    default:
      return undefined;
  }
}

/** Seconds a leap onto prey takes from take-off to the catch. */
const POUNCE_SEC = 0.45;

type GlobalFaunaRecord = {
  id: string;
  speciesId: AnimalType;
  slotInSpecies: number;
  homeDir: THREE.Vector3;
  dir: THREE.Vector3;
  fwd: THREE.Vector3;
  targetDir: THREE.Vector3;
  juvenile: boolean;
  scaleFactor: number;
  phase: number;
  idlePhase: number;
  speed: number;
  stateTimer: number;
  actionState: AnimalActionState;
  enabled: boolean;
  /** One of the newer land animals, on a place of its own. */
  newcomer: boolean;
  bio: AgentBiologicalTelemetry;
};

export type AnimalSystem = {
  group: THREE.Group;
  agents: AnimalAgent[];
  maxAgents: number;
  terrain: TerrainField;
  update: (dt: number, reduceMotion: boolean) => void;
  /** Sync exact integer species counts when spatial entities are not provided. */
  syncCounts: (counts: Record<string, number>) => void;
  /** Sync 1:1 with `session.state.entities` (`AnimalEntity[]`) + horizon-streamed 360° global fauna when enabled. */
  syncEntities: (
    entities: readonly RenderEntityInput[],
    options?: { immediate?: boolean; carcasses?: readonly VisualCarcass[] },
  ) => void;
  /** Update camera look-anchor unit direction in `localRoot` space for 360° horizon streaming. */
  setViewAnchorNormal: (ux: number, uy: number, uz: number) => void;
  /**
   * The camera frustum in `localRoot` space. A rig outside it keeps moving and keeps its
   * gait phase, and its joints are posed again on the frame it comes back into view.
   */
  setViewFrustum: (frustum: THREE.Frustum | null) => void;
  /** Keep a tapped/inspected entity materialized even when panning to the opposite hemisphere. */
  setPinnedEntityId: (id: string | null) => void;
  /** Count currently visible agents, optionally filtered by speciesId. */
  getVisibleCount: (speciesId?: string) => number;
  /** Count visible agents inside a spherical cap (`dot(agentDir, capDir) >= cosHalfAngle`). */
  getVisibleCountInCap: (
    ux: number,
    uy: number,
    uz: number,
    cosHalfAngle?: number,
  ) => number;
  /** Lookup a currently visible agent by its entity id. */
  getAgentById: (id: string) => AnimalAgent | undefined;
  /**
   * Every far-off place on the globe and whether its animal is on show, for tests and
   * measurements. It works out the places of the whole globe, so it is not for a frame.
   */
  globalFaunaPlaces: () => GlobalFaunaPlace[];
  dispose: () => void;
};

export type GlobalFaunaPlace = {
  id: string;
  speciesId: AnimalSpeciesId;
  /** One of the newer land animals, on a place of its own. */
  newcomer: boolean;
  /** Its species lives on the home patch, so the place can be filled. */
  enabled: boolean;
  onShow: boolean;
  /** A founding animal that would be on show but for a nearer newcomer holding the place. */
  standingBy: boolean;
  home: readonly [number, number, number];
  /** Where the animal is now, or was when it was last on show. */
  at: readonly [number, number, number];
};

function baselineStockForSpecies(species: AnimalSpeciesId): number {
  return Math.max(1, SPECIES_DEFS[species]?.initialCount ?? 4);
}

function isFullSimEntity(e: RenderEntityInput): e is AnimalEntity {
  return 'position' in e && typeof e.position === 'object' && e.position !== null;
}

function resolveActionState(
  species: RenderAnimalSpeciesId,
  rawState: string | undefined,
  rawAnimState: string | undefined,
  speedMag: number,
  inWater: boolean,
  airborne: boolean,
  alive: boolean,
  activity?: AnimalActivity,
): AnimalActionState {
  if (!alive || rawState === 'dying' || rawAnimState === 'dying') return 'dying';
  const habitat = SPECIES_RENDER_SPECS[species].habitat;

  if (habitat === 'aerial') {
    if (!airborne) {
      if (rawState === 'eat' || rawAnimState === 'eat') return 'eat';
      return speedMag > 0.008 ? 'walk' : 'idle';
    }
    if (rawState === 'hunt') return 'hunt';
    return 'fly';
  }

  if (habitat === 'aquatic') {
    if (rawState === 'hunt' || rawState === 'eat') return 'hunt';
    return 'swim';
  }

  if (habitat === 'amphibious' && inWater) {
    if (rawState === 'hunt') return 'hunt';
    return 'swim';
  }

  // A hunter walks in on its prey, runs once it charges, and leaps at the end.
  if (activity === 'stalking') return speedMag > 0.008 ? 'walk' : 'idle';
  if (activity === 'chasing') return speedMag > 0.02 ? 'run' : 'idle';
  if (rawState === 'hunt') return 'hunt';
  if (rawState === 'eat' || rawAnimState === 'eat') return 'eat';
  if ((rawState === 'flee' || rawAnimState === 'run') && speedMag > 0.02) return 'run';
  if (speedMag > 0.008 && (rawAnimState === 'walk' || rawState === 'wander' || rawState === 'forage' || rawState === 'mate')) {
    return 'walk';
  }
  return 'idle';
}

export function createAnimalSystem(options?: {
  maxAgents?: number;
  seed?: number;
  terrain?: TerrainField;
  enableGlobalBiosphere?: boolean;
}): AnimalSystem {
  const enableGlobalBiosphere = Boolean(options?.enableGlobalBiosphere);
  const maxAgents = options?.maxAgents ?? 512;
  const seed = options?.seed ?? 20261128;
  const terrain =
    options?.terrain ??
    createTerrainField(seed, undefined, WORLD.sphereRadius, WORLD.worldRadius);

  const group = new THREE.Group();
  group.name = 'animals';

  /**
   * One instanced mesh per shared part of a species. The rig still poses each
   * animal, then those matrices are copied here, so a herd draws once per part
   * instead of once per animal. The source meshes stay on layer 1, which the
   * camera does not draw.
   */
  const PART_LAYER = 1;
  /** First buffer. A herd that needs more instances gets a larger mesh, not a silent drop. */
  const BATCH_CAPACITY = 256;
  type AnimalBatch = { mesh: THREE.InstancedMesh; cursor: number };
  const animalBatches = new Map<string, AnimalBatch>();
  const batchInverse = new THREE.Matrix4();
  const batchInstance = new THREE.Matrix4();

  function markRigUndrawn(root: THREE.Object3D): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.layers.set(PART_LAYER);
    });
  }

  function ensureAnimalBatch(species: string, source: THREE.Mesh): AnimalBatch {
    const key = `${species}|${source.geometry.uuid}`;
    const existing = animalBatches.get(key);
    if (existing) return existing;
    const material = source.material;
    if (Array.isArray(material)) {
      throw new Error(`Animal part ${source.name} has more than one material`);
    }
    const mesh = new THREE.InstancedMesh(source.geometry, material, BATCH_CAPACITY);
    mesh.name = `animal-batch:${species}`;
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.identity();
    mesh.updateMatrixWorld(true);
    group.add(mesh);
    const batch = { mesh, cursor: 0 };
    animalBatches.set(key, batch);
    return batch;
  }

  function growAnimalBatch(batch: AnimalBatch, source: THREE.Mesh): void {
    const material = source.material;
    if (Array.isArray(material)) {
      throw new Error(`Animal part ${source.name} has more than one material`);
    }
    const nextCapacity = batch.mesh.instanceMatrix.count * 2;
    const mesh = new THREE.InstancedMesh(source.geometry, material, nextCapacity);
    mesh.name = batch.mesh.name;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.identity();
    group.add(mesh);
    mesh.updateMatrixWorld(true);
    for (let i = 0; i < batch.cursor; i += 1) {
      batch.mesh.getMatrixAt(i, batchInstance);
      mesh.setMatrixAt(i, batchInstance);
    }
    group.remove(batch.mesh);
    batch.mesh = mesh;
  }

  function publishAnimalDraws(): void {
    for (const batch of animalBatches.values()) batch.cursor = 0;
    group.updateMatrixWorld(true);
    for (const agent of agents) {
      if (!agent.root.visible || !agentIsDrawn(agent)) continue;
      agent.root.updateWorldMatrix(true, true);
      agent.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.visible || !mesh.geometry) return;
        if (!mesh.layers.isEnabled(PART_LAYER)) return;
        const batch = ensureAnimalBatch(agent.speciesId, mesh);
        if (batch.cursor >= batch.mesh.instanceMatrix.count) growAnimalBatch(batch, mesh);
        batchInverse.copy(batch.mesh.matrixWorld).invert();
        batchInstance.multiplyMatrices(batchInverse, mesh.matrixWorld);
        batch.mesh.setMatrixAt(batch.cursor, batchInstance);
        batch.cursor += 1;
      });
    }
    for (const batch of animalBatches.values()) {
      batch.mesh.count = batch.cursor;
      batch.mesh.visible = batch.cursor > 0;
      if (batch.cursor > 0) batch.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  const pool = new ModelResourcePool();
  const agents: AnimalAgent[] = [];
  const inactiveBySpecies = new Map<AnimalType, AnimalAgent[]>();
  const activeByEntityId = new Map<string, AnimalAgent>();
  const activeGlobalById = new Map<string, AnimalAgent>();
  let spawnCounter = 0;

  const viewAnchorDir = new THREE.Vector3(0, 1, 0);
  const lastStreamedAnchor = new THREE.Vector3(0, 1, 0);
  let pinnedEntityId: string | null = null;

  const scratchPos = new THREE.Vector3();
  const scratchNormal = new THREE.Vector3();
  let faunaBacklog = false;
  const lastSyncedSimPos = new WeakMap<AnimalAgent, { x: number; z: number }>();
  const agentTerrainCache = new WeakMap<
    AnimalAgent,
    {
      rev: number;
      mode: 0 | 1;
      x: number;
      y: number;
      z: number;
      sample: ReturnType<TerrainField['sampleAtDirection']>;
      normal: THREE.Vector3 | null;
    }
  >();

  function cachedAgentSample(agent: AnimalAgent): ReturnType<TerrainField['sampleAtDirection']> {
    const spherical = agent.useIntrinsicSphereMotion;
    const keyX = spherical ? agent.dir.x : agent.x;
    const keyY = spherical ? agent.dir.y : 0;
    const keyZ = spherical ? agent.dir.z : agent.z;
    const mode = spherical ? 1 : 0;
    const hit = agentTerrainCache.get(agent);
    const limit = spherical ? 2.5e-5 : 0.35 * 0.35;
    if (hit && hit.mode === mode) {
      const dx = hit.x - keyX;
      const dy = hit.y - keyY;
      const dz = hit.z - keyZ;
      if (hit.rev === terrain.sampleRevision && dx * dx + dy * dy + dz * dz < limit) return hit.sample;
      if (spherical) terrain.fillSampleAtDirection(agent.dir.x, agent.dir.y, agent.dir.z, hit.sample);
      else terrain.fillSample(agent.x, agent.z, hit.sample);
      hit.rev = terrain.sampleRevision;
      hit.x = keyX;
      hit.y = keyY;
      hit.z = keyZ;
      hit.normal = null;
      return hit.sample;
    }
    const sample = spherical
      ? terrain.sampleAtDirection(agent.dir.x, agent.dir.y, agent.dir.z)
      : terrain.sample(agent.x, agent.z);
    agentTerrainCache.set(agent, {
      rev: terrain.sampleRevision,
      mode,
      x: keyX,
      y: keyY,
      z: keyZ,
      sample,
      normal: null,
    });
    return sample;
  }

  function agentFacesCamera(agent: AnimalAgent): boolean {
    if (agent.id === pinnedEntityId) return true;
    return (
      agent.dir.x * viewAnchorDir.x +
        agent.dir.y * viewAnchorDir.y +
        agent.dir.z * viewAnchorDir.z >=
      0.55
    );
  }

  let viewFrustum: THREE.Frustum | null = null;
  const drawnSphere = new THREE.Sphere();

  /** Whether any of the rig can be on screen this frame, with room for a stride, a dive or a breach. */
  function agentIsDrawn(agent: AnimalAgent): boolean {
    if (!viewFrustum || agent.id === pinnedEntityId) return true;
    drawnSphere.center.copy(agent.root.position);
    drawnSphere.radius = 2.5 + agent.rig.spec.scale * 1.4;
    return viewFrustum.intersectsSphere(drawnSphere);
  }

  function poseAndPlace(
    agent: AnimalAgent,
    state: AnimalActionState,
    phase: number,
    speedNorm: number,
    turnRate: number,
    options?: Parameters<typeof poseAnimalRig>[6],
  ): void {
    if (agentIsDrawn(agent)) {
      agent.poseLift = poseAnimalRig(
        agent.rig,
        state,
        phase,
        speedNorm,
        turnRate,
        agent.dyingProgress,
        options,
      ).verticalOffset;
    }
    placeAgentOnSphere(agent, agent.poseLift);
  }
  const scratchEast = new THREE.Vector3();
  const scratchUp = new THREE.Vector3();
  const scratchSouth = new THREE.Vector3();
  const scratchToTarget = new THREE.Vector3();
  const alignQuat = new THREE.Quaternion();
  const headingOut = { heading: 0, turnRate: 0, bankRad: 0 };
  const strideOut = {
    locoPhase: 0,
    idlePhase: 0,
    strideRateRadPerSec: 0,
    normalizedSpeed: 0,
    walkBlendWeight: 0,
  };
  const headingOpts = {
    currentHeading: 0,
    desiredHeading: 0,
    prevTurnRate: 0,
    prevBankRad: 0,
    speedMps: 0,
    inWater: false,
    airborne: false,
    dt: 0,
  };
  const strideOpts = {
    prevLocoPhase: 0,
    prevIdlePhase: 0,
    renderSpeedRu: 0,
    actionState: 'idle',
    inWater: false,
    airborne: false,
    entityScale: 1,
    dt: 0,
  };
  const mediumOpts = {
    biome: 'grass',
    slope: 0,
    airborne: false,
    tier: 'cruise' as 'rest' | 'forage' | 'cruise' | 'burst',
  };
  const poseOpts: {
    strideLocked: boolean;
    idlePhase: number;
    bankRad: number;
    posture: RigPosture | undefined;
    pounceT: number;
    highPounce: boolean;
  } = { strideLocked: true, idlePhase: 0, bankRad: 0, posture: undefined, pounceT: 0, highPounce: false };
  const carcassInputs: SimpleEntityInput[] = [];
  const mergedInputs: RenderEntityInput[] = [];
  const coordsScratch = { x: 0, z: 0 };

  function defaultLocomotion(species: AnimalType, relHeight: number): AnimalActionState {
    const habitat = SPECIES_RENDER_SPECS[species].habitat;
    if (habitat === 'aerial') return 'fly';
    if (habitat === 'aquatic') return 'swim';
    if (habitat === 'amphibious') return relHeight < -0.05 ? 'swim' : 'walk';
    return 'walk';
  }

  function initHeadingTangent(ux: number, uy: number, uz: number, heading: number, out: THREE.Vector3): THREE.Vector3 {
    computeSphereTangentBasis(ux, uy, uz, scratchEast, scratchUp, scratchSouth);
    const sh = Math.sin(heading), ch = Math.cos(heading);
    return out
      .set(
        scratchEast.x * sh + scratchSouth.x * ch,
        scratchEast.y * sh + scratchSouth.y * ch,
        scratchEast.z * sh + scratchSouth.z * ch,
      )
      .normalize();
  }

  function pickSphericalWaypoint(
    homeDir: THREE.Vector3,
    curFwd: THREE.Vector3,
    habitat: AnimalRig['spec']['habitat'],
    speciesId: AnimalType,
    stepSeed: number,
    phase: number,
    outTargetDir: THREE.Vector3,
  ): void {
    const roamRu =
      habitat === 'aerial'
        ? 18
        : habitat === 'aquatic'
          ? 12
          : habitat === 'amphibious'
            ? 7
            : 10.5;
    computeSphereTangentBasis(homeDir.x, homeDir.y, homeDir.z, scratchEast, scratchUp, scratchSouth);
    const ang = stepSeed * 2.17 + phase * 1.31 + Math.atan2(curFwd.dot(scratchEast), curFwd.dot(scratchSouth));
    const theta = roamRu / terrain.sphereRadius;
    const ct = Math.cos(theta), st = Math.sin(theta);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const tx = scratchEast.x * sa + scratchSouth.x * ca;
    const ty = scratchEast.y * sa + scratchSouth.y * ca;
    const tz = scratchEast.z * sa + scratchSouth.z * ca;
    const candUx = homeDir.x * ct + tx * st;
    const candUy = homeDir.y * ct + ty * st;
    const candUz = homeDir.z * ct + tz * st;
    const len = Math.hypot(candUx, candUy, candUz) || 1;
    const ux = candUx / len, uy = candUy / len, uz = candUz / len;
    // One sample. An illegal candidate keeps the previous legal target instead of
    // searching the whole neighbourhood on the frame the bout ends.
    if (!terrain.directionIsHabitat(ux, uy, uz, habitat, speciesId)) return;
    outTargetDir.set(ux, uy, uz);
  }

  // 64-Cell Spherical Wildlife Atlas: each cell covers ~13,680 sq ru (matching the 115x115 home patch)
  // and streams ~72 species-authentic wildlife individuals into the active camera hemisphere!
  const FAUNA_CELL_COUNT = 64;
  const FAUNA_CELL_RADIUS_RAD = 0.38;
  const faunaCellCenters: THREE.Vector3[] = [];
  const faunaCellCache = new Map<number, GlobalFaunaRecord[]>();
  const globalRecordById = new Map<string, GlobalFaunaRecord>();
  let latestSpeciesCounts = new Map<AnimalType, number>();
  let latestSpeciesHealth = new Map<AnimalType, number>();
  let latestSpeciesHunger = new Map<AnimalType, number>();
  let globalEcoActive = false;
  /** Founding far-off animals that would be on show but for a nearer newcomer holding the place. */
  const foundersStandingBy = new Map<string, GlobalFaunaRecord>();

  if (enableGlobalBiosphere) {
    const phase = (seed % 113) * 0.19;
    for (let c = 0; c < FAUNA_CELL_COUNT; c += 1) {
      faunaCellCenters.push(fibonacciSphereDirection(c, FAUNA_CELL_COUNT, phase, new THREE.Vector3()));
    }
  }

  function isInsideHomeSimSquare(ux: number, uy: number, uz: number): boolean {
    if (uy <= 0.85) return false;
    const coords = sphereDirectionToCoords(ux, uy, uz, terrain.sphereRadius);
    return Math.max(Math.abs(coords.x), Math.abs(coords.z)) < WORLD.simPatchHalfExtent - 1.5;
  }

  function chooseSpeciesForSample(
    biome: string,
    height: number,
    rollA: number,
    rollB: number,
  ): AnimalType | null {
    const pick = <T extends AnimalType>(arr: readonly T[]): T =>
      arr[Math.floor(rollB * arr.length) % arr.length]!;

    if (biome === 'lava') return null;
    if (biome === 'snow_peak') {
      return rollA < 0.45 ? pick(['falcon', 'bird']) : null;
    }
    if (biome === 'coral_reef') {
      if (rollA < 0.56) return pick(['clownfish', 'sardine']);
      if (rollA < 0.82) return pick(['common_octopus', 'manta_ray', 'moon_jellyfish']);
      return pick(['dolphin', 'shark']);
    }
    if (biome === 'kelp_forest' || biome === 'coastal_shelf') {
      if (rollA < 0.48) return pick(['sardine', 'clownfish', 'moon_jellyfish']);
      if (rollA < 0.78) return pick(['dolphin', 'manta_ray', 'common_octopus']);
      return pick(['seagull', 'shark', 'humpback_whale']);
    }
    if (biome === 'open_ocean') {
      if (rollA < 0.45) return pick(['sardine', 'moon_jellyfish']);
      if (rollA < 0.80) return pick(['dolphin', 'manta_ray', 'seagull']);
      return pick(['humpback_whale', 'shark']);
    }
    if (biome === 'water_shallow' || biome === 'water_deep') {
      if (rollA < 0.54) return 'fish';
      if (rollA < 0.86) return pick(['frog', 'turtle']);
      return pick(['bird', 'crocodile']);
    }
    if (biome === 'shore') {
      return pick(['frog', 'turtle', 'bird', 'seagull']);
    }
    if (biome === 'mountain') {
      if (rollA < 0.45) return pick(['falcon', 'bird']);
      return pick(['deer', 'wolf', 'bear']);
    }
    if (height >= 0) {
      if (rollA < 0.52) return pick(['rabbit', 'deer', 'bird']);
      if (rollA < 0.78) return pick(['fox', 'frog', 'turtle']);
      return pick(['wolf', 'bear', 'falcon']);
    }
    return null;
  }

  /**
   * Beyond the home patch the newer land animals have places of their own, on the ground
   * each lives on. Every place a founding animal has is left exactly as it was, so a world
   * from before them looks the same when it loads, and a newcomer's places fill once its
   * species is living on the home patch. A species that is switched off has none.
   */
  /** How much nearer an animal must be before it takes the place of the farthest one on show, so two at the same distance do not trade places. */
  const GLOBE_SWAP_MARGIN = 0.004;
  const NEWCOMER_PROBES = 40;
  const NEWCOMER_PLACES_PER_CELL = 9;
  const NEWCOMERS_BY_BIOME: Record<string, readonly LandFaunaId[]> = {
    mountain: ['ibex', 'marmot', 'wolverine', 'lynx'],
    forest: ['squirrel', 'boar', 'badger', 'lynx', 'mouse'],
    grass: ['bison', 'hedgehog', 'stoat', 'mouse', 'badger'],
    flower_meadow: ['bison', 'hedgehog', 'stoat', 'mouse', 'tortoise'],
    dirt: ['tortoise', 'adder'],
  };

  function updateRecordFromLiveStats(rec: GlobalFaunaRecord): void {
    if (!globalEcoActive) {
      rec.enabled = false;
      return;
    }
    const liveCount = latestSpeciesCounts.get(rec.speciesId) ?? 0;
    if (liveCount <= 0) {
      rec.enabled = false;
      return;
    }
    const baseStock = baselineStockForSpecies(rec.speciesId);
    const ratio = THREE.MathUtils.clamp(liveCount / baseStock, 0.25, 1.0);
    rec.enabled = ((rec.slotInSpecies % 10) / 10) < ratio + 0.08;

    if (rec.enabled) {
      const meanH = THREE.MathUtils.clamp((latestSpeciesHealth.get(rec.speciesId) ?? liveCount) / liveCount, 0.15, 1);
      const meanHu = THREE.MathUtils.clamp((latestSpeciesHunger.get(rec.speciesId) ?? liveCount * 0.2) / liveCount, 0, 0.98);
      const indivVar = ((rec.slotInSpecies % 5) - 2) * 0.03;
      rec.bio.health = THREE.MathUtils.clamp(meanH + indivVar * 0.5, 0.12, 1);
      rec.bio.hunger = THREE.MathUtils.clamp(meanHu + indivVar, 0.02, 0.96);
      rec.bio.satiety = THREE.MathUtils.clamp(1 - rec.bio.hunger, 0.04, 0.98);
    }
  }

  function getOrBuildCellFauna(cellIdx: number): GlobalFaunaRecord[] {
    const hit = faunaCellCache.get(cellIdx);
    if (hit) return hit;

    const center = faunaCellCenters[cellIdx]!;
    computeSphereTangentBasis(center.x, center.y, center.z, scratchEast, scratchUp, scratchSouth);
    const records: GlobalFaunaRecord[] = [];
    const probes = 440;

    /** The animal, if any, that the hashed probe `h` puts in this cell. */
    const place = (h: number, p: number, newcomer: boolean, slot: number): GlobalFaunaRecord | null => {
      const u1 = ((h & 0xffff) + 0.5) / 65536;
      const u2 = (((h >>> 16) & 0xffff) + 0.5) / 65536;

      const rRad = Math.sqrt(u1) * FAUNA_CELL_RADIUS_RAD;
      const ang = u2 * Math.PI * 2;
      const cr = Math.cos(rRad), sr = Math.sin(rRad);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const tx = scratchEast.x * ca + scratchSouth.x * sa;
      const ty = scratchEast.y * ca + scratchSouth.y * sa;
      const tz = scratchEast.z * ca + scratchSouth.z * sa;
      const ux = center.x * cr + tx * sr;
      const uy = center.y * cr + ty * sr;
      const uz = center.z * cr + tz * sr;

      if (isInsideHomeSimSquare(ux, uy, uz)) return null;

      let closestCell = cellIdx;
      let bestDot = ux * center.x + uy * center.y + uz * center.z;
      for (let other = 0; other < faunaCellCenters.length; other += 1) {
        if (other === cellIdx) continue;
        const oc = faunaCellCenters[other]!;
        if (ux * oc.x + uy * oc.y + uz * oc.z > bestDot + 1e-6) {
          closestCell = other;
          break;
        }
      }
      if (closestCell !== cellIdx) return null;

      const sample = terrain.sampleAtDirection(ux, uy, uz);
      let h2 = Math.imul(h ^ 0x9e3779b9, 1664525) >>> 0;
      h2 = (h2 + 1013904223) >>> 0;
      const rollA = (h2 & 0xffff) / 65535;
      const rollB = ((h2 >>> 16) & 0xffff) / 65535;

      let species: AnimalType | null;
      if (newcomer) {
        const living = (NEWCOMERS_BY_BIOME[sample.biome] ?? []).filter((id) => LAND_FAUNA_HEAD_COUNT[id] > 0);
        species = living.length > 0 ? living[Math.floor(rollB * living.length) % living.length]! : null;
      } else {
        species = chooseSpeciesForSample(sample.biome, sample.height, rollA, rollB);
      }
      if (!species || !isRenderAnimalSpecies(species)) return null;

      const spec = SPECIES_RENDER_SPECS[species];
      const constrained = terrain.constrainDirectionToHabitat(ux, uy, uz, spec.habitat, species);
      if (isInsideHomeSimSquare(constrained.ux, constrained.uy, constrained.uz)) return null;

      const id = newcomer
        ? `globe:c${cellIdx}:new:${species}:${slot}`
        : `globe:c${cellIdx}:${species}:${slot}`;
      const homeDir = new THREE.Vector3(constrained.ux, constrained.uy, constrained.uz).normalize();
      const dir = homeDir.clone();
      const initHeading = rollA * Math.PI * 2;
      const fwd = initHeadingTangent(dir.x, dir.y, dir.z, initHeading, new THREE.Vector3());
      const targetDir = homeDir.clone();
      const phase = rollB * Math.PI * 2;
      const idlePhase = ((rollA + rollB) * Math.PI) % (Math.PI * 2);
      pickSphericalWaypoint(homeDir, fwd, spec.habitat, species, p + cellIdx, phase, targetDir);

      const juvenile = p % 7 === 3;
      const lifeDays = computeIndividualLifeExpectancyDays(species, id);
      const ageDays = computeSeededInitialAgeDays(species, lifeDays, juvenile, id);
      const actionState = defaultLocomotion(species, constrained.sample.height - terrain.waterLevel);

      const rec: GlobalFaunaRecord = {
        id,
        speciesId: species,
        slotInSpecies: slot,
        homeDir,
        dir,
        fwd,
        targetDir,
        juvenile,
        scaleFactor: juvenile ? 0.64 : 0.94 + (p % 5) * 0.03,
        phase,
        idlePhase,
        speed: spec.cruiseSpeed * (0.9 + (p % 5) * 0.05),
        stateTimer: 1.5 + (p % 6) * 0.85,
        actionState,
        enabled: false,
        newcomer,
        bio: {
          health: 0.96,
          hunger: 0.18,
          satiety: 0.82,
          ageDays,
          lifeExpectancyDays: lifeDays,
          simState: actionState,
        },
      };
      updateRecordFromLiveStats(rec);
      globalRecordById.set(id, rec);
      return rec;
    };

    for (let p = 0; p < probes && records.length < 104; p += 1) {
      let h = (Math.imul(cellIdx + 17, 374761393) ^ Math.imul(p + 31, 668265263) ^ seed) >>> 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
      const rec = place(h, p, false, records.length);
      if (rec) records.push(rec);
    }

    // The newer land animals take places of their own, from probes of their own, after
    // every founding place has been set. They never take or move one.
    let newcomers = 0;
    for (let p = 0; p < NEWCOMER_PROBES && newcomers < NEWCOMER_PLACES_PER_CELL; p += 1) {
      let h = (Math.imul(cellIdx + 101, 2246822519) ^ Math.imul(p + 7, 3266489917) ^ seed) >>> 0;
      h = Math.imul(h ^ (h >>> 15), 2654435761) >>> 0;
      const rec = place(h, p, true, newcomers);
      if (rec) {
        records.push(rec);
        newcomers += 1;
      }
    }

    faunaCellCache.set(cellIdx, records);
    return records;
  }

  function placeAgentOnSphere(agent: AnimalAgent, verticalOffset = 0): void {
    const spec = agent.rig.spec;
    let ux: number, uy: number, uz: number;
    if (agent.useIntrinsicSphereMotion) {
      ux = agent.dir.x;
      uy = agent.dir.y;
      uz = agent.dir.z;
    } else {
      coordsToSphereDirection(agent.x, agent.z, terrain.sphereRadius, agent.dir);
      ux = agent.dir.x;
      uy = agent.dir.y;
      uz = agent.dir.z;
    }

    const sample = cachedAgentSample(agent);
    let baseElevation: number;

    if (spec.habitat === 'aquatic') {
      const floorClearance = sample.height + 0.16;
      baseElevation = Math.max(floorClearance, terrain.waterLevel + spec.swimDepth);
    } else if (spec.habitat === 'aerial') {
      const groundOrWater = Math.max(sample.height, terrain.waterLevel);
      if (
        agent.actionState === 'idle' ||
        agent.actionState === 'eat' ||
        agent.actionState === 'walk'
      ) {
        baseElevation = groundOrWater + 0.14;
      } else if (agent.currentAltitude !== null) {
        baseElevation = Math.max(groundOrWater + 1.4, agent.currentAltitude);
      } else {
        baseElevation = groundOrWater + spec.flightAltitude;
      }
    } else if (spec.habitat === 'amphibious') {
      if (sample.height < terrain.waterLevel - 0.04) {
        baseElevation = terrain.waterLevel + spec.swimDepth;
      } else {
        baseElevation = Math.max(sample.height, terrain.waterLevel);
      }
    } else {
      baseElevation = Math.max(sample.height, terrain.waterLevel + 0.03);
    }

    directionToSpherePoint(ux, uy, uz, terrain.sphereRadius, baseElevation + verticalOffset, scratchPos);
    const useSlopeAlign =
      spec.habitat === 'terrestrial' ||
      (spec.habitat === 'amphibious' && sample.height >= terrain.waterLevel);

    if (useSlopeAlign) {
      const cached = agentTerrainCache.get(agent);
      if (cached?.normal) {
        scratchNormal.copy(cached.normal);
      } else {
        terrain.surfaceNormalAtDirection(ux, uy, uz, scratchNormal);
        if (cached) cached.normal = scratchNormal.clone();
      }
      scratchUp.set(ux, uy, uz);
      scratchNormal.lerp(scratchUp, 0.48).normalize();
    }

    if (agent.useIntrinsicSphereMotion) {
      orientOnSphereWithForward(
        ux,
        uy,
        uz,
        agent.fwd.x,
        agent.fwd.y,
        agent.fwd.z,
        alignQuat,
        useSlopeAlign ? scratchNormal : undefined,
      );
    } else if (useSlopeAlign) {
      orientOnSphere(agent.x, agent.z, terrain.sphereRadius, agent.heading, alignQuat, scratchNormal);
    } else {
      orientOnSphere(agent.x, agent.z, terrain.sphereRadius, agent.heading, alignQuat);
    }

    agent.root.position.copy(scratchPos);
    agent.root.quaternion.copy(alignQuat);
  }

  function acquireAgent(species: AnimalType, id: string): AnimalAgent {
    const bucket = inactiveBySpecies.get(species);
    if (bucket && bucket.length > 0) {
      const reused = bucket.pop()!;
      reused.id = id;
      reused.root.visible = true;
      reused.dyingProgress = 0;
      reused.useIntrinsicSphereMotion = false;
      reused.posture = undefined;
      reused.pounceT = 0;
      reused.bio.activity = undefined;
      return reused;
    }

    const idx = spawnCounter++;
    const rig = buildAnimalRig(species, pool, seed + idx);
    markRigUndrawn(rig.root);
    const clips = buildRigAnimationClips(rig);
    const mixer = new THREE.AnimationMixer(rig.root);
    const idleAction = mixer.clipAction(clips.idle);
    const walkAction = mixer.clipAction(clips.move);
    idleAction.play();
    walkAction.play();
    walkAction.setEffectiveWeight(0);

    const speciesIdx = RENDER_ANIMAL_SPECIES.indexOf(species);
    const start = terrain.findHabitatPoint(rig.spec.habitat, idx, speciesIdx, species);
    const startDir = coordsToSphereDirection(start.x, start.z, terrain.sphereRadius);
    const initHeading = (idx * 1.7) % (Math.PI * 2);
    const startFwd = initHeadingTangent(startDir.x, startDir.y, startDir.z, initHeading, new THREE.Vector3());
    group.add(rig.root);

    const defaultLifeDays = computeIndividualLifeExpectancyDays(species, id);
    const defaultAction = defaultLocomotion(species, start.sample.height - terrain.waterLevel);

    const agent: AnimalAgent = {
      id,
      speciesId: species,
      rig,
      root: rig.root,
      mixer,
      idleAction,
      walkAction,
      x: start.x,
      z: start.z,
      targetX: start.x,
      targetZ: start.z,
      dir: startDir,
      fwd: startFwd,
      homeDir: startDir.clone(),
      targetDir: startDir.clone(),
      useIntrinsicSphereMotion: false,
      targetAltitude: null,
      currentAltitude: null,
      vx: 0,
      vz: 0,
      heading: initHeading,
      desiredHeading: initHeading,
      turnRate: 0,
      bankRad: 0,
      actionState: defaultAction,
      juvenile: false,
      scaleFactor: 1,
      displayScaleFactor: 1,
      spawnScaleBlend: 1,
      dyingProgress: 0,
      home: new THREE.Vector3(start.x, 0, start.z),
      phase: (idx * 1.13) % (Math.PI * 2),
      idlePhase: (idx * 0.79) % (Math.PI * 2),
      speed: rig.spec.cruiseSpeed * (0.9 + ((idx * 7) % 5) * 0.05),
      liveDriven: false,
      stateTimer: 1.5 + (idx % 5) * 0.9,
      poseLift: 0,
      bio: {
        health: 1,
        hunger: 0.2,
        satiety: 0.8,
        ageDays: computeSeededInitialAgeDays(species, defaultLifeDays, false, id),
        lifeExpectancyDays: defaultLifeDays,
        simState: defaultAction,
      },
      posture: undefined,
      pounceT: 0,
    };

    const posed = poseAnimalRig(agent.rig, agent.actionState, agent.phase, 0.5, 0, 0, {
      strideLocked: true,
      idlePhase: agent.idlePhase,
      bankRad: 0,
    });
    agent.poseLift = posed.verticalOffset;
    placeAgentOnSphere(agent, posed.verticalOffset);
    agents.push(agent);
    return agent;
  }

  function releaseAgent(agent: AnimalAgent): void {
    const rec = globalRecordById.get(agent.id);
    if (rec) {
      rec.dir.copy(agent.dir);
      rec.fwd.copy(agent.fwd);
      rec.targetDir.copy(agent.targetDir);
      rec.phase = agent.phase;
      rec.idlePhase = agent.idlePhase;
      rec.stateTimer = agent.stateTimer;
      rec.actionState = agent.actionState;
    }
    agent.root.visible = false;
    agent.liveDriven = false;
    agent.useIntrinsicSphereMotion = false;
    const list = inactiveBySpecies.get(agent.speciesId) ?? [];
    list.push(agent);
    inactiveBySpecies.set(agent.speciesId, list);
  }

  function pickAutonomousWaypoint(agent: AnimalAgent, stepSeed: number): void {
    const spec = agent.rig.spec;
    const roamRadius =
      spec.habitat === 'aerial'
        ? 16
        : spec.habitat === 'aquatic'
          ? 11
          : spec.habitat === 'amphibious'
            ? 6.5
            : 9.5;
    const ang = agent.heading + Math.sin(stepSeed * 2.3 + agent.phase) * 1.65;
    const candX = agent.home.x + Math.cos(ang) * roamRadius;
    const candZ = agent.home.z + Math.sin(ang) * roamRadius;
    terrain.directionFromCoords(candX, candZ, scratchToTarget);
    if (
      !terrain.directionIsHabitat(
        scratchToTarget.x,
        scratchToTarget.y,
        scratchToTarget.z,
        spec.habitat,
        agent.speciesId,
      )
    ) {
      return;
    }
    agent.targetX = candX;
    agent.targetZ = candZ;
  }

  /** Put the far-off animal of a record on show, where and as it last was. */
  function materialiseGlobalRecord(rec: GlobalFaunaRecord): void {
    const agent = acquireAgent(rec.speciesId, rec.id);
    const coords = sphereDirectionToCoords(rec.dir.x, rec.dir.y, rec.dir.z, terrain.sphereRadius);
    agent.x = coords.x;
    agent.z = coords.z;
    agent.targetX = coords.x;
    agent.targetZ = coords.z;
    agent.dir.copy(rec.dir);
    agent.fwd.copy(rec.fwd);
    agent.homeDir.copy(rec.homeDir);
    agent.targetDir.copy(rec.targetDir);
    agent.useIntrinsicSphereMotion = true;
    agent.liveDriven = false;
    agent.juvenile = rec.juvenile;
    agent.scaleFactor = rec.scaleFactor;
    agent.displayScaleFactor = rec.scaleFactor;
    agent.spawnScaleBlend = 1;
    agent.phase = rec.phase;
    agent.idlePhase = rec.idlePhase;
    agent.speed = rec.speed;
    agent.stateTimer = rec.stateTimer;
    agent.actionState = rec.actionState;
    agent.currentAltitude = null;
    agent.targetAltitude = null;
    agent.vx = rec.fwd.x * rec.speed;
    agent.vz = rec.fwd.z * rec.speed;
    agent.bio = { ...rec.bio };
    agent.root.scale.setScalar(agent.rig.spec.scale * agent.displayScaleFactor);

    const posed = poseAnimalRig(agent.rig, agent.actionState, agent.phase, 0.55, 0, 0, {
      strideLocked: true,
      idlePhase: agent.idlePhase,
      bankRad: 0,
    });
    agent.poseLift = posed.verticalOffset;
    placeAgentOnSphere(agent, posed.verticalOffset);
    activeGlobalById.set(rec.id, agent);
  }

  function reconcileGlobalHorizonAgents(): void {
    if (!enableGlobalBiosphere || !globalEcoActive) return;
    const anchorJump = lastStreamedAnchor.dot(viewAnchorDir);
    const fillNow = anchorJump < 0.92;
    lastStreamedAnchor.copy(viewAnchorDir);
    const vx = viewAnchorDir.x, vy = viewAnchorDir.y, vz = viewAnchorDir.z;

    // Release global agents once beyond the 30° (~138 ru) horizon buffer (`dot < 0.86`), unless pinned!
    let newcomersOnShow = 0;
    for (const [id, agent] of [...activeGlobalById.entries()]) {
      const rec = globalRecordById.get(id);
      const dot = agent.dir.x * vx + agent.dir.y * vy + agent.dir.z * vz;
      if (!rec || !rec.enabled || (dot < 0.86 && id !== pinnedEntityId)) {
        activeGlobalById.delete(id);
        releaseAgent(agent);
      } else if (rec.newcomer) {
        newcomersOnShow += 1;
      }
    }
    // A founding animal standing by leaves on the same terms as one on show.
    for (const [id, rec] of [...foundersStandingBy.entries()]) {
      const dot = rec.dir.x * vx + rec.dir.y * vy + rec.dir.z * vz;
      if (!rec.enabled || dot < 0.86) foundersStandingBy.delete(id);
    }

    const totalBudget = Math.min(145, maxAgents - activeByEntityId.size);
    if (totalBudget <= 0) return;

    // Activate spherical cells overlapping the camera's 26° (~120 ru) visible cap (`dot >= 0.84`) sorted nearest-first!
    const nearCells: { idx: number; dot: number }[] = [];
    for (let c = 0; c < faunaCellCenters.length; c += 1) {
      const cc = faunaCellCenters[c]!;
      const dot = cc.x * vx + cc.y * vy + cc.z * vz;
      if (dot >= 0.72) {
        nearCells.push({ idx: c, dot });
      }
    }
    nearCells.sort((a, b) => b.dot - a.dot);

    // The founding animals are chosen as they always were, as if there were no newer ones:
    // an animal the newer ones have left no room for stands by instead of going on show.
    const foundersChosen = () => activeGlobalById.size - newcomersOnShow + foundersStandingBy.size;
    faunaBacklog = false;
    let spawned = 0;
    let builtCells = 0;
    const cellBudget = fillNow ? 8 : 1;
    const spawnBudget = fillNow ? 80 : 12;
    for (const { idx: cellIdx } of nearCells) {
      if (foundersChosen() >= totalBudget) break;
      if (!faunaCellCache.has(cellIdx)) {
        if (builtCells >= cellBudget) {
          faunaBacklog = true;
          continue;
        }
        builtCells += 1;
      }
      const cellRecords = getOrBuildCellFauna(cellIdx);
      for (let i = 0; i < cellRecords.length; i += 1) {
        if (foundersChosen() >= totalBudget) break;
        if (spawned >= spawnBudget) {
          faunaBacklog = true;
          break;
        }
        const rec = cellRecords[i]!;
        if (!rec.enabled || rec.newcomer) continue;
        if (activeGlobalById.has(rec.id) || foundersStandingBy.has(rec.id)) continue;

        const dot = rec.dir.x * vx + rec.dir.y * vy + rec.dir.z * vz;
        if (dot < 0.75 && rec.id !== pinnedEntityId) continue;

        if (activeGlobalById.size >= totalBudget) {
          foundersStandingBy.set(rec.id, rec);
          continue;
        }
        materialiseGlobalRecord(rec);
        spawned += 1;
      }
    }

    // The newer land animals join them from places of their own, nearest first. At the cap
    // an animal goes on show only in place of the farthest one on show, and only when that
    // one is farther off than it is, so the cap only ever costs the farthest animals. A world
    // with none of the newer animals living on the home patch never gets this far.
    const waiting: { rec: GlobalFaunaRecord; dot: number }[] = [];
    for (const rec of foundersStandingBy.values()) {
      waiting.push({ rec, dot: rec.dir.x * vx + rec.dir.y * vy + rec.dir.z * vz });
    }
    for (const { idx: cellIdx } of nearCells) {
      const cellRecords = faunaCellCache.get(cellIdx);
      if (!cellRecords) continue;
      for (let i = cellRecords.length - 1; i >= 0 && cellRecords[i]!.newcomer; i -= 1) {
        const rec = cellRecords[i]!;
        if (!rec.enabled || activeGlobalById.has(rec.id)) continue;
        const dot = rec.dir.x * vx + rec.dir.y * vy + rec.dir.z * vz;
        // Inside the buffer an animal is kept in, so it is never put on show and then let go.
        if (dot >= 0.86) waiting.push({ rec, dot });
      }
    }
    if (waiting.length === 0) return;
    waiting.sort((a, b) => b.dot - a.dot);
    for (const { rec, dot } of waiting) {
      if (activeGlobalById.size >= totalBudget) {
        let farthestId: string | null = null;
        let farthestDot = Infinity;
        for (const [id, agent] of activeGlobalById) {
          if (id === pinnedEntityId) continue;
          const d = agent.dir.x * vx + agent.dir.y * vy + agent.dir.z * vz;
          if (d < farthestDot) {
            farthestDot = d;
            farthestId = id;
          }
        }
        if (farthestId === null || farthestDot >= dot - GLOBE_SWAP_MARGIN) break;
        if (spawned >= spawnBudget) {
          faunaBacklog = true;
          break;
        }
        const leaving = globalRecordById.get(farthestId);
        releaseAgent(activeGlobalById.get(farthestId)!);
        activeGlobalById.delete(farthestId);
        if (leaving && !leaving.newcomer) foundersStandingBy.set(leaving.id, leaving);
      } else if (spawned >= spawnBudget) {
        faunaBacklog = true;
        break;
      }
      foundersStandingBy.delete(rec.id);
      materialiseGlobalRecord(rec);
      spawned += 1;
    }
  }

  const globalFaunaPlaces = (): GlobalFaunaPlace[] => {
    const places: GlobalFaunaPlace[] = [];
    if (!enableGlobalBiosphere) return places;
    for (let c = 0; c < faunaCellCenters.length; c += 1) {
      for (const rec of getOrBuildCellFauna(c)) {
        const at = activeGlobalById.get(rec.id)?.dir ?? rec.dir;
        places.push({
          id: rec.id,
          speciesId: rec.speciesId,
          newcomer: rec.newcomer,
          enabled: rec.enabled,
          onShow: activeGlobalById.has(rec.id),
          standingBy: foundersStandingBy.has(rec.id),
          home: [rec.homeDir.x, rec.homeDir.y, rec.homeDir.z],
          at: [at.x, at.y, at.z],
        });
      }
    }
    return places;
  };

  let hasSyncedEntitiesOnce = false;

  const syncEntities: AnimalSystem['syncEntities'] = (liveEntities, syncOpts) => {
    // What is left of a kill is drawn as the animal lying where it fell, shrinking as it is eaten.
    let entities: readonly RenderEntityInput[] = liveEntities;
    const carcasses = syncOpts?.carcasses;
    if (carcasses && carcasses.length > 0 && liveEntities.length > 0) {
      carcassInputs.length = 0;
      for (const c of carcasses) {
        carcassInputs.push({
          id: c.id,
          speciesId: c.speciesId,
          x: c.x * RENDER_HORIZONTAL_SCALE,
          z: c.z * RENDER_HORIZONTAL_SCALE,
          heading: c.heading,
          state: 'dying',
          alive: false,
          health: 0,
          scale: c.scale * (0.5 + 0.5 * Math.min(1, c.ttl / Math.max(0.1, c.duration))),
        });
      }
      mergedInputs.length = 0;
      for (const e of liveEntities) mergedInputs.push(e);
      for (const c of carcassInputs) mergedInputs.push(c);
      entities = mergedInputs;
    }

    for (const a of agents) {
      if (a.root.visible && !activeByEntityId.has(a.id) && !activeGlobalById.has(a.id)) {
        releaseAgent(a);
      }
    }

    if (entities.length === 0) {
      for (const [, agent] of activeByEntityId) {
        releaseAgent(agent);
      }
      activeByEntityId.clear();
      for (const [, agent] of activeGlobalById) {
        releaseAgent(agent);
      }
      activeGlobalById.clear();
      foundersStandingBy.clear();
      globalEcoActive = false;
      for (const cellList of faunaCellCache.values()) {
        for (const rec of cellList) rec.enabled = false;
      }
      hasSyncedEntitiesOnce = false;
      return;
    }

    const immediate =
      (syncOpts?.immediate ?? false) || !hasSyncedEntitiesOnce || clockAcc === 0;
    hasSyncedEntitiesOnce = true;

    const seenIds = new Set<string>();
    const limit = Math.min(entities.length, maxAgents);

    const speciesCounts = new Map<AnimalType, number>();
    const speciesHealthSum = new Map<AnimalType, number>();
    const speciesHungerSum = new Map<AnimalType, number>();

    for (let i = 0; i < limit; i += 1) {
      const entity = entities[i]!;
      const rawSpecies: string = entity.speciesId;
      if (!isRenderAnimalSpecies(rawSpecies)) continue;
      const species: AnimalType = rawSpecies;

      const uniqueId = seenIds.has(entity.id) ? `${entity.id}#${i}` : entity.id;
      seenIds.add(uniqueId);

      let agent = activeByEntityId.get(uniqueId);
      if (agent && agent.speciesId !== species) {
        activeByEntityId.delete(uniqueId);
        releaseAgent(agent);
        agent = undefined;
      }

      const spec = SPECIES_RENDER_SPECS[species];
      let rx: number;
      let rz: number;
      let rvx: number;
      let rvz: number;
      let heading: number | undefined;
      let entityBankRad: number | undefined;
      let entityTurnRate: number | undefined;
      let rawState: string | undefined;
      let rawAnimState: string | undefined;
      let scaleMul = 1;
      let juvenile = false;
      let alive = true;
      let targetAlt: number | null = null;
      let bioHealth = 1;
      let bioHunger = 0.2;
      let bioSatiety = 0.8;
      let bioLifeDays = computeIndividualLifeExpectancyDays(species, uniqueId);
      let bioAgeDays: number | undefined;
      let activity: AnimalActivity | undefined;

      if (isFullSimEntity(entity)) {
        activity = entity.activity;
        rx = entity.position.x * RENDER_HORIZONTAL_SCALE;
        rz = entity.position.z * RENDER_HORIZONTAL_SCALE;
        rvx = entity.velocity.vx * RENDER_HORIZONTAL_SCALE;
        rvz = entity.velocity.vz * RENDER_HORIZONTAL_SCALE;
        heading = entity.heading;
        entityBankRad = entity.bankRad;
        entityTurnRate = entity.turnRate;
        rawState = entity.state;
        rawAnimState = entity.animState;
        juvenile = entity.juvenile;
        bioHealth = THREE.MathUtils.clamp(entity.health, 0, 1);
        bioHunger = THREE.MathUtils.clamp(entity.hunger, 0, 1);
        bioSatiety =
          typeof entity.satiety === 'number' && Number.isFinite(entity.satiety)
            ? THREE.MathUtils.clamp(entity.satiety, 0, 1)
            : THREE.MathUtils.clamp(1 - bioHunger, 0, 1);
        if (
          typeof entity.lifeExpectancyDays === 'number' &&
          Number.isFinite(entity.lifeExpectancyDays) &&
          entity.lifeExpectancyDays > 0
        ) {
          bioLifeDays = entity.lifeExpectancyDays;
        }
        bioAgeDays =
          typeof entity.ageDays === 'number' && Number.isFinite(entity.ageDays)
            ? Math.max(0, entity.ageDays)
            : computeSeededInitialAgeDays(species, bioLifeDays, juvenile, uniqueId);
        scaleMul =
          typeof entity.scale === 'number' && entity.scale > 0
            ? entity.scale
            : juvenile
              ? 0.62
              : 1;
        alive = entity.health > 0 && entity.state !== 'dying';
        if (spec.habitat === 'aerial' && entity.state !== 'idle' && entity.state !== 'eat' && entity.state !== 'forage') {
          targetAlt = Math.max(
            terrain.heightAt(rx, rz) + spec.flightAltitude * 0.75,
            entity.position.y * RENDER_ELEVATION_SCALE,
          );
        }
      } else {
        rx = entity.x;
        rz = entity.z;
        rvx = entity.vx ?? 0;
        rvz = entity.vz ?? 0;
        heading = entity.heading;
        rawState = entity.state;
        rawAnimState = entity.animState;
        juvenile = Boolean(entity.juvenile);
        bioHealth =
          typeof entity.health === 'number' && Number.isFinite(entity.health)
            ? THREE.MathUtils.clamp(entity.health, 0, 1)
            : 1;
        bioHunger =
          typeof entity.hunger === 'number' && Number.isFinite(entity.hunger)
            ? THREE.MathUtils.clamp(entity.hunger, 0, 1)
            : typeof entity.satiety === 'number' && Number.isFinite(entity.satiety)
              ? THREE.MathUtils.clamp(1 - entity.satiety, 0, 1)
              : 0.2;
        bioSatiety =
          typeof entity.satiety === 'number' && Number.isFinite(entity.satiety)
            ? THREE.MathUtils.clamp(entity.satiety, 0, 1)
            : THREE.MathUtils.clamp(1 - bioHunger, 0, 1);
        if (
          typeof entity.lifeExpectancyDays === 'number' &&
          Number.isFinite(entity.lifeExpectancyDays) &&
          entity.lifeExpectancyDays > 0
        ) {
          bioLifeDays = entity.lifeExpectancyDays;
        }
        bioAgeDays =
          typeof entity.ageDays === 'number' && Number.isFinite(entity.ageDays)
            ? Math.max(0, entity.ageDays)
            : computeSeededInitialAgeDays(species, bioLifeDays, juvenile, uniqueId);
        scaleMul =
          typeof entity.scale === 'number' && entity.scale > 0
            ? entity.scale
            : juvenile
              ? 0.62
              : 1;
        alive = entity.alive !== false && (entity.health === undefined || entity.health > 0);
        if (spec.habitat === 'aerial' && rawState !== 'idle' && rawState !== 'eat') {
          targetAlt =
            typeof entity.y === 'number'
              ? entity.y
              : Math.max(terrain.heightAt(rx, rz), terrain.waterLevel) + spec.flightAltitude;
        }
      }

      if (alive) {
        speciesCounts.set(species, (speciesCounts.get(species) ?? 0) + 1);
        speciesHealthSum.set(species, (speciesHealthSum.get(species) ?? 0) + bioHealth);
        speciesHungerSum.set(species, (speciesHungerSum.get(species) ?? 0) + bioHunger);
      }

      const held = agent;
      const previous = held ? lastSyncedSimPos.get(held) : undefined;
      const movedLittle =
        held !== undefined &&
        previous !== undefined &&
        (previous.x - rx) * (previous.x - rx) + (previous.z - rz) * (previous.z - rz) < 1;
      const finalPos = movedLittle
        ? { x: held.targetX, z: held.targetZ, sample: cachedAgentSample(held) }
        : !alive || rawState === 'dying'
          ? { x: rx, z: rz, sample: terrain.sample(rx, rz) }
          : terrain.constrainToHabitat(rx, rz, spec.habitat, species);
      if (held && !movedLittle) lastSyncedSimPos.set(held, { x: rx, z: rz });

      const isNewlySpawned = !agent;
      if (!agent) {
        agent = acquireAgent(species, uniqueId);
        agent.x = finalPos.x;
        agent.z = finalPos.z;
        agent.currentAltitude = targetAlt;
        agent.displayScaleFactor = scaleMul;
        // A kill lies where the animal was: it does not grow in like a newborn.
        agent.spawnScaleBlend = immediate || !alive ? 1 : 0.16;
        activeByEntityId.set(uniqueId, agent);
      } else if (immediate) {
        agent.x = finalPos.x;
        agent.z = finalPos.z;
        agent.currentAltitude = targetAlt;
        agent.displayScaleFactor = scaleMul;
        agent.spawnScaleBlend = 1;
      }

      agent.useIntrinsicSphereMotion = false;
      agent.liveDriven = true;
      agent.root.visible = true;
      agent.targetX = finalPos.x;
      agent.targetZ = finalPos.z;
      agent.targetAltitude = targetAlt;
      if (isNewlySpawned || agent.currentAltitude === null) {
        agent.currentAltitude = targetAlt;
      }
      agent.vx = rvx;
      agent.vz = rvz;
      agent.juvenile = juvenile;
      agent.scaleFactor = scaleMul;
      agent.bio = {
        health: bioHealth,
        hunger: bioHunger,
        satiety: bioSatiety,
        ageDays: bioAgeDays ?? agent.bio.ageDays,
        lifeExpectancyDays: bioLifeDays,
        simState: rawState ?? agent.actionState,
        activity,
      };
      agent.posture = postureForActivity(activity);
      if (agent.posture !== 'pounce') agent.pounceT = 0;

      if (isNewlySpawned || immediate) {
        agent.displayScaleFactor = scaleMul;
      }

      if (typeof heading === 'number' && Number.isFinite(heading)) {
        agent.desiredHeading = heading;
        if (isNewlySpawned || immediate) {
          agent.heading = heading;
        }
      } else if (Math.hypot(rvx, rvz) > 0.005) {
        const velHeading = Math.atan2(rvx, rvz);
        agent.desiredHeading = velHeading;
        if (isNewlySpawned || immediate) {
          agent.heading = velHeading;
        }
      }

      if (typeof entityBankRad === 'number' && Number.isFinite(entityBankRad) && (isNewlySpawned || immediate)) {
        agent.bankRad = entityBankRad;
      }
      if (typeof entityTurnRate === 'number' && Number.isFinite(entityTurnRate) && (isNewlySpawned || immediate)) {
        agent.turnRate = entityTurnRate;
      }

      const inWater = finalPos.sample.height < terrain.waterLevel - 0.03;
      const airborne = targetAlt !== null;
      const speedMag = Math.hypot(rvx, rvz);

      const prevAction = agent.actionState;
      agent.actionState = resolveActionState(
        species,
        rawState,
        rawAnimState,
        speedMag,
        inWater,
        airborne,
        alive,
        activity,
      );
      if (agent.actionState === 'dying') {
        if (prevAction !== 'dying') {
          agent.dyingProgress = 0;
        }
      } else {
        agent.dyingProgress = 0;
      }

      const dyingShrink = 1 - agent.dyingProgress * 0.28;
      agent.root.scale.setScalar(
        spec.scale * agent.displayScaleFactor * agent.spawnScaleBlend * dyingShrink,
      );

      if (isNewlySpawned || immediate || agentIsDrawn(agent)) {
        poseOpts.idlePhase = agent.idlePhase;
        poseOpts.bankRad = agent.bankRad;
        poseOpts.posture = agent.posture;
        poseOpts.pounceT = agent.pounceT;
        poseOpts.highPounce = SPECIES_BEHAVIOUR[species].hunt?.strike === 'pounce';
        agent.poseLift = poseAnimalRig(
          agent.rig,
          agent.actionState,
          agent.phase,
          Math.min(1.8, speedMag / Math.max(0.03, spec.cruiseSpeed)),
          agent.turnRate,
          agent.dyingProgress,
          poseOpts,
        ).verticalOffset;
      }
      placeAgentOnSphere(agent, agent.poseLift);
    }

    for (const [id, agent] of [...activeByEntityId.entries()]) {
      if (!seenIds.has(id)) {
        activeByEntityId.delete(id);
        releaseAgent(agent);
      }
    }

    // Update global 360° wildlife abundance & biological health from live ecosystem state!
    if (enableGlobalBiosphere) {
      latestSpeciesCounts = speciesCounts;
      latestSpeciesHealth = speciesHealthSum;
      latestSpeciesHunger = speciesHungerSum;
      globalEcoActive = true;
      for (const cellList of faunaCellCache.values()) {
        for (let i = 0; i < cellList.length; i += 1) {
          const rec = cellList[i]!;
          updateRecordFromLiveStats(rec);
          if (rec.enabled) {
            const liveAgent = activeGlobalById.get(rec.id);
            if (liveAgent) {
              liveAgent.bio.health = rec.bio.health;
              liveAgent.bio.hunger = rec.bio.hunger;
              liveAgent.bio.satiety = rec.bio.satiety;
            }
          }
        }
      }
      reconcileGlobalHorizonAgents();
    }
  };

  const syncCounts = (counts: Record<string, number>) => {
    if (activeByEntityId.size > 0) {
      for (const [, agent] of activeByEntityId) {
        releaseAgent(agent);
      }
      activeByEntityId.clear();
    }
    if (activeGlobalById.size > 0) {
      for (const [, agent] of activeGlobalById) {
        releaseAgent(agent);
      }
      activeGlobalById.clear();
      foundersStandingBy.clear();
    }

    const visibleBySpecies = new Map<AnimalType, AnimalAgent[]>();
    for (const a of agents) {
      if (!a.root.visible) continue;
      const list = visibleBySpecies.get(a.speciesId) ?? [];
      list.push(a);
      visibleBySpecies.set(a.speciesId, list);
    }

    let totalVisible = 0;
    for (const list of visibleBySpecies.values()) totalVisible += list.length;

    for (let sIdx = 0; sIdx < RENDER_ANIMAL_SPECIES.length; sIdx += 1) {
      const species = RENDER_ANIMAL_SPECIES[sIdx]!;
      const desired = representativeAgentCount(counts[species] ?? 0);
      const current = visibleBySpecies.get(species) ?? [];

      while (current.length > desired) {
        const removed = current.pop()!;
        releaseAgent(removed);
        totalVisible -= 1;
      }

      while (current.length < desired && totalVisible < maxAgents) {
        const slotIndex = current.length;
        const agent = acquireAgent(species, `count:${species}:${slotIndex}`);
        agent.liveDriven = false;
        agent.useIntrinsicSphereMotion = false;
        agent.juvenile = false;
        agent.scaleFactor = 1;
        agent.displayScaleFactor = 1;
        agent.spawnScaleBlend = 1;
        agent.root.scale.setScalar(agent.rig.spec.scale);
        const homePt = terrain.findHabitatPoint(
          agent.rig.spec.habitat,
          slotIndex,
          sIdx,
          species,
        );
        agent.home.set(homePt.x, 0, homePt.z);
        agent.x = homePt.x;
        agent.z = homePt.z;
        pickAutonomousWaypoint(agent, slotIndex + sIdx);
        agent.actionState = defaultLocomotion(
          species,
          homePt.sample.height - terrain.waterLevel,
        );
        const posed = poseAnimalRig(agent.rig, agent.actionState, agent.phase, 0.6, 0, 0, {
          strideLocked: true,
          idlePhase: agent.idlePhase,
          bankRad: 0,
        });
        agent.poseLift = posed.verticalOffset;
        placeAgentOnSphere(agent, posed.verticalOffset);
        current.push(agent);
        totalVisible += 1;
      }

      visibleBySpecies.set(species, current);
    }
  };

  const setViewAnchorNormal = (ux: number, uy: number, uz: number) => {
    const len = Math.hypot(ux, uy, uz);
    if (len < 1e-6) return;
    viewAnchorDir.set(ux / len, uy / len, uz / len);
    if (enableGlobalBiosphere && viewAnchorDir.dot(lastStreamedAnchor) < 0.9992) {
      reconcileGlobalHorizonAgents();
    }
  };

  const setViewFrustum = (frustum: THREE.Frustum | null) => {
    viewFrustum = frustum;
  };

  const setPinnedEntityId = (id: string | null) => {
    if (pinnedEntityId === id) return;
    pinnedEntityId = id;
    if (enableGlobalBiosphere) {
      reconcileGlobalHorizonAgents();
    }
  };

  let clockAcc = 0;

  const update = (dt: number, reduceMotion: boolean) => {
    if (faunaBacklog && enableGlobalBiosphere) reconcileGlobalHorizonAgents();
    clockAcc += dt;

    for (const agent of agents) {
      if (!agent.root.visible) continue;

      if (reduceMotion) {
        agent.mixer.setTime(0);
        agent.spawnScaleBlend = 1;
        agent.displayScaleFactor = agent.scaleFactor;
        agent.root.scale.setScalar(agent.rig.spec.scale * agent.displayScaleFactor);
        if (agent.liveDriven) {
          agent.x = agent.targetX;
          agent.z = agent.targetZ;
          agent.currentAltitude = agent.targetAltitude;
        }
        if (agentFacesCamera(agent)) poseAndPlace(agent, 'idle', 0, 0, 0);
        continue;
      }

      const facesCamera = agentFacesCamera(agent);
      if (facesCamera && agentIsDrawn(agent)) agent.mixer.update(dt);
      const spec = agent.rig.spec;

      agent.spawnScaleBlend = THREE.MathUtils.damp(
        agent.spawnScaleBlend,
        1,
        3.6,
        dt,
      );
      agent.displayScaleFactor = THREE.MathUtils.damp(
        agent.displayScaleFactor,
        agent.scaleFactor,
        4.5,
        dt,
      );

      if (agent.actionState === 'dying') {
        agent.dyingProgress = Math.min(1, agent.dyingProgress + dt * 0.85);
        const dyingShrink = 1 - agent.dyingProgress * 0.28;
        agent.root.scale.setScalar(
          spec.scale * agent.displayScaleFactor * agent.spawnScaleBlend * dyingShrink,
        );
        if (facesCamera) poseAndPlace(agent, 'dying', agent.phase, 0, 0);
        continue;
      }

      agent.root.scale.setScalar(
        spec.scale * agent.displayScaleFactor * agent.spawnScaleBlend,
      );

      let actualSpeedRu = 0;

      if (agent.useIntrinsicSphereMotion) {
        // Chart-free intrinsic great-circle roaming on S² (exact 0% distortion at poles & 180° antipode!).
        agent.stateTimer -= dt;
        const cosDist = THREE.MathUtils.clamp(agent.dir.dot(agent.targetDir), -1, 1);
        const arcDistRu = Math.acos(cosDist) * terrain.sphereRadius;

        if (agent.stateTimer <= 0 || arcDistRu < 0.45) {
          pickSphericalWaypoint(
            agent.homeDir,
            agent.fwd,
            spec.habitat,
            agent.speciesId,
            clockAcc + agent.idlePhase,
            agent.phase,
            agent.targetDir,
          );
          const sample = cachedAgentSample(agent);
          const relH = sample.height - terrain.waterLevel;
          const profile = getSpeciesLocomotionProfile(agent.speciesId);
          const roll = Math.abs(Math.sin(clockAcc * 1.7 + agent.idlePhase * 3.1));

          if (spec.habitat === 'aerial') {
            agent.actionState = roll > 0.88 ? 'hunt' : roll < 0.18 ? 'idle' : 'fly';
            agent.stateTimer =
              agent.actionState === 'hunt'
                ? 1.6
                : agent.actionState === 'idle'
                  ? profile.dutyCycle.pauseBoutSec
                  : profile.dutyCycle.moveBoutSec;
          } else if (spec.habitat === 'aquatic') {
            agent.actionState = roll > 0.86 && agent.speciesId === 'shark' ? 'hunt' : 'swim';
            agent.stateTimer = Math.max(2.5, profile.dutyCycle.moveBoutSec * 0.4);
          } else if (spec.habitat === 'amphibious' && relH < -0.06) {
            agent.actionState = 'swim';
            agent.stateTimer = Math.max(2.4, profile.dutyCycle.moveBoutSec);
          } else if (roll < 0.34 && !profile.obligateContinuousMover) {
            agent.actionState = roll < 0.16 ? 'eat' : 'idle';
            agent.stateTimer = Math.max(1.4, profile.dutyCycle.pauseBoutSec);
          } else if (roll > 0.9) {
            agent.actionState = 'run';
            agent.stateTimer = Math.min(2.6, profile.stamina.burstDurationSec * 0.5);
          } else {
            agent.actionState = 'walk';
            agent.stateTimer = Math.max(1.5, profile.dutyCycle.moveBoutSec);
          }
          agent.bio.simState = agent.actionState;
        }

        const canMove =
          agent.actionState !== 'idle' &&
          agent.actionState !== 'eat' &&
          (agent.actionState !== 'hunt' || spec.habitat !== 'terrestrial');

        if (canMove && arcDistRu > 0.04) {
          const sampleHere = cachedAgentSample(agent);
          const airborne = spec.habitat === 'aerial' && agent.actionState !== 'walk';
          mediumOpts.biome = sampleHere.biome;
          mediumOpts.slope = sampleHere.slope;
          mediumOpts.airborne = airborne;
          mediumOpts.tier = agent.actionState === 'run' ? 'burst' : 'cruise';
          const mediumMult = computeMediumSpeedMultiplier(agent.speciesId, mediumOpts);
          const profile = getSpeciesLocomotionProfile(agent.speciesId);
          const tierRatio =
            agent.actionState === 'run'
              ? Math.min(2.8, profile.speedsMps.burst / Math.max(0.1, profile.speedsMps.cruise))
              : 1;

          // Smoothly steer tangent `fwd` toward `targetDir` on the tangent plane!
          scratchToTarget
            .copy(agent.targetDir)
            .addScaledVector(agent.dir, -agent.targetDir.dot(agent.dir));
          if (scratchToTarget.lengthSq() > 1e-10) {
            scratchToTarget.normalize();
            scratchEast.crossVectors(agent.dir, agent.fwd).normalize();
            const signedErr = Math.atan2(
              scratchToTarget.dot(scratchEast),
              THREE.MathUtils.clamp(scratchToTarget.dot(agent.fwd), -1, 1),
            );
            headingOpts.currentHeading = 0;
            headingOpts.desiredHeading = signedErr;
            headingOpts.prevTurnRate = agent.turnRate;
            headingOpts.prevBankRad = agent.bankRad;
            headingOpts.speedMps = renderSpeedToMetersPerSec(agent.speed * mediumMult * tierRatio);
            headingOpts.inWater = sampleHere.height < terrain.waterLevel - 0.03;
            headingOpts.airborne = airborne;
            headingOpts.dt = dt;
            const turnOut = stepHeadingAndBank(agent.speciesId, headingOpts, headingOut);
            rotateTangentAroundNormal(agent.dir, agent.fwd, turnOut.heading);
            agent.turnRate = turnOut.turnRate;
            agent.bankRad = turnOut.bankRad;
          }

          const stepLen = Math.min(arcDistRu, agent.speed * mediumMult * tierRatio * dt);
          const prevDirX = agent.dir.x, prevDirY = agent.dir.y, prevDirZ = agent.dir.z;
          stepAlongGreatCircle(agent.dir, agent.fwd, stepLen, terrain.sphereRadius);
          if (
            !terrain.sampleIsHabitat(
              cachedAgentSample(agent),
              spec.habitat,
              agent.speciesId,
            )
          ) {
            const valid = terrain.constrainDirectionToHabitat(
              agent.dir.x,
              agent.dir.y,
              agent.dir.z,
              spec.habitat,
              agent.speciesId,
            );
            agent.dir.set(valid.ux, valid.uy, valid.uz);
          }
          agent.dir.normalize();
          agent.fwd.addScaledVector(agent.dir, -agent.fwd.dot(agent.dir)).normalize();

          const movedChord = Math.hypot(
            agent.dir.x - prevDirX,
            agent.dir.y - prevDirY,
            agent.dir.z - prevDirZ,
          );
          actualSpeedRu = dt > 1e-4 ? (movedChord * terrain.sphereRadius) / dt : 0;
          const coords = sphereDirectionToCoords(
            agent.dir.x,
            agent.dir.y,
            agent.dir.z,
            terrain.sphereRadius,
            coordsScratch,
          );
          agent.x = coords.x;
          agent.z = coords.z;
          agent.vx = agent.fwd.x * actualSpeedRu;
          agent.vz = agent.fwd.z * actualSpeedRu;
        } else {
          agent.vx = 0;
          agent.vz = 0;
          agent.turnRate *= Math.exp(-6 * dt);
          agent.bankRad *= Math.exp(-6 * dt);
        }

        const sampleAfter = cachedAgentSample(agent);
        const inWaterNow =
          spec.habitat === 'aquatic' ||
          (spec.habitat === 'amphibious' && sampleAfter.height < terrain.waterLevel - 0.03);
        const airborneNow =
          spec.habitat === 'aerial' &&
          agent.actionState !== 'idle' &&
          agent.actionState !== 'eat' &&
          agent.actionState !== 'walk';

        strideOpts.prevLocoPhase = agent.phase;
        strideOpts.prevIdlePhase = agent.idlePhase;
        strideOpts.renderSpeedRu = actualSpeedRu;
        strideOpts.actionState = agent.actionState;
        strideOpts.inWater = inWaterNow;
        strideOpts.airborne = airborneNow;
        strideOpts.entityScale = agent.displayScaleFactor;
        strideOpts.dt = dt;
        const phaseOut = stepStrideAnimationPhase(agent.speciesId, strideOpts, strideOut);
        agent.phase = phaseOut.locoPhase;
        agent.idlePhase = phaseOut.idlePhase;

        agent.walkAction.setEffectiveWeight(phaseOut.walkBlendWeight);
        agent.idleAction.setEffectiveWeight(1 - phaseOut.walkBlendWeight * 0.65);

        if (facesCamera) {
          poseOpts.idlePhase = agent.idlePhase;
          poseOpts.bankRad = agent.bankRad;
          poseOpts.posture = undefined;
          poseOpts.pounceT = 0;
          poseOpts.highPounce = false;
          poseAndPlace(
            agent,
            agent.actionState,
            agent.phase,
            phaseOut.normalizedSpeed,
            agent.turnRate,
            poseOpts,
          );
        }
        continue;
      }

      const prevX = agent.x;
      const prevZ = agent.z;

      if (agent.liveDriven) {
        const wrappedJump =
          Math.abs(agent.targetX - agent.x) > WORLD.simPatchHalfExtent ||
          Math.abs(agent.targetZ - agent.z) > WORLD.simPatchHalfExtent;
        const nextX = wrappedJump
          ? agent.targetX
          : THREE.MathUtils.damp(agent.x + agent.vx * dt * 0.3, agent.targetX, 9.0, dt);
        const nextZ = wrappedJump
          ? agent.targetZ
          : THREE.MathUtils.damp(agent.z + agent.vz * dt * 0.3, agent.targetZ, 9.0, dt);
        agent.x = nextX;
        agent.z = nextZ;
        if (terrain.sampleIsHabitat(cachedAgentSample(agent), spec.habitat, agent.speciesId)) {
          agent.x = nextX;
          agent.z = nextZ;
        } else {
          const valid = terrain.constrainToHabitat(nextX, nextZ, spec.habitat, agent.speciesId);
          agent.x = valid.x;
          agent.z = valid.z;
        }
        if (agent.targetAltitude !== null) {
          agent.currentAltitude =
            agent.currentAltitude === null
              ? agent.targetAltitude
              : THREE.MathUtils.damp(agent.currentAltitude, agent.targetAltitude, 6, dt);
        } else {
          agent.currentAltitude = null;
        }
      } else {
        agent.stateTimer -= dt;
        const dx = agent.targetX - agent.x;
        const dz = agent.targetZ - agent.z;
        const dist = Math.hypot(dx, dz);

        if (agent.stateTimer <= 0 || dist < 0.35) {
          pickAutonomousWaypoint(agent, clockAcc + agent.idlePhase);
          const sample = cachedAgentSample(agent);
          const relH = sample.height - terrain.waterLevel;
          const profile = getSpeciesLocomotionProfile(agent.speciesId);
          const roll = Math.abs(Math.sin(clockAcc * 1.7 + agent.idlePhase * 3.1));

          if (spec.habitat === 'aerial') {
            agent.actionState = roll > 0.88 ? 'hunt' : roll < 0.22 ? 'idle' : 'fly';
            agent.stateTimer =
              agent.actionState === 'hunt'
                ? 1.6
                : agent.actionState === 'idle'
                  ? profile.dutyCycle.pauseBoutSec
                  : profile.dutyCycle.moveBoutSec;
          } else if (spec.habitat === 'aquatic') {
            agent.actionState = roll > 0.86 && agent.speciesId === 'shark' ? 'hunt' : 'swim';
            agent.stateTimer = Math.max(2.5, profile.dutyCycle.moveBoutSec * 0.4);
          } else if (spec.habitat === 'amphibious' && relH < -0.06) {
            agent.actionState = 'swim';
            agent.stateTimer = Math.max(2.4, profile.dutyCycle.moveBoutSec);
          } else if (roll < 0.38 && !profile.obligateContinuousMover) {
            agent.actionState = roll < 0.18 ? 'eat' : 'idle';
            agent.stateTimer = Math.max(1.4, profile.dutyCycle.pauseBoutSec);
          } else if (roll > 0.9) {
            agent.actionState = 'run';
            agent.stateTimer = Math.min(2.6, profile.stamina.burstDurationSec * 0.5);
          } else {
            agent.actionState = 'walk';
            agent.stateTimer = Math.max(1.5, profile.dutyCycle.moveBoutSec);
          }
        }

        const canMove =
          agent.actionState !== 'idle' &&
          agent.actionState !== 'eat' &&
          (agent.actionState !== 'hunt' || spec.habitat !== 'terrestrial');

        if (canMove && dist > 0.03) {
          const sampleHere = cachedAgentSample(agent);
          const airborne = spec.habitat === 'aerial' && agent.actionState !== 'walk';
          mediumOpts.biome = sampleHere.biome;
          mediumOpts.slope = sampleHere.slope;
          mediumOpts.airborne = airborne;
          mediumOpts.tier = agent.actionState === 'run' ? 'burst' : 'cruise';
          const mediumMult = computeMediumSpeedMultiplier(agent.speciesId, mediumOpts);
          const profile = getSpeciesLocomotionProfile(agent.speciesId);
          const tierRatio =
            agent.actionState === 'run'
              ? Math.min(2.8, profile.speedsMps.burst / Math.max(0.1, profile.speedsMps.cruise))
              : 1;
          const stepLen = Math.min(dist, agent.speed * mediumMult * tierRatio * dt);
          const candX = agent.x + (dx / dist) * stepLen;
          const candZ = agent.z + (dz / dist) * stepLen;
          agent.x = candX;
          agent.z = candZ;
          if (
            terrain.sampleIsHabitat(
              cachedAgentSample(agent),
              spec.habitat,
              agent.speciesId,
            )
          ) {
            agent.x = candX;
            agent.z = candZ;
          } else {
            const valid = terrain.constrainToHabitat(candX, candZ, spec.habitat, agent.speciesId);
            agent.x = valid.x;
            agent.z = valid.z;
          }
          agent.desiredHeading = Math.atan2(dx, dz);
        }
      }

      const movedX = agent.x - prevX;
      const movedZ = agent.z - prevZ;
      actualSpeedRu = dt > 1e-4 ? Math.hypot(movedX, movedZ) / dt : 0;
      const sampleAfter = cachedAgentSample(agent);
      const inWaterNow =
        spec.habitat === 'aquatic' ||
        (spec.habitat === 'amphibious' && sampleAfter.height < terrain.waterLevel - 0.03);
      const airborneNow =
        spec.habitat === 'aerial' &&
        agent.actionState !== 'idle' &&
        agent.actionState !== 'eat' &&
        agent.actionState !== 'walk';

      if (Math.hypot(movedX, movedZ) > 0.0002) {
        agent.desiredHeading = Math.atan2(movedX, movedZ);
      }

      headingOpts.currentHeading = agent.heading;
      headingOpts.desiredHeading = agent.desiredHeading;
      headingOpts.prevTurnRate = agent.turnRate;
      headingOpts.prevBankRad = agent.bankRad;
      headingOpts.speedMps = renderSpeedToMetersPerSec(actualSpeedRu);
      headingOpts.inWater = inWaterNow;
      headingOpts.airborne = airborneNow;
      headingOpts.dt = dt;
      const turnOut = stepHeadingAndBank(agent.speciesId, headingOpts, headingOut);
      agent.heading = turnOut.heading;
      agent.turnRate = turnOut.turnRate;
      agent.bankRad = turnOut.bankRad;

      strideOpts.prevLocoPhase = agent.phase;
      strideOpts.prevIdlePhase = agent.idlePhase;
      strideOpts.renderSpeedRu = actualSpeedRu;
      strideOpts.actionState = agent.actionState;
      strideOpts.inWater = inWaterNow;
      strideOpts.airborne = airborneNow;
      strideOpts.entityScale = agent.displayScaleFactor;
      strideOpts.dt = dt;
      const phaseOut = stepStrideAnimationPhase(agent.speciesId, strideOpts, strideOut);
      agent.phase = phaseOut.locoPhase;
      agent.idlePhase = phaseOut.idlePhase;

      agent.walkAction.setEffectiveWeight(phaseOut.walkBlendWeight);
      agent.idleAction.setEffectiveWeight(1 - phaseOut.walkBlendWeight * 0.65);

      if (agent.posture === 'pounce') {
        agent.pounceT = Math.min(1, agent.pounceT + dt / POUNCE_SEC);
      }

      if (facesCamera) {
        poseOpts.idlePhase = agent.idlePhase;
        poseOpts.bankRad = agent.bankRad;
        poseOpts.posture = agent.posture;
        poseOpts.pounceT = agent.pounceT;
        poseOpts.highPounce = SPECIES_BEHAVIOUR[agent.speciesId].hunt?.strike === 'pounce';
        poseAndPlace(
          agent,
          agent.actionState,
          agent.phase,
          phaseOut.normalizedSpeed,
          agent.turnRate,
          poseOpts,
        );
      }
    }
    publishAnimalDraws();
  };

  const getVisibleCount = (speciesId?: string): number => {
    let n = 0;
    for (const a of agents) {
      if (!a.root.visible) continue;
      if (!speciesId || a.speciesId === speciesId) n += 1;
    }
    return n;
  };

  const getVisibleCountInCap = (
    ux: number,
    uy: number,
    uz: number,
    cosHalfAngle = 0.75,
  ): number => {
    const inv = 1 / (Math.hypot(ux, uy, uz) || 1);
    const nx = ux * inv, ny = uy * inv, nz = uz * inv;
    let n = 0;
    for (const a of agents) {
      if (!a.root.visible) continue;
      if (a.dir.x * nx + a.dir.y * ny + a.dir.z * nz >= cosHalfAngle) {
        n += 1;
      }
    }
    return n;
  };

  const getAgentById = (id: string): AnimalAgent | undefined => {
    const active = activeByEntityId.get(id) ?? activeGlobalById.get(id);
    if (active && active.root.visible) return active;
    return agents.find((a) => a.root.visible && a.id === id);
  };

  const dispose = () => {
    for (const agent of agents) {
      agent.mixer.stopAllAction();
    }
    agents.length = 0;
    animalBatches.clear();
    activeByEntityId.clear();
    activeGlobalById.clear();
    foundersStandingBy.clear();
    inactiveBySpecies.clear();
    pool.dispose();
    group.clear();
  };

  return {
    group,
    agents,
    maxAgents,
    terrain,
    update,
    syncCounts,
    syncEntities,
    setViewAnchorNormal,
    setViewFrustum,
    setPinnedEntityId,
    getVisibleCount,
    getVisibleCountInCap,
    getAgentById,
    globalFaunaPlaces,
    dispose,
  };
}
