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
import { ANIMAL_SPECIES, type AnimalSpeciesId } from '../sim/species';
import type { AnimalEntity } from '../sim/types';
import {
  RENDER_ELEVATION_SCALE,
  RENDER_HORIZONTAL_SCALE,
  WORLD,
} from './palette';
import { orientOnSphere } from './sphereMath';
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
} from './speciesModels';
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

/** All 14 low-poly species aligned 1:1 with `sim/species.ts`. */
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
  /** Sync 1:1 with `session.state.entities` (`AnimalEntity[]`). */
  syncEntities: (
    entities: readonly RenderEntityInput[],
    options?: { immediate?: boolean },
  ) => void;
  /** Count currently visible agents, optionally filtered by speciesId. */
  getVisibleCount: (speciesId?: string) => number;
  /** Lookup a currently visible agent by its entity id. */
  getAgentById: (id: string) => AnimalAgent | undefined;
  dispose: () => void;
};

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
}): AnimalSystem {
  const maxAgents = options?.maxAgents ?? 512;
  const seed = options?.seed ?? 20261128;
  const terrain =
    options?.terrain ??
    createTerrainField(seed, undefined, WORLD.sphereRadius, WORLD.worldRadius);

  const group = new THREE.Group();
  group.name = 'animals';

  const pool = new ModelResourcePool();
  const agents: AnimalAgent[] = [];
  const inactiveBySpecies = new Map<AnimalType, AnimalAgent[]>();
  const activeByEntityId = new Map<string, AnimalAgent>();
  let spawnCounter = 0;

  const scratchPos = new THREE.Vector3();
  const scratchNormal = new THREE.Vector3();
  const alignQuat = new THREE.Quaternion();

  function placeAgentOnSphere(agent: AnimalAgent, verticalOffset = 0): void {
    const spec = agent.rig.spec;
    const sample = terrain.sample(agent.x, agent.z);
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

    terrain.spherePoint(agent.x, agent.z, baseElevation + verticalOffset, scratchPos);
    if (
      spec.habitat === 'terrestrial' ||
      (spec.habitat === 'amphibious' && sample.height >= terrain.waterLevel)
    ) {
      terrain.surfaceNormal(agent.x, agent.z, scratchNormal);
      const radial = terrain.sphereNormal(agent.x, agent.z);
      scratchNormal.lerp(radial, 0.48).normalize();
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
      return reused;
    }

    const idx = spawnCounter++;
    const rig = buildAnimalRig(species, pool, seed + idx);
    const clips = buildRigAnimationClips(rig);
    const mixer = new THREE.AnimationMixer(rig.root);
    const idleAction = mixer.clipAction(clips.idle);
    const walkAction = mixer.clipAction(clips.move);
    idleAction.play();
    walkAction.play();
    walkAction.setEffectiveWeight(0);

    const speciesIdx = RENDER_ANIMAL_SPECIES.indexOf(species);
    const start = terrain.findHabitatPoint(rig.spec.habitat, idx, speciesIdx, species);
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
      targetAltitude: null,
      currentAltitude: null,
      vx: 0,
      vz: 0,
      heading: (idx * 1.7) % (Math.PI * 2),
      desiredHeading: (idx * 1.7) % (Math.PI * 2),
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
      bio: {
        health: 1,
        hunger: 0.2,
        satiety: 0.8,
        ageDays: computeSeededInitialAgeDays(species, defaultLifeDays, false, id),
        lifeExpectancyDays: defaultLifeDays,
        simState: defaultAction,
      },
    };

    const posed = poseAnimalRig(agent.rig, agent.actionState, agent.phase, 0.5, 0, 0, {
      strideLocked: true,
      idlePhase: agent.idlePhase,
      bankRad: 0,
    });
    placeAgentOnSphere(agent, posed.verticalOffset);
    agents.push(agent);
    return agent;
  }

  function releaseAgent(agent: AnimalAgent): void {
    agent.root.visible = false;
    agent.liveDriven = false;
    const list = inactiveBySpecies.get(agent.speciesId) ?? [];
    list.push(agent);
    inactiveBySpecies.set(agent.speciesId, list);
  }

  function defaultLocomotion(species: AnimalType, relHeight: number): AnimalActionState {
    const habitat = SPECIES_RENDER_SPECS[species].habitat;
    if (habitat === 'aerial') return 'fly';
    if (habitat === 'aquatic') return 'swim';
    if (habitat === 'amphibious') return relHeight < -0.05 ? 'swim' : 'walk';
    return 'walk';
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
    const valid = terrain.constrainToHabitat(candX, candZ, spec.habitat, agent.speciesId);
    agent.targetX = valid.x;
    agent.targetZ = valid.z;
  }

  let hasSyncedEntitiesOnce = false;

  const syncEntities: AnimalSystem['syncEntities'] = (entities, syncOpts) => {
    for (const a of agents) {
      if (a.root.visible && !activeByEntityId.has(a.id)) {
        releaseAgent(a);
      }
    }

    if (entities.length === 0) {
      for (const [, agent] of activeByEntityId) {
        releaseAgent(agent);
      }
      activeByEntityId.clear();
      hasSyncedEntitiesOnce = false;
      return;
    }

    const immediate =
      (syncOpts?.immediate ?? false) || !hasSyncedEntitiesOnce || clockAcc === 0;
    hasSyncedEntitiesOnce = true;

    const seenIds = new Set<string>();
    const limit = Math.min(entities.length, maxAgents);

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

      if (isFullSimEntity(entity)) {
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

      const finalPos =
        !alive || rawState === 'dying'
          ? { x: rx, z: rz, sample: terrain.sample(rx, rz) }
          : terrain.constrainToHabitat(rx, rz, spec.habitat, species);

      const isNewlySpawned = !agent;
      if (!agent) {
        agent = acquireAgent(species, uniqueId);
        agent.x = finalPos.x;
        agent.z = finalPos.z;
        agent.currentAltitude = targetAlt;
        agent.displayScaleFactor = scaleMul;
        agent.spawnScaleBlend = immediate ? 1 : 0.16;
        activeByEntityId.set(uniqueId, agent);
      } else if (immediate) {
        agent.x = finalPos.x;
        agent.z = finalPos.z;
        agent.currentAltitude = targetAlt;
        agent.displayScaleFactor = scaleMul;
        agent.spawnScaleBlend = 1;
      }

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
      };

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

      const posed = poseAnimalRig(
        agent.rig,
        agent.actionState,
        agent.phase,
        Math.min(1.8, speedMag / Math.max(0.03, spec.cruiseSpeed)),
        agent.turnRate,
        agent.dyingProgress,
        {
          strideLocked: true,
          idlePhase: agent.idlePhase,
          bankRad: agent.bankRad,
        },
      );
      placeAgentOnSphere(agent, posed.verticalOffset);
    }

    for (const [id, agent] of [...activeByEntityId.entries()]) {
      if (!seenIds.has(id)) {
        activeByEntityId.delete(id);
        releaseAgent(agent);
      }
    }
  };

  const syncCounts = (counts: Record<string, number>) => {
    if (activeByEntityId.size > 0) {
      for (const [, agent] of activeByEntityId) {
        releaseAgent(agent);
      }
      activeByEntityId.clear();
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
        placeAgentOnSphere(agent, posed.verticalOffset);
        current.push(agent);
        totalVisible += 1;
      }

      visibleBySpecies.set(species, current);
    }
  };

  let clockAcc = 0;

  const update = (dt: number, reduceMotion: boolean) => {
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
        const posed = poseAnimalRig(agent.rig, 'idle', 0, 0, 0, agent.dyingProgress);
        placeAgentOnSphere(agent, posed.verticalOffset);
        continue;
      }

      agent.mixer.update(dt);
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
        const posed = poseAnimalRig(agent.rig, 'dying', agent.phase, 0, 0, agent.dyingProgress);
        placeAgentOnSphere(agent, posed.verticalOffset);
        continue;
      }

      agent.root.scale.setScalar(
        spec.scale * agent.displayScaleFactor * agent.spawnScaleBlend,
      );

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
        const valid = terrain.constrainToHabitat(nextX, nextZ, spec.habitat, agent.speciesId);
        agent.x = valid.x;
        agent.z = valid.z;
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
          const sample = terrain.sample(agent.x, agent.z);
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
          const sampleHere = terrain.sample(agent.x, agent.z);
          const airborne = spec.habitat === 'aerial' && agent.actionState !== 'walk';
          const mediumMult = computeMediumSpeedMultiplier(agent.speciesId, {
            biome: sampleHere.biome,
            slope: sampleHere.slope,
            airborne,
            tier: agent.actionState === 'run' ? 'burst' : 'cruise',
          });
          const profile = getSpeciesLocomotionProfile(agent.speciesId);
          const tierRatio =
            agent.actionState === 'run'
              ? Math.min(2.8, profile.speedsMps.burst / Math.max(0.1, profile.speedsMps.cruise))
              : 1;
          const stepLen = Math.min(dist, agent.speed * mediumMult * tierRatio * dt);
          const candX = agent.x + (dx / dist) * stepLen;
          const candZ = agent.z + (dz / dist) * stepLen;
          const valid = terrain.constrainToHabitat(candX, candZ, spec.habitat, agent.speciesId);
          agent.x = valid.x;
          agent.z = valid.z;
          agent.desiredHeading = Math.atan2(dx, dz);
        }
      }

      const movedX = agent.x - prevX;
      const movedZ = agent.z - prevZ;
      const actualSpeedRu = dt > 1e-4 ? Math.hypot(movedX, movedZ) / dt : 0;
      const sampleAfter = terrain.sample(agent.x, agent.z);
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

      const turnOut = stepHeadingAndBank(agent.speciesId, {
        currentHeading: agent.heading,
        desiredHeading: agent.desiredHeading,
        prevTurnRate: agent.turnRate,
        prevBankRad: agent.bankRad,
        speedMps: renderSpeedToMetersPerSec(actualSpeedRu),
        inWater: inWaterNow,
        airborne: airborneNow,
        dt,
      });
      agent.heading = turnOut.heading;
      agent.turnRate = turnOut.turnRate;
      agent.bankRad = turnOut.bankRad;

      const phaseOut = stepStrideAnimationPhase(agent.speciesId, {
        prevLocoPhase: agent.phase,
        prevIdlePhase: agent.idlePhase,
        renderSpeedRu: actualSpeedRu,
        actionState: agent.actionState,
        inWater: inWaterNow,
        airborne: airborneNow,
        entityScale: agent.displayScaleFactor,
        dt,
      });
      agent.phase = phaseOut.locoPhase;
      agent.idlePhase = phaseOut.idlePhase;

      agent.walkAction.setEffectiveWeight(phaseOut.walkBlendWeight);
      agent.idleAction.setEffectiveWeight(1 - phaseOut.walkBlendWeight * 0.65);

      const posed = poseAnimalRig(
        agent.rig,
        agent.actionState,
        agent.phase,
        phaseOut.normalizedSpeed,
        agent.turnRate,
        agent.dyingProgress,
        {
          strideLocked: true,
          idlePhase: agent.idlePhase,
          bankRad: agent.bankRad,
        },
      );
      placeAgentOnSphere(agent, posed.verticalOffset);
    }
  };

  const getVisibleCount = (speciesId?: string): number => {
    let n = 0;
    for (const a of agents) {
      if (!a.root.visible) continue;
      if (!speciesId || a.speciesId === speciesId) n += 1;
    }
    return n;
  };

  const getAgentById = (id: string): AnimalAgent | undefined => {
    const active = activeByEntityId.get(id);
    if (active && active.root.visible) return active;
    return agents.find((a) => a.root.visible && a.id === id);
  };

  const dispose = () => {
    for (const agent of agents) {
      agent.mixer.stopAllAction();
    }
    agents.length = 0;
    activeByEntityId.clear();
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
    getVisibleCount,
    getAgentById,
    dispose,
  };
}
