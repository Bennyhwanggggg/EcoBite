import * as THREE from 'three';

import { computeCoralBleachingIndex, DEFAULT_MARINE_WATER_STATE } from '../sim/marineWater';
import type { FloraSpeciesSpec, MarineFloraSpeciesId, MarineWaterState, TerrainTile } from '../sim/types';
import { archedBladeGeo, baseConeGeo, lobePuffGeo, stemCylinderGeo } from './geometries';
import { MARINE_FLORA_SPECIES, type FloraAquaticRole, type FloraGeometryArchetype, type FloraPalette, type FloraVisualSpec } from './types';

export { MARINE_FLORA_SPECIES, type MarineFloraSpeciesId };

const MARINE_FLORA_SET = new Set<string>(MARINE_FLORA_SPECIES);

export function isMarineFloraSpecies(id: string): id is MarineFloraSpeciesId {
  return MARINE_FLORA_SET.has(id);
}

export function isCoralSpecies(id: string): id is 'staghorn_coral' | 'brain_coral' {
  return id === 'staghorn_coral' || id === 'brain_coral';
}

const makeSimSpec = (
  id: MarineFloraSpeciesId,
  commonName: string,
  floraChannel: FloraSpeciesSpec['floraChannel'],
  heatTolerance: number,
  growthRate: number,
  foliage: number,
): FloraSpeciesSpec => ({
  id, group: 'marine_flora', commonName,
  coldTolerance: id === 'giant_kelp' || id === 'eelgrass' ? 0.86 : 0.42,
  heatTolerance, droughtTolerance: 0.02, floodingTolerance: 1.0,
  humidityPreference: 0.95, lightPreference: 0.76,
  soilAcidityPreference: 'alkaline', soilFertilityPreference: 'moderate',
  wetlandZone: 'deep_water', regionalPack: 'marine', layer: 'marine_foundation',
  foodResources: { foliage, flowers: 0.25, fruit: 0.1, seeds: 0.15, rhizomes: id === 'eelgrass' ? 0.65 : 0, toxicFoliage: false, toxicSeeds: false },
  floraChannel, growthRate,
  canopyContribution: id === 'giant_kelp' ? 0.45 : 0, competitiveVigour: 0.68,
  windDesiccationSensitivity: 0, minWarmthForGrowth: id === 'giant_kelp' ? 0.12 : 0.28,
  winterDormancySurvivesWater: true, springEphemeral: false, nursePlant: false,
});

export const MARINE_FLORA_SPECS: Record<MarineFloraSpeciesId, FloraSpeciesSpec> = {
  staghorn_coral: makeSimSpec('staghorn_coral', 'Staghorn Coral', 'flowers', 0.68, 0.042, 0.22),
  brain_coral: makeSimSpec('brain_coral', 'Grooved Brain Coral', 'shrubs', 0.76, 0.034, 0.16),
  giant_kelp: makeSimSpec('giant_kelp', 'Giant Canopy Kelp', 'trees', 0.64, 0.068, 0.78),
  eelgrass: makeSimSpec('eelgrass', 'Marine Eelgrass', 'grass', 0.74, 0.064, 0.88),
};

const makeVisual = (
  id: MarineFloraSpeciesId, commonName: string, scientificName: string,
  h: number, hRange: [number, number], sp: number, spRange: [number, number], scale: number,
  archetype: FloraGeometryArchetype, aquaticRole: FloraAquaticRole, palette: FloraPalette,
  temp: [number, number, number], forageValue: number, consumers: string[], notes: string,
): FloraVisualSpec => ({
  id, commonName, scientificName, category: 'marine_flora', regionalPack: 'marine', wetlandZone: 'marine_subtidal',
  heightMeters: h, heightRangeMeters: hRange, spreadMeters: sp, spreadRangeMeters: spRange, worldRenderScale: scale,
  archetype, leafPersistence: 'aquatic_perennial', aquaticRole,
  bloomSeasons: ['spring', 'summer'], fruitSeasons: ['summer', 'autumn'], palette,
  tolerances: {
    moisture: { min: 0.88, opt: 1, max: 1 },
    temperature: { min: temp[0], opt: temp[1], max: temp[2] },
    light: { min: 0.48, opt: 0.82, max: 1 },
    soilPh: { min: 7.6, opt: 8.12, max: 8.4 },
    pollutionTolerance: 0.3, fireOrHeatResilience: 0.2,
  },
  forage: { edibleParts: ['marine_tissue'], forageValue, primaryConsumers: consumers, toxicity: 'non_toxic', toxicityNotes: notes },
  growthFormNotes: notes,
});

