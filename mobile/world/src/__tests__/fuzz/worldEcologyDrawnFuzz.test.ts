import { describe, expect, it } from 'vitest';

import * as THREE from 'three';

import { DEFAULT_ATTRIBUTES, type AttributeVector } from '../../attributes/types';
import {
  GROUND_TYPES,
  groundsMayTouch,
  groundSupportsFlora,
  groundTurfFactor,
  mayTouch,
} from '../../environment';
import { FLORA_SPECIES_SPECS } from '../../sim/flora';
import { createTerrainGrid, stepTerrainGrid } from '../../sim/terrain';
import { BIOME_TYPES, type BiomeType } from '../../sim/types';
import { createBiome } from '../../render/biome';
import { chooseGlobalFloraSpecies } from '../../render/floraSystem';
import { buildClosedIcosphereTopology } from '../../render/sphereMath';
import {
  createTerrainField,
  type HabitatCategory,
  type TerrainField,
  type TerrainSample,
} from '../../render/terrain';

const DIETS: Record<string, AttributeVector> = {
  default: DEFAULT_ATTRIBUTES,
  plantForward: {
    landIntensity: 0.12, waterDemand: 0.22, trophicPressure: 0.08,
    pollution: 0.06, recovery: 0.94, energy: 0.92,
  },
  livestockHeavy: {
    landIntensity: 0.92, waterDemand: 0.85, trophicPressure: 0.88,
    pollution: 0.78, recovery: 0.1, energy: 0.55,
  },
};

/** Deep water against a bank is a depth-zoning nicety, not an impossible border on a drawn facet. */
function shallow(b: BiomeType): BiomeType {
  if (b === 'water_deep') return 'water_shallow';
  if (b === 'open_ocean') return 'coastal_shelf';
  return b;
}

const ico = buildClosedIcosphereTopology(54);

/** Pairs of terrain facets that share an edge. */
const facetEdges: [number, number][] = (() => {
  const byEdge = new Map<number, number>();
  const pairs: [number, number][] = [];
  for (let f = 0; f < ico.faceCount; f += 1) {
    for (let c = 0; c < 3; c += 1) {
      const a = ico.cornerToUnique[f * 3 + c]!;
      const b = ico.cornerToUnique[f * 3 + ((c + 1) % 3)]!;
      const key = Math.min(a, b) * ico.uniqueCount + Math.max(a, b);
      const other = byEdge.get(key);
      if (other === undefined) byEdge.set(key, f);
      else pairs.push([other, f]);
    }
  }
  return pairs;
})();

