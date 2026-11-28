import { clampAttributeVector, DEFAULT_ATTRIBUTES, type AttributeVector } from '../attributes/types';
import {
  buildPopulationStocks,
  computeEntityScale,
  createAnimalEntity,
  createSession,
  deriveAnimState,
} from './engine';
import {
  computePondMetricsFromStands,
  computeTileMicroclimates,
  createFloraStand,
  createInitialFloraState,
  DEFAULT_POND_WATER_STATE,
  isFloraSpeciesId,
} from './flora';
import { DEFAULT_LAND_COVER } from './landCover';
import {
  ALL_SPECIES,
  ANIMAL_SPECIES,
  isAnimalSpecies,
  SPECIES_DEFS,
  type AnimalSpeciesId,
  type SpeciesId,
} from './species';
import {
  computeLandCoverFromTerrain,
  createTerrainGrid,
  getTileAt,
  gridToWorld,
  isSafeForDomain,
  isWaterBiome,
  makePatchPosition,
  PATCH_HALF_SIZE,
  SPHERE_RADIUS,
} from './terrain';
import {
  ANIMAL_STATES,
  BIOME_TYPES,
  type AnimalBehaviorState,
  type AnimalEntity,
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
  const tiles: TerrainTile[] = base.tiles.map((fallbackTile, idx) => {
    const rawBiome = s.biomes![idx];
    const biome: BiomeType =
      typeof rawBiome === 'string' && validBiomes.has(rawBiome)
        ? (rawBiome as BiomeType)
        : fallbackTile.biome;
    const elevation =
      Array.isArray(s.elevations) && isFiniteNumber(s.elevations[idx])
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

  return {
    width: base.width,
    height: base.height,
    patchSize: base.patchSize,
    tileSize: base.tileSize,
    sphereRadius: isFiniteNumber(s.sphereRadius) ? s.sphereRadius : SPHERE_RADIUS,
    tiles,
  };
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
      const px = isFiniteNumber(e.position?.x)
        ? Math.min(PATCH_HALF_SIZE - 0.2, Math.max(-PATCH_HALF_SIZE + 0.2, e.position!.x))
        : 0;
      const pz = isFiniteNumber(e.position?.z)
        ? Math.min(PATCH_HALF_SIZE - 0.2, Math.max(-PATCH_HALF_SIZE + 0.2, e.position!.z))
        : 0;
      const tile = getTileAt(terrain, px, pz);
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

      out.push({
        id: typeof e.id === 'string' && e.id.length > 0 ? e.id : `${rawSpecies}-${i + 1}`,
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
        ),
        hunger: isFiniteNumber(e.hunger) ? Math.min(1, Math.max(0, e.hunger)) : 0.25,
        thirst: isFiniteNumber(e.thirst) ? Math.min(1, Math.max(0, e.thirst)) : 0.15,
        energy: isFiniteNumber(e.energy) ? Math.min(1, Math.max(0, e.energy)) : 0.8,
        reproductiveUrge: isFiniteNumber(e.reproductiveUrge)
          ? Math.min(1, Math.max(0, e.reproductiveUrge))
          : 0.25,
        age,
        health: isFiniteNumber(e.health) ? Math.min(1, Math.max(0.01, e.health)) : 1,
        scale,
        juvenile,
        sensoryRadius: isFiniteNumber(e.sensoryRadius)
          ? Math.max(1, e.sensoryRadius)
          : def.sensoryRadius,
        speed: isFiniteNumber(e.speed) ? Math.max(0.2, e.speed) : def.speed,
        sex: e.sex === 'male' ? 'male' : 'female',
        targetEntityId: typeof e.targetEntityId === 'string' ? e.targetEntityId : null,
        mateCooldownTimer: isFiniteNumber(e.mateCooldownTimer)
          ? Math.max(0, e.mateCooldownTimer)
          : 0,
        actionTimer: isFiniteNumber(e.actionTimer) ? Math.max(0, e.actionTimer) : 0,
      });
    }
    return out;
  }

  // Legacy autosave migration: synthesize live entities matching saved population counts.
  if (Array.isArray(rawPopulations)) {
    const entities: AnimalEntity[] = [];
    let seq = 1;
    for (const entry of rawPopulations) {
      if (!entry || typeof entry !== 'object') continue;
      const p = entry as Partial<PopulationStock>;
      if (typeof p.speciesId !== 'string' || !isAnimalSpecies(p.speciesId)) continue;
      const desired = isFiniteNumber(p.count) ? Math.min(30, Math.max(0, Math.round(p.count))) : 0;
      const def = SPECIES_DEFS[p.speciesId];
      const safeTiles = terrain.tiles.filter((t) => isSafeForDomain(def.domain, t.biome));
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
    return entities;
  }

  return createSession(seed).state.entities;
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

function sanitizeFloraStands(
  raw: unknown,
  terrain: TerrainGrid,
  seed: number,
  attrs: AttributeVector,
): { stands: FloraStand[]; fromSave: boolean } {
  if (!Array.isArray(raw)) {
    return {
      stands: createInitialFloraState(terrain, seed, attrs).floraStands,
      fromSave: false,
    };
  }
  const out: FloraStand[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<SerializedFloraStand>;
    if (typeof s.speciesId !== 'string' || !isFloraSpeciesId(s.speciesId)) continue;
    const gx = isFiniteNumber(s.gridX)
      ? Math.min(terrain.width - 1, Math.max(0, Math.floor(s.gridX)))
      : 0;
    const gy = isFiniteNumber(s.gridY)
      ? Math.min(terrain.height - 1, Math.max(0, Math.floor(s.gridY)))
      : 0;
    const tile = terrain.tiles[gy * terrain.width + gx]!;
    const offsetX = isFiniteNumber(s.x) ? s.x - tile.x : 0;
    const offsetZ = isFiniteNumber(s.z) ? s.z - tile.z : 0;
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
        age: isFiniteNumber(s.age) ? s.age : 15,
        offsetX,
        offsetZ,
      }),
    );
  }
  return { stands: out, fromSave: true };
}

