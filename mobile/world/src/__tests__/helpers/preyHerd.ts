import {
  createAnimalEntity,
  isSafeForSpecies,
  preyRefugeCount,
  speciesCarryingCapacity,
  SPECIES_DEFS,
  wrapSimDelta,
  type AnimalEntity,
  type AnimalSpeciesId,
  type GameSession,
} from '../../sim';

/**
 * The rest of a prey species' population for a staged predation scene.
 *
 * Prey at or below their refuge count cannot be hunted, so a scene with one
 * prey animal needs this many more for the hunt to be possible. They are put
 * on the habitable tiles farthest from the scene, out of the predator's reach.
 */
export function herdAboveRefuge(
  session: GameSession,
  speciesId: AnimalSpeciesId,
  scene: { x: number; z: number },
): AnimalEntity[] {
  const { state } = session;
  const refuge = preyRefugeCount(
    speciesCarryingCapacity(
      speciesId,
      state.landCover,
      session.effectiveAttributes,
      state.pondState,
      state.marineState,
      state.floraStands,
      state.terrain,
    ),
  );
  const domain = SPECIES_DEFS[speciesId].domain;
  const distance = (t: { x: number; z: number }) =>
    Math.hypot(
      wrapSimDelta(t.x - scene.x, state.terrain.patchSize),
      wrapSimDelta(t.z - scene.z, state.terrain.patchSize),
    );
  const tiles = state.terrain.tiles
    .filter((t) => isSafeForSpecies(speciesId, domain, t, state.terrain) && t.biome !== 'lava')
    .sort((a, b) => distance(b) - distance(a));
  return Array.from({ length: refuge }, (_, i) =>
    createAnimalEntity({
      id: `${speciesId}-herd-${i + 1}`,
      speciesId,
      x: tiles[i % tiles.length]!.x,
      z: tiles[i % tiles.length]!.z,
      terrain: state.terrain,
      hunger: 0.1,
      sex: i % 2 === 0 ? 'female' : 'male',
    }),
  );
}
