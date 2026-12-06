import { describe, expect, it } from 'vitest';

import { dietToAttributes } from '../attributes/diet';
import { ATTRIBUTE_KEYS, DEFAULT_ATTRIBUTES } from '../attributes/types';
import {
  ANIMAL_SPECIES,
  applyAttributes,
  applyDiet,
  applyFood,
  applyHealth,
  applyMeal,
  createFloraStand,
  createSession,
  deserializeSession,
  FLORA_SPECIES,
  MAX_FRONTIER_CONVERSIONS_PER_PULSE,
  populationCounts,
  serializeSession,
  serializeSessionToJson,
  setAttributes,
  step,
  type BiomeType,
  type GameSession,
} from './index';

function countChangedBiomes(before: readonly BiomeType[], after: readonly BiomeType[]): number {
  let diff = 0;
  for (let i = 0; i < before.length; i += 1) {
    if (before[i] !== after[i]) diff += 1;
  }
  return diff;
}

function l1AttributeDistance(
  a: Record<string, number>,
  b: Record<string, number>,
): number {
  let sum = 0;
  for (const key of ATTRIBUTE_KEYS) {
    sum += Math.abs((a[key] ?? 0) - (b[key] ?? 0));
  }
  return sum;
}

describe('ecological inertia reservoir & zero frame-0 jumps', () => {
  it('produces zero frame-0 jump in effectiveAttributes, biome tiles, flora stands, pondState, and wildlife across diet, food/meal, and health actions', () => {
    const base = createSession(20261129);
    const baseBiomes = base.state.terrain.tiles.map((t) => t.biome);
    const baseCounts = populationCounts(base);

    const actions: { label: string; next: GameSession }[] = [
      {
        label: 'applyDiet (livestock-heavy)',
        next: applyDiet(base, {
          plants: 0.05,
          meat: 0.55,
          dairy: 0.2,
          seafood: 0.05,
          processed: 0.15,
        }),
      },
      {
        label: 'applyFood / applyMeal (high-impact meal)',
        next: applyMeal(base, {
          landIntensity: 0.92,
          waterDemand: 0.85,
          trophicPressure: 0.88,
          pollution: 0.78,
          recovery: 0.1,
          energy: 0.55,
        }),
      },
      {
        label: 'applyHealth (restorative trail run)',
        next: applyHealth(base, {
          landIntensity: 0.12,
          waterDemand: 0.22,
          trophicPressure: 0.08,
          pollution: 0.06,
          recovery: 0.94,
          energy: 0.92,
        }),
      },
      {
        label: 'applyAttributes',
        next: applyAttributes(base, { pollution: 0.95, recovery: 0.05 }),
      },
      {
        label: 'setAttributes',
        next: setAttributes(base, {
          landIntensity: 0.85,
          waterDemand: 0.8,
          trophicPressure: 0.8,
          pollution: 0.9,
          recovery: 0.08,
          energy: 0.3,
        }),
      },
    ];

    for (const { next } of actions) {
      // Target attributes updated, while active effectiveAttributes have zero frame-0 jump.
      expect(next.effectiveAttributes).toEqual(base.effectiveAttributes);
      expect(next.state.effectiveAttributes).toEqual(base.effectiveAttributes);
      expect(
        countChangedBiomes(
          baseBiomes,
          next.state.terrain.tiles.map((t) => t.biome),
        ),
      ).toBe(0);
      expect(next.state.floraStands).toEqual(base.state.floraStands);
      expect(next.state.pondState).toEqual(base.state.pondState);
      expect(next.state.entities).toEqual(base.state.entities);
      expect(populationCounts(next)).toEqual(baseCounts);
    }

    // Even after 1 simulation step (0.05s), attribute, pond, tile & wildlife deltas stay tiny.
    const steppedOnce = step(actions[0]!.next);
    expect(
      l1AttributeDistance(steppedOnce.effectiveAttributes, base.effectiveAttributes),
    ).toBeLessThan(0.02);
    expect(
      countChangedBiomes(
        baseBiomes,
        steppedOnce.state.terrain.tiles.map((t) => t.biome),
      ),
    ).toBe(0);
    expect(
      Math.abs(
        steppedOnce.state.pondState.dissolvedOxygen -
          base.state.pondState.dissolvedOxygen,
      ),
    ).toBeLessThan(0.01);
  });

  it('progressively unfolds attributes, frontier biome succession, sprout germination, pond drift, and volcanic recovery over 20–60s without bulk tile flips', () => {
    let session = createSession(20261128);
    const heavyDiet = {
      plants: 0.03,
      meat: 0.52,
      dairy: 0.18,
      seafood: 0.05,
      processed: 0.22,
    };
    const targetHeavy = dietToAttributes(heavyDiet);
    session = applyDiet(session, heavyDiet);

    const initialGap = l1AttributeDistance(
      session.effectiveAttributes,
      session.attributes,
    );
    expect(initialGap).toBeGreaterThan(0.6);

    let gapAt5s = initialGap;
    let gapAt20s = initialGap;
    let gapAt45s = initialGap;
    let maxTilesChangedSingleStep = 0;
    let totalConversionsObserved = 0;
    const newlySproutedGrowths: number[] = [];
    const knownStandIds = new Set(session.state.floraStands.map((s) => s.id));
    let maxPondSingleTickJump = 0;

    // Step 900 times = 45.0 sim-seconds.
    for (let i = 1; i <= 900; i += 1) {
      const prevBiomes = session.state.terrain.tiles.map((t) => t.biome);
      const prevGrid = session.state.terrain;
      const prevPond = session.state.pondState;

      session = step(session);

      const nextBiomes = session.state.terrain.tiles.map((t) => t.biome);
      const stepFlips = countChangedBiomes(prevBiomes, nextBiomes);
      maxTilesChangedSingleStep = Math.max(maxTilesChangedSingleStep, stepFlips);
      totalConversionsObserved += stepFlips;

      // Every converted tile must lie on a spatial frontier (8-neighbor adjacency) unless nucleating from 0.
      if (stepFlips > 0) {
        for (let idx = 0; idx < nextBiomes.length; idx += 1) {
          if (prevBiomes[idx] === nextBiomes[idx]) continue;
          const nextB = nextBiomes[idx]!;
          const prevCountOfNext = prevBiomes.filter((b) => b === nextB).length;
          if (prevCountOfNext > 0) {
            const gx = idx % prevGrid.width;
            const gy = Math.floor(idx / prevGrid.width);
            let touchesNeighbor = false;
            for (let dy = -1; dy <= 1; dy += 1) {
              for (let dx = -1; dx <= 1; dx += 1) {
                if (dx === 0 && dy === 0) continue;
                const nx = gx + dx;
                const ny = gy + dy;
                if (nx < 0 || nx >= prevGrid.width || ny < 0 || ny >= prevGrid.height) {
                  continue;
                }
                const nb = prevBiomes[ny * prevGrid.width + nx]!;
                if (
                  nb === nextB ||
                  (nextB === 'dirt' && (nb === 'lava' || nb === 'shore')) ||
                  (prevBiomes[idx] === 'lava' && nb !== 'lava')
                ) {
                  touchesNeighbor = true;
                }
              }
            }
            expect(touchesNeighbor).toBe(true);
          }
        }
      }

      for (const s of session.state.floraStands) {
        if (!knownStandIds.has(s.id)) {
          newlySproutedGrowths.push(s.growth);
          knownStandIds.add(s.id);
        }
      }

      const pondJump = Math.max(
        Math.abs(session.state.pondState.dissolvedOxygen - prevPond.dissolvedOxygen),
        Math.abs(session.state.pondState.floatingCover - prevPond.floatingCover),
        Math.abs(session.state.pondState.submergedBiomass - prevPond.submergedBiomass),
        Math.abs(session.state.pondState.plantDetritus - prevPond.plantDetritus),
        Math.abs(session.state.pondState.underwaterLight - prevPond.underwaterLight),
      );
      maxPondSingleTickJump = Math.max(maxPondSingleTickJump, pondJump);

      if (i === 100) {
        gapAt5s = l1AttributeDistance(session.effectiveAttributes, session.attributes);
      } else if (i === 400) {
        gapAt20s = l1AttributeDistance(session.effectiveAttributes, session.attributes);
      } else if (i === 900) {
        gapAt45s = l1AttributeDistance(session.effectiveAttributes, session.attributes);
      }
    }

    // Never bulk-flips tiles on any single step (bounded to MAX_FRONTIER_CONVERSIONS_PER_PULSE = 2).
    expect(maxTilesChangedSingleStep).toBeLessThanOrEqual(
      MAX_FRONTIER_CONVERSIONS_PER_PULSE,
    );
    expect(totalConversionsObserved).toBeGreaterThanOrEqual(8);

    // Smooth monotonic reservoir convergence over 5s -> 20s -> 45s.
    expect(gapAt5s).toBeLessThan(initialGap * 0.78);
    expect(gapAt5s).toBeGreaterThan(initialGap * 0.45);
    expect(gapAt20s).toBeLessThan(gapAt5s);
    expect(gapAt45s).toBeLessThan(gapAt20s);
    expect(gapAt45s).toBeLessThan(initialGap * 0.08);
    expect(session.effectiveAttributes.trophicPressure).toBeGreaterThan(
      targetHeavy.trophicPressure * 0.9,
    );

    // Pond metrics drift smoothly every tick with zero discontinuities.
    expect(maxPondSingleTickJump).toBeLessThan(0.04);

    const firstSproutIds: string[] = [];

    // Log a polluting meal impulse, then switch to plant-forward diet + restorative health workout:
    session = applyFood(session, {
      pollution: 0.96,
      landIntensity: 0.92,
      recovery: 0.04,
    });
    for (let i = 0; i < 300; i += 1) {
      session = step(session);
      for (const s of session.state.floraStands) {
        if (!knownStandIds.has(s.id)) {
          newlySproutedGrowths.push(s.growth);
          firstSproutIds.push(s.id);
          knownStandIds.add(s.id);
        }
      }
    }
    const lavaAfterStress = session.state.landCover.lavaArea;

    session = applyDiet(session, {
      plants: 0.78,
      meat: 0.02,
      dairy: 0.05,
      seafood: 0.08,
      processed: 0.07,
    });
    session = applyHealth(session, {
      recovery: 0.96,
      energy: 0.9,
      pollution: 0.03,
      landIntensity: 0.1,
    });
    const impulseAfterHealth = Math.abs(session.state.pendingImpulse?.recovery ?? 0);
    expect(impulseAfterHealth).toBeGreaterThan(0.1);

    for (let i = 0; i < 900; i += 1) {
      session = step(session);
      for (const s of session.state.floraStands) {
        if (!knownStandIds.has(s.id)) {
          newlySproutedGrowths.push(s.growth);
          firstSproutIds.push(s.id);
          knownStandIds.add(s.id);
        }
      }
    }

    expect(Math.abs(session.state.pendingImpulse?.recovery ?? 0)).toBeLessThan(
      impulseAfterHealth * 0.35,
    );
    expect(session.state.landCover.lavaArea).toBeLessThan(lavaAfterStress);
    expect(newlySproutedGrowths.length).toBeGreaterThan(5);
    for (const g of newlySproutedGrowths) {
      expect(g).toBeGreaterThanOrEqual(0.11);
      expect(g).toBeLessThanOrEqual(0.21);
    }

    // Confirm early sprouts progressively grew substantially above their 0.12–0.20 germination size:
    const maturedSprout = session.state.floraStands.find(
      (s) => firstSproutIds.includes(s.id) && s.age >= 12,
    );
    expect(maturedSprout).toBeDefined();
    expect(maturedSprout!.growth).toBeGreaterThan(0.35);
  });

  it('senesces stressed stands gradually over ticks while consuming direct lava-contact stands immediately', () => {
    const base = createSession(303);
    const forestTile = base.state.terrain.tiles.find(
      (t) => t.biome === 'forest' && t.elevation > 0.35,
    )!;
    const adjTile = base.state.terrain.tiles.find(
      (t) =>
        t.biome === 'grass' &&
        (t.gx !== forestTile.gx || t.gy !== forestTile.gy),
    )!;

    const snowStressedStand = createFloraStand({
      id: 'maple-snow-senesce',
      speciesId: 'japanese_maple',
      tile: forestTile,
      growth: 0.85,
      health: 0.9,
    });
    const lavaDoomedStand = createFloraStand({
      id: 'oak-lava-contact',
      speciesId: 'english_oak',
      tile: adjTile,
      growth: 0.85,
      health: 0.9,
    });

    const customTiles = base.state.terrain.tiles.map((t) => {
      if (t.gx === forestTile.gx && t.gy === forestTile.gy) {
        return { ...t, biome: 'snow_peak' as const, elevation: 2.6 };
      }
      if (t.gx === adjTile.gx && t.gy === adjTile.gy) {
        return { ...t, biome: 'lava' as const, elevation: 0.4 };
      }
      return t;
    });

    let session: GameSession = {
      ...base,
      state: {
        ...base.state,
        terrain: { ...base.state.terrain, tiles: customTiles },
        floraStands: [snowStressedStand, lavaDoomedStand],
      },
    };

    // The terrain now heals a hand-placed impossible tile within a pulse or two, so hold the
    // snow in place: this test is about what a stand does while its tile stays frozen.
    const stepOnSnow = (current: GameSession): GameSession => {
      const next = step(current);
      return {
        ...next,
        state: {
          ...next.state,
          terrain: {
            ...next.state.terrain,
            tiles: next.state.terrain.tiles.map((t) =>
              t.gx === forestTile.gx && t.gy === forestTile.gy
                ? { ...t, biome: 'snow_peak' as const, elevation: 2.6 }
                : t,
            ),
          },
        },
      };
    };

    // After 1 tick: lava stand is consumed immediately, while snow_peak stand survives with slightly reduced health!
    session = stepOnSnow(session);
    expect(
      session.state.floraStands.find((s) => s.id === 'oak-lava-contact'),
    ).toBeUndefined();
    const afterOneStep = session.state.floraStands.find(
      (s) => s.id === 'maple-snow-senesce',
    );
    expect(afterOneStep).toBeDefined();
    expect(afterOneStep!.health).toBeLessThan(0.9);
    expect(afterOneStep!.health).toBeGreaterThan(0.8);

    // Across subsequent ticks (~5s = 100 steps), health & growth decline progressively until senescence completes.
    for (let i = 0; i < 40; i += 1) session = stepOnSnow(session);
    const midSenescence = session.state.floraStands.find(
      (s) => s.id === 'maple-snow-senesce',
    );
    expect(midSenescence).toBeDefined();
    expect(midSenescence!.health).toBeLessThan(0.55);
    expect(midSenescence!.growth).toBeLessThan(0.85);

    for (let i = 0; i < 70; i += 1) session = stepOnSnow(session);
    expect(
      session.state.floraStands.find((s) => s.id === 'maple-snow-senesce'),
    ).toBeUndefined();
  });
});

