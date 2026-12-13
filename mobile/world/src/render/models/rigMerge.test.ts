import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { createAnimalSystem } from '../animals';
import { buildAnimalRig, poseAnimalRig, RENDER_ANIMAL_SPECIES } from '../speciesModels';
import { loftedGeo } from './rigHelpers';
import { consolidateRigMeshes } from './rigMerge';
import { addPart, ModelResourcePool, type AnimalRig, type RigDraft } from './rigTypes';

function meshesOf(root: THREE.Object3D): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) out.push(node as THREE.Mesh);
  });
  return out;
}

function triangleCount(mesh: THREE.Mesh): number {
  const index = mesh.geometry.getIndex();
  return (index ? index.count : mesh.geometry.getAttribute('position').count) / 3;
}

const JOINTS = [
  'bodyPivot', 'neckPivot', 'headPivot', 'jawPivot', 'tailPivot', 'tailTipPivot', 'earL', 'earR',
  'legFL', 'legFR', 'legBL', 'legBR', 'shinFL', 'shinFR', 'shinBL', 'shinBR',
  'wingL', 'wingOuterL', 'wingR', 'wingOuterR', 'finL', 'finR', 'dorsalFin',
] as const satisfies readonly (keyof AnimalRig)[];

describe('rig meshes merged per joint', () => {
  it('draws the whole cast in under half the meshes it is sculpted from, with every joint still in the rig', () => {
    const pool = new ModelResourcePool();
    let parts = 0;
    let draws = 0;
    for (const species of RENDER_ANIMAL_SPECIES) {
      const rig = buildAnimalRig(species, pool, 0);
      const meshes = meshesOf(rig.root);
      parts += rig.root.userData.sculptedParts;
      draws += meshes.length;

      for (const joint of JOINTS) {
        const node = rig[joint];
        if (!node) continue;
        let top: THREE.Object3D = node;
        while (top.parent) top = top.parent;
        expect(top, `${species} ${joint}`).toBe(rig.root);
      }
      for (const mesh of meshes) {
        expect((mesh.material as THREE.MeshStandardMaterial).flatShading, species).toBe(true);
        const position = mesh.geometry.getAttribute('position');
        for (let i = 0; i < position.array.length; i += 1) {
          expect(Number.isFinite(position.array[i]), species).toBe(true);
        }
      }
    }
    expect(draws).toBeLessThan(parts * 0.5);
    pool.dispose();
  });

  it('keeps every triangle, and the colour and roughness of every part', () => {
    const pool = new ModelResourcePool();
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    const headPivot = new THREE.Group();
    root.add(bodyPivot);
    bodyPivot.add(headPivot);
    const draft: RigDraft = { bodyPivot, headPivot };
    const hull = loftedGeo(pool, 'test:hull', [[-0.2, 0.1, 0.1], [0.2, 0.1, 0.1]], 6);
    const eye = pool.geo('test:eye', () => new THREE.OctahedronGeometry(0.03, 0));
    const before = [
      addPart(bodyPivot, hull, pool.mat(0xb47b49), [0, 0.4, 0]),
      addPart(bodyPivot, eye, pool.mat(0x1e2224, 0.48), [0.1, 0.5, 0.2], [0.3, 0.2, 0.1], [1, 2, 1]),
      addPart(bodyPivot, eye, pool.mat(0x1e2224, 0.48), [-0.1, 0.5, 0.2]),
    ];
    const trianglesBefore = before.reduce((sum, mesh) => sum + triangleCount(mesh), 0);

    expect(consolidateRigMeshes(root, draft, pool)).toBe(3);
    const merged = meshesOf(root);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.parent).toBe(bodyPivot);
    expect(triangleCount(merged[0]!)).toBe(trianglesBefore);

    const colour = merged[0]!.geometry.getAttribute('color');
    const rough = merged[0]!.geometry.getAttribute('aRough');
    const coat = new THREE.Color(0xb47b49);
    const dark = new THREE.Color(0x1e2224);
    const hullVertices = hull.getAttribute('position').count;
    expect(colour.getX(0)).toBeCloseTo(coat.r, 6);
    expect(colour.getY(0)).toBeCloseTo(coat.g, 6);
    expect(rough.getX(0)).toBeCloseTo(0.84, 6);
    expect(colour.getX(hullVertices)).toBeCloseTo(dark.r, 6);
    expect(rough.getX(hullVertices)).toBeCloseTo(0.48, 6);

    // The scaled, rotated eye lands where the separate mesh stood.
    const placed = new THREE.Vector3().fromBufferAttribute(eye.getAttribute('position'), 0);
    placed.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(0.1, 0.5, 0.2),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 0.2, 0.1)),
        new THREE.Vector3(1, 2, 1),
      ),
    );
    const baked = new THREE.Vector3().fromBufferAttribute(merged[0]!.geometry.getAttribute('position'), hullVertices);
    expect(baked.distanceTo(placed)).toBeLessThan(1e-6);
    pool.dispose();
  });

  it('winds a mirrored part the right way out', () => {
    const pool = new ModelResourcePool();
    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    const headPivot = new THREE.Group();
    root.add(bodyPivot);
    bodyPivot.add(headPivot);
    const cone = pool.geo('test:cone', () => new THREE.ConeGeometry(0.1, 0.3, 4));
    addPart(bodyPivot, cone, pool.mat(0x777777), [0.3, 0, 0]);
    addPart(bodyPivot, cone, pool.mat(0x777777), [-0.3, 0, 0], undefined, [-1, 1, 1]);
    consolidateRigMeshes(root, { bodyPivot, headPivot }, pool);

    const geometry = meshesOf(root)[0]!.geometry;
    const position = geometry.getAttribute('position');
    const index = geometry.getIndex()!;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const centre = new THREE.Vector3();
    for (let i = 0; i < index.count; i += 3) {
      a.fromBufferAttribute(position, index.getX(i));
      b.fromBufferAttribute(position, index.getX(i + 1));
      c.fromBufferAttribute(position, index.getX(i + 2));
      const face = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
      centre.set(a.x < 0 ? -0.3 : 0.3, 0, 0);
      const outward = a.clone().add(b).add(c).divideScalar(3).sub(centre);
      // Side faces point away from the cone's axis on both the plain and the mirrored copy.
      if (Math.abs(face.y) < face.length() * 0.9) expect(face.dot(outward)).toBeGreaterThan(0);
    }
    pool.dispose();
  });

  it('shares one merged geometry between animals of a species', () => {
    const pool = new ModelResourcePool();
    const first = meshesOf(buildAnimalRig('deer', pool, 0).root);
    const second = meshesOf(buildAnimalRig('deer', pool, 5).root);
    expect(second.map((mesh) => mesh.geometry)).toEqual(first.map((mesh) => mesh.geometry));
    expect(new Set(first.map((mesh) => mesh.material)).size).toBe(1);
    pool.dispose();
  });

  it('still poses and scales the parts a pose moves on their own', () => {
    const pool = new ModelResourcePool();
    const whale = buildAnimalRig('humpback_whale', pool, 0);
    expect((whale.earL as THREE.Mesh).isMesh).toBe(true);
    poseAnimalRig(whale, 'swim', 1.2, 0.8, 0, 0, { strideLocked: true, idlePhase: 2.9 });
    expect(whale.earL!.parent).toBe(whale.bodyPivot);

    const wolf = buildAnimalRig('wolf', pool, 0);
    poseAnimalRig(wolf, 'run', Math.PI / 2, 1, 0, 0, { strideLocked: true, idlePhase: 0 });
    expect(wolf.legFL!.rotation.x).not.toBe(0);
    expect(meshesOf(wolf.legFL!).length).toBe(2);
    pool.dispose();
  });
});

