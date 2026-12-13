import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  FLORA_GROUPS as SIM_FLORA_GROUPS,
  FLORA_SPECIES_IDS as SIM_FLORA_SPECIES_IDS,
} from '../sim/flora';
import {
  FLORA_CATALOG,
  FLORA_CATEGORIES,
  FLORA_SPECIES_BY_CATEGORY,
  FLORA_SPECIES_IDS,
  buildFloraMesh,
  clearFloraGeometryCache,
  createFloraMesh,
  disposeFloraMesh,
  getFloraGeometryCacheSize,
  getFloraSpec,
  listFloraSpecs,
  updateFloraMeshState,
  type FloraSpeciesId,
} from './index';

function measureWorldSize(obj: THREE.Object3D): THREE.Vector3 {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  box.getSize(size);
  return size;
}

describe('EcoBite botanical catalog & procedural 3D flora models', () => {
  it('covers all 12 habitat categories and every canonical FloraSpeciesId 1:1', () => {
    expect(FLORA_CATEGORIES).toHaveLength(12);

    const expectedByCategory: Record<(typeof FLORA_CATEGORIES)[number], FloraSpeciesId[]> = {
      temperate_tree: [
        'english_oak',
        'silver_birch',
        'scots_pine',
        'common_alder',
        'white_willow',
        'rowan',
        'crab_apple',
      ],
      asian_tree: [
        'japanese_maple',
        'japanese_mountain_cherry',
        'japanese_black_pine',
        'ginkgo',
      ],
      shrub: [
        'hawthorn',
        'heather',
        'bilberry',
        'japanese_camellia',
        'satsuki_azalea',
        'bigleaf_hydrangea',
        'bramble',
      ],
      flower: [
        'english_bluebell',
        'foxglove',
        'oxeye_daisy',
        'red_clover',
        'japanese_iris',
        'sacred_lotus',
      ],
      grass_bamboo: [
        'red_fescue',
        'lesser_pond_sedge',
        'madake_bamboo',
        'japanese_forest_grass',
      ],
      fern_moss: ['male_fern', 'sphagnum_moss', 'siebold_hosta'],
      climber: ['common_ivy', 'japanese_wisteria'],
      wetland_aquatic: [
        'common_reed',
        'broadleaf_cattail',
        'white_water_lily',
        'rigid_hornwort',
        'common_duckweed',
      ],
      australian_pack: ['sydney_red_gum', 'old_man_banksia', 'flannel_flower'],
      tropical_pack: ['kapok', 'hanging_lobster_claw', 'bromeliad'],
      desert_pack: ['saguaro', 'foothill_palo_verde', 'brittlebush'],
      marine_flora: ['staghorn_coral', 'brain_coral', 'giant_kelp', 'eelgrass'],
    };

    for (const category of FLORA_CATEGORIES) {
      expect([...FLORA_SPECIES_BY_CATEGORY[category]]).toEqual(expectedByCategory[category]);
    }

    const flattened = Object.values(expectedByCategory).flat();
    expect(new Set(FLORA_SPECIES_IDS).size).toBe(flattened.length);
    expect([...FLORA_SPECIES_IDS]).toEqual(flattened);
    expect([...FLORA_SPECIES_IDS]).toEqual([...SIM_FLORA_SPECIES_IDS]);
    expect([...FLORA_CATEGORIES]).toEqual([...SIM_FLORA_GROUPS]);
    expect(listFloraSpecs()).toHaveLength(FLORA_SPECIES_IDS.length);
  });

  it('validates botanical dimensions, multi-axis tolerances, wetland zones, and wild-growth notes', () => {
    for (const id of FLORA_SPECIES_IDS) {
      const spec = getFloraSpec(id);
      expect(spec.id).toBe(id);
      expect(spec.commonName.length).toBeGreaterThan(2);
      expect(spec.scientificName.length).toBeGreaterThan(3);

      expect(spec.heightMeters).toBeGreaterThanOrEqual(spec.heightRangeMeters[0]);
      expect(spec.heightMeters).toBeLessThanOrEqual(spec.heightRangeMeters[1]);
      expect(spec.spreadMeters).toBeGreaterThanOrEqual(spec.spreadRangeMeters[0]);
      expect(spec.spreadMeters).toBeLessThanOrEqual(spec.spreadRangeMeters[1]);
      expect(spec.worldRenderScale).toBeGreaterThan(0.04);
      expect(spec.worldRenderScale).toBeLessThan(5.0);

      for (const axis of ['moisture', 'temperature', 'light'] as const) {
        const tol = spec.tolerances[axis];
        expect(tol.min).toBeGreaterThanOrEqual(0);
        expect(tol.opt).toBeGreaterThanOrEqual(tol.min);
        expect(tol.max).toBeGreaterThanOrEqual(tol.opt);
        expect(tol.max).toBeLessThanOrEqual(1);
      }

      expect(spec.tolerances.soilPh.min).toBeGreaterThanOrEqual(3.0);
      expect(spec.tolerances.soilPh.opt).toBeGreaterThanOrEqual(spec.tolerances.soilPh.min);
      expect(spec.tolerances.soilPh.max).toBeGreaterThanOrEqual(spec.tolerances.soilPh.opt);
      expect(spec.tolerances.soilPh.max).toBeLessThanOrEqual(9.0);
    }

    // Ecological invariants across key indicator species
    expect(FLORA_CATALOG.foxglove.forage.toxicity).toBe('severely_toxic');
    expect(FLORA_CATALOG.rigid_hornwort.wetlandZone).toBe('submerged_benthic');
    expect(FLORA_CATALOG.rigid_hornwort.aquaticRole).toBe('submerged_oxygenator');
    expect(FLORA_CATALOG.white_water_lily.wetlandZone).toBe('floating_surface');
    expect(FLORA_CATALOG.common_duckweed.wetlandZone).toBe('floating_surface');
    expect(FLORA_CATALOG.sphagnum_moss.tolerances.soilPh.opt).toBeLessThan(4.6);

    // Asian trees explicitly model natural mature wild silhouettes (not bonsai)
    for (const id of FLORA_SPECIES_BY_CATEGORY.asian_tree) {
      expect(FLORA_CATALOG[id].heightMeters).toBeGreaterThanOrEqual(8.0);
      expect(FLORA_CATALOG[id].growthFormNotes.toLowerCase()).toContain('bonsai');
    }

    // Strict relative botanical scale ordering
    expect(FLORA_CATALOG.kapok.worldRenderScale).toBeGreaterThan(
      FLORA_CATALOG.english_oak.worldRenderScale,
    );
    expect(FLORA_CATALOG.english_oak.worldRenderScale).toBeGreaterThan(
      FLORA_CATALOG.japanese_maple.worldRenderScale,
    );
    expect(FLORA_CATALOG.japanese_maple.worldRenderScale).toBeGreaterThan(
      FLORA_CATALOG.hawthorn.worldRenderScale,
    );
    expect(FLORA_CATALOG.hawthorn.worldRenderScale).toBeGreaterThan(
      FLORA_CATALOG.foxglove.worldRenderScale,
    );
    expect(FLORA_CATALOG.foxglove.worldRenderScale).toBeGreaterThan(
      FLORA_CATALOG.oxeye_daisy.worldRenderScale,
    );
    expect(FLORA_CATALOG.oxeye_daisy.worldRenderScale).toBeGreaterThan(
      FLORA_CATALOG.white_water_lily.worldRenderScale,
    );
    expect(FLORA_CATALOG.white_water_lily.worldRenderScale).toBeGreaterThan(
      FLORA_CATALOG.common_duckweed.worldRenderScale,
    );
  });

  it('builds valid multi-part flat-shaded THREE.Group hierarchies within mobile WebGL vertex budgets', () => {
    clearFloraGeometryCache();
    expect(getFloraGeometryCacheSize()).toBe(0);

    const paletteSignatures = new Set<string>();

    for (const id of FLORA_SPECIES_IDS) {
      const group = buildFloraMesh(id, {
        growth: 1,
        health: 1,
        season: 'summer',
        flowering: true,
        fruiting: true,
      });

      expect(group).toBeInstanceOf(THREE.Group);
      expect(group.name).toBe(`flora:${id}`);
      expect(group.getObjectByName('structure')).toBeInstanceOf(THREE.Group);
      expect(group.getObjectByName('foliage')).toBeInstanceOf(THREE.Group);
      expect(group.getObjectByName('blossom')).toBeInstanceOf(THREE.Group);
      expect(group.getObjectByName('fruit')).toBeInstanceOf(THREE.Group);

      let meshCount = 0;
      group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        meshCount += 1;
        const mat = obj.material as THREE.MeshStandardMaterial;
        expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
        expect(mat.flatShading).toBe(true);
        expect(obj.geometry.userData.sharedFloraGeometry).toBe(true);

        const pos = obj.geometry.getAttribute('position');
        expect(pos.count).toBeGreaterThan(0);
        let allFinite = true;
        for (let i = 0; i < pos.count; i += 1) {
          if (
            !Number.isFinite(pos.getX(i)) ||
            !Number.isFinite(pos.getY(i)) ||
            !Number.isFinite(pos.getZ(i))
          ) {
            allFinite = false;
            break;
          }
        }
        expect(allFinite).toBe(true);
      });

      expect(meshCount).toBeGreaterThanOrEqual(4);
      expect(group.userData.vertexCount).toBeGreaterThanOrEqual(40);
      expect(group.userData.vertexCount).toBeLessThanOrEqual(1000);
      expect(group.userData.triangleCount).toBeGreaterThanOrEqual(20);
      expect(group.userData.triangleCount).toBeLessThanOrEqual(1100);

      // World-space height at growth = 1 tracks calibrated worldRenderScale
      const size = measureWorldSize(group);
      expect(size.y).toBeCloseTo(FLORA_CATALOG[id].worldRenderScale, 1);

      const p = FLORA_CATALOG[id].palette;
      paletteSignatures.add(
        `${p.bark}:${p.foliagePrimary}:${p.foliageSecondary}:${p.autumnTint}:${p.blossom}:${p.fruitSeed}`,
      );

      disposeFloraMesh(group);
    }

    // Every species carries a unique botanical palette signature
    expect(paletteSignatures.size).toBe(FLORA_SPECIES_IDS.length);

    // Rebuilding every species reuses 100% of cached BufferGeometries without allocating new ones
    const cachedCountAfterFirstPass = getFloraGeometryCacheSize();
    expect(cachedCountAfterFirstPass).toBeGreaterThan(10);

    for (const id of FLORA_SPECIES_IDS) {
      const second = createFloraMesh(id);
      disposeFloraMesh(second);
    }
    expect(getFloraGeometryCacheSize()).toBe(cachedCountAfterFirstPass);
  });

  it('supports dynamic growth, health droop/stress tint, seasonal autumn/winter shifts, and blossom/fruit toggles', () => {
    // 1. Growth scaling & Saguaro arm emergence
    const seedlingSaguaro = buildFloraMesh('saguaro', { growth: 0.1 });
    const matureSaguaro = buildFloraMesh('saguaro', { growth: 1.0 });
    expect(measureWorldSize(matureSaguaro).y).toBeGreaterThan(
      measureWorldSize(seedlingSaguaro).y * 3,
    );
    expect(seedlingSaguaro.getObjectByName('saguaro-arm-0')?.visible).toBe(false);
    expect(matureSaguaro.getObjectByName('saguaro-arm-0')?.visible).toBe(true);

    // 2. Seasonal autumn foliage tint & deciduous winter leaf-drop vs evergreen persistence
    const maple = buildFloraMesh('japanese_maple', { season: 'summer', health: 1 });
    const mapleFoliage = maple.getObjectByName('foliage') as THREE.Group;
    const mapleLeafMesh = mapleFoliage.children[0] as THREE.Mesh;
    const summerHex = (mapleLeafMesh.material as THREE.MeshStandardMaterial).color.getHex();
    expect(summerHex).toBe(FLORA_CATALOG.japanese_maple.palette.foliagePrimary);

    updateFloraMeshState(maple, { season: 'autumn' });
    const autumnHex = (mapleLeafMesh.material as THREE.MeshStandardMaterial).color.getHex();
    expect(autumnHex).toBe(FLORA_CATALOG.japanese_maple.palette.autumnTint);
    expect(autumnHex).not.toBe(summerHex);

    updateFloraMeshState(maple, { season: 'winter' });
    expect(mapleFoliage.visible).toBe(false);

    const pineWinter = buildFloraMesh('scots_pine', { season: 'winter' });
    expect(pineWinter.getObjectByName('foliage')?.visible).toBe(true);

    // 3. Health stress droop & chlorotic tint
    const healthyWillow = buildFloraMesh('white_willow', { health: 1, season: 'summer' });
    const stressedWillow = buildFloraMesh('white_willow', { health: 0.1, season: 'summer' });
    const healthyFoliage = healthyWillow.getObjectByName('foliage') as THREE.Group;
    const stressedFoliage = stressedWillow.getObjectByName('foliage') as THREE.Group;

    expect(Math.abs(stressedFoliage.rotation.z)).toBeGreaterThan(
      Math.abs(healthyFoliage.rotation.z),
    );
    expect(stressedFoliage.scale.y).toBeLessThan(healthyFoliage.scale.y);

    const healthyWillowColor = (
      (healthyFoliage.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial
    ).color.getHex();
    const stressedWillowColor = (
      (stressedFoliage.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial
    ).color.getHex();
    expect(stressedWillowColor).not.toBe(healthyWillowColor);

    // 4. Blossom & fruit toggles (flowering angiosperms vs spore-bearing ferns/mosses)
    const rowan = buildFloraMesh('rowan', { flowering: false, fruiting: false });
    expect(rowan.getObjectByName('blossom')?.visible).toBe(false);
    expect(rowan.getObjectByName('fruit')?.visible).toBe(false);

    updateFloraMeshState(rowan, { flowering: true, fruiting: true });
    expect(rowan.getObjectByName('blossom')?.visible).toBe(true);
    expect(rowan.getObjectByName('fruit')?.visible).toBe(true);

    const maleFern = buildFloraMesh('male_fern', { flowering: true, fruiting: true });
    expect(maleFern.getObjectByName('blossom')?.visible).toBe(false);
    expect(maleFern.getObjectByName('fruit')?.visible).toBe(true);
    updateFloraMeshState(maleFern, { fruiting: false });
    expect(maleFern.getObjectByName('fruit')?.visible).toBe(false);

    disposeFloraMesh(seedlingSaguaro);
    disposeFloraMesh(matureSaguaro);
    disposeFloraMesh(maple);
    disposeFloraMesh(pineWinter);
    disposeFloraMesh(healthyWillow);
    disposeFloraMesh(stressedWillow);
    disposeFloraMesh(rowan);
    disposeFloraMesh(maleFern);
  });
});
