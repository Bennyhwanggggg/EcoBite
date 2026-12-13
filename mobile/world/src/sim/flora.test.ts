import { describe, expect, it } from 'vitest';

import { DEFAULT_ATTRIBUTES } from '../attributes/types';
import {
  ANIMAL_SPECIES,
  ASIAN_TREE_SPECIES,
  AUSTRALIAN_PACK_SPECIES,
  classifyWetlandZone,
  CLIMBER_SPECIES,
  computeFishHypoxiaStress,
  computeTileMicroclimates,
  consumeTileFloraForAnimal,
  createAnimalEntity,
  createFloraStand,
  createSession,
  createTerrainGrid,
  DEFAULT_POND_WATER_STATE,
  DESERT_PACK_SPECIES,
  deserializeSession,
  evaluateFloraPerformance,
  evaluateTileForageValue,
  FERN_MOSS_SPECIES,
  FLORA_GROUPS,
  FLORA_LAYERS,
  FLORA_SPECIES_BY_GROUP,
  FLORA_SPECIES_IDS,
  FLORA_SPECIES_SPECS,
  FLOWER_SPECIES,
  GRASS_BAMBOO_SPECIES,
  populationCounts,
  REGIONAL_PACKS,
  serializeSessionToJson,
  SHRUB_SPECIES,
  step,
  stepFloraState,
  stepPondWaterState,
  TEMPERATE_TREE_SPECIES,
  TROPICAL_PACK_SPECIES,
  WETLAND_AQUATIC_SPECIES,
  WETLAND_ZONES,
  type AnimalSpeciesId,
  type FloraSpeciesId,
  type GameSession,
  type PondWaterState,
  type TileMicroclimate,
} from './index';

function makeMicroclimate(
  overrides: Partial<TileMicroclimate> = {},
): TileMicroclimate {
  return {
    gx: 10,
    gy: 10,
    regionalZone: 'temperate',
    winterCold: 0.25,
    summerHeat: 0.48,
    drought: 0.2,
    dryingWind: 0.22,
    soilWetness: 0.52,
    waterDepth: 0,
    waterDistance: 6,
    wetlandZone: 'upland',
    humidity: 0.58,
    canopyCover: 0.15,
    understoryLight: 0.82,
    soilAcidity: 0.55,
    soilReaction: 'neutral',
    soilFertility: 0.55,
    soilFertilityClass: 'moderate',
    nurseShade: 0,
    ...overrides,
  };
}

