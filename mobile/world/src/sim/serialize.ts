import {
  clampAttributeVector,
  DEFAULT_ATTRIBUTES,
  type AttributeVector,
} from '../attributes/types';
import {
  buildPopulationStocks,
  computeEntityScale,
  createAnimalEntity,
  createSession,
  deriveAnimState,
  sanitizeEcologicalImpulse,
  spawnInitialEntities,
  spawnSpeciesCohortOnTerrain,
} from './engine';
import {
  computePondMetricsFromStands,
  computeTileMicroclimates,
  createFloraStand,
  createInitialFloraState,
  DEFAULT_POND_WATER_STATE,
  FOOD_PLANT_FLOOR,
  isFloraSpeciesId,
} from './flora';
import {
  isMarineFloraSpecies,
} from '../flora/marineFlora';
import { normalizeGeneratorVersion } from '../environment/rules';
import { isAnimalActivity, MAX_CARCASSES } from './behaviour';
import { DEFAULT_LAND_COVER } from './landCover';
import {
  computeIndividualLifeExpectancyDays,
  computeSeededInitialAgeDays,
} from './lifeHistory';
import {
  computeMarineWaterEquilibrium,
  DEFAULT_MARINE_WATER_STATE,
  isMarineBiome,
  sanitizeMarineWaterState,
} from './marineWater';
import {
  MARINE_SPECIES_IDS,
} from './marineSpecies';
import { copyPlayerLayer, sanitizePlayerLayer } from './playerLayer';
import {
  ANIMAL_SPECIES,
  isAnimalSpecies,
  LAND_FAUNA_SPECIES,
  SPECIES_DEFS,
  type AnimalSpeciesId,
} from './species';
import {
  computeLandCoverFromTerrain,
  createTerrainGrid,
  getTileAt,
  gridToWorld,
  isSafeForSpecies,
  isWaterBiome,
  makePatchPosition,
  migrateTerrainGrid,
  SPHERE_RADIUS,
  wrapSimCoord,
  wrapSimDelta,
} from './terrain';
import {
  ANIMAL_STATES,
  BIOME_TYPES,
  type AnimalBehaviorState,
  type AnimalEntity,
  type Carcass,
  type BiomeType,
  type EcosystemState,
  type FloraStand,
  type GameSession,
  type LandCover,
  type PondWaterState,
  type PopulationStock,
  type SerializedFloraStand,
  type SerializedGameSession,
  type SerializedTerrainGrid,
  type SimSample,
  type TerrainGrid,
  type TerrainTile,
} from './types';

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sanitizeLandCover(raw: unknown, fallback: LandCover = DEFAULT_LAND_COVER): LandCover {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const c = raw as Partial<LandCover>;
  return {
    mountainArea: isFiniteNumber(c.mountainArea) ? c.mountainArea : fallback.mountainArea,
    forestArea: isFiniteNumber(c.forestArea) ? c.forestArea : fallback.forestArea,
    grassArea: isFiniteNumber(c.grassArea) ? c.grassArea : fallback.grassArea,
    waterArea: isFiniteNumber(c.waterArea) ? c.waterArea : fallback.waterArea,
    lavaArea: isFiniteNumber(c.lavaArea) ? c.lavaArea : fallback.lavaArea,
    dirtArea: isFiniteNumber(c.dirtArea) ? c.dirtArea : fallback.dirtArea,
    treeArea: isFiniteNumber(c.treeArea) ? c.treeArea : fallback.treeArea,
    flowerArea: isFiniteNumber(c.flowerArea) ? c.flowerArea : fallback.flowerArea,
  };
}

function serializeTerrain(grid: TerrainGrid): SerializedTerrainGrid {
  return {
    width: grid.width,
    height: grid.height,
    patchSize: grid.patchSize,
    sphereRadius: grid.sphereRadius,
    biomes: grid.tiles.map((t) => t.biome),
    elevations: grid.tiles.map((t) => t.elevation),
    grassBiomass: grid.tiles.map((t) => t.grassBiomass),
    treeDensity: grid.tiles.map((t) => t.treeDensity),
    successionAccum: grid.successionAccum ?? 0,
    generatorVersion: normalizeGeneratorVersion(grid.generatorVersion),
  };
}

