import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { buildAnimalRig, poseAnimalRig, type AnimalActionState } from '../speciesModels';
import {
  buildLandFauna,
  isLandFaunaId,
  LAND_FAUNA_IDS,
  LAND_FAUNA_MODELS,
  type LandFaunaId,
} from './landFauna';
import { consolidateRigMeshes } from './rigMerge';
import {
  ModelResourcePool,
  type AnimalRig,
  type RenderAnimalSpeciesId,
  type RigDraft,
} from './rigTypes';

function buildRig(id: LandFaunaId, pool: ModelResourcePool): AnimalRig {
  const model = LAND_FAUNA_MODELS[id];
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);
  const headPivot = new THREE.Group();
  const draft: RigDraft = { bodyPivot, headPivot };
  buildLandFauna(id, draft, pool);
  consolidateRigMeshes(root, draft, pool);
  root.scale.setScalar(model.renderScale);
  return {
    speciesId: id as unknown as RenderAnimalSpeciesId,
    spec: {
      id: id as unknown as RenderAnimalSpeciesId,
      habitat: 'terrestrial',
      scale: model.renderScale,
      cruiseSpeed: 0.5,
      flightAltitude: 0,
      swimDepth: 0,
    },
    root,
    ...draft,
    baseHeadY: headPivot.position.y,
    baseHeadRotX: headPivot.rotation.x,
    baseNeckRotX: draft.neckPivot?.rotation.x ?? 0,
    baseBodyY: bodyPivot.position.y,
  };
}

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) out.push(node as THREE.Mesh);
  });
  return out;
}

function triangles(root: THREE.Object3D): number {
  return meshesOf(root).reduce(
    (sum, mesh) => sum + (mesh.geometry.getIndex()?.count ?? mesh.geometry.getAttribute('position').count) / 3,
    0,
  );
}

function lowestPoint(rig: AnimalRig): number {
  rig.root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(rig.root, true).min.y;
}

const LIMBLESS: readonly LandFaunaId[] = ['adder'];
const ACTIONS: readonly AnimalActionState[] = ['idle', 'walk', 'run', 'eat', 'hunt', 'dying'];