describe('canonical botanical species catalog & multi-axis specs', () => {
  it('defines all canonical FloraSpeciesIds across 12 groups with distinct multi-axis parameters', () => {
    expect(FLORA_GROUPS).toHaveLength(12);
    expect(TEMPERATE_TREE_SPECIES).toEqual([
      'english_oak',
      'silver_birch',
      'scots_pine',
      'common_alder',
      'white_willow',
      'rowan',
      'crab_apple',
    ]);
    expect(ASIAN_TREE_SPECIES).toEqual([
      'japanese_maple',
      'japanese_mountain_cherry',
      'japanese_black_pine',
      'ginkgo',
    ]);
    expect(SHRUB_SPECIES).toEqual([
      'hawthorn',
      'heather',
      'bilberry',
      'japanese_camellia',
      'satsuki_azalea',
      'bigleaf_hydrangea',
      'bramble',
    ]);
    expect(FLOWER_SPECIES).toEqual([
      'english_bluebell',
      'foxglove',
      'oxeye_daisy',
      'red_clover',
      'japanese_iris',
      'sacred_lotus',
    ]);
    expect(GRASS_BAMBOO_SPECIES).toEqual([
      'red_fescue',
      'lesser_pond_sedge',
      'madake_bamboo',
      'japanese_forest_grass',
    ]);
    expect(FERN_MOSS_SPECIES).toEqual([
      'male_fern',
      'sphagnum_moss',
      'siebold_hosta',
    ]);
    expect(CLIMBER_SPECIES).toEqual(['common_ivy', 'japanese_wisteria']);
    expect(WETLAND_AQUATIC_SPECIES).toEqual([
      'common_reed',
      'broadleaf_cattail',
      'white_water_lily',
      'rigid_hornwort',
      'common_duckweed',
    ]);
    expect(AUSTRALIAN_PACK_SPECIES).toEqual([
      'sydney_red_gum',
      'old_man_banksia',
      'flannel_flower',
    ]);
    expect(TROPICAL_PACK_SPECIES).toEqual([
      'kapok',
      'hanging_lobster_claw',
      'bromeliad',
    ]);
    expect(DESERT_PACK_SPECIES).toEqual([
      'saguaro',
      'foothill_palo_verde',
      'brittlebush',
    ]);

    expect(FLORA_SPECIES_IDS.length).toBeGreaterThanOrEqual(44);
    expect(new Set(FLORA_SPECIES_IDS).size).toBe(FLORA_SPECIES_IDS.length);

    for (const group of FLORA_GROUPS) {
      for (const id of FLORA_SPECIES_BY_GROUP[group]) {
        const spec = FLORA_SPECIES_SPECS[id];
        expect(spec).toBeDefined();
        expect(spec.id).toBe(id);
        expect(spec.group).toBe(group);
        for (const axis of [
          spec.coldTolerance,
          spec.heatTolerance,
          spec.droughtTolerance,
          spec.floodingTolerance,
          spec.humidityPreference,
          spec.lightPreference,
          spec.foodResources.foliage,
          spec.foodResources.flowers,
          spec.foodResources.fruit,
          spec.foodResources.seeds,
          spec.foodResources.rhizomes,
        ]) {
          expect(axis).toBeGreaterThanOrEqual(0);
          expect(axis).toBeLessThanOrEqual(1);
        }
        expect(WETLAND_ZONES).toContain(spec.wetlandZone);
        expect(REGIONAL_PACKS).toContain(spec.regionalPack);
        expect(FLORA_LAYERS).toContain(spec.layer);
      }
    }
  });
});