function deserializeTerrain(
  raw: unknown,
  seed: number,
  attrs: AttributeVector,
): TerrainGrid {
  const base = createTerrainGrid(seed, attrs);
  if (!raw || typeof raw !== 'object') return base;

  const s = raw as Partial<SerializedTerrainGrid>;
  const expectedLen = base.width * base.height;
  if (
    s.width !== base.width ||
    s.height !== base.height ||
    !Array.isArray(s.biomes) ||
    s.biomes.length !== expectedLen
  ) {
    return base;
  }

  const validBiomes = new Set<string>(BIOME_TYPES);
  const hasSavedMarineBiomes = s.biomes.some(
    (b) => typeof b === 'string' && isMarineBiome(b),
  );
  const tiles: TerrainTile[] = base.tiles.map((fallbackTile, idx) => {
    const rawBiome = s.biomes![idx];
    // Migrate pre-marine autosaves: upgrade eastern sea-basin water tiles to marine biomes.
    const upgradeLegacySeaTile =
      !hasSavedMarineBiomes &&
      isMarineBiome(fallbackTile.biome) &&
      (rawBiome === 'water_deep' || rawBiome === 'water_shallow');
    const biome: BiomeType = upgradeLegacySeaTile
      ? fallbackTile.biome
      : typeof rawBiome === 'string' && validBiomes.has(rawBiome)
        ? (rawBiome as BiomeType)
        : fallbackTile.biome;
    const elevation =
      upgradeLegacySeaTile
        ? fallbackTile.elevation
        : Array.isArray(s.elevations) && isFiniteNumber(s.elevations[idx])
          ? s.elevations[idx]!
          : fallbackTile.elevation;
    const grassBiomass =
      Array.isArray(s.grassBiomass) && isFiniteNumber(s.grassBiomass[idx])
        ? Math.min(1, Math.max(0, s.grassBiomass[idx]!))
        : fallbackTile.grassBiomass;
    const treeDensity =
      Array.isArray(s.treeDensity) && isFiniteNumber(s.treeDensity[idx])
        ? Math.min(1, Math.max(0, s.treeDensity[idx]!))
        : fallbackTile.treeDensity;

    const { x, z } = gridToWorld(
      fallbackTile.gx,
      fallbackTile.gy,
      base.width,
      base.height,
      base.patchSize,
    );
    return {
      ...fallbackTile,
      x,
      z,
      biome,
      elevation,
      grassBiomass,
      treeDensity,
    };
  });

  // The saved grid is the environment. A grid from before generators were versioned keeps
  // its landforms and has only its impossible borders corrected; later versions load as saved.
  return migrateTerrainGrid({
    width: base.width,
    height: base.height,
    patchSize: base.patchSize,
    tileSize: base.tileSize,
    sphereRadius: isFiniteNumber(s.sphereRadius) ? s.sphereRadius : SPHERE_RADIUS,
    tiles,
    successionAccum: isFiniteNumber(s.successionAccum)
      ? Math.max(0, s.successionAccum)
      : 0,
    generatorVersion: normalizeGeneratorVersion(s.generatorVersion),
  });
}