function sanitizePondState(
  raw: unknown,
  terrain: TerrainGrid,
  stands: readonly FloraStand[],
  attrs: AttributeVector,
): PondWaterState {
  const derived = computePondMetricsFromStands(terrain, stands, attrs);
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_POND_WATER_STATE, ...derived };
  }
  const p = raw as Partial<PondWaterState>;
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

/** Serialize full session (including entities, flora stands, pond state & terrain) for single-slot autosave. */
export function serializeSession(session: GameSession): SerializedGameSession {
  const floraStands = session.state.floraStands ?? [];
  const populations = buildPopulationStocks(
    session.state.entities,
    session.state.terrain,
    floraStands,
  );
  const landCover = computeLandCoverFromTerrain(session.state.terrain);

  return {
    worldSeed: session.worldSeed,
    simTime: session.simTime,
    attributes: clampAttributeVector({ ...session.attributes }),
    state: {
      entities: session.state.entities.map((e) => ({
        ...e,
        position: { ...e.position },
        velocity: { ...e.velocity },
      })),
      terrain: serializeTerrain(session.state.terrain),
      floraStands: floraStands.map((f) => ({ ...f })),
      pondState: { ...(session.state.pondState ?? DEFAULT_POND_WATER_STATE) },
      populations,
      landCover,
      nextEntitySeq: session.state.nextEntitySeq,
      nextFloraSeq: session.state.nextFloraSeq ?? floraStands.length + 1,
      rngState: session.state.rngState,
      migrationTimers: { ...session.state.migrationTimers },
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

  const attributes = clampAttributeVector({
    ...DEFAULT_ATTRIBUTES,
    ...(blob.attributes && typeof blob.attributes === 'object' ? blob.attributes : {}),
  });

  const terrain = deserializeTerrain(blob.state?.terrain, seed, attributes);
  const entities = sanitizeEntities(
    blob.state?.entities,
    terrain,
    blob.state?.populations,
    seed,
  );
  const { stands: floraStands } = sanitizeFloraStands(
    blob.state?.floraStands,
    terrain,
    seed,
    attributes,
  );
  const pondState = sanitizePondState(
    blob.state?.pondState,
    terrain,
    floraStands,
    attributes,
  );
  const tileMicroclimates = computeTileMicroclimates(
    terrain,
    attributes,
    simTime,
    floraStands,
  );
  const landCover = computeLandCoverFromTerrain(terrain);
  const populations = buildPopulationStocks(entities, terrain, floraStands);

  // Preserve flora overrides only if explicitly provided on legacy saves without terrain.
  if (!blob.state?.terrain && Array.isArray(blob.state?.populations)) {
    for (const rawStock of blob.state.populations) {
      if (!rawStock || typeof rawStock !== 'object') continue;
      const sid = (rawStock as Partial<PopulationStock>).speciesId;
      if (
        typeof sid === 'string' &&
        ALL_SPECIES.includes(sid as SpeciesId) &&
        !isAnimalSpecies(sid) &&
        isFiniteNumber((rawStock as Partial<PopulationStock>).count)
      ) {
        const target = populations.find((p) => p.speciesId === sid);
        if (target) target.count = Math.max(0, Math.round(rawStock.count));
      }
    }
  }

  const state: EcosystemState = {
    entities,
    terrain,
    floraStands,
    pondState,
    tileMicroclimates,
    populations,
    landCover,
    nextEntitySeq: isFiniteNumber(blob.state?.nextEntitySeq)
      ? Math.max(entities.length + 1, Math.floor(blob.state!.nextEntitySeq!))
      : entities.length + 1,
    nextFloraSeq: isFiniteNumber(blob.state?.nextFloraSeq)
      ? Math.max(floraStands.length + 1, Math.floor(blob.state!.nextFloraSeq!))
      : floraStands.length + 1,
    rngState: isFiniteNumber(blob.state?.rngState)
      ? blob.state!.rngState! >>> 0
      : (seed ^ 0x51a7_ec02) >>> 0,
    migrationTimers: sanitizeMigrationTimers(blob.state?.migrationTimers),
  };

  return {
    worldSeed: seed,
    simTime,
    attributes,
    state,
    timeAccumulator: 0,
    samples: sanitizeSamples(blob.samples),
    version: 1,
  };
}
