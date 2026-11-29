import * as THREE from 'three';

import { loftedGeo } from './rigHelpers';
import {
  addPart,
  markRestRot,
  type ModelResourcePool,
  type RigDraft,
} from './rigTypes';

export type PelagicSpeciesId = 'dolphin' | 'shark';

export function buildPelagicSpecies(
  speciesId: PelagicSpeciesId,
  draft: RigDraft,
  pool: ModelResourcePool,
): void {
  const { bodyPivot, headPivot } = draft;
  const eyeGeo = pool.geo('eye', () => new THREE.OctahedronGeometry(0.032, 0));
  const darkMat = pool.mat(0x1b2126, 0.45);

  if (speciesId === 'dolphin') {
    const dorsalHex = 0x4e84a6;
    const flankHex = 0x8bb2ca;
    const bellyHex = 0xe6f0f6;
    const finHex = 0x386682;

    const torsoGeo = loftedGeo(pool, 'dolphin:loft', [
      [-0.34, 0.125, 0.13, 0.015],
      [-0.1, 0.165, 0.175, 0.025],
      [0.14, 0.175, 0.185, 0.03],
      [0.34, 0.145, 0.155, 0.02],
    ], 8, [0.03, 0.04]);
    addPart(bodyPivot, torsoGeo, pool.mat(dorsalHex, 0.46), [0, 0, 0], undefined, undefined, 'torso');
    addPart(bodyPivot, loftedGeo(pool, 'dolphin:belly', [
      [-0.28, 0.1, 0.065, -0.055],
      [0, 0.14, 0.085, -0.065],
      [0.3, 0.115, 0.07, -0.05],
    ], 6, [0.04, 0.04]), pool.mat(bellyHex, 0.46), [0, 0, 0]);
    const blazeGeo = pool.geo('dolphin:blaze', () => new THREE.OctahedronGeometry(0.09, 0));
    addPart(bodyPivot, blazeGeo, pool.mat(flankHex, 0.48), [-0.145, -0.01, -0.04], undefined, [0.32, 0.65, 2.4]);
    addPart(bodyPivot, blazeGeo, pool.mat(flankHex, 0.48), [0.145, -0.01, -0.04], undefined, [0.32, 0.65, 2.4]);

    headPivot.position.set(0, 0.02, 0.34);
    bodyPivot.add(headPivot);
    addPart(headPivot, loftedGeo(pool, 'dolphin:melon', [
      [-0.02, 0.145, 0.15, 0.01],
      [0.09, 0.125, 0.135, 0.02],
      [0.18, 0.075, 0.075, -0.005],
    ], 7, [0.02, 0.03]), pool.mat(dorsalHex, 0.46), [0, 0, 0]);
    addPart(headPivot, pool.geo('dolphin:rostrum', () => new THREE.ConeGeometry(0.052, 0.22, 6).rotateX(Math.PI / 2)), pool.mat(dorsalHex, 0.46), [0, -0.032, 0.24]);
    addPart(headPivot, pool.geo('dolphin:blowhole', () => new THREE.OctahedronGeometry(0.024, 0)), darkMat, [0, 0.145, 0.04], undefined, [1.1, 0.35, 0.8]);
    addPart(headPivot, eyeGeo, darkMat, [-0.122, 0.008, 0.085]);
    addPart(headPivot, eyeGeo, darkMat, [0.122, 0.008, 0.085]);

    const jaw = new THREE.Group();
    jaw.name = 'jawPivot';
    jaw.position.set(0, -0.045, 0.12);
    markRestRot(jaw);
    addPart(jaw, pool.geo('dolphin:jaw', () => new THREE.ConeGeometry(0.044, 0.21, 5).rotateX(Math.PI / 2)), pool.mat(bellyHex, 0.48), [0, -0.008, 0.12]);
    headPivot.add(jaw);
    draft.jawPivot = jaw;

    draft.dorsalFin = addPart(bodyPivot, pool.geo('dolphin:dorsal', () => new THREE.ConeGeometry(0.115, 0.3, 4)), pool.mat(finHex, 0.48), [0, 0.245, -0.04], [-0.42, 0, 0], [0.26, 1, 1.25], 'dorsalFin');

    const flipGeo = pool.geo('dolphin:flip', () => new THREE.ConeGeometry(0.088, 0.32, 4));
    for (const s of [-1, 1] as const) {
      const fin = new THREE.Group();
      fin.name = s < 0 ? 'finL' : 'finR';
      fin.position.set(s * 0.145, -0.06, 0.18);
      markRestRot(fin);
      addPart(fin, flipGeo, pool.mat(finHex, 0.48), [s * 0.115, -0.05, -0.04], [-0.36, 0, -s * 1.18], [0.28, 1, 1.05]);
      bodyPivot.add(fin);
      if (s < 0) draft.finL = fin;
      else draft.finR = fin;
    }

    const tail = new THREE.Group();
    tail.name = 'tailPivot';
    tail.position.set(0, 0.01, -0.34);
    markRestRot(tail);
    addPart(tail, loftedGeo(pool, 'dolphin:stock', [[-0.34, 0.045, 0.065], [-0.16, 0.085, 0.105], [0, 0.12, 0.125]], 6, [0.02, 0.02]), pool.mat(dorsalHex, 0.46), [0, 0, 0]);
    const tip = new THREE.Group();
    tip.name = 'tailTipPivot';
    tip.position.set(0, 0, -0.34);
    markRestRot(tip);
    const flukeGeo = pool.geo('dolphin:fluke', () => new THREE.ConeGeometry(0.105, 0.3, 4));
    addPart(tip, flukeGeo, pool.mat(finHex, 0.48), [-0.135, 0, -0.06], [-0.3, 0.46, Math.PI / 2], [0.22, 1, 1.05]);
    addPart(tip, flukeGeo, pool.mat(finHex, 0.48), [0.135, 0, -0.06], [-0.3, -0.46, -Math.PI / 2], [0.22, 1, 1.05]);
    tail.add(tip);
    bodyPivot.add(tail);
    draft.tailPivot = tail;
    draft.tailTipPivot = tip;
    return;
  }

  const slateHex = 0x435968;
  const whiteBelly = 0xe6eef2;
  const finHex = 0x334552;
  const ivory = 0xf7f5ee;

  const sharkTorso = loftedGeo(pool, 'shark:loft', [
    [-0.38, 0.135, 0.135, 0.02],
    [-0.1, 0.185, 0.185, 0.03],
    [0.16, 0.205, 0.195, 0.03],
    [0.4, 0.165, 0.15, 0.02],
  ], 7, [0.03, 0.03]);
  addPart(bodyPivot, sharkTorso, pool.mat(slateHex, 0.52), [0, 0, 0], undefined, undefined, 'torso');
  addPart(bodyPivot, loftedGeo(pool, 'shark:belly', [
    [-0.32, 0.11, 0.065, -0.06],
    [0.04, 0.165, 0.085, -0.075],
    [0.36, 0.13, 0.065, -0.055],
  ], 6, [0.04, 0.04]), pool.mat(whiteBelly, 0.52), [0, 0, 0]);

  const gillGeo = pool.geo('shark:gill', () => new THREE.BoxGeometry(0.016, 0.085, 0.016));
  for (const gz of [0.22, 0.27, 0.32]) {
    addPart(bodyPivot, gillGeo, darkMat, [-0.175, 0.01, gz]);
    addPart(bodyPivot, gillGeo, darkMat, [0.175, 0.01, gz]);
  }

  headPivot.position.set(0, 0.02, 0.4);
  bodyPivot.add(headPivot);
  addPart(headPivot, loftedGeo(pool, 'shark:snout', [
    [0, 0.165, 0.135, 0.01],
    [0.16, 0.125, 0.09, 0.015],
    [0.34, 0.045, 0.035, 0.02],
  ], 6, [0.02, 0.04]), pool.mat(slateHex, 0.52), [0, 0, 0]);
  addPart(headPivot, eyeGeo, darkMat, [-0.128, 0.038, 0.1]);
  addPart(headPivot, eyeGeo, darkMat, [0.128, 0.038, 0.1]);

  const jaw = new THREE.Group();
  jaw.name = 'jawPivot';
  jaw.position.set(0, -0.052, 0.02);
  markRestRot(jaw);
  addPart(jaw, pool.geo('shark:jaw', () => new THREE.ConeGeometry(0.125, 0.25, 5).rotateX(Math.PI / 2)), pool.mat(whiteBelly, 0.52), [0, 0, 0.11], undefined, [0.95, 0.48, 1]);
  const toothGeo = pool.geo('shark:tooth', () => new THREE.ConeGeometry(0.016, 0.042, 3));
  for (const tx of [-0.055, 0, 0.055]) {
    addPart(jaw, toothGeo, pool.mat(ivory, 0.45), [tx, 0.025, 0.14]);
  }
  headPivot.add(jaw);
  draft.jawPivot = jaw;

  draft.dorsalFin = addPart(bodyPivot, pool.geo('shark:dorsal1', () => new THREE.ConeGeometry(0.145, 0.4, 4)), pool.mat(finHex, 0.52), [0, 0.315, -0.01], [-0.26, 0, 0], [0.22, 1, 1.28], 'dorsalFin');
  addPart(bodyPivot, pool.geo('shark:dorsal2', () => new THREE.ConeGeometry(0.06, 0.14, 4)), pool.mat(finHex, 0.52), [0, 0.145, -0.28], [-0.35, 0, 0], [0.22, 1, 1.1]);

  const pectGeo = pool.geo('shark:pect', () => new THREE.ConeGeometry(0.125, 0.4, 4));
  const pelvGeo = pool.geo('shark:pelv', () => new THREE.ConeGeometry(0.055, 0.14, 3));
  for (const s of [-1, 1] as const) {
    const fin = new THREE.Group();
    fin.name = s < 0 ? 'finL' : 'finR';
    fin.position.set(s * 0.165, -0.06, 0.16);
    markRestRot(fin);
    addPart(fin, pectGeo, pool.mat(finHex, 0.52), [s * 0.155, -0.04, -0.05], [-0.26, 0, -s * 1.28], [0.24, 1, 1]);
    bodyPivot.add(fin);
    addPart(bodyPivot, pelvGeo, pool.mat(finHex, 0.52), [s * 0.11, -0.1, -0.18], [-0.3, 0, -s * 1.1], [0.24, 1, 1]);
    if (s < 0) draft.finL = fin;
    else draft.finR = fin;
  }

  const tail = new THREE.Group();
  tail.name = 'tailPivot';
  tail.position.set(0, 0.02, -0.38);
  markRestRot(tail);
  addPart(tail, loftedGeo(pool, 'shark:stock', [[-0.36, 0.065, 0.075], [-0.16, 0.105, 0.11], [0, 0.135, 0.135]], 6, [0.02, 0.02]), pool.mat(slateHex, 0.52), [0, 0, 0]);
  const tip = new THREE.Group();
  tip.name = 'tailTipPivot';
  tip.position.set(0, 0, -0.35);
  markRestRot(tip);
  addPart(tip, pool.geo('shark:caudalTop', () => new THREE.ConeGeometry(0.105, 0.38, 4)), pool.mat(finHex, 0.52), [0, 0.145, -0.115], [-0.74, 0, 0], [0.22, 1, 1.05]);
  addPart(tip, pool.geo('shark:caudalBot', () => new THREE.ConeGeometry(0.078, 0.23, 4)), pool.mat(finHex, 0.52), [0, -0.095, -0.07], [-2.36, 0, 0], [0.22, 1, 1]);
  tail.add(tip);
  bodyPivot.add(tail);
  draft.tailPivot = tail;
  draft.tailTipPivot = tip;
}