function sanitizeEntities(
  raw: unknown,
  terrain: TerrainGrid,
  rawPopulations: unknown,
  seed: number,
): AnimalEntity[] {
  const validStates = new Set<string>(ANIMAL_STATES);

  if (Array.isArray(raw)) {
    const out: AnimalEntity[] = [];
    for (let i = 0; i < raw.length; i += 1) {
      const item = raw[i];
      if (!item || typeof item !== 'object') continue;
      const e = item as Partial<AnimalEntity>;
      const rawSpecies = typeof e.species === 'string' ? e.species : e.speciesId;
      if (typeof rawSpecies !== 'string' || !isAnimalSpecies(rawSpecies)) continue;

      const def = SPECIES_DEFS[rawSpecies];
      let px = isFiniteNumber(e.position?.x)
        ? wrapSimCoord(e.position!.x, terrain.patchSize)
        : 0;
      let pz = isFiniteNumber(e.position?.z)
        ? wrapSimCoord(e.position!.z, terrain.patchSize)
        : 0;
      let tile = getTileAt(terrain, px, pz);
      if (!isSafeForSpecies(rawSpecies, def.domain, tile, terrain) && tile.biome !== 'lava') {
        const safe = terrain.tiles.filter((t) =>
          isSafeForSpecies(rawSpecies, def.domain, t, terrain),
        );
        if (safe.length > 0) {
          const picked = safe[(seed + i * 29) % safe.length]!;
          px = picked.x;
          pz = picked.z;
          tile = picked;
        }
      }
      const py = isFiniteNumber(e.position?.y) ? e.position!.y : Math.max(0, tile.elevation);
      const vx = isFiniteNumber(e.velocity?.vx) ? e.velocity!.vx : 0;
      const vz = isFiniteNumber(e.velocity?.vz) ? e.velocity!.vz : 0;
      const heading = isFiniteNumber(e.heading) ? e.heading : Math.atan2(vx, vz);
      const state: AnimalBehaviorState =
        typeof e.state === 'string' && validStates.has(e.state)
          ? (e.state as AnimalBehaviorState)
          : def.domain === 'aquatic'
            ? 'swim'
            : def.domain === 'aerial'
              ? 'fly'
              : 'wander';
      const age = isFiniteNumber(e.age) ? Math.max(0, e.age) : def.maturityAge;
      const juvenile = typeof e.juvenile === 'boolean' ? e.juvenile : age < def.maturityAge;
      const scale = isFiniteNumber(e.scale)
        ? Math.min(1.5, Math.max(0.3, e.scale))
        : computeEntityScale(age, def.maturityAge);
      const id =
        typeof e.id === 'string' && e.id.length > 0 ? e.id : `${rawSpecies}-${i + 1}`;
      const lifeExpectancyDays =
        isFiniteNumber(e.lifeExpectancyDays) && e.lifeExpectancyDays > 0
          ? e.lifeExpectancyDays
          : computeIndividualLifeExpectancyDays(rawSpecies, id);
      const ageDays =
        isFiniteNumber(e.ageDays) && e.ageDays >= 0
          ? e.ageDays
          : e.age === 0
            ? 0
            : computeSeededInitialAgeDays(rawSpecies, lifeExpectancyDays, juvenile, id);
      const hunger = isFiniteNumber(e.hunger)
        ? Math.min(1, Math.max(0, e.hunger))
        : isFiniteNumber(e.satiety)
          ? Math.min(1, Math.max(0, 1 - e.satiety))
          : 0.25;

      out.push({
        id,
        species: rawSpecies,
        speciesId: rawSpecies,
        domain: def.domain,
        position: makePatchPosition(px, py, pz, terrain.sphereRadius),
        velocity: { vx, vz },
        heading,
        state,
        animState: deriveAnimState(
          def.domain,
          state,
          Math.hypot(vx, vz),
          isWaterBiome(tile.biome),
          // A hunter still walking in on its prey is not running yet.
          state === 'hunt' && isAnimalActivity(e.activity) ? e.activity !== 'stalking' : undefined,
        ),
        hunger,
        satiety: Math.min(1, Math.max(0, 1 - hunger)),
        thirst: isFiniteNumber(e.thirst) ? Math.min(1, Math.max(0, e.thirst)) : 0.15,
        energy: isFiniteNumber(e.energy) ? Math.min(1, Math.max(0, e.energy)) : 0.8,
        reproductiveUrge: isFiniteNumber(e.reproductiveUrge)
          ? Math.min(1, Math.max(0, e.reproductiveUrge))
          : 0.25,
        age,
        ageDays,
        lifeExpectancyDays,
        health: isFiniteNumber(e.health) ? Math.min(1, Math.max(0.01, e.health)) : 1,
        scale,
        juvenile,
        sensoryRadius: isFiniteNumber(e.sensoryRadius)
          ? Math.max(1, e.sensoryRadius)
          : def.sensoryRadius,
        speed: isFiniteNumber(e.speed)
          ? Math.min(def.speed * 1.25, Math.max(def.speed * 0.75, e.speed))
          : def.speed,
        sex: e.sex === 'male' ? 'male' : 'female',
        targetEntityId: typeof e.targetEntityId === 'string' ? e.targetEntityId : null,
        mateCooldownTimer: isFiniteNumber(e.mateCooldownTimer)
          ? Math.max(0, e.mateCooldownTimer)
          : 0,
        actionTimer: isFiniteNumber(e.actionTimer) ? Math.max(0, e.actionTimer) : 0,
        attackCooldownTimer: isFiniteNumber(e.attackCooldownTimer)
          ? Math.max(0, e.attackCooldownTimer)
          : 0,
        lastAttackedTimer: isFiniteNumber(e.lastAttackedTimer)
          ? Math.max(0, e.lastAttackedTimer)
          : 0,
        turnRate: isFiniteNumber(e.turnRate) ? e.turnRate : 0,
        bankRad: isFiniteNumber(e.bankRad) ? e.bankRad : 0,
        sprintExhausted: Boolean(e.sprintExhausted),
        phaseSeed: isFiniteNumber(e.phaseSeed) ? e.phaseSeed : undefined,
        // Absent on saves made before animals chased and foraged: they start with none in hand.
        activity: isAnimalActivity(e.activity) ? e.activity : undefined,
        threatId: typeof e.threatId === 'string' ? e.threatId : null,
        fleeTimer: isFiniteNumber(e.fleeTimer) ? Math.min(10, Math.max(0, e.fleeTimer)) : 0,
        chaseTimer: isFiniteNumber(e.chaseTimer) ? Math.max(0, e.chaseTimer) : 0,
        chaseLastDist: isFiniteNumber(e.chaseLastDist) ? Math.max(0, e.chaseLastDist) : undefined,
        huntRestTimer: isFiniteNumber(e.huntRestTimer) ? Math.min(60, Math.max(0, e.huntRestTimer)) : 0,
        digestTimer: isFiniteNumber(e.digestTimer) ? Math.min(900, Math.max(0, e.digestTimer)) : 0,
        mealRemaining: isFiniteNumber(e.mealRemaining) ? Math.min(1, Math.max(0, e.mealRemaining)) : 0,
        forageStandId: typeof e.forageStandId === 'string' ? e.forageStandId : null,
        forageTileIdx:
          isFiniteNumber(e.forageTileIdx) &&
          Number.isInteger(e.forageTileIdx) &&
          e.forageTileIdx >= 0 &&
          e.forageTileIdx < terrain.tiles.length
            ? e.forageTileIdx
            : -1,
        forageTimer: isFiniteNumber(e.forageTimer) ? Math.min(60, Math.max(-60, e.forageTimer)) : 0,
      });
    }
    return out;
  }

  const hasHabitableTiles = terrain.tiles.some(
    (t) => t.biome !== 'lava' && t.biome !== 'snow_peak',
  );
  const rng = { value: (seed ^ 0x51a7_ec02) >>> 0 };

  // Legacy v1 autosave migration: synthesize live entities matching saved population counts,
  // backfilling missing Ecosystem-2 species and reseeding extincted pre-PR-#9 v1 worlds.
  if (Array.isArray(rawPopulations)) {
    const entities: AnimalEntity[] = [];
    const seenAnimalSpecies = new Set<AnimalSpeciesId>();
    let seq = 1;

    for (const entry of rawPopulations) {
      if (!entry || typeof entry !== 'object') continue;
      const p = entry as Partial<PopulationStock>;
      if (typeof p.speciesId !== 'string' || !isAnimalSpecies(p.speciesId)) continue;
      const sid: AnimalSpeciesId = p.speciesId;
      seenAnimalSpecies.add(sid);

      const desired = isFiniteNumber(p.count) ? Math.min(30, Math.max(0, Math.round(p.count))) : 0;
      const def = SPECIES_DEFS[sid];
      const safeTiles = terrain.tiles.filter((t) =>
        isSafeForSpecies(sid, def.domain, t, terrain),
      );
      if (safeTiles.length === 0) continue;

      for (let i = 0; i < desired; i += 1) {
        const tile = safeTiles[(seed + seq * 37) % safeTiles.length]!;
        entities.push(
          createAnimalEntity({
            id: `${p.speciesId}-${seq}`,
            speciesId: p.speciesId,
            x: tile.x,
            z: tile.z,
            terrain,
            hunger: isFiniteNumber(p.hunger) ? p.hunger : 0.25,
            sex: i % 2 === 0 ? 'female' : 'male',
          }),
        );
        seq += 1;
      }
    }

    if (entities.length === 0 && hasHabitableTiles) {
      return spawnInitialEntities(terrain, rng).entities;
    }

    if (entities.length > 0 && hasHabitableTiles) {
      for (const speciesId of ANIMAL_SPECIES) {
        if (seenAnimalSpecies.has(speciesId)) continue;
        // A save from before the newer land animals existed gains them the way a living
        // world does, a migrant at a time, not as a herd on the frame it loads.
        if (isLandFauna(speciesId)) continue;
        const spawned = spawnSpeciesCohortOnTerrain(
          terrain,
          speciesId,
          SPECIES_DEFS[speciesId].initialCount,
          seq,
          rng,
        );
        entities.push(...spawned.entities);
        seq = spawned.nextEntitySeq;
      }
    }

    return entities;
  }

  return hasHabitableTiles ? spawnInitialEntities(terrain, rng).entities : [];
}