export const MARINE_FLORA_CATALOG: Record<MarineFloraSpeciesId, FloraVisualSpec> = {
  staghorn_coral: makeVisual(
    'staghorn_coral', 'Staghorn Coral', 'Acropora cervicornis', 1.2, [0.4, 2.5], 1.6, [0.8, 2.4], 0.95,
    'branching_coral_colony', 'marine_reef_builder',
    { bark: 0xc9b8a6, barkSecondary: 0xb29e8a, foliagePrimary: 0xe07a5f, foliageSecondary: 0xf29f80, autumnTint: 0xeed4c8, stressTint: 0xf4f6f4, blossom: 0x68d8d6, fruitSeed: 0xf7d6c4 },
    [0.38, 0.58, 0.74], 0.35, ['clownfish'], 'Branching scleractinian coral with turquoise axial polyp tips; bleaches chalk-white under thermal/acid stress.',
  ),
  brain_coral: makeVisual(
    'brain_coral', 'Grooved Brain Coral', 'Diploria labyrinthiformis', 0.95, [0.5, 1.8], 1.3, [0.7, 2.0], 0.78,
    'massive_boulder_coral', 'marine_reef_builder',
    { bark: 0xbdb3a2, barkSecondary: 0x9f9584, foliagePrimary: 0xd99b4e, foliageSecondary: 0x4ba39b, autumnTint: 0xe3cba5, stressTint: 0xf0efea, blossom: 0x7ed6c5, fruitSeed: 0xe8d7b9 },
    [0.34, 0.58, 0.78], 0.25, ['clownfish', 'shore_crab'], 'Massive boulder reef dome sculpted with cerebral valley-and-ridge convolutions.',
  ),
  giant_kelp: makeVisual(
    'giant_kelp', 'Giant Canopy Kelp', 'Macrocystis pyrifera', 12.0, [4.0, 30.0], 2.2, [1.2, 3.6], 2.15,
    'canopy_kelp_frond', 'marine_kelp_canopy',
    { bark: 0x6b5839, barkSecondary: 0x524229, foliagePrimary: 0x8fa83e, foliageSecondary: 0xc29b2e, autumnTint: 0x9c8b3c, stressTint: 0x7a6e48, blossom: null, fruitSeed: 0xd4aa3d },
    [0.12, 0.42, 0.7], 0.78, ['sardine', 'shore_crab'], 'Conical haptera holdfast sending up buoyant pneumatocyst-studded stipes and golden-olive blades.',
  ),
  eelgrass: makeVisual(
    'eelgrass', 'Marine Eelgrass', 'Zostera marina', 0.85, [0.4, 1.4], 1.5, [0.8, 2.4], 0.72,
    'seagrass_ribbon_meadow', 'marine_seagrass_meadow',
    { bark: 0x6f7c54, barkSecondary: 0x586342, foliagePrimary: 0x3f9e6e, foliageSecondary: 0x62bd86, autumnTint: 0x5ba375, stressTint: 0x7d8a63, blossom: 0x9cd6a4, fruitSeed: 0x8ab87a },
    [0.16, 0.48, 0.78], 0.9, ['sea_turtle', 'sardine', 'shore_crab'], 'Submerged marine angiosperm creeping via rhizomes with dense emerald strap blades.',
  ),
};

const colA = new THREE.Color();
const colB = new THREE.Color();

/** Progressive coral bleaching & warm-water kelp stress color interpolation. */
export function computeMarineFloraTint(
  speciesId: MarineFloraSpeciesId,
  health: number,
  bleaching = 0,
  out = new THREE.Color(),
): THREE.Color {
  const pal = MARINE_FLORA_CATALOG[speciesId].palette;
  const h = Math.min(1, Math.max(0, health));
  const b = Math.min(1, Math.max(0, bleaching));
  if (isCoralSpecies(speciesId)) {
    colA.setHex(pal.foliagePrimary);
    colB.setHex(pal.autumnTint);
    if (b <= 0.5) out.copy(colA).lerp(colB, b * 2);
    else out.copy(colB).lerp(colA.setHex(pal.stressTint), (b - 0.5) * 2);
    if (h < 0.35) out.lerp(colB.setHex(0xb8beb8), (0.35 - h) * 1.4);
    return out;
  }
  out.setHex(pal.foliagePrimary);
  return out.lerp(colB.setHex(pal.stressTint), (1 - h) * 0.85);
}

export function evaluateMarineFloraPerformance(
  speciesId: MarineFloraSpeciesId,
  tile: TerrainTile,
  marine: MarineWaterState = DEFAULT_MARINE_WATER_STATE,
  standGrowth = 0.6,
  seaOtterCount = 2,
): { growthDeltaPerSec: number; healthDeltaPerSec: number; bleachingTarget: number } {
  const spec = MARINE_FLORA_SPECS[speciesId];
  const clarity = Math.max(0.1, 1 - marine.turbidity);
  const bleach = isCoralSpecies(speciesId) ? computeCoralBleachingIndex(marine, speciesId) : 0;
  let stress = Math.max(0, 0.48 - clarity) * 1.3;
  if (isCoralSpecies(speciesId)) stress += bleach * 1.15 + Math.max(0, marine.nitrateLoad - 0.5) * 0.7;
  else if (speciesId === 'giant_kelp') stress += Math.max(0, (marine.temperatureC - 24.8) / 5.5) * 1.2 + (seaOtterCount > 0 ? 0 : 0.22);
  else stress += Math.max(0, marine.nitrateLoad - 0.55) * 0.85;
  if (tile.elevation >= 0) stress += 1.6;
  const vigor = clarity * (1 - Math.min(0.95, stress * 0.75));
  return {
    growthDeltaPerSec: spec.growthRate * vigor * (1 - standGrowth * 0.42) - Math.max(0, stress - 0.22) * 0.08,
    healthDeltaPerSec: (stress < 0.22 ? 0.05 * vigor : 0) - Math.max(0, stress - 0.18) * 0.16,
    bleachingTarget: bleach,
  };
}