describe('posing only the rigs on screen', () => {
  /** A camera 20 units above `eye`, looking down at it, or straight up and away from it. */
  const frustumAbove = (eye: THREE.Vector3, lookDown: boolean): THREE.Frustum => {
    const camera = new THREE.PerspectiveCamera(40, 0.5, 0.1, 400);
    camera.position.set(eye.x, eye.y + 20, eye.z);
    camera.up.set(0, 0, 1);
    camera.lookAt(eye.x, lookDown ? eye.y : eye.y + 60, eye.z);
    camera.updateMatrixWorld();
    return new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
  };

  it('keeps an animal out of view moving and in step, and poses it the frame it is in view', () => {
    const system = createAnimalSystem({ seed: 2026 });
    system.syncCounts({ deer: 1 });
    const deer = system.agents.find((agent) => agent.root.visible)!;
    deer.actionState = 'walk';
    deer.stateTimer = 30;
    deer.targetX = deer.x + 6;
    deer.targetZ = deer.z + 6;

    system.setViewFrustum(frustumAbove(deer.root.position, false));
    poseAnimalRig(deer.rig, 'idle', 0, 0);
    const restLeg = deer.rig.legFL!.rotation.x;
    const startPhase = deer.phase;
    const start = deer.root.position.clone();
    for (let i = 0; i < 20; i += 1) system.update(0.05, false);
    expect(deer.root.position.distanceTo(start)).toBeGreaterThan(0.05);
    expect(deer.phase).not.toBe(startPhase);
    expect(deer.rig.legFL!.rotation.x).toBe(restLeg);

    system.setViewFrustum(frustumAbove(deer.root.position, true));
    let swung = false;
    for (let i = 0; i < 20; i += 1) {
      system.update(0.05, false);
      if (Math.abs(deer.rig.legFL!.rotation.x - restLeg) > 0.02) swung = true;
    }
    expect(swung).toBe(true);
    system.dispose();
  });

  it('always poses the animal the inspector is pinned to', () => {
    const system = createAnimalSystem({ seed: 2026 });
    system.syncCounts({ deer: 1 });
    const deer = system.agents.find((agent) => agent.root.visible)!;
    deer.actionState = 'walk';
    deer.stateTimer = 30;
    deer.targetX = deer.x + 6;
    deer.targetZ = deer.z + 6;
    poseAnimalRig(deer.rig, 'idle', 0, 0);
    const restLeg = deer.rig.legFL!.rotation.x;

    system.setViewFrustum(frustumAbove(deer.root.position, false));
    system.setPinnedEntityId(deer.id);
    let swung = false;
    for (let i = 0; i < 20; i += 1) {
      system.update(0.05, false);
      if (Math.abs(deer.rig.legFL!.rotation.x - restLeg) > 0.02) swung = true;
    }
    expect(swung).toBe(true);
    system.dispose();
  });
});