const LAND_FAUNA_SET = new Set<string>(LAND_FAUNA_SPECIES);

function isLandFauna(speciesId: string): boolean {
  return LAND_FAUNA_SET.has(speciesId);
}

function sanitizeCarcasses(raw: unknown, terrain: TerrainGrid): Carcass[] {
  if (!Array.isArray(raw)) return [];
  const out: Carcass[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Partial<Carcass>;
    if (typeof c.speciesId !== 'string' || !isAnimalSpecies(c.speciesId)) continue;
    if (!isFiniteNumber(c.x) || !isFiniteNumber(c.z) || !isFiniteNumber(c.ttl) || c.ttl <= 0) continue;
    const ttl = Math.min(20, c.ttl);
    out.push({
      id: typeof c.id === 'string' && c.id.length > 0 ? c.id : `carcass-${out.length + 1}`,
      speciesId: c.speciesId,
      ...(typeof c.hunterId === 'string' && c.hunterId.length <= 128 ? { hunterId: c.hunterId } : {}),
      x: wrapSimCoord(c.x, terrain.patchSize),
      y: isFiniteNumber(c.y) ? c.y : 0,
      z: wrapSimCoord(c.z, terrain.patchSize),
      heading: isFiniteNumber(c.heading) ? c.heading : 0,
      scale: isFiniteNumber(c.scale) ? Math.min(1.5, Math.max(0.3, c.scale)) : 1,
      ttl,
      duration: isFiniteNumber(c.duration) && c.duration >= ttl ? Math.min(20, c.duration) : ttl,
    });
    if (out.length >= MAX_CARCASSES) break;
  }
  return out;
}

