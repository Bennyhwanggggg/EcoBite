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

const EXPECTED_23_SPECIES = [
  'rabbit',
  'deer',
  'fox',
  'wolf',
  'bear',
  'fish',
  'clownfish',
  'sardine',
  'moon_jellyfish',
  'common_octopus',
  'manta_ray',
  'dolphin',
  'shark',
  'humpback_whale',
  'turtle',
  'crocodile',
  'frog',
  'shore_crab',
  'sea_turtle',
  'sea_otter',
  'bird',
  'falcon',
  'seagull',
] as const;

function countMeshesAndTriangles(root: THREE.Object3D): {
  meshes: number;
  triangles: number;
  allFlatShaded: boolean;
  hasNaNGeometry: boolean;
} {
  let meshes = 0;
  let triangles = 0;
  let allFlatShaded = true;
  let hasNaNGeometry = false;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshes += 1;
      const geo = obj.geometry;
      const idx = geo.getIndex();
      const pos = geo.getAttribute('position');
      const norm = geo.getAttribute('normal');
      if (idx) triangles += idx.count / 3;
      else if (pos) triangles += pos.count / 3;
      if (pos) {
        for (let i = 0; i < pos.array.length; i += 1) {
          if (!Number.isFinite(pos.array[i])) hasNaNGeometry = true;
        }
      }
      if (norm) {
        for (let i = 0; i < norm.array.length; i += 1) {
          if (!Number.isFinite(norm.array[i])) hasNaNGeometry = true;
        }
      }
      const mat = obj.material;
      if (mat instanceof THREE.MeshStandardMaterial && !mat.flatShading) {
        allFlatShaded = false;
      }
    }
  });
  return { meshes, triangles, allFlatShaded, hasNaNGeometry };
}

function hasInvalidTransform(root: THREE.Object3D): boolean {
  root.updateMatrixWorld(true);
  let invalid = false;
  root.traverse((obj) => {
    if (
      !Number.isFinite(obj.position.x) ||
      !Number.isFinite(obj.position.y) ||
      !Number.isFinite(obj.position.z) ||
      !Number.isFinite(obj.quaternion.x) ||
      !Number.isFinite(obj.quaternion.y) ||
      !Number.isFinite(obj.quaternion.z) ||
      !Number.isFinite(obj.quaternion.w) ||
      !Number.isFinite(obj.scale.x) ||
      !Number.isFinite(obj.scale.y) ||
      !Number.isFinite(obj.scale.z)
    ) {
      invalid = true;
      return;
    }
    const els = obj.matrixWorld.elements;
    for (let i = 0; i < 16; i += 1) {
      if (!Number.isFinite(els[i])) {
        invalid = true;
        return;
      }
    }
  });
  return invalid;
}

