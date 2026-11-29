import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  createAnimalEntity,
  createFloraStand,
  createSession,
  SPECIES_DEFS,
} from '../sim';
import { createAnimalSystem, SPECIES_RENDER_SPECS } from './animals';
import { createBiome } from './biome';
import { computeAtmosphereTargets } from './createWorld';
import { createFloraSystem } from './floraSystem';
import { gameSessionToVisualSnapshot, landCoverToFractions } from './simAdapter';
import { createTerrainField } from './terrain';

describe('3D renderer visual smoothing over frame dt (zero single-frame pops)', () => {
  it('interpolates terrain vertex heights, facet colors, and pond water clarity/tint smoothly over frame dt instead of popping on applyLandCover', () => {
    const session = createSession(20261128);
    const terrain = createTerrainField(session.worldSeed, session.state.terrain);
    const biome = createBiome(session.worldSeed, terrain);

    const initialCover = landCoverToFractions(session.state.landCover);
    biome.applyLandCover(
      initialCover,
      session.state.terrain,
      {
        dissolvedOxygen: 0.88,
        floatingCover: 0.08,
        underwaterLight: 0.84,
        submergedBiomass: 0.6,
        plantDetritus: 0.04,
      },
      { immediate: true },
    );

    const terrainMesh = biome.group.getObjectByName('terrain') as THREE.Mesh;
    const posAttr = terrainMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const colAttr = terrainMesh.geometry.getAttribute('color') as THREE.BufferAttribute;

    const posSnapshotBefore = Float32Array.from(posAttr.array as Float32Array);
    const colSnapshotBefore = Float32Array.from(colAttr.array as Float32Array);
    const waterBefore = biome.getWaterVisualState();

    // Mutate several tiles from forest/grass to dirt/lava + raise elevation and shift pond to hypoxic:
    const mutatedTiles = session.state.terrain.tiles.map((t) => {
      if (t.biome === 'forest' || t.biome === 'flower_meadow') {
        return {
          ...t,
          biome: 'dirt' as const,
          elevation: t.elevation + 0.45,
          grassBiomass: 0.04,
          treeDensity: 0,
        };
      }
      return t;
    });
    const mutatedGrid = { ...session.state.terrain, tiles: mutatedTiles };
    const hypoxicPond = {
      dissolvedOxygen: 0.2,
      floatingCover: 0.88,
      underwaterLight: 0.16,
      submergedBiomass: 0.12,
      plantDetritus: 0.72,
    };

    // Frame 0 right after live applyLandCover (immediate: false): zero single-frame pop!
    biome.applyLandCover(
      { ...initialCover, forest: 0.05, dirt: 0.45, lava: 0.2 },
      mutatedGrid,
      hypoxicPond,
    );

    expect(Float32Array.from(posAttr.array as Float32Array)).toEqual(posSnapshotBefore);
    expect(Float32Array.from(colAttr.array as Float32Array)).toEqual(colSnapshotBefore);
    expect(biome.getWaterVisualState().clarity).toBeCloseTo(waterBefore.clarity, 5);
    expect(biome.getWaterVisualState().tintHex).toBe(waterBefore.tintHex);

    // Advance render frames smoothly (dt = 0.05s per frame): values move partway at t=0.15s and converge further by t=1.5s.
    let simClock = 0;
    for (let f = 0; f < 3; f += 1) {
      simClock += 0.05;
      biome.update(simClock, false);
    }

    const posMid = Float32Array.from(posAttr.array as Float32Array);
    const colMid = Float32Array.from(colAttr.array as Float32Array);
    const waterMid = biome.getWaterVisualState();

    let midColorDelta = 0;
    let midPosDelta = 0;
    for (let i = 0; i < colMid.length; i += 1) {
      midColorDelta += Math.abs(colMid[i]! - colSnapshotBefore[i]!);
    }
    for (let i = 0; i < posMid.length; i += 1) {
      midPosDelta += Math.abs(posMid[i]! - posSnapshotBefore[i]!);
    }
    expect(midPosDelta).toBeGreaterThan(0.1);
    expect(midColorDelta).toBeGreaterThan(0.1);
    expect(waterMid.clarity).toBeLessThan(waterBefore.clarity);
    expect(waterMid.clarity).toBeGreaterThan(0.35);

    for (let f = 0; f < 30; f += 1) {
      simClock += 0.05;
      biome.update(simClock, false);
    }
    const waterLate = biome.getWaterVisualState();
    expect(waterLate.clarity).toBeLessThan(waterMid.clarity);

    biome.dispose();
  });

  it('scales newly germinated flora sprouts in from tiny buds and senesces dying flora smoothly before removal', () => {
    const session = createSession(20261128);
    const terrain = createTerrainField(session.worldSeed, session.state.terrain);
    const flora = createFloraSystem({ seed: session.worldSeed, terrain });

    const forestTile = session.state.terrain.tiles.find(
      (t) => t.biome === 'forest' && t.elevation > 0.35,
    )!;
    const meadowTile = session.state.terrain.tiles.find(
      (t) => t.biome === 'flower_meadow' && t.elevation > 0.25,
    )!;

    const initialOak = createFloraStand({
      id: 'oak-established',
      speciesId: 'english_oak',
      tile: forestTile,
      growth: 0.85,
      health: 0.95,
    });

    // Initial boot sync snaps established stand immediately.
    flora.syncStands([initialOak], { season: 'summer', immediate: true });
    const establishedHeight = flora.getStandPlacement('oak-established')!.scaledHeight;
    expect(establishedHeight).toBeGreaterThan(2.5);

    // Live sync adds a newly germinated sprout: starts near bud scale and grows smoothly over dt!
    const newSprout = createFloraStand({
      id: 'cherry-sprout',
      speciesId: 'japanese_mountain_cherry',
      tile: meadowTile,
      growth: 0.18,
      health: 0.88,
    });
    flora.syncStands([initialOak, newSprout], { season: 'summer' });

    const sproutFrame0 = flora.getStandPlacement('cherry-sprout')!;
    expect(sproutFrame0.growthScale).toBeLessThan(0.05);

    let t = 0;
    for (let i = 0; i < 6; i += 1) {
      t += 0.05;
      flora.update(0.05, t, false);
    }
    const sproutMid = flora.getStandPlacement('cherry-sprout')!;
    expect(sproutMid.growthScale).toBeGreaterThan(sproutFrame0.growthScale * 3);

    for (let i = 0; i < 30; i += 1) {
      t += 0.05;
      flora.update(0.05, t, false);
    }
    const sproutSettled = flora.getStandPlacement('cherry-sprout')!;
    expect(sproutSettled.growthScale).toBeGreaterThan(sproutMid.growthScale);

    // Remove oak-established (non-lava senescence): lingers while drooping/shrinking, then removes cleanly.
    flora.syncStands([newSprout], { season: 'summer' });
    const senescingStart = flora.getStandPlacement('oak-established');
    expect(senescingStart).toBeDefined();

    for (let i = 0; i < 6; i += 1) {
      t += 0.05;
      flora.update(0.05, t, false);
    }
    const senescingMid = flora.getStandPlacement('oak-established')!;
    expect(senescingMid).toBeDefined();
    expect(senescingMid.scaledHeight).toBeLessThan(establishedHeight * 0.6);
    expect(senescingMid.health).toBeLessThan(0.6);

    for (let i = 0; i < 40; i += 1) {
      t += 0.05;
      flora.update(0.05, t, false);
    }
    expect(flora.getStandPlacement('oak-established')).toBeUndefined();

    flora.dispose();
  });

  it('scales newly born wildlife smoothly over frame dt and computes smooth atmosphere lighting targets', () => {
    const session = createSession(20261128);
    const terrain = createTerrainField(session.worldSeed, session.state.terrain);
    const animals = createAnimalSystem({ seed: session.worldSeed, terrain });

    const meadowTile = session.state.terrain.tiles.find(
      (t) => t.biome === 'grass' || t.biome === 'flower_meadow',
    )!;
    const adultRabbit = createAnimalEntity({
      id: 'rabbit-parent',
      speciesId: 'rabbit',
      x: meadowTile.x,
      z: meadowTile.z,
      terrain: session.state.terrain,
      age: SPECIES_DEFS.rabbit.maturityAge * 1.5,
    });

    animals.syncEntities([adultRabbit], { immediate: true });
    animals.update(0.05, false); // Start live render clock (`clockAcc > 0`).

    // Newborn kit appears during live play -> starts small and scales up smoothly over dt!
    const newbornKit = createAnimalEntity({
      id: 'rabbit-newborn',
      speciesId: 'rabbit',
      x: meadowTile.x + 0.6,
      z: meadowTile.z,
      terrain: session.state.terrain,
      age: 0,
    });

    animals.syncEntities([adultRabbit, newbornKit]);
    const kitAgent = animals.agents.find((a) => a.id === 'rabbit-newborn')!;
    const frame0Scale = kitAgent.root.scale.x;
    const fullJuvenileScale = SPECIES_RENDER_SPECS.rabbit.scale * newbornKit.scale;

    expect(frame0Scale).toBeLessThan(fullJuvenileScale * 0.3);

    for (let i = 0; i < 8; i += 1) {
      animals.update(0.05, false);
    }
    const midScale = kitAgent.root.scale.x;
    expect(midScale).toBeGreaterThan(frame0Scale * 2.5);
    expect(midScale).toBeLessThan(fullJuvenileScale);

    for (let i = 0; i < 35; i += 1) {
      animals.update(0.05, false);
    }
    expect(kitAgent.root.scale.x).toBeCloseTo(fullJuvenileScale, 2);

    // Dying entity starts dyingProgress smoothly from 0 (no 0.35 jump on frame 0).
    animals.syncEntities([
      { ...adultRabbit, state: 'dying' as const, animState: 'dying' as const, health: 0.2 },
    ]);
    const parentAgent = animals.agents.find((a) => a.id === 'rabbit-parent')!;
    expect(parentAgent.dyingProgress).toBe(0);
    animals.update(0.1, false);
    expect(parentAgent.dyingProgress).toBeGreaterThan(0.05);
    expect(parentAgent.dyingProgress).toBeLessThan(0.25);

    // Atmosphere target responds smoothly between thriving and stressed snapshots.
    const thrivingSnap = gameSessionToVisualSnapshot(session);
    const stressedSnap = {
      ...thrivingSnap,
      landCover: { ...thrivingSnap.landCover, lava: 0.35, dirt: 0.35, forest: 0.05 },
      effectiveAttributes: {
        landIntensity: 0.9,
        waterDemand: 0.8,
        trophicPressure: 0.8,
        pollution: 0.92,
        recovery: 0.05,
        energy: 0.3,
      },
    };
    const thrivingAtm = computeAtmosphereTargets(thrivingSnap);
    const stressedAtm = computeAtmosphereTargets(stressedSnap);
    expect(thrivingAtm.sunIntensity).toBeGreaterThan(stressedAtm.sunIntensity);
    expect(thrivingAtm.fogFar).toBeGreaterThan(stressedAtm.fogFar);

    animals.dispose();
  });
});