function sanitizeSamples(raw: unknown): SimSample[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (s): s is SimSample =>
        !!s && typeof s === 'object' && isFiniteNumber((s as SimSample).simTime),
    )
    .map((s) => ({
      simTime: s.simTime,
      populations: { ...(s.populations ?? {}) },
      landCover: sanitizeLandCover(s.landCover),
    }));
}

function sanitizeMigrationTimers(
  raw: unknown,
): Partial<Record<AnimalSpeciesId, number>> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Partial<Record<AnimalSpeciesId, number>> = {};
  for (const id of ANIMAL_SPECIES) {
    const v = (raw as Record<string, unknown>)[id];
    if (isFiniteNumber(v)) out[id] = Math.max(0, v);
  }
  return out;
}

/** Seconds of play before the first of the newer land animals reaches an older world. */
export const FIRST_ARRIVAL_DELAY_SEC = 20;
/** Seconds between the first migrants of one newer species and the next. */
export const FIRST_ARRIVAL_SPACING_SEC = 20;

/**
 * A world saved before the newer land animals existed has no arrival timer for them. Left
 * alone they would all be due at once. They are given their turns instead, one species
 * every `FIRST_ARRIVAL_SPACING_SEC` in the order of `LAND_FAUNA_SPECIES`, each first
 * migrant followed by its mate after the usual wait.
 */
function withFirstArrivals(
  timers: Partial<Record<AnimalSpeciesId, number>>,
  entities: readonly AnimalEntity[],
): Partial<Record<AnimalSpeciesId, number>> {
  const present = new Set<string>(entities.map((e) => e.speciesId));
  const out = { ...timers };
  LAND_FAUNA_SPECIES.forEach((id, turn) => {
    if (out[id] === undefined && !present.has(id)) {
      out[id] = FIRST_ARRIVAL_DELAY_SEC + turn * FIRST_ARRIVAL_SPACING_SEC;
    }
  });
  return out;
}

/** Sheltered animals per species: never more than a herd can hold. */
function sanitizeSheltered(raw: unknown): Partial<Record<AnimalSpeciesId, number>> {
  const out = sanitizeMigrationTimers(raw);
  for (const id of ANIMAL_SPECIES) {
    if (out[id] !== undefined) out[id] = Math.min(40, out[id]!);
  }
  return out;
}