describe('Fuzz Suite 5: the drawn world obeys the ecology rules', () => {
  it('samples each facet at its true centre', () => {
    for (const f of [0, 1234, 20000, 41000, ico.faceCount - 1]) {
      let x = 0, y = 0, z = 0;
      for (let c = 0; c < 3; c += 1) {
        const u = ico.cornerToUnique[f * 3 + c]! * 3;
        x += ico.uniqueDirs[u]!;
        y += ico.uniqueDirs[u + 1]!;
        z += ico.uniqueDirs[u + 2]!;
      }
      const l = Math.hypot(x, y, z);
      expect(ico.faceDirs[f * 3]).toBeCloseTo(x / l, 5);
      expect(ico.faceDirs[f * 3 + 1]).toBeCloseTo(y / l, 5);
      expect(ico.faceDirs[f * 3 + 2]).toBeCloseTo(z / l, 5);
    }
  });

  it('never draws an impossible border between two terrain facets, on any seed or diet', () => {
    const failures: string[] = [];
    for (const seed of [20261128, 7, 4242, 86753, 555001, 1234567]) {
      for (const [dietName, attrs] of Object.entries(DIETS)) {
        const field = createTerrainField(seed, createTerrainGrid(seed, attrs));
        const samples: TerrainSample[] = new Array(ico.faceCount);
        for (let f = 0; f < ico.faceCount; f += 1) {
          samples[f] = field.sampleAtDirection(
            ico.faceDirs[f * 3]!,
            ico.faceDirs[f * 3 + 1]!,
            ico.faceDirs[f * 3 + 2]!,
          );
        }
        const broken: string[] = [];
        for (const [a, b] of facetEdges) {
          const sa = samples[a]!;
          const sb = samples[b]!;
          if (!mayTouch(shallow(sa.biome), shallow(sb.biome))) {
            broken.push(`${sa.biome}|${sb.biome}`);
          } else if (
            sa.biome === shallow(sa.biome) &&
            sb.biome === shallow(sb.biome) &&
            !groundsMayTouch(sa.ground, sb.ground)
          ) {
            broken.push(`${sa.ground}|${sb.ground}`);
          }
        }
        if (broken.length > 0) failures.push(`seed ${seed}, ${dietName}: ${broken.join(', ')}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('shows the same planet after a cold restart as the one kept up to date through play, and keeps it legal mid-change', () => {
    const failures: string[] = [];
    const swings = [DIETS.livestockHeavy!, DIETS.plantForward!, DEFAULT_ATTRIBUTES];
    [20261128, 99173, 5550123].forEach((seed, s) => {
      let grid = createTerrainGrid(seed, DEFAULT_ATTRIBUTES);
      const live = createTerrainField(seed, grid);
      // Play for a while under a changing diet, handing the renderer snapshots as the app does.
      const steps = 180 + s * 170;
      for (let i = 0; i < steps; i += 1) {
        grid = stepTerrainGrid(grid, seed, swings[(s + Math.floor(i / 200)) % swings.length]!, 0.65);
        if (i % 3 === 0) live.setSimGrid(grid);
      }
      live.setSimGrid(grid);
      // A cold restart builds the scene from the saved grid alone.
      const restored = createTerrainField(seed, grid);

      let differing = 0;
      const samples: TerrainSample[] = new Array(ico.faceCount);
      for (let f = 0; f < ico.faceCount; f += 1) {
        const x = ico.faceDirs[f * 3]!, y = ico.faceDirs[f * 3 + 1]!, z = ico.faceDirs[f * 3 + 2]!;
        const a = live.sampleAtDirection(x, y, z);
        samples[f] = a;
        if (f % 5 !== 0) continue;
        const b = restored.sampleAtDirection(x, y, z);
        if (a.biome !== b.biome || a.ground !== b.ground || Math.abs(a.height - b.height) > 1e-6) {
          differing += 1;
        }
      }
      if (differing > 0) failures.push(`seed ${seed}: ${differing} facets differ after a restart`);
      for (const [a, b] of facetEdges) {
        if (!mayTouch(shallow(samples[a]!.biome), shallow(samples[b]!.biome))) {
          failures.push(`seed ${seed} mid-change: ${samples[a]!.biome}|${samples[b]!.biome}`);
          break;
        }
      }
    });
    expect(failures).toEqual([]);
  });

  it('offers no plant for ground that cannot root it, for every cover, ground and draw', () => {
    let offered = 0;
    for (const biome of BIOME_TYPES) {
      for (const ground of GROUND_TYPES) {
        for (let a = 0; a < 12; a += 1) {
          for (let b = 0; b < 12; b += 1) {
            for (const height of [0.5, 3, 6.5, 7.5, 9]) {
              const species = chooseGlobalFloraSpecies(
                biome, ground, height, 0.3, -0.5, 0.4, (a + 0.5) / 12, (b + 0.5) / 12,
              );
              if (!species) continue;
              offered += 1;
              const layer = FLORA_SPECIES_SPECS[species].layer;
              expect(
                groundSupportsFlora(ground, layer),
                `${species} offered on ${ground} under ${biome}`,
              ).toBe(true);
              if (layer === 'canopy') expect(height).toBeLessThanOrEqual(6.2);
            }
          }
        }
      }
    }
    expect(offered).toBeGreaterThan(5000);
    for (const ground of ['molten_lava', 'basalt', 'snow', 'bare_rock'] as const) {
      expect(chooseGlobalFloraSpecies('mountain', ground, 3, 0, 1, 0, 0.1, 0.1)).toBeNull();
    }
  });

  it('places grass, boulders and snags only where the ground carries them', () => {
    const biome = createBiome(20261128);
    const terrain = biome.terrain;
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();

    const groundsUnder = (name: string): string[] => {
      const mesh = biome.group.getObjectByName(name) as THREE.InstancedMesh;
      const out: string[] = [];
      for (let i = 0; i < mesh.count; i += 1) {
        mesh.getMatrixAt(i, matrix);
        // A hidden instance is a zero-scale matrix.
        if (Math.abs(matrix.determinant()) < 1e-12) continue;
        position.setFromMatrixPosition(matrix);
        position.y += terrain.sphereRadius;
        position.normalize();
        out.push(terrain.sampleAtDirection(position.x, position.y, position.z).ground);
      }
      return out;
    };

    const grass = groundsUnder('edible-grass');
    expect(grass.length).toBeGreaterThan(600);
    for (const ground of grass) {
      expect(groundTurfFactor(ground as (typeof GROUND_TYPES)[number]), `grass tuft on ${ground}`).toBeGreaterThan(0);
    }
    const rocks = groundsUnder('boulders');
    expect(rocks.length).toBeGreaterThan(200);
    expect(rocks).not.toContain('molten_lava');
    const snags = groundsUnder('dead-trees');
    for (const ground of snags) {
      expect(['ash_scree', 'dry_earth', 'pioneer_scrub']).toContain(ground);
    }
    biome.dispose();
  });

  it('never offers a creature a home on lava, bare basalt or permanent snow', () => {
    const heavy = DIETS.livestockHeavy!;
    for (const [seed, attrs] of [[20261128, DEFAULT_ATTRIBUTES], [4242, heavy]] as const) {
      const field: TerrainField = createTerrainField(seed, createTerrainGrid(seed, attrs));
      const landHabitats: HabitatCategory[] = ['terrestrial', 'amphibious', 'aerial'];
      for (const habitat of landHabitats) {
        for (let i = 0; i < 400; i += 1) {
          const home = field.findGlobalHabitatDirection(habitat, i, i % 7);
          expect(home.sample.ground, `${habitat} ${i}`).not.toBe('molten_lava');
          if (habitat !== 'aerial') {
            expect(['snow', 'basalt', 'bare_rock']).not.toContain(home.sample.ground);
            expect(home.sample.height).toBeLessThan(7.6);
          }
        }
      }
      // A creature dropped onto a lava facet is moved to ground it can stand on.
      let lavaFacet = -1;
      for (let f = 0; f < ico.faceCount && lavaFacet < 0; f += 1) {
        const s = field.sampleAtDirection(ico.faceDirs[f * 3]!, ico.faceDirs[f * 3 + 1]!, ico.faceDirs[f * 3 + 2]!);
        if (s.ground === 'molten_lava') lavaFacet = f;
      }
      expect(lavaFacet).toBeGreaterThanOrEqual(0);
      const moved = field.constrainDirectionToHabitat(
        ico.faceDirs[lavaFacet * 3]!,
        ico.faceDirs[lavaFacet * 3 + 1]!,
        ico.faceDirs[lavaFacet * 3 + 2]!,
        'terrestrial',
      );
      expect(moved.sample.ground).not.toBe('molten_lava');
      expect(moved.sample.ground).not.toBe('basalt');
    }
  });
});
