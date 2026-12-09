import { describe, expect, it } from 'vitest';

import { dietToAttributes } from '../attributes/diet';
import {
  buildFloraMesh,
  computeMarineFloraTint,
  disposeFloraMesh,
  MARINE_FLORA_SPECIES,
} from '../flora';
import { buildWorldInsightsSnapshot } from '../insights/snapshot';
import {
  buildAnimalRig,
  createAnimalSystem,
  ModelResourcePool,
  poseAnimalRig,
  SPECIES_RENDER_SPECS,
} from '../render/animals';
import { createFloraSystem } from '../render/floraSystem';
import { createTerrainField } from '../render/terrain';
import { CATCH_UP_PACE_REPEATS, catchUpPaceViolation, type CatchUpPaceSample } from './catchUpPace';
import {
  advanceSessionToWallClock,
  applyDiet,
  applyFood,
  applyHealth,
  computeCoralBleachingIndex,
  computeMarineWaterEquilibrium,
  createFloraStand,
  createSession,
  DEFAULT_MARINE_WATER_STATE,
  deserializeSession,
  FRESHWATER_OBLIGATE_SPECIES,
  getTileAt,
  isFreshwaterBiome,
  isMarineBiome,
  MARINE_BIOMES,
  MARINE_SPECIES_IDS,
  populationCounts,
  serializeSession,
  serializeSessionToJson,
  setAttributes,
  step,
  stepMarineWaterState,
  tick,
} from './index';