function sanitizeFloraStands(
  raw: unknown,
  terrain: TerrainGrid,
  seed: number,
  attrs: AttributeVector,
): { stands: FloraStand[]; fromSave: boolean } {
  const hasViableTiles = terrain.tiles.some(
    (t) => t.biome !== 'lava' && t.biome !== 'snow_peak',
  );

  if (!Array.isArray(raw)) {
    return {
      stands: hasViableTiles
        ? createInitialFloraState(terrain, seed, attrs).floraStands
        : [],
      fromSave: false,
    };
  }

  const out: FloraStand[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<SerializedFloraStand>;
    if (typeof s.speciesId !== 'string' || !isFloraSpeciesId(s.speciesId)) continue;
    if (isFiniteNumber(s.health) && s.health <= 0.01) continue;

    const gx = isFiniteNumber(s.gridX)
      ? Math.min(terrain.width - 1, Math.max(0, Math.floor(s.gridX)))
      : 0;
    const gy = isFiniteNumber(s.gridY)
      ? Math.min(terrain.height - 1, Math.max(0, Math.floor(s.gridY)))
      : 0;
    const tile = terrain.tiles[gy * terrain.width + gx]!;
    if (tile.biome === 'lava' || tile.biome === 'snow_peak') continue;

    const offsetX = isFiniteNumber(s.x) ? wrapSimDelta(s.x - tile.x, terrain.patchSize) : 0;
    const offsetZ = isFiniteNumber(s.z) ? wrapSimDelta(s.z - tile.z, terrain.patchSize) : 0;
    out.push(
      createFloraStand({
        id: typeof s.id === 'string' && s.id.length > 0 ? s.id : `flora-${i + 1}`,
        speciesId: s.speciesId,
        tile,
        sphereRadius: terrain.sphereRadius,
        growth: isFiniteNumber(s.growth) ? s.growth : 0.6,
        health: isFiniteNumber(s.health) ? s.health : 0.9,
        flowering: isFiniteNumber(s.flowering) ? s.flowering : 0.2,
        fruiting: isFiniteNumber(s.fruiting) ? s.fruiting : 0.2,
        bleaching: isFiniteNumber(s.bleaching) ? s.bleaching : undefined,
        age: isFiniteNumber(s.age) ? s.age : 15,
        offsetX,
        offsetZ,
      }),
    );
  }

  if (out.length === 0 && hasViableTiles) {
    return {
      stands: createInitialFloraState(terrain, seed, attrs).floraStands,
      fromSave: false,
    };
  }

  return { stands: out, fromSave: true };
}

function sanitizePondState(
  raw: unknown,
  terrain: TerrainGrid,
  stands: readonly FloraStand[],
  attrs: AttributeVector,
  fromSave = true,
): PondWaterState {
  const derived = computePondMetricsFromStands(terrain, stands, attrs);
  if (!fromSave || !raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_POND_WATER_STATE, ...derived };
  }
  const p = raw as Partial<PondWaterState>;
  const isZeroed =
    p.dissolvedOxygen === 0 &&
    p.floatingCover === 0 &&
    p.underwaterLight === 0 &&
    stands.length > 0;
  if (isZeroed) {
    return { ...DEFAULT_POND_WATER_STATE, ...derived };
  }

  return {
    dissolvedOxygen: isFiniteNumber(p.dissolvedOxygen)
      ? Math.min(1, Math.max(0, p.dissolvedOxygen))
      : DEFAULT_POND_WATER_STATE.dissolvedOxygen,
    floatingCover: isFiniteNumber(p.floatingCover)
      ? Math.min(1, Math.max(0, p.floatingCover))
      : derived.floatingCover,
    submergedBiomass: isFiniteNumber(p.submergedBiomass)
      ? Math.min(1, Math.max(0, p.submergedBiomass))
      : derived.submergedBiomass,
    plantDetritus: isFiniteNumber(p.plantDetritus)
      ? Math.min(1, Math.max(0, p.plantDetritus))
      : DEFAULT_POND_WATER_STATE.plantDetritus,
    underwaterLight: isFiniteNumber(p.underwaterLight)
      ? Math.min(1, Math.max(0, p.underwaterLight))
      : derived.underwaterLight,
  };
}

