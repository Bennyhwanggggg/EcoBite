import fixture from '../fixtures/reopened-world-save.json';
import type { BiomeType } from '../../sim';

/**
 * A saved world from the simulator, as it stood before it was reopened 2.26 days later.
 * See the fixture's `about` for which parts are original and which are rebuilt.
 */
export const REOPENED_WORLD_AWAY_SECONDS: number = fixture.awaySeconds;

/** Animals per species in the save. */
export const REOPENED_WORLD_SAVED_ANIMALS: Record<string, number> = fixture.animals;

/**
 * The save as the world's loader takes it. Like the original it has no generator version,
 * and it leaves out what the loader derives for itself.
 */
export function reopenedWorldSave(): unknown {
  const { terrain } = fixture;
  return {
    worldSeed: fixture.worldSeed,
    simTime: fixture.simTime,
    lastSimulatedAtMs: fixture.lastSimulatedAtMs,
    attributes: { ...fixture.attributes },
    state: {
      terrain: {
        width: terrain.width,
        height: terrain.height,
        patchSize: terrain.patchSize,
        sphereRadius: terrain.sphereRadius,
        biomes: [...terrain.biomes].map(
          (letter) => terrain.biomeNames[letter.charCodeAt(0) - 97] as BiomeType,
        ),
        elevations: [...terrain.elevations],
        grassBiomass: [],
        treeDensity: [],
      },
      // No animal list survives, so the loader rebuilds animals from these counts.
      populations: Object.entries(fixture.animals).map(([speciesId, count]) => ({
        speciesId,
        count,
        hunger: 0.25,
      })),
      floraStands: fixture.floraStands.map((row, i) => ({
        id: `flora-${i + 1}`,
        speciesId: fixture.floraSpecies[row[0]!],
        gridX: row[1]!,
        gridY: row[2]!,
        x: row[3]!,
        y: 0,
        z: row[4]!,
        theta: 0,
        phi: 0,
        growth: row[5]!,
        health: row[6]!,
        flowering: row[7]!,
        fruiting: row[8]!,
        age: row[9]!,
        ...(row.length > 10 ? { bleaching: row[10]! } : {}),
      })),
      pondState: { ...fixture.pondState },
      marineState: { ...fixture.marineState },
    },
    version: 1,
  };
}

/** Cover per tile in the save, before the loader brings it onto the current rules. */
export function reopenedWorldSavedCover(): BiomeType[] {
  const { terrain } = fixture;
  return [...terrain.biomes].map(
    (letter) => terrain.biomeNames[letter.charCodeAt(0) - 97] as BiomeType,
  );
}