describe('asymmetric multi-axis plant climate & soil tolerances', () => {
  it('japanese_maple is cold-hardy in winter but loses health/growth under high summerHeat + drought + hot wind', () => {
    const maple = FLORA_SPECIES_SPECS.japanese_maple;
    const coldWinter = makeMicroclimate({
      regionalZone: 'japanese_temperate',
      winterCold: 0.72,
      summerHeat: 0.25,
      drought: 0.12,
      dryingWind: 0.2,
      humidity: 0.72,
      understoryLight: 0.5,
    });
    const hotDrySummer = makeMicroclimate({
      regionalZone: 'japanese_temperate',
      winterCold: 0.05,
      summerHeat: 0.86,
      drought: 0.78,
      dryingWind: 0.84,
      humidity: 0.24,
      understoryLight: 0.9,
    });

    const winterPerf = evaluateFloraPerformance(maple, coldWinter, 0.6, {
      seasonPhase: 0.88,
    });
    const hotDryPerf = evaluateFloraPerformance(maple, hotDrySummer, 0.6, {
      seasonPhase: 0.38,
    });

    expect(winterPerf.coldStress).toBe(0);
    expect(winterPerf.healthDeltaPerSec).toBeGreaterThanOrEqual(0);
    expect(hotDryPerf.heatStress).toBeGreaterThan(0.5);
    expect(hotDryPerf.droughtStress).toBeGreaterThan(0.5);
    expect(hotDryPerf.healthDeltaPerSec).toBeLessThan(-0.15);
    expect(hotDryPerf.growthDeltaPerSec).toBeLessThan(0);
  });

  it('common_alder and white_willow thrive in saturated_soil flooding and decline rapidly in drought', () => {
    for (const id of ['common_alder', 'white_willow'] as const) {
      const spec = FLORA_SPECIES_SPECS[id];
      const saturated = makeMicroclimate({
        wetlandZone: 'saturated_soil',
        soilWetness: 0.9,
        drought: 0.04,
        humidity: 0.8,
        soilFertility: 0.72,
      });
      const aridDrought = makeMicroclimate({
        wetlandZone: 'upland',
        soilWetness: 0.12,
        drought: 0.82,
        humidity: 0.28,
      });

      const wetPerf = evaluateFloraPerformance(spec, saturated, 0.6);
      const dryPerf = evaluateFloraPerformance(spec, aridDrought, 0.6);

      expect(wetPerf.floodStress).toBe(0);
      expect(wetPerf.growthDeltaPerSec).toBeGreaterThan(0.02);
      expect(wetPerf.healthDeltaPerSec).toBeGreaterThan(0);
      expect(dryPerf.droughtStress).toBeGreaterThan(0.8);
      expect(dryPerf.healthDeltaPerSec).toBeLessThan(-0.12);
    }
  });

  it('saguaro thrives in hot drought, suffers in hard freeze or wet soil, and seedlings benefit from foothill_palo_verde nurse shade', () => {
    const saguaro = FLORA_SPECIES_SPECS.saguaro;
    const hotArid = makeMicroclimate({
      regionalZone: 'desert',
      winterCold: 0.12,
      summerHeat: 0.88,
      drought: 0.86,
      soilWetness: 0.12,
      humidity: 0.15,
      understoryLight: 0.96,
      soilAcidity: 0.2,
      soilReaction: 'alkaline',
      soilFertility: 0.25,
    });
    const hardFreeze = makeMicroclimate({ ...hotArid, winterCold: 0.75 });
    const waterlogged = makeMicroclimate({
      ...hotArid,
      soilWetness: 0.82,
      drought: 0.05,
      wetlandZone: 'saturated_soil',
    });

    const aridPerf = evaluateFloraPerformance(saguaro, hotArid, 0.65);
    const freezePerf = evaluateFloraPerformance(saguaro, hardFreeze, 0.65);
    const wetPerf = evaluateFloraPerformance(saguaro, waterlogged, 0.65);

    expect(aridPerf.growthDeltaPerSec).toBeGreaterThan(0);
    expect(aridPerf.healthDeltaPerSec).toBeGreaterThan(0);
    expect(freezePerf.coldStress).toBeGreaterThan(0.5);
    expect(freezePerf.healthDeltaPerSec).toBeLessThan(-0.05);
    expect(wetPerf.floodStress).toBeGreaterThan(0.6);
    expect(wetPerf.healthDeltaPerSec).toBeLessThan(-0.1);

    // Nurse-plant effect on young saguaro seedling under extreme solar heat + borderline night chill:
    const extremeDesert = makeMicroclimate({
      ...hotArid,
      summerHeat: 1.0,
      winterCold: 0.34,
      drought: 1.0,
      nurseShade: 0,
    });
    const nursedDesert = makeMicroclimate({
      ...extremeDesert,
      nurseShade: 0.68,
    });
    const exposedSeedling = evaluateFloraPerformance(saguaro, extremeDesert, 0.2);
    const nursedSeedling = evaluateFloraPerformance(saguaro, nursedDesert, 0.2);
    expect(nursedSeedling.coldStress).toBeLessThan(exposedSeedling.coldStress);
    expect(nursedSeedling.healthDeltaPerSec).toBeGreaterThan(
      exposedSeedling.healthDeltaPerSec,
    );

    // Verify computeTileMicroclimates propagates nurseShade from foothill_palo_verde:
    const terrain = createTerrainGrid(20261128);
    const tile = terrain.tiles.find((t) => t.biome === 'dirt' || t.biome === 'grass')!;
    const nurseStand = createFloraStand({
      id: 'palo-1',
      speciesId: 'foothill_palo_verde',
      tile,
      growth: 0.85,
      health: 0.95,
    });
    const climates = computeTileMicroclimates(terrain, DEFAULT_ATTRIBUTES, 20, [nurseStand]);
    expect(climates[tile.gy * terrain.width + tile.gx]!.nurseShade).toBeGreaterThan(0.5);
  });

  it('sacred_lotus survives temperate winter in unfrozen shallow water, dies when pond dries, and needs warm summer to grow/flower', () => {
    const lotus = FLORA_SPECIES_SPECS.sacred_lotus;
    const winterPond = makeMicroclimate({
      wetlandZone: 'shallow_water',
      waterDepth: 0.35,
      soilWetness: 1,
      drought: 0,
      winterCold: 0.62,
      summerHeat: 0.28,
      humidity: 0.8,
      understoryLight: 0.78,
      soilFertility: 0.72,
    });
    const driedPond = makeMicroclimate({
      ...winterPond,
      wetlandZone: 'upland',
      waterDepth: 0,
      soilWetness: 0.18,
      drought: 0.72,
      summerHeat: 0.7,
    });
    const warmSummerPond = makeMicroclimate({
      ...winterPond,
      winterCold: 0.08,
      summerHeat: 0.82,
      understoryLight: 0.92,
    });

    const winterPerf = evaluateFloraPerformance(lotus, winterPond, 0.55, {
      seasonPhase: 0.88,
    });
    const dryPerf = evaluateFloraPerformance(lotus, driedPond, 0.55, {
      seasonPhase: 0.38,
    });
    const summerPerf = evaluateFloraPerformance(lotus, warmSummerPond, 0.55, {
      seasonPhase: 0.38,
    });

    expect(winterPerf.coldStress).toBe(0);
    expect(winterPerf.healthDeltaPerSec).toBeGreaterThanOrEqual(0);
    expect(winterPerf.floweringTarget).toBe(0);

    expect(dryPerf.droughtStress).toBeGreaterThan(1.5);
    expect(dryPerf.healthDeltaPerSec).toBeLessThan(-0.2);

    expect(summerPerf.growthDeltaPerSec).toBeGreaterThan(winterPerf.growthDeltaPerSec * 3);
    expect(summerPerf.floweringTarget).toBeGreaterThan(0.6);
  });

  it('penalizes acidophiles on strongly alkaline soil and frost-tender tropical species in cold upland zones', () => {
    const acidophiles: FloraSpeciesId[] = [
      'heather',
      'bilberry',
      'satsuki_azalea',
      'japanese_camellia',
      'sphagnum_moss',
    ];
    for (const id of acidophiles) {
      const spec = FLORA_SPECIES_SPECS[id];
      const baseZone = spec.wetlandZone;
      const acidicSoil = makeMicroclimate({
        wetlandZone: baseZone,
        soilWetness: baseZone === 'saturated_soil' ? 0.9 : 0.58,
        humidity: 0.76,
        soilAcidity: 0.78,
        soilReaction: 'acidic',
        soilFertility: 0.35,
      });
      const alkalineSoil = makeMicroclimate({
        ...acidicSoil,
        soilAcidity: 0.14,
        soilReaction: 'alkaline',
      });

      const acidPerf = evaluateFloraPerformance(spec, acidicSoil, 0.55);
      const alkPerf = evaluateFloraPerformance(spec, alkalineSoil, 0.55);

      expect(alkPerf.alkalineStress).toBeGreaterThan(0.3);
      expect(alkPerf.acidityFactor).toBeLessThan(acidPerf.acidityFactor * 0.4);
      expect(alkPerf.growthDeltaPerSec).toBeLessThan(acidPerf.growthDeltaPerSec);
      expect(alkPerf.healthDeltaPerSec).toBeLessThan(acidPerf.healthDeltaPerSec);
    }

    for (const tropId of TROPICAL_PACK_SPECIES) {
      const spec = FLORA_SPECIES_SPECS[tropId];
      const alpineCold = makeMicroclimate({
        regionalZone: 'temperate',
        winterCold: 0.76,
        summerHeat: 0.32,
        humidity: 0.55,
      });
      const warmPocket = makeMicroclimate({
        regionalZone: 'tropical',
        wetlandZone: spec.wetlandZone,
        winterCold: 0.04,
        summerHeat: 0.86,
        humidity: 0.88,
        soilWetness: 0.68,
        soilAcidity: 0.68,
        understoryLight: spec.lightPreference,
      });

      const coldPerf = evaluateFloraPerformance(spec, alpineCold, 0.6);
      const warmPerf = evaluateFloraPerformance(spec, warmPocket, 0.6);
      expect(coldPerf.coldStress).toBeGreaterThan(1.0);
      expect(coldPerf.healthDeltaPerSec).toBeLessThan(-0.12);
      expect(warmPerf.coldStress).toBe(0);
      expect(warmPerf.growthDeltaPerSec).toBeGreaterThan(0.02);
    }
  });
});