/** Serialize full session (including entities, flora stands, pond state, reservoir & terrain) for single-slot autosave. */
export function serializeSession(
  session: GameSession,
  options?: { nowMs?: number },
): SerializedGameSession {
  const floraStands = session.state.floraStands ?? [];
  const populations = buildPopulationStocks(
    session.state.entities,
    session.state.terrain,
    floraStands,
  );
  const landCover = computeLandCoverFromTerrain(session.state.terrain);
  const effectiveAttributes = clampAttributeVector({
    ...(session.effectiveAttributes ??
      session.state.effectiveAttributes ??
      session.attributes),
  });
  const pendingImpulse = sanitizeEcologicalImpulse(session.state.pendingImpulse);
  const stampedAtMs = isFiniteNumber(options?.nowMs)
    ? options!.nowMs
    : isFiniteNumber(session.lastSimulatedAtMs)
      ? session.lastSimulatedAtMs
      : Date.now();

  return {
    worldSeed: session.worldSeed,
    simTime: session.simTime,
    lastSimulatedAtMs: stampedAtMs,
    ...(isFiniteNumber(session.localHour) ? { localHour: session.localHour } : {}),
    attributes: clampAttributeVector({ ...session.attributes }),
    effectiveAttributes,
    state: {
      entities: session.state.entities.map((e) => ({
        ...e,
        position: { ...e.position },
        velocity: { ...e.velocity },
      })),
      terrain: serializeTerrain(session.state.terrain),
      floraStands: floraStands.map((f) => ({ ...f })),
      carcasses: (session.state.carcasses ?? []).map((c) => ({ ...c })),
      pondState: { ...(session.state.pondState ?? DEFAULT_POND_WATER_STATE) },
      marineState: { ...(session.state.marineState ?? DEFAULT_MARINE_WATER_STATE) },
      populations,
      landCover,
      effectiveAttributes: { ...effectiveAttributes },
      pendingImpulse,
      nextEntitySeq: session.state.nextEntitySeq,
      nextFloraSeq: session.state.nextFloraSeq ?? floraStands.length + 1,
      rngState: session.state.rngState,
      migrationTimers: { ...session.state.migrationTimers },
      ...(session.playerLayer ? { playerLayer: copyPlayerLayer(session.playerLayer) } : {}),
      recruitTimers: { ...session.state.recruitTimers },
      sheltered: { ...session.state.sheltered },
      sinceKill: { ...session.state.sinceKill },
      ...(session.state.foodPlantTopUp
        ? { foodPlantTopUp: { ...session.state.foodPlantTopUp } }
        : {}),
      ...(session.state.allowedSpecies ? { allowedSpecies: [...session.state.allowedSpecies] } : {}),
    },
    samples: session.samples.map((s) => ({
      simTime: s.simTime,
      populations: { ...s.populations },
      landCover: { ...s.landCover },
    })),
    version: 1,
  };
}

export function serializeSessionToJson(session: GameSession): string {
  return JSON.stringify(serializeSession(session));
}

