import * as THREE from 'three';

import type { LandCoverFractions } from './simAdapter';
import { Palette } from './palette';

export type BiomeSystem = {
  group: THREE.Group;
  applyLandCover: (cover: LandCoverFractions) => void;
  update: (time: number, reduceMotion: boolean) => void;
  dispose: () => void;
};

/**
 * Diverse surface props in local tangent space: flora, dirt, water, lava.
 * Uses InstancedMesh for trees/flowers (LOD notes in README).
 */
export function createBiome(seed = 20261128): BiomeSystem {
  const group = new THREE.Group();
  group.name = 'biome';

  const dirt = new THREE.Mesh(
    new THREE.CircleGeometry(7.5, 28),
    new THREE.MeshStandardMaterial({
      color: Palette.earth,
      flatShading: true,
      roughness: 0.95,
    }),
  );
  dirt.rotation.x = -Math.PI / 2;
  dirt.position.y = 0.04;
  dirt.name = 'dirt';

  const meadow = new THREE.Mesh(
    new THREE.CircleGeometry(5.5, 24),
    new THREE.MeshStandardMaterial({
      color: Palette.meadow,
      flatShading: true,
      roughness: 0.9,
    }),
  );
  meadow.rotation.x = -Math.PI / 2;
  meadow.position.set(-1.5, 0.05, 1.2);
  meadow.name = 'meadow';

  const water = new THREE.Mesh(
    new THREE.CircleGeometry(3.4, 28),
    new THREE.MeshStandardMaterial({
      color: Palette.water,
      flatShading: true,
      transparent: true,
      opacity: 0.82,
      roughness: 0.35,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(4.6, 0.07, -2.1);
  water.name = 'water';

  const shore = new THREE.Mesh(
    new THREE.RingGeometry(3.4, 4.1, 28),
    new THREE.MeshStandardMaterial({
      color: Palette.sand,
      flatShading: true,
      roughness: 0.95,
    }),
  );
  shore.rotation.x = -Math.PI / 2;
  shore.position.copy(water.position);
  shore.position.y = 0.06;

  const lava = new THREE.Mesh(
    new THREE.CircleGeometry(1.8, 18),
    new THREE.MeshStandardMaterial({
      color: Palette.lava,
      emissive: Palette.lava,
      emissiveIntensity: 0.28,
      flatShading: true,
      roughness: 0.7,
    }),
  );
  lava.rotation.x = -Math.PI / 2;
  lava.position.set(-5.2, 0.08, 3.1);
  lava.name = 'lava';

  const ash = new THREE.Mesh(
    new THREE.RingGeometry(1.8, 2.4, 16),
    new THREE.MeshStandardMaterial({
      color: Palette.ash,
      flatShading: true,
    }),
  );
  ash.rotation.x = -Math.PI / 2;
  ash.position.copy(lava.position);
  ash.position.y = 0.075;

  group.add(dirt, meadow, shore, water, ash, lava);

  // Instanced trees (trunk+canopy paired via two InstancedMeshes).
  const treeCount = 18;
  const trunkGeo = new THREE.CylinderGeometry(0.1, 0.16, 1.1, 5);
  const canopyGeo = new THREE.ConeGeometry(0.65, 1.35, 6);
  const trunkMat = new THREE.MeshStandardMaterial({
    color: Palette.trunk,
    flatShading: true,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: Palette.moss,
    flatShading: true,
  });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treeCount);
  trunks.name = 'trees-trunks';
  canopies.name = 'trees-canopies';

  const dummy = new THREE.Object3D();
  const rng = mulberry32(seed);
  for (let i = 0; i < treeCount; i += 1) {
    const a = rng() * Math.PI * 2;
    const r = 2.8 + rng() * 4.5;
    const x = Math.cos(a) * r - 1.2;
    const z = Math.sin(a) * r + 0.5;
    // Keep trees off water / lava centers.
    if (Math.hypot(x - 4.6, z + 2.1) < 3.8 || Math.hypot(x + 5.2, z - 3.1) < 2.6) {
      dummy.position.set(0, -10, 0);
      dummy.scale.setScalar(0);
    } else {
      const s = 0.75 + rng() * 0.55;
      dummy.position.set(x, 0.55, z);
      dummy.scale.setScalar(s);
      dummy.rotation.y = rng() * Math.PI * 2;
    }
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.y += 0.95 * (dummy.scale.x || 1);
    dummy.updateMatrix();
    canopies.setMatrixAt(i, dummy.matrix);
  }
  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  group.add(trunks, canopies);

  // Instanced flowers.
  const flowerCount = 36;
  const flowerGeo = new THREE.ConeGeometry(0.12, 0.28, 5);
  const flowerMat = new THREE.MeshStandardMaterial({
    color: Palette.flowerPink,
    flatShading: true,
  });
  const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  flowers.name = 'flowers';
  for (let i = 0; i < flowerCount; i += 1) {
    const a = rng() * Math.PI * 2;
    const r = 1.2 + rng() * 4;
    dummy.position.set(Math.cos(a) * r - 1.5, 0.14, Math.sin(a) * r + 1.0);
    dummy.scale.setScalar(0.7 + rng() * 0.6);
    dummy.rotation.set(0, rng() * Math.PI, 0);
    dummy.updateMatrix();
    flowers.setMatrixAt(i, dummy.matrix);
  }
  flowers.instanceMatrix.needsUpdate = true;
  group.add(flowers);

  // Rock accents.
  const rockMat = new THREE.MeshStandardMaterial({
    color: Palette.rock,
    flatShading: true,
  });
  for (let i = 0; i < 6; i += 1) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25 + rng() * 0.2, 0), rockMat);
    const a = rng() * Math.PI * 2;
    rock.position.set(Math.cos(a) * 6.2, 0.15, Math.sin(a) * 6.2);
    rock.rotation.set(rng(), rng(), rng());
    group.add(rock);
  }

  // Cache base tree matrices so land-cover can hide instances without losing pose.
  const trunkBases: THREE.Matrix4[] = [];
  const canopyBases: THREE.Matrix4[] = [];
  for (let i = 0; i < treeCount; i += 1) {
    const tm = new THREE.Matrix4();
    const cm = new THREE.Matrix4();
    trunks.getMatrixAt(i, tm);
    canopies.getMatrixAt(i, cm);
    trunkBases.push(tm);
    canopyBases.push(cm);
  }
  const hideMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  const applyLandCover = (cover: LandCoverFractions) => {
    const waterScale = 0.65 + cover.water * 2.2;
    const lavaScale = 0.55 + cover.lava * 2.8;
    const dirtScale = 0.85 + cover.dirt * 0.6;
    const meadowScale = 0.7 + cover.meadow * 1.1;

    water.scale.set(waterScale, 1, waterScale);
    shore.scale.copy(water.scale);
    lava.scale.set(lavaScale, 1, lavaScale);
    ash.scale.copy(lava.scale);
    dirt.scale.setScalar(dirtScale);
    meadow.scale.setScalar(meadowScale);

    const showTrees = Math.round(
      treeCount * THREE.MathUtils.clamp(cover.forest * 2.2, 0.25, 1),
    );
    for (let i = 0; i < treeCount; i += 1) {
      if (i < showTrees) {
        trunks.setMatrixAt(i, trunkBases[i]!);
        canopies.setMatrixAt(i, canopyBases[i]!);
      } else {
        trunks.setMatrixAt(i, hideMatrix);
        canopies.setMatrixAt(i, hideMatrix);
      }
    }
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;

    canopyMat.color.setHex(cover.forest > 0.25 ? Palette.moss : Palette.leaf);
    flowerMat.color.setHex(cover.meadow > 0.2 ? Palette.flowerPink : Palette.flowerYellow);
  };

  const update = (time: number, reduceMotion: boolean) => {
    const waterMat = water.material as THREE.MeshStandardMaterial;
    const lavaMat = lava.material as THREE.MeshStandardMaterial;
    if (reduceMotion) {
      waterMat.opacity = 0.82;
      lavaMat.emissiveIntensity = 0.22;
      return;
    }
    waterMat.opacity = 0.76 + Math.sin(time * 1.4) * 0.07;
    lavaMat.emissiveIntensity = 0.22 + Math.sin(time * 2.8) * 0.12;
  };

  const dispose = () => {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mat = obj.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      }
    });
    group.clear();
  };

  return { group, applyLandCover, update, dispose };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
