import { describe, expect, it } from 'vitest';

import { FLORA_CATALOG, FLORA_SPECIES_IDS } from '../flora';
import { createFloraStand, createSession, tick } from '../sim';
import type { TerrainTile } from '../sim/types';
import { createBiome } from './biome';
import {
  clearFloraPrototypeCache,
  getFloraPrototype,
  getFloraPrototypeCacheSize,
} from './floraPrototypes';
import { createFloraSystem } from './floraSystem';
import { createTerrainField } from './terrain';

function findTileWhere(
  tiles: readonly TerrainTile[],
  pred: (t: TerrainTile) => boolean,
): TerrainTile {
  const found = tiles.find(pred);
  if (!found) {
    throw new Error('Expected matching TerrainTile in default seed');
  }
  return found;
}

describe('3D world 49-species flora & pond rendering integration', () => {
  it('compiles and caches faceted prototypes for all 49 canonical FloraSpeciesIds', () => {
    clearFloraPrototypeCache();
    expect(getFloraPrototypeCacheSize()).toBe(0);

    for (const speciesId of FLORA_SPECIES_IDS) {
      const proto = getFloraPrototype(speciesId);
      expect(proto.speciesId).toBe(speciesId);
      expect(proto.triangleCount).toBeGreaterThan(15);
      expect(proto.structureGeo !== null || proto.foliageGeo !== null).toBe(true);
    }

    expect(getFloraPrototypeCacheSize()).toBe(49);
    // Second pass hits cache 100%
    for (const speciesId of FLORA_SPECIES_IDS) {
      expect(getFloraPrototype(speciesId).speciesId).toBe(speciesId);
    }
    expect(getFloraPrototypeCacheSize()).toBe(49);
  });

  it('places terrestrial, emergent, floating, and submerged species accurately along sphere radial normals', () => {
    const session = createSession(20261128);
    const simGrid = session.state.terrain;
    const terrain = createTerrainField(session.worldSeed, simGrid);
    const flora = createFloraSystem({ seed: session.worldSeed, terrain });

    const uplandTile = findTileWhere(
      simGrid.tiles,
      (t) => t.biome === 'forest' && t.elevation > 0.35,
    );
    const shoreTile = findTileWhere(
      simGrid.tiles,
      (t) => t.biome === 'shore' && t.elevation >= 0 && t.elevation < 0.3,
    );
    const shallowTile = findTileWhere(
      simGrid.tiles,
      (t) => t.biome === 'water_shallow' && t.elevation < -0.12,
    );
    const deepTile = findTileWhere(
      simGrid.tiles,
      (t) => t.biome === 'water_deep' && t.elevation < -0.6,
    );

    const stands = [
      createFloraStand({ id: 'oak-1', speciesId: 'english_oak', tile: uplandTile, growth: 0.9 }),
      createFloraStand({ id: 'reed-1', speciesId: 'common_reed', tile: shoreTile, growth: 0.85 }),
      createFloraStand({ id: 'cattail-1', speciesId: 'broadleaf_cattail', tile: shallowTile, growth: 0.85 }),
      createFloraStand({ id: 'iris-1', speciesId: 'japanese_iris', tile: shoreTile, growth: 0.8 }),
      createFloraStand({ id: 'sedge-1', speciesId: 'lesser_pond_sedge', tile: shoreTile, growth: 0.8 }),
      createFloraStand({ id: 'lily-1', speciesId: 'white_water_lily', tile: shallowTile, growth: 0.9 }),
      createFloraStand({ id: 'lotus-1', speciesId: 'sacred_lotus', tile: shallowTile, growth: 0.9 }),
      createFloraStand({ id: 'duckweed-1', speciesId: 'common_duckweed', tile: shallowTile, growth: 0.9 }),
      createFloraStand({ id: 'hornwort-1', speciesId: 'rigid_hornwort', tile: deepTile, growth: 0.8 }),
    ];

    flora.syncStands(stands, { season: 'summer', immediate: true });
    expect(flora.getVisibleStandCount()).toBe(stands.length);

    // Outward radial normal alignment check on curved sphere
    for (const s of stands) {
      const p = flora.getStandPlacement(s.id)!;
      expect(p).toBeDefined();
      expect(p.upAxisWorld.dot(p.radialNormal)).toBeCloseTo(1, 5);
      const radialDist = Math.hypot(
        p.worldPos.x,
        p.worldPos.y + terrain.sphereRadius,
        p.worldPos.z,
      );
      expect(radialDist).toBeCloseTo(terrain.sphereRadius + p.elevation, 4);
    }

    // Terrestrial & shore emergent stands sit on terrain/shore elevation
    const oak = flora.getStandPlacement('oak-1')!;
    expect(oak.elevation).toBeCloseTo(terrain.heightAt(oak.rx, oak.rz) - 0.03, 3);

    const reed = flora.getStandPlacement('reed-1')!;
    expect(reed.elevation).toBeGreaterThanOrEqual(terrain.waterLevel - 0.05);

    const cattail = flora.getStandPlacement('cattail-1')!;
    expect(cattail.elevation + cattail.scaledHeight).toBeGreaterThan(terrain.waterLevel + 0.3);

    // Floating aquatic species sit right on the pond/lake water surface
    for (const floatingId of ['lily-1', 'lotus-1', 'duckweed-1']) {
      const fp = flora.getStandPlacement(floatingId)!;
      expect(fp.elevation).toBeGreaterThan(terrain.waterLevel);
      expect(fp.elevation).toBeLessThan(terrain.waterLevel + 0.08);
    }

    // Submerged rigid_hornwort stays completely below the water surface
    const hornwort = flora.getStandPlacement('hornwort-1')!;
    expect(hornwort.elevation).toBeLessThan(terrain.waterLevel - 0.15);
    expect(hornwort.elevation + hornwort.scaledHeight).toBeLessThan(terrain.waterLevel - 0.05);

    flora.dispose();
  });

  it('drives growth scale, health stress tint, seasonal deciduous leaf-drop, and bloom/fruit toggles', () => {
    const session = createSession(20261128);
    const terrain = createTerrainField(session.worldSeed, session.state.terrain);
    const flora = createFloraSystem({ seed: session.worldSeed, terrain });
    const forestTile = findTileWhere(
      session.state.terrain.tiles,
      (t) => t.biome === 'forest' && t.elevation > 0.3,
    );

    const sapling = createFloraStand({
      id: 'maple-1',
      speciesId: 'japanese_maple',
      tile: forestTile,
      growth: 0.15,
      health: 1.0,
      flowering: 0,
      fruiting: 0,
    });

    flora.syncStands([sapling], { season: 'summer', immediate: true });
    const youngSnap = flora.getStandPlacement('maple-1')!;
    expect(youngSnap.blossomVisible).toBe(false);
    expect(youngSnap.fruitVisible).toBe(false);
    expect(youngSnap.foliageVisible).toBe(true);
    expect(youngSnap.foliageColorHex).toBe(FLORA_CATALOG.japanese_maple.palette.foliagePrimary);

    // Grow mature, stress health, and trigger flowering + fruiting
    flora.syncStands(
      [
        {
          ...sapling,
          growth: 0.95,
          health: 0.15,
          flowering: 0.85,
          fruiting: 0.8,
        },
      ],
      { season: 'autumn', immediate: true },
    );
    const matureStressed = flora.getStandPlacement('maple-1')!;
    expect(matureStressed.scaledHeight).toBeGreaterThan(youngSnap.scaledHeight * 2.2);
    expect(matureStressed.blossomVisible).toBe(true);
    expect(matureStressed.fruitVisible).toBe(true);
    expect(matureStressed.foliageColorHex).not.toBe(youngSnap.foliageColorHex);

    // Deciduous winter leaf-drop hides foliage cleanly
    flora.syncStands([{ ...sapling, growth: 0.9, health: 0.9, flowering: 0, fruiting: 0.6 }], {
      season: 'winter',
      immediate: true,
    });
    expect(flora.getStandPlacement('maple-1')!.foliageVisible).toBe(false);
    expect(flora.getStandPlacement('maple-1')!.fruitVisible).toBe(true);

    flora.dispose();
  });

  it('clears lava-encroached stands cleanly without visual orphans and modulates pond water clarity', () => {
    let session = createSession(20261128);
    session = tick(session, 0.5);

    const terrain = createTerrainField(session.worldSeed, session.state.terrain);
    const biome = createBiome(session.worldSeed, terrain);
    const flora = createFloraSystem({ seed: session.worldSeed, terrain });

    // Legacy placeholder trees/flowers/reeds are gone from biome.group
    const childNames = biome.group.children.map((c) => c.name);
    expect(childNames).not.toContain('trees-trunks');
    expect(childNames).not.toContain('broadleaf-trunks');
    expect(childNames).not.toContain('flowers');
    expect(childNames).not.toContain('reeds');

    flora.syncStands(session.state.floraStands, { season: 'spring', immediate: true });
    const initialVisible = flora.getVisibleStandCount();
    expect(initialVisible).toBeGreaterThan(100);
    expect(flora.getActiveSpeciesIds().length).toBeGreaterThanOrEqual(15);

    // Encroach lava onto the first stand's tile and verify zero orphan remains
    const targetStand = session.state.floraStands[0]!;
    const tileIdx = targetStand.gridY * session.state.terrain.width + targetStand.gridX;
    session.state.terrain.tiles[tileIdx]!.biome = 'lava';
    terrain.setSimGrid(session.state.terrain);

    flora.syncStands(session.state.floraStands, { season: 'spring', immediate: true });
    expect(flora.getStandPlacement(targetStand.id)).toBeUndefined();
    expect(flora.getVisibleStandCount()).toBeLessThan(initialVisible);

    // Syncing empty stands leaves 0 active meshes across all instanced buckets
    flora.syncStands([], { immediate: true });
    expect(flora.getVisibleStandCount()).toBe(0);
    for (const child of flora.group.children) {
      expect(child.visible).toBe(false);
    }

    // Pond water clarity & tint respond to clear oxygenated vs eutrophic hypoxic pondState
    biome.applyPondState({
      dissolvedOxygen: 0.9,
      floatingCover: 0.08,
      underwaterLight: 0.85,
      submergedBiomass: 0.65,
      plantDetritus: 0.04,
    });
    const clearWater = biome.getWaterVisualState();

    biome.applyPondState({
      dissolvedOxygen: 0.22,
      floatingCover: 0.88,
      underwaterLight: 0.16,
      submergedBiomass: 0.12,
      plantDetritus: 0.75,
    });
    const hypoxicWater = biome.getWaterVisualState();

    expect(clearWater.clarity).toBeGreaterThan(hypoxicWater.clarity);
    expect(hypoxicWater.opacity).toBeGreaterThan(clearWater.opacity);
    expect(hypoxicWater.roughness).toBeGreaterThan(clearWater.roughness);
    expect(hypoxicWater.tintHex).not.toBe(clearWater.tintHex);

    flora.dispose();
    biome.dispose();
  });

  it('rewrites one species slice per frame and still settles growth', () => {
    const session = createSession(20261128);
    const terrain = createTerrainField(session.worldSeed, session.state.terrain);
    const flora = createFloraSystem({ seed: session.worldSeed, terrain });
    const tile = findTileWhere(
      session.state.terrain.tiles,
      (t) => t.biome === 'temperate_forest' || t.biome === 'forest',
    );
    const oak = createFloraStand({
      id: 'slice-oak',
      speciesId: 'english_oak',
      tile,
      growth: 0.55,
      health: 0.9,
    });
    const cherry = createFloraStand({
      id: 'slice-cherry',
      speciesId: 'japanese_mountain_cherry',
      tile,
      growth: 0.55,
      health: 0.9,
    });

    flora.syncStands([oak, cherry], { season: 'summer', immediate: true });
    const aim = flora.getStandPlacement('slice-oak')!;
    flora.setViewAnchorNormal(aim.radialNormal.x, aim.radialNormal.y, aim.radialNormal.z);
    flora.syncStands([oak, cherry], { season: 'summer', immediate: true });

    const sum = (speciesId: string) => {
      const mesh = flora.group.getObjectByName(`flora:${speciesId}:structure`) as {
        count: number;
        instanceMatrix: { array: ArrayLike<number> };
      };
      expect(mesh.count).toBeGreaterThan(0);
      let total = mesh.count;
      for (let i = 0; i < 16; i += 1) total += mesh.instanceMatrix.array[i] ?? 0;
      return total;
    };

    const part = (speciesId: string, suffix: string) =>
      flora.group.getObjectByName(`flora:${speciesId}:${suffix}`) as { count: number };

    // Immediate sync is how load, a restored save, and the title preview
    // publish stands. Drop the crowns, then the first frame must put both
    // species back (trunk and crown) before any slice.
    part('english_oak', 'foliage').count = 0;
    part('japanese_mountain_cherry', 'foliage').count = 0;
    flora.update(0.05, 0.05, false);
    for (const speciesId of ['english_oak', 'japanese_mountain_cherry']) {
      expect(part(speciesId, 'structure').count).toBeGreaterThan(0);
      expect(part(speciesId, 'foliage').count).toBeGreaterThan(0);
    }

    let oakSum = sum('english_oak');
    let cherrySum = sum('japanese_mountain_cherry');
    let oakWrites = 0;
    let cherryWrites = 0;
    let t = 0.05;
    for (let frame = 0; frame < 3; frame += 1) {
      t += 0.05;
      flora.update(0.05, t, false);
      const nextOak = sum('english_oak');
      const nextCherry = sum('japanese_mountain_cherry');
      if (nextOak !== oakSum) oakWrites += 1;
      if (nextCherry !== cherrySum) cherryWrites += 1;
      oakSum = nextOak;
      cherrySum = nextCherry;
    }
    expect(oakWrites).toBe(1);
    expect(cherryWrites).toBe(1);

    // A later non-immediate sync (the 10 Hz visual tick) must not upload
    // every species again. Oak is not in the next slice, so a cleared crown
    // stays cleared for that one frame.
    flora.syncStands([oak, cherry], { season: 'summer' });
    part('english_oak', 'foliage').count = 0;
    flora.update(0.05, t + 0.05, false);
    expect(part('english_oak', 'foliage').count).toBe(0);
    expect(part('japanese_mountain_cherry', 'foliage').count).toBeGreaterThan(0);

    flora.syncStands(
      [{ ...oak, growth: 0.95, health: 0.95 }, { ...cherry, growth: 0.95, health: 0.95 }],
      { season: 'summer' },
    );
    const bud = flora.getStandPlacement('slice-oak')!.growthScale;
    for (let i = 0; i < 30; i += 1) {
      t += 0.05;
      flora.update(0.05, t, false);
    }
    expect(flora.getStandPlacement('slice-oak')!.growthScale).toBeGreaterThan(bud);
    expect(flora.getStandPlacement('slice-cherry')!.growthScale).toBeGreaterThan(bud);

    flora.dispose();
  });
});