describe('autosave round-trip, M1/M2/M3 legacy save migrations & gradual edge cases', () => {
  it('M1 + M2: seeds healthy floraStands and derived pondState when floraStands is empty [] or legacy channel IDs, and filters lava/snow/dead stands', () => {
    const base = createSession(20261128);
    const rawEmpty = serializeSession(base);
    rawEmpty.state.floraStands = [];
    rawEmpty.state.pondState = {
      dissolvedOxygen: 0,
      floatingCover: 0,
      submergedBiomass: 0,
      plantDetritus: 0,
      underwaterLight: 0,
    };

    const migratedEmpty = deserializeSession(rawEmpty);
    expect(migratedEmpty.state.floraStands.length).toBeGreaterThan(100);
    expect(migratedEmpty.state.pondState.dissolvedOxygen).toBeGreaterThan(0.7);
    expect(migratedEmpty.state.pondState.underwaterLight).toBeGreaterThan(0.25);

    // Legacy v1 channel entries ('grass', 'trees') in floraStands also trigger clean reseeding + array pondState guard:
    const rawLegacyChannels = {
      ...serializeSession(base),
      state: {
        ...serializeSession(base).state,
        floraStands: [
          { id: 'old-1', speciesId: 'grass', gridX: 5, gridY: 5, growth: 0.8, health: 1, flowering: 0, fruiting: 0 },
          { id: 'old-2', speciesId: 'trees', gridX: 6, gridY: 6, growth: 0.8, health: 1, flowering: 0, fruiting: 0 },
        ],
        pondState: [] as unknown,
      },
    };
    const migratedChannels = deserializeSession(rawLegacyChannels);
    expect(migratedChannels.state.floraStands.length).toBeGreaterThan(100);
    expect(migratedChannels.state.pondState.dissolvedOxygen).toBeGreaterThan(0.7);

    // Lava, snow_peak, and dead (health <= 0.01) stands in save are filtered out on frame 0:
    const lavaTile = base.state.terrain.tiles.find((t) => t.biome === 'lava')!;
    const snowTile = base.state.terrain.tiles.find((t) => t.biome === 'snow_peak')!;
    const forestTile = base.state.terrain.tiles.find((t) => t.biome === 'forest')!;

    const rawWithInvalid = serializeSession(base);
    rawWithInvalid.state.floraStands = [
      {
        id: 'on-lava',
        speciesId: 'english_oak',
        gridX: lavaTile.gx,
        gridY: lavaTile.gy,
        growth: 0.8,
        health: 0.9,
        flowering: 0,
        fruiting: 0,
      },
      {
        id: 'on-snow',
        speciesId: 'scots_pine',
        gridX: snowTile.gx,
        gridY: snowTile.gy,
        growth: 0.8,
        health: 0.9,
        flowering: 0,
        fruiting: 0,
      },
      {
        id: 'dead-stand',
        speciesId: 'english_oak',
        gridX: forestTile.gx,
        gridY: forestTile.gy,
        growth: 0.5,
        health: 0.005,
        flowering: 0,
        fruiting: 0,
      },
      {
        id: 'healthy-oak',
        speciesId: 'english_oak',
        gridX: forestTile.gx,
        gridY: forestTile.gy,
        growth: 0.75,
        health: 0.92,
        flowering: 0.2,
        fruiting: 0.3,
      },
    ];

    const cleaned = deserializeSession(rawWithInvalid);
    expect(cleaned.state.floraStands.map((s) => s.id)).toEqual(['healthy-oak']);
  });

  it('M3: migrates extincted pre-PR-#9 v1 saves, backfills missing 8 Ecosystem-2 species on partial v1 saves, and preserves stand-derived flora stocks', () => {
    // 1) Pre-PR-#9 extincted v1 save (no `entities`, no `terrain`, all 6 v1 animals + flora at count 0):
    const extinctV1Save = {
      worldSeed: 20261128,
      simTime: 48,
      attributes: DEFAULT_ATTRIBUTES,
      version: 1 as const,
      state: {
        populations: [
          { speciesId: 'grass', count: 0, hunger: 0 },
          { speciesId: 'shrubs', count: 0, hunger: 0 },
          { speciesId: 'trees', count: 0, hunger: 0 },
          { speciesId: 'flowers', count: 0, hunger: 0 },
          { speciesId: 'rabbit', count: 0, hunger: 1 },
          { speciesId: 'deer', count: 0, hunger: 1 },
          { speciesId: 'fox', count: 0, hunger: 1 },
          { speciesId: 'wolf', count: 0, hunger: 1 },
          { speciesId: 'fish', count: 0, hunger: 1 },
          { speciesId: 'bird', count: 0, hunger: 1 },
        ],
        landCover: {
          forestArea: 0.28,
          treeArea: 0.24,
          waterArea: 0.18,
          dirtArea: 0.16,
          lavaArea: 0.04,
          flowerArea: 0.12,
        },
      },
    };

    const reseeded = deserializeSession(extinctV1Save);
    expect(reseeded.state.entities.length).toBeGreaterThan(40);
    expect(reseeded.state.floraStands.length).toBeGreaterThan(100);
    const reseededCounts = populationCounts(reseeded);
    for (const animalId of ANIMAL_SPECIES) {
      expect(reseededCounts[animalId]).toBeGreaterThan(0);
    }
    for (const floraChannel of FLORA_SPECIES) {
      expect(reseededCounts[floraChannel]).toBeGreaterThan(0);
    }

    // 2) Partial living 6-species v1 save backfills the 8 Ecosystem-2 species while keeping saved counts:
    const partialV1Save = {
      ...extinctV1Save,
      state: {
        ...extinctV1Save.state,
        populations: [
          { speciesId: 'rabbit', count: 7, hunger: 0.2 },
          { speciesId: 'deer', count: 4, hunger: 0.2 },
          { speciesId: 'fox', count: 2, hunger: 0.2 },
          { speciesId: 'wolf', count: 2, hunger: 0.2 },
          { speciesId: 'fish', count: 9, hunger: 0.2 },
          { speciesId: 'bird', count: 5, hunger: 0.2 },
        ],
      },
    };

    const migratedPartial = deserializeSession(partialV1Save);
    const partialCounts = populationCounts(migratedPartial);
    expect(partialCounts.rabbit).toBe(7);
    expect(partialCounts.deer).toBe(4);
    expect(partialCounts.fish).toBe(9);
    for (const v2Species of [
      'bear',
      'dolphin',
      'shark',
      'turtle',
      'crocodile',
      'frog',
      'falcon',
      'seagull',
    ] as const) {
      expect(partialCounts[v2Species]).toBeGreaterThan(0);
    }
  });

  it('Edge Cases 1–3: initializes effectiveAttributes to saved attributes on legacy saves, round-trips mid-transition impulses, supports immediate preview mode, and preserves state on redundant setAttributes', () => {
    const plantForwardAttrs = dietToAttributes({
      plants: 0.76,
      meat: 0.04,
      dairy: 0.05,
      seafood: 0.08,
      processed: 0.07,
    });

    // Edge Case 1: Pre-PR-#16 save without `effectiveAttributes` initializes effectiveAttributes = attributes (NOT DEFAULT_ATTRIBUTES).
    const preGradualBlob = serializeSession(createSession(88, plantForwardAttrs));
    delete preGradualBlob.effectiveAttributes;
    delete preGradualBlob.state.effectiveAttributes;
    delete preGradualBlob.state.pendingImpulse;

    const loadedLegacy = deserializeSession(preGradualBlob);
    expect(loadedLegacy.attributes).toEqual(plantForwardAttrs);
    expect(loadedLegacy.effectiveAttributes).toEqual(plantForwardAttrs);
    expect(loadedLegacy.effectiveAttributes).not.toEqual(DEFAULT_ATTRIBUTES);

    // Edge Case 2: Preview mode immediate initialization snaps both target & effective attributes.
    const previewSession = setAttributes(createSession(19), plantForwardAttrs, {
      immediate: true,
    });
    expect(previewSession.attributes).toEqual(plantForwardAttrs);
    expect(previewSession.effectiveAttributes).toEqual(plantForwardAttrs);

    // Mid-transition save round-trip + Edge Case 3 redundant setAttributes(saved.attributes):
    let midSession = createSession(55);
    midSession = applyDiet(midSession, plantForwardAttrs);
    midSession = applyFood(midSession, { recovery: 0.95, pollution: 0.02 });
    for (let i = 0; i < 60; i += 1) midSession = step(midSession); // 3.0s into transition

    expect(
      l1AttributeDistance(midSession.effectiveAttributes, DEFAULT_ATTRIBUTES),
    ).toBeGreaterThan(0.08);
    expect(
      l1AttributeDistance(midSession.effectiveAttributes, midSession.attributes),
    ).toBeGreaterThan(0.12);

    const json = serializeSessionToJson(midSession);
    const restoredMid = deserializeSession(json);
    expect(restoredMid.effectiveAttributes).toEqual(midSession.effectiveAttributes);
    expect(restoredMid.state.pendingImpulse).toEqual(midSession.state.pendingImpulse);
    expect(restoredMid.state.terrain.successionAccum).toBeCloseTo(
      midSession.state.terrain.successionAccum ?? 0,
      6,
    );

    // Edge Case 3: Redundant `shell:setAttributes(savedSession.attributes)` right after `shell:load` preserves smoothed effectiveAttributes!
    const afterRedundantSet = setAttributes(restoredMid, restoredMid.attributes);
    expect(afterRedundantSet.effectiveAttributes).toEqual(
      midSession.effectiveAttributes,
    );
  });
});
