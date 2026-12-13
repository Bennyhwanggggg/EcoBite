/**
 * Sets up a hunt or a meal at a plant from animals and plants already in the world, so a
 * test, a recording or a person at the debug console can watch one without waiting for it.
 * Nothing is created: two animals are moved, and their hunger is set.
 */

import {
  preyRefugeCount,
  shelteredCount,
  speciesCarryingCapacity,
  sustainableHeadCount,
} from './engine';
import { FLORA_SPECIES_SPECS } from './floraProfiles';
import { PREDATORS_BY_PREY, SPECIES_DEFS, type AnimalSpeciesId } from './species';
import {
  getTileAt,
  getTileByGrid,
  isSafeForSpecies,
  makePatchPosition,
  wrapSimCoord,
  wrapSimDelta,
} from './terrain';
import type {
  AnimalEntity,
  FloraSpeciesId,
  FloraStand,
  GameSession,
  TerrainGrid,
  TerrainTile,
} from './types';

export type StagedHunt = {
  session: GameSession;
  predatorId: string;
  preyId: string;
  /** Where it happens, in simulation units. */
  x: number;
  z: number;
};

export type StagedForaging = {
  session: GameSession;
  animalId: string;
  standId: string;
  x: number;
  z: number;
};

/** Open, level ground: every tile within `margin` of it can be walked by a land animal. */
function isOpenGround(terrain: TerrainGrid, tile: TerrainTile, margin: number): boolean {
  for (let dy = -margin; dy <= margin; dy += 1) {
    for (let dx = -margin; dx <= margin; dx += 1) {
      const other = getTileByGrid(terrain, tile.gx + dx, tile.gy + dy);
      if (
        !other ||
        !isSafeForSpecies('deer', 'terrestrial', other, terrain) ||
        other.biome === 'mountain' ||
        other.biome === 'snow_peak'
      ) {
        return false;
      }
    }
  }
  return true;
}

/**
 * Open ground for a scene: as far as can be from the animals in `keepClearOf`, so nothing
 * else distracts the two in it, and otherwise near the middle of the patch.
 */
function findOpenGround(
  terrain: TerrainGrid,
  keepClearOf: readonly AnimalEntity[] = [],
): TerrainTile | null {
  for (const margin of [4, 3, 2]) {
    let best: TerrainTile | null = null;
    let bestScore = -Infinity;
    for (const tile of terrain.tiles) {
      if (tile.biome !== 'grass' && tile.biome !== 'flower_meadow') continue;
      if (!isOpenGround(terrain, tile, margin)) continue;
      let clearance = 12;
      for (const other of keepClearOf) {
        clearance = Math.min(
          clearance,
          Math.hypot(
            wrapSimDelta(other.position.x - tile.x, terrain.patchSize),
            wrapSimDelta(other.position.z - tile.z, terrain.patchSize),
          ),
        );
      }
      const score = clearance - Math.hypot(tile.x, tile.z) * 0.05;
      if (score > bestScore) {
        bestScore = score;
        best = tile;
      }
    }
    if (best) return best;
  }
  return null;
}

function placed(
  entity: AnimalEntity,
  terrain: TerrainGrid,
  x: number,
  z: number,
  heading: number,
  hunger: number,
): AnimalEntity {
  const wx = wrapSimCoord(x, terrain.patchSize);
  const wz = wrapSimCoord(z, terrain.patchSize);
  const tile = getTileAt(terrain, wx, wz);
  return {
    ...entity,
    position: makePatchPosition(wx, Math.max(0, tile.elevation), wz, terrain.sphereRadius),
    velocity: { vx: 0, vz: 0 },
    heading,
    state: 'wander',
    animState: 'idle',
    hunger,
    satiety: 1 - hunger,
    thirst: 0.1,
    energy: 1,
    health: 1,
    sprintExhausted: false,
    targetEntityId: null,
    actionTimer: 0,
    attackCooldownTimer: 0,
    lastAttackedTimer: 0,
    // Cleared so it looks around on its next step.
    activity: undefined,
    threatId: null,
    fleeTimer: 0,
    chaseTimer: 0,
    chaseLastDist: undefined,
    huntRestTimer: 0,
    mealRemaining: 0,
    forageStandId: null,
    forageTileIdx: -1,
    forageTimer: 0,
  };
}

/**
 * Puts a hungry predator a short walk from one of its prey on open ground. Returns null
 * when the world lacks either animal, has no open ground, or holds the prey species at or
 * below its refuge count, where it is not hunted.
 */