type BuilderCtx = {
  structure: THREE.Group;
  foliage: THREE.Group;
  blossom: THREE.Group;
  fruit: THREE.Group;
  mats: { bark: THREE.MeshStandardMaterial; foliagePrim: THREE.MeshStandardMaterial; foliageSec: THREE.MeshStandardMaterial; blossom: THREE.MeshStandardMaterial; fruit: THREE.MeshStandardMaterial };
};

const put = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0], sc: [number, number, number] = [1, 1, 1]) => {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(...pos);
  mesh.rotation.set(...rot);
  mesh.scale.set(...sc);
  p.add(mesh);
};

export const MARINE_FLORA_BUILDERS: Record<MarineFloraSpeciesId, (ctx: BuilderCtx) => void> = {
  staghorn_coral: ({ structure, foliage, blossom, mats }) => {
    put(structure, lobePuffGeo(0.28, 'dodec'), mats.bark, [0, 0.06, 0], [0, 0, 0], [1.4, 0.35, 1.4]);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const t = 0.34 + (i % 2) * 0.14;
      put(foliage, stemCylinderGeo(0.045, 0.068, 0.72, 5), i % 2 ? mats.foliageSec : mats.foliagePrim, [Math.cos(a) * 0.1, 0.08, Math.sin(a) * 0.1], [Math.sin(a) * t, 0, -Math.cos(a) * t]);
      put(blossom, baseConeGeo(0.055, 0.18, 5), mats.blossom, [Math.cos(a) * 0.34, 0.72, Math.sin(a) * 0.34], [Math.sin(a) * t, 0, -Math.cos(a) * t]);
    }
  },
  brain_coral: ({ structure, foliage, blossom, mats }) => {
    put(structure, lobePuffGeo(0.36, 'dodec'), mats.bark, [0, 0.05, 0], [0, 0, 0], [1.3, 0.32, 1.3]);
    put(foliage, lobePuffGeo(0.42, 'dodec'), mats.foliagePrim, [0, 0.34, 0], [0, 0, 0], [1.2, 0.92, 1.16]);
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI;
      put(foliage, lobePuffGeo(0.32, 'ico'), mats.foliageSec, [0, 0.4, 0], [0, a, 0], [1.45, 0.9, 0.36]);
      put(blossom, lobePuffGeo(0.1, 'octa'), mats.blossom, [Math.cos(a) * 0.22, 0.62, Math.sin(a) * 0.22], [0, a, 0], [1.2, 0.7, 0.8]);
    }
  },
  giant_kelp: ({ structure, foliage, fruit, mats }) => {
    put(structure, baseConeGeo(0.24, 0.22, 6), mats.bark, [0, 0, 0]);
    for (let s = 0; s < 3; s += 1) {
      const ox = (s - 1) * 0.14;
      const oz = (s % 2 - 0.5) * 0.12;
      put(structure, stemCylinderGeo(0.025, 0.038, 1.95, 5), mats.bark, [ox, 0.12, oz], [0.04 * (s - 1), 0, -0.04 * (s - 1)]);
      for (let b = 0; b < 3; b += 1) {
        const y = 0.55 + b * 0.52;
        const yaw = s * 2.1 + b * 1.7;
        put(fruit, lobePuffGeo(0.06, 'ico'), mats.fruit, [ox + Math.cos(yaw) * 0.05, y, oz + Math.sin(yaw) * 0.05], [0, yaw, 0], [0.9, 1.25, 0.9]);
        put(foliage, archedBladeGeo(0.62, 0.14, 0.18, 0.08), b % 2 ? mats.foliageSec : mats.foliagePrim, [ox, y, oz], [0.25, yaw, 0]);
      }
    }
  },
  eelgrass: ({ structure, foliage, fruit, mats }) => {
    put(structure, stemCylinderGeo(0.03, 0.03, 0.52, 4), mats.bark, [-0.24, 0.03, 0], [0, 0, Math.PI / 2]);
    for (let i = 0; i < 7; i += 1) {
      put(foliage, archedBladeGeo(0.22, 0.065, 0.72 + (i % 3) * 0.08, 0.64), i % 2 ? mats.foliageSec : mats.foliagePrim, [(i - 3) * 0.08, 0.02, ((i * 3) % 5 - 2) * 0.06], [0, i * 0.9, (i % 2 ? 1 : -1) * 0.06]);
    }
    put(fruit, baseConeGeo(0.04, 0.24, 5), mats.fruit, [0.05, 0.48, 0]);
  },
};