/** Restore a session from autosave JSON / object; invalid blobs fall back to a fresh world. */
export function deserializeSession(raw: unknown): GameSession {
  if (raw == null) return createSession();

  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return createSession();
    }
  }

  if (!data || typeof data !== 'object') return createSession();
  const blob = data as Partial<SerializedGameSession>;
  const seed = isFiniteNumber(blob.worldSeed) ? blob.worldSeed >>> 0 : 20261128;
  const simTime = isFiniteNumber(blob.simTime) ? Math.max(0, blob.simTime) : 0;
  const lastSimulatedAtMs =
    isFiniteNumber(blob.lastSimulatedAtMs) && blob.lastSimulatedAtMs > 0
      ? blob.lastSimulatedAtMs
      : undefined;
  const localHour = isFiniteNumber(blob.localHour) ? blob.localHour : undefined;

  const attributes = clampAttributeVector({
    ...DEFAULT_ATTRIBUTES,
    ...(blob.attributes && typeof blob.attributes === 'object' ? blob.attributes : {}),
  });

  // Initialize smoothed active drivers to the saved session's attributes (not DEFAULT_ATTRIBUTES)
  // when loading pre-gradual saves, preventing unintended post-load morphs on Continue World.
  const rawEffective =
    blob.effectiveAttributes && typeof blob.effectiveAttributes === 'object'
      ? blob.effectiveAttributes
      : blob.state?.effectiveAttributes &&
          typeof blob.state.effectiveAttributes === 'object'
        ? blob.state.effectiveAttributes
        : null;
  const effectiveAttributes = rawEffective
    ? clampAttributeVector({ ...attributes, ...rawEffective })
    : { ...attributes };
  const pendingImpulse = sanitizeEcologicalImpulse(blob.state?.pendingImpulse);

  const isPreMarineSave =
    blob.state != null && blob.state.marineState === undefined;
  const terrain = deserializeTerrain(blob.state?.terrain, seed, effectiveAttributes);
  const entities = sanitizeEntities(
    blob.state?.entities,
    terrain,
    blob.state?.populations,
    seed,
  );
  if (isPreMarineSave && Array.isArray(blob.state?.entities) && entities.length > 0) {
    // Backfill newly introduced marine species when migrating a pre-marine v1 autosave.
    const present = new Set(entities.map((e) => e.speciesId));
    const rng = { value: (seed ^ 0x9e37_79b9) >>> 0 };
    let seq = entities.length + 1;
    for (const mId of MARINE_SPECIES_IDS) {
      if (present.has(mId)) continue;
      const spawned = spawnSpeciesCohortOnTerrain(
        terrain,
        mId,
        SPECIES_DEFS[mId].initialCount,
        seq,
        rng,
      );
      entities.push(...spawned.entities);
      seq = spawned.nextEntitySeq;
    }
  }
  const { stands: floraStands, fromSave: floraFromSave } = sanitizeFloraStands(
    blob.state?.floraStands,
    terrain,
    seed,
    effectiveAttributes,
  );
  if (
    isPreMarineSave &&
    floraFromSave &&
    !floraStands.some((s) => isMarineFloraSpecies(s.speciesId))
  ) {
    const seededMarineFlora = createInitialFloraState(
      terrain,
      seed,
      effectiveAttributes,
    ).floraStands.filter((s) => isMarineFloraSpecies(s.speciesId));
    let seq = floraStands.length + 1;
    for (const mf of seededMarineFlora) {
      floraStands.push({ ...mf, id: `flora-marine-${seq++}` });
    }
  }
  const pondState = sanitizePondState(
    blob.state?.pondState,
    terrain,
    floraStands,
    effectiveAttributes,
    floraFromSave,
  );
  const derivedMarine = computeMarineWaterEquilibrium(
    effectiveAttributes,
    floraStands,
    terrain,
  );
  const marineState = blob.state?.marineState
    ? sanitizeMarineWaterState(blob.state.marineState, derivedMarine)
    : derivedMarine;
  const tileMicroclimates = computeTileMicroclimates(
    terrain,
    effectiveAttributes,
    simTime,
    floraStands,
  );
  const landCover = computeLandCoverFromTerrain(terrain);
  const populations = buildPopulationStocks(entities, terrain, floraStands);

  const state: EcosystemState = {
    entities,
    terrain,
    floraStands,
    carcasses: sanitizeCarcasses(blob.state?.carcasses, terrain),
    pondState,
    marineState,
    tileMicroclimates,
    populations,
    landCover,
    effectiveAttributes: { ...effectiveAttributes },
    pendingImpulse,
    nextEntitySeq: isFiniteNumber(blob.state?.nextEntitySeq)
      ? Math.max(entities.length + 1, Math.floor(blob.state!.nextEntitySeq!))
      : entities.length + 1,
    nextFloraSeq: isFiniteNumber(blob.state?.nextFloraSeq)
      ? Math.max(floraStands.length + 1, Math.floor(blob.state!.nextFloraSeq!))
      : floraStands.length + 1,
    rngState: isFiniteNumber(blob.state?.rngState)
      ? blob.state!.rngState! >>> 0
      : (seed ^ 0x51a7_ec02) >>> 0,
    migrationTimers: withFirstArrivals(
      sanitizeMigrationTimers(blob.state?.migrationTimers),
      entities,
    ),
    recruitTimers: sanitizeMigrationTimers(blob.state?.recruitTimers),
    sheltered: sanitizeSheltered(blob.state?.sheltered),
    sinceKill: sanitizeMigrationTimers(blob.state?.sinceKill),
    ...(blob.state?.foodPlantTopUp && typeof blob.state.foodPlantTopUp === 'object'
      ? {
          foodPlantTopUp: {
            gaveWay: isFiniteNumber(blob.state.foodPlantTopUp.gaveWay)
              ? Math.min(FOOD_PLANT_FLOOR, Math.max(0, Math.floor(blob.state.foodPlantTopUp.gaveWay)))
              : 0,
            complete: blob.state.foodPlantTopUp.complete === true,
          },
        }
      : {}),
    ...(Array.isArray(blob.state?.allowedSpecies)
      ? { allowedSpecies: ANIMAL_SPECIES.filter((id) => blob.state!.allowedSpecies!.includes(id)) }
      : {}),
  };

  const playerLayer = sanitizePlayerLayer(blob.state?.playerLayer, terrain, simTime);

  return {
    worldSeed: seed,
    simTime,
    ...(lastSimulatedAtMs !== undefined ? { lastSimulatedAtMs } : {}),
    ...(localHour !== undefined ? { localHour } : {}),
    attributes,
    effectiveAttributes,
    state,
    timeAccumulator: 0,
    samples: sanitizeSamples(blob.samples),
    ...(playerLayer ? { playerLayer } : {}),
    version: 1,
  };
}
