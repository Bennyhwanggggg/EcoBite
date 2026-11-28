import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { createSession, populationCounts, tick } from '../sim';
import { ANIMAL_SPECIES } from '../sim/species';
import {
  ANIMAL_TYPES,
  buildAnimalRig,
  createAnimalSystem,
  ModelResourcePool,
  poseAnimalRig,
  RENDER_ANIMAL_SPECIES,
  representativeAgentCount,
  SPECIES_RENDER_SPECS,
  type AnimalActionState,
} from './animals';
import { createTerrainField } from './terrain';

const EXPECTED_14_SPECIES = [
  'rabbit',
  'deer',
  'fox',
  'wolf',
  'bear',
  'fish',
  'dolphin',
  'shark',
  'turtle',
  'crocodile',
  'frog',
  'bird',
  'falcon',
  'seagull',
] as const;

function countMeshesAndTriangles(root: THREE.Object3D): {
  meshes: number;
  triangles: number;
  allFlatShaded: boolean;
} {
  let meshes = 0;
  let triangles = 0;
  let allFlatShaded = true;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshes += 1;
      const geo = obj.geometry;
      const idx = geo.getIndex();
      const pos = geo.getAttribute('position');
      if (idx) triangles += idx.count / 3;
      else if (pos) triangles += pos.count / 3;
      const mat = obj.material;
      if (mat instanceof THREE.MeshStandardMaterial && !mat.flatShading) {
        allFlatShaded = false;
      }
    }
  });
  return { meshes, triangles, allFlatShaded };
}