describe('Sea biomes, 9-axis MarineWaterState & strict salinity separation', () => {
  it('generates both inland freshwater pond/lake and all 4 sea biomes with physical land separation', () => {
    const session = createSession(20261128);
    const biomes = new Set(session.state.terrain.tiles.map((t) => t.biome));

    expect(biomes.has('water_shallow')).toBe(true);
    expect(biomes.has('water_deep')).toBe(true);
    for (const mb of MARINE_BIOMES) {
      expect(biomes.has(mb)).toBe(true);
    }

    // Verify no freshwater tile is directly adjacent to a marine tile.
    const { terrain } = session.state;
    for (const tile of terrain.tiles) {
      if (!isFreshwaterBiome(tile.biome)) continue;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = tile.gx + dx;
          const ny = tile.gy + dy;
          if (nx < 0 || nx >= terrain.width || ny < 0 || ny >= terrain.height) continue;
          const nb = terrain.tiles[ny * terrain.width + nx]!.biome;
          expect(isMarineBiome(nb)).toBe(false);
        }
      }
    }
  });

  it('enforces strict freshwater vs marine salinity boundaries across spawning and multi-step movement', () => {
    let session = createSession(20261128);

    // Every marine species spawns on day 0 in sea/coastal habitat (never freshwater).
    for (const mId of MARINE_SPECIES_IDS) {
      const cohort = session.state.entities.filter((e) => e.speciesId === mId);
      expect(cohort.length).toBeGreaterThan(0);
      for (const e of cohort) {
        const tile = getTileAt(session.state.terrain, e.position.x, e.position.z);
        expect(isFreshwaterBiome(tile.biome)).toBe(false);
      }
    }

    // Advance 120 simulation steps (6.0s) and verify zero cross-salinity excursions.
    for (let i = 0; i < 120; i += 1) {
      session = step(session);
      for (const e of session.state.entities) {
        const tile = getTileAt(session.state.terrain, e.position.x, e.position.z);
        expect(tile.biome).not.toBe('lava');
        if ((FRESHWATER_OBLIGATE_SPECIES as readonly string[]).includes(e.speciesId)) {
          expect(isMarineBiome(tile.biome)).toBe(false);
          if (e.speciesId === 'fish') {
            expect(isFreshwaterBiome(tile.biome)).toBe(true);
          }
        }
        if ((MARINE_SPECIES_IDS as readonly string[]).includes(e.speciesId)) {
          expect(isFreshwaterBiome(tile.biome)).toBe(false);
          if (e.domain === 'aquatic') {
            expect(isMarineBiome(tile.biome)).toBe(true);
          }
        }
      }
    }
  });

  it('evolves all 9 MarineWaterState axes gradually over dt with zero frame-0 snap', () => {
    const initial = createSession(42);
    const m0 = { ...initial.state.marineState };

    for (const key of [
      'temperatureC',
      'pH',
      'dissolvedOxygenMgL',
      'salinityPsu',
      'nitrateLoad',
      'turbidity',
      'plasticLoad',
      'carbonateSaturation',
      'acousticDisturbance',
    ] as const) {
      expect(Number.isFinite(m0[key])).toBe(true);
    }

    // Zero frame-0 snap across diet, meal, health, setAttributes, and dt=0 step.
    const highStress = dietToAttributes({
      plants: 0.05,
      meat: 0.45,
      dairy: 0.15,
      seafood: 0.2,
      processed: 0.15,
    });
    const afterDiet = applyDiet(initial, highStress);
    expect(afterDiet.state.marineState).toEqual(m0);
    expect(applyFood(afterDiet, { pollution: 0.95 }).state.marineState).toEqual(m0);
    expect(applyHealth(afterDiet, { recovery: 0.9 }).state.marineState).toEqual(m0);
    expect(setAttributes(initial, { ...highStress, pollution: 0.95 }).state.marineState).toEqual(m0);
    expect(stepMarineWaterState(m0, { ...highStress, pollution: 0.95 }, 0)).toEqual(m0);

    // Gradual drift over ticks toward warmer, more acidic, higher-nitrate/plastic/acoustic equilibrium.
    let stressed = setAttributes(initial, {
      landIntensity: 0.9,
      waterDemand: 0.8,
      trophicPressure: 0.9,
      pollution: 0.95,
      recovery: 0.05,
      energy: 0.3,
    });
    const afterOneTick = tick(stressed, 0.05);
    expect(Math.abs(afterOneTick.state.marineState.temperatureC - m0.temperatureC)).toBeLessThan(0.1);

    for (let s = 0; s < 40; s += 1) {
      stressed = tick(stressed, 0.5);
    }
    const mStressed = stressed.state.marineState;
    expect(mStressed.temperatureC).toBeGreaterThan(m0.temperatureC + 1.5);
    expect(mStressed.pH).toBeLessThan(m0.pH - 0.08);
    expect(mStressed.carbonateSaturation).toBeLessThan(m0.carbonateSaturation - 0.3);
    expect(mStressed.dissolvedOxygenMgL).toBeLessThan(m0.dissolvedOxygenMgL - 0.8);
    expect(mStressed.nitrateLoad).toBeGreaterThan(m0.nitrateLoad + 0.15);
    expect(mStressed.plasticLoad).toBeGreaterThan(m0.plasticLoad + 0.15);
    expect(mStressed.acousticDisturbance).toBeGreaterThan(m0.acousticDisturbance + 0.15);
  });

  it('progressively bleaches staghorn_coral from vibrant terracotta toward chalk-white under thermal & acid stress', () => {
    const healthyMarine = { ...DEFAULT_MARINE_WATER_STATE, temperatureC: 20.5, pH: 8.14, carbonateSaturation: 3.5 };
    const midStress = { ...DEFAULT_MARINE_WATER_STATE, temperatureC: 27.4, pH: 7.88, carbonateSaturation: 2.1 };
    const severeStress = { ...DEFAULT_MARINE_WATER_STATE, temperatureC: 30.2, pH: 7.66, carbonateSaturation: 1.2 };

    const bHealthy = computeCoralBleachingIndex(healthyMarine, 'staghorn_coral');
    const bMid = computeCoralBleachingIndex(midStress, 'staghorn_coral');
    const bSevere = computeCoralBleachingIndex(severeStress, 'staghorn_coral');
    const bBrainMid = computeCoralBleachingIndex(midStress, 'brain_coral');

    expect(bHealthy).toBe(0);
    expect(bMid).toBeGreaterThan(0.3);
    expect(bSevere).toBeGreaterThan(bMid);
    // Branching staghorn coral is thermally more sensitive than boulder brain coral.
    expect(bMid).toBeGreaterThan(bBrainMid);

    const vibrantCol = computeMarineFloraTint('staghorn_coral', 0.95, bHealthy);
    const midCol = computeMarineFloraTint('staghorn_coral', 0.75, bMid);
    const bleachedCol = computeMarineFloraTint('staghorn_coral', 0.55, bSevere);

    // Bleaching increases blue/green channels toward chalk-white (#F4F6F4).
    expect(midCol.b).toBeGreaterThan(vibrantCol.b);
    expect(bleachedCol.b).toBeGreaterThan(midCol.b);
    expect(bleachedCol.g).toBeGreaterThan(vibrantCol.g);

    // Verify FloraRenderSystem & 4 marine foundation builders render submerged on reef/kelp tiles.
    for (const mf of MARINE_FLORA_SPECIES) {
      const group = buildFloraMesh(mf, { growth: 0.9, health: 0.9, bleaching: 0.6 });
      expect(group.userData.triangleCount).toBeGreaterThan(20);
      disposeFloraMesh(group);
    }

    const session = createSession(20261128);
    const reefTile = session.state.terrain.tiles.find((t) => t.biome === 'coral_reef')!;
    const terrainField = createTerrainField(session.worldSeed, session.state.terrain);
    const floraSys = createFloraSystem({ seed: session.worldSeed, terrain: terrainField });
    const coralStand = createFloraStand({
      id: 'coral-bleach-test',
      speciesId: 'staghorn_coral',
      tile: reefTile,
      growth: 0.85,
      health: 0.9,
      bleaching: 0,
    });
    floraSys.syncStands([coralStand], { immediate: true });
    const vibrantHex = floraSys.getStandPlacement('coral-bleach-test')!.foliageColorHex;

    floraSys.syncStands([{ ...coralStand, bleaching: 0.95 }], { immediate: true });
    const bleachedHex = floraSys.getStandPlacement('coral-bleach-test')!.foliageColorHex;
    expect(bleachedHex).not.toBe(vibrantHex);
    floraSys.dispose();
  });

  it('builds articulated 3D rigs for all 12 marine species and constrains render habitats by salinity', () => {
    const pool = new ModelResourcePool();
    for (const speciesId of MARINE_SPECIES_IDS) {
      const rig = buildAnimalRig(speciesId, pool, 7);
      expect(rig.headPivot).toBeDefined();
      const posedA = poseAnimalRig(rig, speciesId === 'seagull' ? 'fly' : 'swim', 0.4, 0.8, 0.2, 0, {
        strideLocked: true,
        idlePhase: 0.5,
        bankRad: -0.12,
      });
      const posedB = poseAnimalRig(rig, 'eat', 1.8, 0.2, 0, 0, {
        strideLocked: true,
        idlePhase: 2.1,
        bankRad: 0,
      });
      expect(Number.isFinite(posedA.verticalOffset)).toBe(true);
      expect(Number.isFinite(posedB.verticalOffset)).toBe(true);
    }

    expect(SPECIES_RENDER_SPECS.clownfish.scale).toBeLessThan(SPECIES_RENDER_SPECS.sea_turtle.scale);
    expect(SPECIES_RENDER_SPECS.sea_turtle.scale).toBeLessThan(SPECIES_RENDER_SPECS.shark.scale);
    expect(SPECIES_RENDER_SPECS.shark.scale).toBeLessThan(SPECIES_RENDER_SPECS.humpback_whale.scale);

    const session = createSession(20261128);
    const terrainField = createTerrainField(session.worldSeed, session.state.terrain);
    const animalSys = createAnimalSystem({ seed: session.worldSeed, terrain: terrainField });
    animalSys.syncEntities(session.state.entities, { immediate: true });
    animalSys.update(0.05, false);

    for (const agent of animalSys.agents) {
      if (!agent.root.visible) continue;
      const sample = terrainField.sample(agent.x, agent.z);
      if (agent.speciesId === 'fish') {
        expect(isFreshwaterBiome(sample.biome)).toBe(true);
      } else if (agent.speciesId === 'humpback_whale' || agent.speciesId === 'clownfish') {
        expect(isMarineBiome(sample.biome)).toBe(true);
      }
    }
    animalSys.dispose();
    pool.dispose();
  });

  it('migrates pre-marine autosaves cleanly and integrates MarineWaterState in advanceSessionToWallClock', () => {
    const modern = tick(createSession(88), 0.5);
    const saved = serializeSession(modern);

    // Simulate a legacy pre-marine autosave lacking marineState, marine biomes, and new marine species.
    const legacyBlob = {
      ...saved,
      state: {
        ...saved.state,
        marineState: undefined,
        terrain: saved.state.terrain
          ? {
              ...saved.state.terrain,
              biomes: saved.state.terrain.biomes.map((b) =>
                isMarineBiome(b) ? 'water_deep' : b,
              ),
            }
          : undefined,
        entities: (saved.state.entities ?? []).filter(
          (e) =>
            e.speciesId === 'rabbit' ||
            e.speciesId === 'deer' ||
            e.speciesId === 'fish' ||
            e.speciesId === 'shark',
        ),
        floraStands: (saved.state.floraStands ?? []).filter(
          (f) => !(MARINE_FLORA_SPECIES as readonly string[]).includes(f.speciesId),
        ),
      },
    };

    const migrated = deserializeSession(JSON.stringify(legacyBlob));
    expect(migrated.state.terrain.tiles.some((t) => isMarineBiome(t.biome))).toBe(true);
    expect(migrated.state.floraStands.some((f) => f.speciesId === 'staghorn_coral')).toBe(true);
    expect(migrated.state.floraStands.some((f) => f.speciesId === 'giant_kelp')).toBe(true);
    expect(populationCounts(migrated).humpback_whale).toBeGreaterThan(0);
    expect(populationCounts(migrated).clownfish).toBeGreaterThan(0);
    expect(migrated.state.marineState.salinityPsu).toBeGreaterThan(30);

    // Exact round-trip on modern marine session + wall-clock offline catch-up.
    const roundTripped = deserializeSession(serializeSessionToJson(modern));
    expect(roundTripped.state.marineState).toEqual(modern.state.marineState);

    const polluted = setAttributes(roundTripped, {
      ...roundTripped.attributes,
      pollution: 0.9,
      trophicPressure: 0.85,
      recovery: 0.1,
    });
    const paceSamples: CatchUpPaceSample[] = [];
    let catchUp!: ReturnType<typeof advanceSessionToWallClock>;
    for (let repeat = 0; repeat < CATCH_UP_PACE_REPEATS; repeat += 1) {
      catchUp = advanceSessionToWallClock(polluted, {
        lastSimulatedAtMs: 1_000_000,
        nowMs: 1_060_000,
      });
      paceSamples.push({
        cpuDurationMs: catchUp.cpuDurationMs,
        integratedSubsteps: catchUp.integratedSubsteps,
      });
    }
    expect(catchUpPaceViolation(paceSamples, { medianCpuMs: 50 })).toBeNull();
    expect(catchUp.session.state.marineState.temperatureC).toBeGreaterThan(
      polluted.state.marineState.temperatureC,
    );
    const snap = buildWorldInsightsSnapshot(catchUp.session, []);
    expect(snap.marine?.salinityPsu).toBeCloseTo(
      catchUp.session.state.marineState.salinityPsu,
      4,
    );
    expect(computeMarineWaterEquilibrium(catchUp.session.effectiveAttributes).pH).toBeLessThan(8.15);
  });
});