describe('meadow grass competition, woodland canopy shade, pond zonation & aquatic oxygen', () => {
  it('fertile grass competition crowds out oxeye_daisy and flannel_flower, while dense woodland shade favors ferns/hosta/bluebell', () => {
    const poorOpenMeadow = makeMicroclimate({
      soilFertility: 0.28,
      soilFertilityClass: 'poor',
      soilAcidity: 0.65,
      understoryLight: 0.92,
      canopyCover: 0.05,
      summerHeat: 0.62,
    });
    const fertileCrowdedMeadow = makeMicroclimate({
      ...poorOpenMeadow,
      soilFertility: 0.88,
      soilFertilityClass: 'fertile',
    });

    for (const flowerId of ['oxeye_daisy', 'flannel_flower'] as const) {
      const spec = FLORA_SPECIES_SPECS[flowerId];
      const openPerf = evaluateFloraPerformance(spec, poorOpenMeadow, 0.5, {
        grassCompetition: 0.15,
        seasonPhase: 0.35,
      });
      const crowdedPerf = evaluateFloraPerformance(spec, fertileCrowdedMeadow, 0.5, {
        grassCompetition: 0.9,
        seasonPhase: 0.35,
      });
      expect(crowdedPerf.competitionStress).toBeGreaterThan(0.2);
      expect(crowdedPerf.growthDeltaPerSec).toBeLessThan(openPerf.growthDeltaPerSec);
    }

    // Dense summer woodland shade suppresses sun-meadow flowers while supporting shade understory:
    const denseWoodland = makeMicroclimate({
      wetlandZone: 'damp_bank',
      canopyCover: 0.88,
      understoryLight: 0.22,
      humidity: 0.78,
      soilWetness: 0.64,
      soilAcidity: 0.65,
      soilFertility: 0.6,
    });
    const daisyShade = evaluateFloraPerformance(
      FLORA_SPECIES_SPECS.oxeye_daisy,
      denseWoodland,
      0.5,
      { seasonPhase: 0.38 },
    );
    expect(daisyShade.shadeStress).toBeGreaterThan(0.4);
    expect(daisyShade.growthDeltaPerSec).toBeLessThan(0);

    for (const shadeId of ['male_fern', 'siebold_hosta', 'japanese_forest_grass'] as const) {
      const p = evaluateFloraPerformance(
        FLORA_SPECIES_SPECS[shadeId],
        denseWoodland,
        0.5,
        { seasonPhase: 0.38 },
      );
      expect(p.shadeStress).toBe(0);
      expect(p.growthDeltaPerSec).toBeGreaterThan(0.02);
    }

    // Spring-ephemeral english_bluebell blooms strongly in spring woodland and tolerates summer canopy:
    const bluebellSpring = evaluateFloraPerformance(
      FLORA_SPECIES_SPECS.english_bluebell,
      { ...denseWoodland, wetlandZone: 'upland', understoryLight: 0.48 },
      0.55,
      { seasonPhase: 0.12 },
    );
    const bluebellSummer = evaluateFloraPerformance(
      FLORA_SPECIES_SPECS.english_bluebell,
      { ...denseWoodland, wetlandZone: 'upland', understoryLight: 0.2 },
      0.55,
      { seasonPhase: 0.38 },
    );
    expect(bluebellSpring.floweringTarget).toBeGreaterThan(0.5);
    expect(bluebellSummer.shadeStress).toBe(0);
  });

  it('classifies wetland zonation cleanly and models duckweed shading + detritus oxygen depletion stressing fish', () => {
    expect(classifyWetlandZone(-0.85, 0)).toBe('deep_water');
    expect(classifyWetlandZone(-0.25, 0)).toBe('shallow_water');
    expect(classifyWetlandZone(0.08, 1.0)).toBe('saturated_soil');
    expect(classifyWetlandZone(0.3, 2.2)).toBe('damp_bank');
    expect(classifyWetlandZone(0.9, 9.0)).toBe('upland');

    const terrain = createTerrainGrid(20261128);
    const shallowTiles = terrain.tiles.filter((t) => t.biome === 'water_shallow');
    const deepTiles = terrain.tiles.filter((t) => t.biome === 'water_deep');
    expect(shallowTiles.length).toBeGreaterThan(0);
    expect(deepTiles.length).toBeGreaterThan(0);

    // Clear balanced pond with healthy submerged rigid_hornwort maintains high DO:
    const clearStands = [
      ...shallowTiles.slice(0, 8).map((tile, i) =>
        createFloraStand({
          id: `hornwort-${i}`,
          speciesId: 'rigid_hornwort',
          tile,
          growth: 0.85,
          health: 0.95,
        }),
      ),
      ...deepTiles.slice(0, 6).map((tile, i) =>
        createFloraStand({
          id: `hornwort-deep-${i}`,
          speciesId: 'rigid_hornwort',
          tile,
          growth: 0.8,
          health: 0.92,
        }),
      ),
    ];

    let clearPond: PondWaterState = { ...DEFAULT_POND_WATER_STATE, dissolvedOxygen: 0.7 };
    for (let i = 0; i < 40; i += 1) {
      clearPond = stepPondWaterState(
        clearPond,
        terrain,
        clearStands,
        { ...DEFAULT_ATTRIBUTES, pollution: 0.08, recovery: 0.8 },
        0.5,
        0,
        6,
        0.45,
      );
    }
    expect(clearPond.underwaterLight).toBeGreaterThan(0.65);
    expect(clearPond.dissolvedOxygen).toBeGreaterThan(0.75);
    expect(computeFishHypoxiaStress(clearPond).healthLossPerSec).toBe(0);

    // Eutrophic pond blanketed by common_duckweed + white_water_lily shades out rigid_hornwort & depletes DO:
    const chokedStands = [
      ...shallowTiles.map((tile, i) =>
        createFloraStand({
          id: `duckweed-${i}`,
          speciesId: 'common_duckweed',
          tile,
          growth: 0.98,
          health: 0.95,
        }),
      ),
      ...shallowTiles.map((tile, i) =>
        createFloraStand({
          id: `lily-${i}`,
          speciesId: 'white_water_lily',
          tile,
          growth: 0.9,
          health: 0.9,
        }),
      ),
      ...shallowTiles.slice(0, 6).map((tile, i) =>
        createFloraStand({
          id: `shaded-hornwort-${i}`,
          speciesId: 'rigid_hornwort',
          tile,
          growth: 0.75,
          health: 0.85,
        }),
      ),
    ];

    let eutrophicPond: PondWaterState = {
      dissolvedOxygen: 0.75,
      floatingCover: 0.9,
      submergedBiomass: 0.3,
      plantDetritus: 0.45,
      underwaterLight: 0.12,
    };
    let simStands = chokedStands;
    const rng = { value: 12345 };
    const stepChokedPond = (from: number, to: number) => {
      for (let i = from; i < to; i += 1) {
        const next = stepFloraState({
          terrain,
          floraStands: simStands,
          pondState: eutrophicPond,
          attrs: { ...DEFAULT_ATTRIBUTES, pollution: 0.85, recovery: 0.1 },
          simTime: i * 0.5,
          dt: 0.5,
          fishCount: 12,
          nextFloraSeq: 500,
          rng,
        });
        simStands = next.floraStands;
        eutrophicPond = next.pondState;
      }
    };

    // Oxygen runs down over minutes under the mat: lower after 20 seconds, not yet gone.
    stepChokedPond(0, 40);
    expect(eutrophicPond.dissolvedOxygen).toBeLessThan(0.75);
    expect(eutrophicPond.dissolvedOxygen).toBeGreaterThan(0.4);
    stepChokedPond(40, 480);

    const hornwortAfter = simStands.filter((s) => s.speciesId === 'rigid_hornwort');
    const avgHornwortHealth =
      hornwortAfter.length > 0
        ? hornwortAfter.reduce((acc, s) => acc + s.health, 0) / hornwortAfter.length
        : 0;

    expect(eutrophicPond.floatingCover).toBeGreaterThan(0.75);
    expect(eutrophicPond.underwaterLight).toBeLessThan(0.25);
    expect(avgHornwortHealth).toBeLessThan(0.75);
    expect(eutrophicPond.dissolvedOxygen).toBeLessThan(0.32);

    const hypoxia = computeFishHypoxiaStress(eutrophicPond);
    expect(hypoxia.capacityMultiplier).toBeLessThan(0.75);
    expect(hypoxia.hungerPenaltyPerSec).toBeGreaterThan(0);

    // Verify fish in a hypoxic session gain hunger faster than in oxygenated water while
    // strictly preserving health at 1.0 until starvation sets in:
    const waterTile = shallowTiles[0]!;
    const baseSession = createSession(88);
    let hypoxicSession: ReturnType<typeof createSession> = {
      ...baseSession,
      state: {
        ...baseSession.state,
        pondState: { ...eutrophicPond, dissolvedOxygen: 0.12 },
        floraStands: [],
        terrain: {
          ...baseSession.state.terrain,
          tiles: baseSession.state.terrain.tiles.map((t) => ({ ...t, grassBiomass: 0 })),
        },
        entities: [
          createAnimalEntity({
            id: 'fish-hypoxic',
            speciesId: 'fish',
            x: waterTile.x,
            z: waterTile.z,
            terrain: baseSession.state.terrain,
            health: 1,
            hunger: 0.2,
          }),
        ],
      },
    };
    let oxygenatedSession: ReturnType<typeof createSession> = {
      ...hypoxicSession,
      state: {
        ...hypoxicSession.state,
        pondState: { ...eutrophicPond, dissolvedOxygen: 0.85 },
      },
    };
    for (let i = 0; i < 20; i += 1) {
      hypoxicSession = step(hypoxicSession);
      oxygenatedSession = step(oxygenatedSession);
    }
    const stressedFish = hypoxicSession.state.entities[0]!;
    const calmFish = oxygenatedSession.state.entities[0]!;
    expect(stressedFish.hunger).toBeGreaterThan(calmFish.hunger);
    expect(stressedFish.health).toBe(1);
  });
});