describe('14-species articulated low-poly animal models & 1:1 Ecosystem-2 entity sync', () => {
  it('registers all 14 required species IDs aligned 1:1 with sim/species.ts', () => {
    expect(RENDER_ANIMAL_SPECIES).toHaveLength(14);
    expect([...ANIMAL_TYPES]).toEqual([...EXPECTED_14_SPECIES]);
    expect([...ANIMAL_TYPES]).toEqual([...ANIMAL_SPECIES]);
  });

  it('builds recognizable, multi-part flat-shaded low-poly rigs for all 14 species with proper scale hierarchy', () => {
    const pool = new ModelResourcePool();
    for (const species of EXPECTED_14_SPECIES) {
      const rig = buildAnimalRig(species, pool, 1);
      const stats = countMeshesAndTriangles(rig.root);

      expect(stats.meshes).toBeGreaterThanOrEqual(6);
      expect(stats.triangles).toBeGreaterThanOrEqual(40);
      expect(stats.triangles).toBeLessThanOrEqual(1200);
      expect(stats.allFlatShaded).toBe(true);
      expect(rig.headPivot).toBeDefined();

      const habitat = SPECIES_RENDER_SPECS[species].habitat;
      if (habitat === 'terrestrial') {
        expect(rig.legFL).toBeDefined();
        expect(rig.legFR).toBeDefined();
        expect(rig.legBL).toBeDefined();
        expect(rig.legBR).toBeDefined();
      } else if (habitat === 'aquatic') {
        expect(rig.dorsalFin).toBeDefined();
        expect(rig.finL).toBeDefined();
        expect(rig.finR).toBeDefined();
        expect(rig.tailPivot).toBeDefined();
        expect(rig.tailTipPivot).toBeDefined();
      } else if (habitat === 'aerial') {
        expect(rig.wingL).toBeDefined();
        expect(rig.wingOuterL).toBeDefined();
        expect(rig.wingR).toBeDefined();
        expect(rig.wingOuterR).toBeDefined();
        expect(rig.tailPivot).toBeDefined();
      } else if (habitat === 'amphibious') {
        expect(rig.legFL).toBeDefined();
        expect(rig.legBL).toBeDefined();
      }

      if (species === 'deer') {
        expect(rig.neckPivot).toBeDefined();
        expect(rig.headPivot.getObjectByName('antlerL')).toBeDefined();
        expect(rig.headPivot.getObjectByName('antlerR')).toBeDefined();
      }
      if (species === 'rabbit') {
        expect(rig.earL).toBeDefined();
        expect(rig.earR).toBeDefined();
      }
      if (species === 'crocodile' || species === 'shark' || species === 'wolf' || species === 'bear') {
        expect(rig.jawPivot).toBeDefined();
      }
    }

    expect(SPECIES_RENDER_SPECS.rabbit.scale).toBeLessThan(SPECIES_RENDER_SPECS.fox.scale);
    expect(SPECIES_RENDER_SPECS.fox.scale).toBeLessThan(SPECIES_RENDER_SPECS.wolf.scale);
    expect(SPECIES_RENDER_SPECS.wolf.scale).toBeLessThan(SPECIES_RENDER_SPECS.bear.scale);
    expect(SPECIES_RENDER_SPECS.fish.scale).toBeLessThan(SPECIES_RENDER_SPECS.dolphin.scale);
    expect(SPECIES_RENDER_SPECS.dolphin.scale).toBeLessThan(SPECIES_RENDER_SPECS.shark.scale);
    expect(SPECIES_RENDER_SPECS.frog.scale).toBeLessThan(SPECIES_RENDER_SPECS.turtle.scale);
    expect(SPECIES_RENDER_SPECS.turtle.scale).toBeLessThan(SPECIES_RENDER_SPECS.crocodile.scale);

    pool.dispose();
  });

  it('animates all action states (idle, walk, run, swim, fly, eat, hunt, dying) cleanly across species', () => {
    const pool = new ModelResourcePool();
    const actions: AnimalActionState[] = [
      'idle',
      'walk',
      'run',
      'swim',
      'fly',
      'eat',
      'hunt',
      'dying',
    ];

    for (const species of EXPECTED_14_SPECIES) {
      const rig = buildAnimalRig(species, pool, 2);
      for (const action of actions) {
        const res = poseAnimalRig(rig, action, 0.85, 0.9, 0.3, 0.7);
        expect(Number.isFinite(res.verticalOffset)).toBe(true);
        expect(Number.isFinite(rig.bodyPivot.rotation.x)).toBe(true);
        expect(Number.isFinite(rig.headPivot.rotation.x)).toBe(true);
      }
    }
    pool.dispose();
  });

  it('maps species counts honestly: 0 when extinct, exact integer counts without clamping to 6', () => {
    expect(representativeAgentCount(0)).toBe(0);
    expect(representativeAgentCount(0.2)).toBe(0);
    expect(representativeAgentCount(0.49)).toBe(0);
    expect(representativeAgentCount(0.5)).toBe(1);
    expect(representativeAgentCount(3.2)).toBe(3);
    expect(representativeAgentCount(24)).toBe(24);
    expect(representativeAgentCount(40, 6)).toBe(6);

    const system = createAnimalSystem({ seed: 101 });
    system.syncCounts({
      rabbit: 15,
      deer: 0,
      fox: 4,
      dolphin: 3,
      crocodile: 2,
      falcon: 0,
    });

    expect(system.getVisibleCount('rabbit')).toBe(15);
    expect(system.getVisibleCount('deer')).toBe(0);
    expect(system.getVisibleCount('fox')).toBe(4);
    expect(system.getVisibleCount('dolphin')).toBe(3);
    expect(system.getVisibleCount('crocodile')).toBe(2);
    expect(system.getVisibleCount('falcon')).toBe(0);
    expect(system.getVisibleCount()).toBe(24);

    system.syncCounts({});
    expect(system.getVisibleCount()).toBe(0);
    system.dispose();
  });

  it('syncs strictly 1:1 with live Ecosystem-2 session.state.entities including juveniles, scale, and habitat elevation', () => {
    let session = createSession(20261128);
    session = tick(session, 0.5);

    const terrain = createTerrainField(session.worldSeed, session.state.terrain);
    const system = createAnimalSystem({ seed: session.worldSeed, terrain });

    system.syncEntities(session.state.entities);
    expect(system.getVisibleCount()).toBe(session.state.entities.length);

    const counts = populationCounts(session);
    for (const species of EXPECTED_14_SPECIES) {
      expect(system.getVisibleCount(species)).toBe(counts[species] ?? 0);
    }

    // Verify juvenile scaling when a juvenile entity is present.
    const firstEntity = session.state.entities[0]!;
    const juvenileEntity = {
      ...firstEntity,
      id: 'juvenile-rabbit-test',
      species: 'rabbit' as const,
      speciesId: 'rabbit' as const,
      juvenile: true,
      scale: 0.58,
    };
    system.syncEntities([juvenileEntity]);
    expect(system.getVisibleCount()).toBe(1);
    const visibleAgent = system.agents.find((a) => a.root.visible)!;
    expect(visibleAgent.juvenile).toBe(true);
    expect(visibleAgent.root.scale.x).toBeCloseTo(
      SPECIES_RENDER_SPECS.rabbit.scale * 0.58,
      4,
    );

    // Empty entity list -> 0 visible meshes!
    system.syncEntities([]);
    expect(system.getVisibleCount()).toBe(0);

    system.dispose();
  });
});