describe('23-species sculpted low-poly animal models & 1:1 Ecosystem-2 entity sync', () => {
  it('registers a rig for every species in sim/species.ts, the first 23 in their original order', () => {
    expect(RENDER_ANIMAL_SPECIES).toHaveLength(36);
    expect([...RENDER_ANIMAL_SPECIES].slice(0, 23)).toEqual([...EXPECTED_23_SPECIES]);
    expect([...RENDER_ANIMAL_SPECIES].sort()).toEqual([...ANIMAL_SPECIES].sort());
    expect([...ANIMAL_TYPES]).toEqual([...ANIMAL_SPECIES]);
  });

  it('builds higher-detail sculpted flat-shaded low-poly rigs for all 23 species with proper anatomy and scale hierarchy', () => {
    const pool = new ModelResourcePool();
    for (const species of EXPECTED_23_SPECIES) {
      const rig = buildAnimalRig(species, pool, 1);
      expect(rig.root).toBeInstanceOf(THREE.Group);
      const stats = countMeshesAndTriangles(rig.root);

      // Sculpted anatomy keeps its part count; parts that never move against each other
      // share one mesh per joint, so a rig costs a draw call per joint, not per part.
      expect(rig.root.userData.sculptedParts).toBeGreaterThanOrEqual(14);
      expect(stats.meshes).toBeLessThanOrEqual(16);
      expect(stats.meshes).toBeLessThan(rig.root.userData.sculptedParts);
      expect(stats.triangles).toBeGreaterThanOrEqual(90);
      expect(stats.triangles).toBeLessThanOrEqual(1200);
      expect(stats.allFlatShaded).toBe(true);
      expect(stats.hasNaNGeometry).toBe(false);
      expect(rig.headPivot).toBeDefined();
      expect(hasInvalidTransform(rig.root)).toBe(false);

      const habitat = SPECIES_RENDER_SPECS[species].habitat;
      if (habitat === 'terrestrial') {
        expect(rig.legFL).toBeDefined();
        expect(rig.legFR).toBeDefined();
        expect(rig.legBL).toBeDefined();
        expect(rig.legBR).toBeDefined();
        expect(rig.shinFL).toBeDefined();
        expect(rig.shinBL).toBeDefined();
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
        expect(rig.shinFL).toBeDefined();
        expect(rig.shinBL).toBeDefined();
      }

      if (species === 'deer') {
        expect(rig.neckPivot).toBeDefined();
        expect(rig.headPivot.getObjectByName('antlerL')).toBeDefined();
        expect(rig.headPivot.getObjectByName('antlerR')).toBeDefined();
      }
      if (species === 'rabbit' || species === 'fox' || species === 'wolf' || species === 'bear') {
        expect(rig.earL).toBeDefined();
        expect(rig.earR).toBeDefined();
      }
      if (species === 'crocodile' || species === 'shark' || species === 'wolf' || species === 'bear' || species === 'frog') {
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

  it('produces zero NaN transforms across stride-locked locoPhase + idlePhase sweeps and holds clean stationary pose under reduceMotion', () => {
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
    const locoPhases = [0, 1.35, Math.PI * 1.65];
    const idlePhases = [0, 2.2];

    for (const species of EXPECTED_23_SPECIES) {
      const rig = buildAnimalRig(species, pool, 2);
      for (const action of actions) {
        for (const locoPhase of locoPhases) {
          for (const idlePhase of idlePhases) {
            const res = poseAnimalRig(rig, action, locoPhase, 0.9, 0.3, 0.7, {
              strideLocked: true,
              idlePhase,
              bankRad: 0.14,
            });
            expect(Number.isFinite(res.verticalOffset)).toBe(true);
            expect(hasInvalidTransform(rig.root)).toBe(false);
          }
        }
      }

      // Zero-slip contract: when strideLocked && speedNorm === 0 on land, legs do not swing despite locoPhase changing.
      if (SPECIES_RENDER_SPECS[species].habitat === 'terrestrial') {
        poseAnimalRig(rig, 'walk', 1.1, 0, 0, 0, { strideLocked: true, idlePhase: 0.4 });
        expect(rig.legFL!.rotation.x).toBeCloseTo(0, 6);
        expect(rig.legBL!.rotation.x).toBeCloseTo(0, 6);
      }
    }

    // Verify reduceMotion holds all 23 species in a clean, deterministic stationary pose.
    const counts: Record<string, number> = {};
    for (const species of EXPECTED_23_SPECIES) counts[species] = 1;
    const system = createAnimalSystem({ seed: 2026 });
    system.syncCounts(counts);
    system.update(0.25, false);
    system.update(0.25, true);

    const snapPositions = system.agents
      .filter((a) => a.root.visible)
      .map((a) => ({
        id: a.id,
        pos: a.root.position.clone(),
        headY: a.rig.headPivot.rotation.y,
      }));
    expect(snapPositions).toHaveLength(23);
    for (const s of snapPositions) {
      expect(s.headY).toBeCloseTo(0, 6);
    }

    system.update(1.0, true);
    for (const s of snapPositions) {
      const agent = system.agents.find((a) => a.id === s.id)!;
      expect(agent.root.position.distanceTo(s.pos)).toBeLessThan(1e-6);
      expect(hasInvalidTransform(agent.root)).toBe(false);
    }

    system.dispose();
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
    for (const species of EXPECTED_23_SPECIES) {
      expect(system.getVisibleCount(species)).toBe(counts[species] ?? 0);
    }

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

    system.syncEntities([]);
    expect(system.getVisibleCount()).toBe(0);

    system.dispose();
  });

  it('draws a herd with one instanced mesh per shared part', () => {
    const system = createAnimalSystem({ seed: 7 });
    system.syncCounts({ deer: 3 });
    system.update(0.05, false);
    const deer = system.agents.filter((agent) => agent.root.visible && agent.speciesId === 'deer');
    expect(deer.length).toBe(3);

    let visibleParts = 0;
    const geometries = new Set<string>();
    for (const agent of deer) {
      agent.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.visible || !mesh.geometry) return;
        visibleParts += 1;
        geometries.add(mesh.geometry.uuid);
      });
    }

    const batches = system.group.children.filter(
      (child): child is THREE.InstancedMesh => child.name.startsWith('animal-batch:deer'),
    );
    const drawn = batches.filter((mesh) => mesh.count > 0);
    const instances = drawn.reduce((sum, mesh) => sum + mesh.count, 0);
    expect(drawn.length).toBe(geometries.size);
    expect(drawn.length).toBeLessThan(visibleParts);
    expect(instances).toBe(visibleParts);
    system.dispose();
  });

  it('grows a part batch past 256 instances instead of dropping animals', () => {
    const visibleParts = (system: ReturnType<typeof createAnimalSystem>) => {
      let count = 0;
      for (const agent of system.agents) {
        if (!agent.root.visible || agent.speciesId !== 'seagull') continue;
        agent.root.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh && mesh.visible && mesh.geometry) count += 1;
        });
      }
      return count;
    };
    const batches = (system: ReturnType<typeof createAnimalSystem>) =>
      system.group.children.filter(
        (child): child is THREE.InstancedMesh => child.name === 'animal-batch:seagull',
      );
    const instanceTotal = (system: ReturnType<typeof createAnimalSystem>) =>
      batches(system).reduce((sum, mesh) => sum + mesh.count, 0);

    const system = createAnimalSystem({ seed: 11 });
    system.syncCounts({ seagull: 1 });
    system.update(0.05, false);
    const oncePerAnimal = batches(system).filter((mesh) => mesh.count === 1);
    expect(oncePerAnimal.length).toBeGreaterThan(0);

    system.syncCounts({ seagull: 256 });
    system.update(0.05, false);
    expect(system.getVisibleCount('seagull')).toBe(256);
    expect(instanceTotal(system)).toBe(visibleParts(system));
    for (const mesh of oncePerAnimal) {
      expect(mesh.count).toBe(256);
      expect(mesh.instanceMatrix.count).toBe(256);
    }

    system.syncCounts({ seagull: 257 });
    system.update(0.05, false);
    expect(instanceTotal(system)).toBe(visibleParts(system));
    const grown = batches(system).filter((mesh) => mesh.count === 257);
    expect(grown.length).toBe(oncePerAnimal.length);
    for (const mesh of grown) expect(mesh.instanceMatrix.count).toBeGreaterThan(256);
    system.dispose();
  });
});