describe('wildlife plant-food coupling, toxic foliage avoidance & serialization', () => {
  it('grazers eat palatable clover/fescue/hosta and avoid toxic foxglove/azalea/wisteria while birds/fish forage seeds, berries & duckweed', () => {
    const baseSession = createSession(51);
    const meadowTile = baseSession.state.terrain.tiles.find((t) => {
      if (t.biome !== 'grass') return false;
      return baseSession.state.terrain.tiles.some(
        (n) =>
          n.biome === 'grass' &&
          (n.gx !== t.gx || n.gy !== t.gy) &&
          Math.hypot(n.x - t.x, n.z - t.z) <= 2.5,
      );
    })!;
    const adjTile = baseSession.state.terrain.tiles.find(
      (t) =>
        t.biome === 'grass' &&
        (t.gx !== meadowTile.gx || t.gy !== meadowTile.gy) &&
        Math.hypot(t.x - meadowTile.x, t.z - meadowTile.z) <= 2.5,
    )!;
    const pondTile = baseSession.state.terrain.tiles.find(
      (t) => t.biome === 'water_shallow',
    )!;

    const toxicStands = [
      createFloraStand({ id: 'tox-1', speciesId: 'foxglove', tile: meadowTile, growth: 0.85, flowering: 0.9 }),
      createFloraStand({ id: 'tox-2', speciesId: 'satsuki_azalea', tile: meadowTile, growth: 0.8, flowering: 0.85 }),
      createFloraStand({ id: 'tox-3', speciesId: 'japanese_wisteria', tile: meadowTile, growth: 0.8, flowering: 0.85, fruiting: 0.8 }),
    ];
    const palatableStands = [
      createFloraStand({ id: 'pal-1', speciesId: 'red_clover', tile: adjTile, growth: 0.85, flowering: 0.8 }),
      createFloraStand({ id: 'pal-2', speciesId: 'red_fescue', tile: adjTile, growth: 0.85 }),
      createFloraStand({ id: 'pal-3', speciesId: 'siebold_hosta', tile: adjTile, growth: 0.8 }),
    ];

    for (const grazer of ['deer', 'rabbit', 'turtle'] as const) {
      const toxEval = evaluateTileForageValue(grazer, toxicStands, meadowTile);
      const palEval = evaluateTileForageValue(grazer, palatableStands, adjTile);
      expect(toxEval.edibleScore).toBe(0);
      expect(toxEval.toxicRisk).toBeGreaterThan(0.5);
      expect(palEval.edibleScore).toBeGreaterThan(0.8);
    }

    // Birds still benefit from pollinator insects around foxglove/azalea blooms & rowan/hawthorn/bilberry/ivy berries:
    const birdPollinatorEval = evaluateTileForageValue('bird', toxicStands, meadowTile);
    expect(birdPollinatorEval.edibleScore).toBeGreaterThan(0.5);

    const berryOakStands = [
      createFloraStand({ id: 'oak-1', speciesId: 'english_oak', tile: adjTile, growth: 0.9, fruiting: 0.9 }),
      createFloraStand({ id: 'rowan-1', speciesId: 'rowan', tile: adjTile, growth: 0.85, fruiting: 0.9 }),
      createFloraStand({ id: 'ivy-1', speciesId: 'common_ivy', tile: adjTile, growth: 0.8, fruiting: 0.9 }),
    ];
    expect(evaluateTileForageValue('bird', berryOakStands, adjTile).edibleScore).toBeGreaterThan(0.9);
    expect(evaluateTileForageValue('bear', berryOakStands, adjTile).edibleScore).toBeGreaterThan(0.9);

    // Fish & waterbirds feed on common_duckweed & wetland shoots, trimming duckweed growth:
    const duckweedStand = createFloraStand({
      id: 'dw-1',
      speciesId: 'common_duckweed',
      tile: pondTile,
      growth: 0.9,
    });
    const beforeGrowth = duckweedStand.growth;
    const fishBite = consumeTileFloraForAnimal('fish', [duckweedStand], { ...pondTile }, 0.12);
    expect(fishBite.nutritionGain).toBeGreaterThan(0.2);
    expect(duckweedStand.growth).toBeLessThan(beforeGrowth);

    // Live spatial step: hungry deer standing on toxic foxglove tile steers toward adjacent red_clover tile!
    const deer = createAnimalEntity({
      id: 'deer-selective',
      speciesId: 'deer',
      x: meadowTile.x,
      z: meadowTile.z,
      terrain: baseSession.state.terrain,
      hunger: 0.65,
      thirst: 0.05,
    });
    let session: GameSession = {
      ...baseSession,
      state: {
        ...baseSession.state,
        floraStands: [...toxicStands, ...palatableStands],
        entities: [deer],
        migrationTimers: Object.fromEntries(
          ANIMAL_SPECIES.map((id) => [id, 999]),
        ) as Record<AnimalSpeciesId, number>,
      },
    };
    const startDist = Math.hypot(adjTile.x - deer.position.x, adjTile.z - deer.position.z);
    for (let i = 0; i < 8; i += 1) session = step(session);
    const deerAfter = session.state.entities[0]!;
    const endDist = Math.hypot(adjTile.x - deerAfter.position.x, adjTile.z - deerAfter.position.z);
    expect(endDist).toBeLessThan(startDist);
  });

  it('round-trips floraStands and pondState cleanly and stays backward-compatible with legacy saves', () => {
    let session = createSession(20261129);
    for (let i = 0; i < 20; i += 1) session = step(session);

    const json = serializeSessionToJson(session);
    const restored = deserializeSession(json);

    expect(restored.state.floraStands.length).toBe(session.state.floraStands.length);
    expect(restored.state.floraStands[0]?.speciesId).toBe(
      session.state.floraStands[0]?.speciesId,
    );
    expect(restored.state.pondState.dissolvedOxygen).toBeCloseTo(
      session.state.pondState.dissolvedOxygen,
      5,
    );
    expect(populationCounts(restored)).toEqual(populationCounts(session));

    for (const animalId of ANIMAL_SPECIES) {
      const liveCount = restored.state.entities.filter(
        (e) => e.speciesId === animalId,
      ).length;
      expect(populationCounts(restored)[animalId]).toBe(liveCount);
    }

    // Legacy save without floraStands or pondState seeds valid stands & pondState automatically:
    const legacyRaw = JSON.parse(json) as {
      state: { floraStands?: unknown; pondState?: unknown };
    };
    delete legacyRaw.state.floraStands;
    delete legacyRaw.state.pondState;
    const migrated = deserializeSession(legacyRaw);
    expect(migrated.state.floraStands.length).toBeGreaterThan(50);
    expect(migrated.state.pondState.dissolvedOxygen).toBeGreaterThan(0.5);
  });
});