export function stageHunt(
  session: GameSession,
  options?: { predator?: AnimalSpeciesId; prey?: AnimalSpeciesId; gapSim?: number },
): StagedHunt | null {
  const predatorSpecies = options?.predator ?? 'fox';
  const preySpecies = options?.prey ?? SPECIES_DEFS[predatorSpecies].preySpecies[0];
  if (!preySpecies) return null;
  const { terrain, entities } = session.state;
  const predator = entities.find((e) => e.speciesId === predatorSpecies && !e.juvenile);
  const prey = entities.find((e) => e.speciesId === preySpecies && !e.juvenile);
  if (!predator || !prey) return null;
  // A species at or below its refuge count is not hunted, so there is no hunt to stage.
  const preyCount = entities.filter((e) => e.speciesId === preySpecies).length;
  const refuge = preyRefugeCount(
    speciesCarryingCapacity(
      preySpecies,
      session.state.landCover,
      session.effectiveAttributes,
      session.state.pondState,
      session.state.marineState,
      session.state.floraStands,
      terrain,
    ),
  );
  // Nor are animals time away added, until they are released.
  if (preyCount <= refuge + shelteredCount(session.state.sheltered, preySpecies)) return null;
  // Away from its other prey, so it goes for the one it is put beside.
  const otherPrey = entities.filter(
    (e) => e.id !== prey.id && SPECIES_DEFS[predatorSpecies].preySpecies.includes(e.speciesId),
  );
  const site = findOpenGround(terrain, otherPrey);
  if (!site) return null;

  const gap = options?.gapSim ?? 3.2;
  const next = entities.map((e) => {
    // Along z, which runs down a phone held upright, so both fit on the screen. The hunter
    // starts above its prey, where the inspect card over it does not cover the chase.
    if (e.id === predator.id) return placed(e, terrain, site.x, site.z - gap / 2, 0, 0.8);
    if (e.id === prey.id) return placed(e, terrain, site.x, site.z + gap / 2, 0, 0.15);
    return e;
  });
  return {
    session: { ...session, state: { ...session.state, entities: next } },
    predatorId: predator.id,
    preyId: prey.id,
    x: site.x,
    z: site.z,
  };
}

/**
 * Puts a hungry plant eater a short walk from a plant in full fruit and sets it on its way
 * there. Returns null when the world has no such animal, or no fruiting plant on ground
 * it can reach.
 */
export function stageForaging(
  session: GameSession,
  options?: { animal?: AnimalSpeciesId; plants?: readonly FloraSpeciesId[]; gapSim?: number },
): StagedForaging | null {
  const animalSpecies = options?.animal ?? 'deer';
  const plants = options?.plants ?? ['bramble', 'crab_apple', 'hawthorn', 'rowan'];
  const { terrain, entities, floraStands } = session.state;
  const animal = entities.find((e) => e.speciesId === animalSpecies && !e.juvenile);
  if (!animal) return null;
  const gap = options?.gapSim ?? 2;

  // The plant farthest from anything that hunts this animal, so it is left to eat in peace,
  // taking the earlier kinds in `plants` first when there is little to choose.
  const hunters = entities.filter((e) => PREDATORS_BY_PREY[animalSpecies].includes(e.speciesId));
  let stand: FloraStand | null = null;
  let standTile: TerrainTile | null = null;
  let bestScore = -Infinity;
  for (const candidate of floraStands) {
    const rank = plants.indexOf(candidate.speciesId);
    if (rank < 0 || candidate.growth < 0.45 || candidate.health < 0.6) continue;
    if (FLORA_SPECIES_SPECS[candidate.speciesId].foodResources.fruit < 0.5) continue;
    const tile = terrain.tiles[candidate.gridY * terrain.width + candidate.gridX];
    // Clear of water and lava, so a land animal can walk right up to it.
    if (!tile || !isOpenGround(terrain, tile, 3)) continue;
    let clearance = 14;
    for (const hunter of hunters) {
      clearance = Math.min(
        clearance,
        Math.hypot(
          wrapSimDelta(hunter.position.x - candidate.x, terrain.patchSize),
          wrapSimDelta(hunter.position.z - candidate.z, terrain.patchSize),
        ),
      );
    }
    const score = clearance - rank * 2 - Math.hypot(candidate.x, candidate.z) * 0.02;
    if (score > bestScore) {
      bestScore = score;
      stand = candidate;
      standTile = tile;
    }
  }
  if (!stand || !standTile) return null;

  // In a species with more animals than its habitat feeds, the hungriest are crowded off
  // the food. Keep this one just less hungry than they are, so it is not one of them.
  const herd = entities.filter((e) => e.speciesId === animalSpecies && e.id !== animal.id);
  const fedCount = sustainableHeadCount(
    speciesCarryingCapacity(
      animalSpecies,
      session.state.landCover,
      session.effectiveAttributes,
      session.state.pondState,
      session.state.marineState,
      floraStands,
      terrain,
    ),
  );
  const crowdedOut = Math.ceil(Math.max(0, herd.length + 1 - fedCount) / 2);
  const hungriest = herd.map((e) => e.hunger).sort((a, b) => b - a);
  const hunger =
    crowdedOut > 0 && hungriest.length >= crowdedOut
      ? Math.max(0.12, Math.min(0.75, hungriest[crowdedOut - 1]! - 0.01))
      : 0.75;

  const standId = stand.id;
  // From up the screen, so the plant is below the animal and clear of its inspect card.
  const approachX = stand.x;
  const approachZ = stand.z - gap;
  const tileIdx = standTile.gy * terrain.width + standTile.gx;
  return {
    session: {
      ...session,
      state: {
        ...session.state,
        entities: entities.map((e) =>
          e.id === animal.id
            ? {
                ...placed(e, terrain, approachX, approachZ, 0, hunger),
                // It has this plant in mind, and has just given up a hunt if it is a hunter.
                forageStandId: standId,
                forageTileIdx: tileIdx,
                huntRestTimer: 30,
              }
            : e,
        ),
        floraStands: floraStands.map((s) => (s.id === standId ? { ...s, fruiting: 0.95 } : s)),
      },
    },
    animalId: animal.id,
    standId,
    x: stand.x,
    z: stand.z - gap / 2,
  };
}