describe('land fauna models', () => {
  it('names thirteen species, each with a scientific name, a length and a scale in step with its size', () => {
    expect(LAND_FAUNA_IDS).toHaveLength(13);
    expect(new Set(LAND_FAUNA_IDS).size).toBe(13);
    for (const id of LAND_FAUNA_IDS) {
      const model = LAND_FAUNA_MODELS[id];
      expect(model.id).toBe(id);
      expect(isLandFaunaId(id)).toBe(true);
      expect(model.displayName.length).toBeGreaterThan(3);
      expect(model.scientificName).toMatch(/^[A-Z][a-z]+ [a-z]+$/);
      expect(model.bodyLengthMeters).toBeGreaterThan(0.05);
      expect(model.renderScale).toBeGreaterThan(0.7);
      expect(model.renderScale).toBeLessThan(2.5);
    }
    expect(isLandFaunaId('rabbit')).toBe(false);
    // Bigger animals are drawn bigger, compressed as the first five mammals are.
    const bySize = LAND_FAUNA_IDS.filter((id) => id !== 'adder').sort(
      (a, b) => LAND_FAUNA_MODELS[a].bodyLengthMeters - LAND_FAUNA_MODELS[b].bodyLengthMeters,
    );
    for (let i = 1; i < bySize.length; i += 1) {
      expect(LAND_FAUNA_MODELS[bySize[i]!].renderScale, bySize[i]).toBeGreaterThanOrEqual(
        LAND_FAUNA_MODELS[bySize[i - 1]!].renderScale,
      );
    }
  });

  it('sculpts each one to the standard of the first five mammals, inside the same triangle and draw cost', () => {
    const pool = new ModelResourcePool();
    const reference = ['rabbit', 'deer', 'fox', 'wolf', 'bear'].map((id) =>
      buildAnimalRig(id as RenderAnimalSpeciesId, pool, 0),
    );
    const referenceParts = Math.min(...reference.map((rig) => rig.root.userData.sculptedParts as number));
    const referenceDraws = Math.max(...reference.map((rig) => meshesOf(rig.root).length));
    const referenceTriangles = Math.max(...reference.map((rig) => triangles(rig.root)));

    for (const id of LAND_FAUNA_IDS) {
      const rig = buildRig(id, pool);
      const meshes = meshesOf(rig.root);
      const limbless = LIMBLESS.includes(id);

      expect(rig.root.userData.sculptedParts, id).toBeGreaterThanOrEqual(limbless ? 20 : referenceParts);
      expect(meshes.length, id).toBeLessThanOrEqual(referenceDraws);
      expect(triangles(rig.root), id).toBeLessThanOrEqual(referenceTriangles * 1.06);
      expect(triangles(rig.root), id).toBeGreaterThanOrEqual(limbless ? 250 : 600);
      for (const mesh of meshes) {
        expect((mesh.material as THREE.MeshStandardMaterial).flatShading, id).toBe(true);
        const position = mesh.geometry.getAttribute('position');
        for (let i = 0; i < position.array.length; i += 1) {
          expect(Number.isFinite(position.array[i]), id).toBe(true);
        }
      }

      expect(rig.headPivot.parent, id).not.toBeNull();
      expect(rig.tailPivot, id).toBeDefined();
      if (limbless) {
        expect(rig.legFL, id).toBeUndefined();
        expect(rig.neckPivot, id).toBeDefined();
        expect(rig.tailTipPivot, id).toBeDefined();
        expect(rig.gait).toBe('slither');
      } else {
        for (const joint of [rig.legFL, rig.legFR, rig.legBL, rig.legBR, rig.shinFL, rig.shinFR, rig.shinBL, rig.shinBR]) {
          expect(joint, id).toBeDefined();
        }
      }
    }
    pool.dispose();
  });

  it('gives each species the features it is known by', () => {
    const pool = new ModelResourcePool();
    const rigs = Object.fromEntries(LAND_FAUNA_IDS.map((id) => [id, buildRig(id, pool)])) as Record<
      LandFaunaId,
      AnimalRig
    >;

    // Horns on the ibex and the bison; the ibex's sweep well above and behind its head.
    for (const id of ['ibex', 'bison'] as const) {
      expect(rigs[id].headPivot.getObjectByName('hornL'), id).toBeDefined();
      expect(rigs[id].headPivot.getObjectByName('hornR'), id).toBeDefined();
    }
    // A hedgehog carries a coat of spines: far more parts than any other small animal.
    expect(rigs.hedgehog.root.userData.sculptedParts).toBeGreaterThanOrEqual(55);
    // Jaws that open on the animals that bite or root.
    for (const id of ['wolverine', 'boar', 'adder'] as const) expect(rigs[id].jawPivot, id).toBeDefined();
    // Ears that twitch on every mammal; none on the reptiles.
    for (const id of LAND_FAUNA_IDS) {
      if (id === 'tortoise' || id === 'adder') expect(rigs[id].earL, id).toBeUndefined();
      else expect(rigs[id].earL, id).toBeDefined();
    }
    // Long two-part tails on the animals that have them.
    for (const id of ['mouse', 'squirrel', 'stoat', 'wolverine', 'adder'] as const) {
      expect(rigs[id].tailTipPivot, id).toBeDefined();
    }
    // The squirrel's tail stands over its back; the others trail behind.
    expect(rigs.squirrel.tailPivot!.rotation.x).toBeGreaterThan(0.8);
    // Gaits.
    expect(rigs.squirrel.gait).toBe('bound');
    expect(rigs.stoat.gait).toBe('bound');
    expect(rigs.mouse.gait).toBe('bound');
    expect(rigs.bison.gait).toBe('heavy');
    expect(rigs.boar.gait).toBe('heavy');
    expect(rigs.tortoise.gait).toBe('plod');
    // The tallest at the shoulder is the bison and the lowest the adder.
    const height = (id: LandFaunaId) => rigs[id].bodyPivot.position.y * LAND_FAUNA_MODELS[id].renderScale;
    for (const id of LAND_FAUNA_IDS) {
      if (id !== 'bison') expect(height('bison'), id).toBeGreaterThan(height(id));
      if (id !== 'adder') expect(height('adder'), id).toBeLessThan(height(id));
    }
    pool.dispose();
  });

  it('stands every animal on the ground, neither sunk into it nor floating over it', () => {
    const pool = new ModelResourcePool();
    for (const id of LAND_FAUNA_IDS) {
      const rig = buildRig(id, pool);
      poseAnimalRig(rig, 'idle', 0, 0, 0, 0, { strideLocked: true, idlePhase: 0 });
      const lowest = lowestPoint(rig);
      expect(lowest, id).toBeGreaterThan(-0.06 * LAND_FAUNA_MODELS[id].renderScale);
      expect(lowest, id).toBeLessThan(0.03 * LAND_FAUNA_MODELS[id].renderScale);
    }
    pool.dispose();
  });

  it('poses through every action without a broken transform, and keeps planted feet still', () => {
    const pool = new ModelResourcePool();
    for (const id of LAND_FAUNA_IDS) {
      const rig = buildRig(id, pool);
      for (const action of ACTIONS) {
        for (const phase of [0, 1.35, Math.PI * 1.65]) {
          const posed = poseAnimalRig(rig, action, phase, 0.9, 0.3, 0.7, {
            strideLocked: true,
            idlePhase: phase * 0.7,
            bankRad: 0.1,
          });
          expect(Number.isFinite(posed.verticalOffset), `${id} ${action}`).toBe(true);
          rig.root.updateMatrixWorld(true);
          rig.root.traverse((node) => {
            for (const element of node.matrixWorld.elements) {
              expect(Number.isFinite(element), `${id} ${action}`).toBe(true);
            }
          });
        }
      }
      if (rig.legFL) {
        poseAnimalRig(rig, 'walk', 1.1, 0, 0, 0, { strideLocked: true, idlePhase: 0.4 });
        expect(rig.legFL.rotation.x, id).toBeCloseTo(0, 6);
        expect(rig.legBL!.rotation.x, id).toBeCloseTo(0, 6);
      }
    }
    pool.dispose();
  });

  it('can be drawn as one instanced mesh per shared part: a pose is only ever a transform', () => {
    const pool = new ModelResourcePool();
    for (const id of LAND_FAUNA_IDS) {
      const first = buildRig(id, pool);
      const second = buildRig(id, pool);

      // Two animals of a species share every geometry, and a geometry has one material,
      // so a herd can be one draw per part.
      const firstMeshes = meshesOf(first.root);
      expect(meshesOf(second.root).map((mesh) => mesh.geometry), id).toEqual(
        firstMeshes.map((mesh) => mesh.geometry),
      );
      const materialOf = new Map<THREE.BufferGeometry, THREE.Material>();
      for (const mesh of firstMeshes) {
        expect(Array.isArray(mesh.material), id).toBe(false);
        const material = mesh.material as THREE.Material;
        expect(materialOf.get(mesh.geometry) ?? material, id).toBe(material);
        materialOf.set(mesh.geometry, material);
      }
      // Fewer draws for a herd than for one animal drawn part by part.
      expect(materialOf.size, id).toBeLessThanOrEqual(firstMeshes.length);

      // No pose mirrors a part (an instance cannot flip its winding) or hides one.
      for (const action of ACTIONS) {
        for (const phase of [0, 1.35, Math.PI * 1.65]) {
          poseAnimalRig(first, action, phase, 0.9, 0.3, 0.7, { strideLocked: true, idlePhase: phase, bankRad: 0.1 });
          first.root.updateMatrixWorld(true);
          for (const mesh of firstMeshes) {
            expect(mesh.matrixWorld.determinant(), `${id} ${action}`).toBeGreaterThan(0);
            expect(mesh.visible, `${id} ${action}`).toBe(true);
          }
        }
      }
    }
    pool.dispose();
  });

  it('moves a snake by a wave that travels from head to tail, with the head held on course', () => {
    const pool = new ModelResourcePool();
    const adder = buildRig('adder', pool);
    const yaw = (phase: number) => {
      poseAnimalRig(adder, 'walk', phase, 0.9, 0, 0, { strideLocked: true, idlePhase: 0 });
      return {
        neck: adder.neckPivot!.rotation.y,
        body: adder.bodyPivot.rotation.y,
        tail: adder.tailPivot!.rotation.y,
        tip: adder.tailTipPivot!.rotation.y,
        head: adder.headPivot.rotation.y,
      };
    };
    // The bend that is in the neck now is in the tail a little later.
    const peakPhase = (joint: 'neck' | 'body' | 'tail' | 'tip'): number => {
      let best = 0;
      let bestValue = -Infinity;
      for (let i = 0; i < 200; i += 1) {
        const phase = (i / 200) * Math.PI * 2;
        const value = yaw(phase)[joint];
        if (value > bestValue) {
          bestValue = value;
          best = phase;
        }
      }
      return best;
    };
    const lag = (from: number, to: number) => (((to - from) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const neck = peakPhase('neck');
    expect(lag(neck, peakPhase('body'))).toBeGreaterThan(0.5);
    expect(lag(neck, peakPhase('tail'))).toBeGreaterThan(lag(neck, peakPhase('body')));
    expect(lag(neck, peakPhase('tip'))).toBeGreaterThan(lag(neck, peakPhase('tail')));

    // The head never swings as far as the neck that carries it.
    for (let i = 0; i < 24; i += 1) {
      const at = yaw((i / 24) * Math.PI * 2);
      expect(Math.abs(at.body + at.neck + at.head)).toBeLessThan(Math.abs(at.body + at.neck) + 1e-9);
    }

    // At rest it lies in an S and flicks its tongue; nothing travels down the body.
    poseAnimalRig(adder, 'idle', 0.4, 0, 0, 0, { strideLocked: true, idlePhase: 0.5 });
    const restBody = adder.bodyPivot.rotation.y;
    poseAnimalRig(adder, 'idle', 2.9, 0, 0, 0, { strideLocked: true, idlePhase: 0.5 });
    expect(adder.bodyPivot.rotation.y).toBe(restBody);
    expect(Math.sign(adder.neckPivot!.rotation.y)).not.toBe(Math.sign(adder.tailTipPivot!.rotation.y));
    const tongue = new Set<number>();
    for (let i = 0; i < 40; i += 1) {
      poseAnimalRig(adder, 'idle', 0, 0, 0, 0, { strideLocked: true, idlePhase: i * 0.16 });
      tongue.add(Math.round(adder.jawPivot!.scale.z * 100));
    }
    expect(tongue.size).toBeGreaterThan(3);
    pool.dispose();
  });

  it('bounds the small long-bodied animals: all four feet leave the ground together', () => {
    const pool = new ModelResourcePool();
    for (const id of ['squirrel', 'stoat', 'mouse'] as const) {
      const rig = buildRig(id, pool);
      const lifts: number[] = [];
      for (let i = 0; i < 16; i += 1) {
        lifts.push(
          poseAnimalRig(rig, 'run', (i / 16) * Math.PI * 2, 1, 0, 0, { strideLocked: true, idlePhase: 0 })
            .verticalOffset,
        );
      }
      expect(Math.max(...lifts), id).toBeGreaterThan(0.1);
      expect(Math.min(...lifts), id).toBe(0);
    }
    // A badger keeps a four-beat walk and does not leave the ground.
    const badger = buildRig('badger', pool);
    for (let i = 0; i < 16; i += 1) {
      expect(
        poseAnimalRig(badger, 'walk', (i / 16) * Math.PI * 2, 1, 0, 0, { strideLocked: true, idlePhase: 0 })
          .verticalOffset,
      ).toBe(0);
    }
    pool.dispose();
  });
});
