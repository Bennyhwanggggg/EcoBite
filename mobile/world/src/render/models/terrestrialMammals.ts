import * as THREE from 'three';

import { addEars, addPair, addPivot, attachQuadLimbs, loftedGeo } from './rigHelpers';
import { addPart, type ModelResourcePool, type RigDraft } from './rigTypes';

export type TerrestrialMammalId = 'rabbit' | 'deer' | 'fox' | 'wolf' | 'bear';

export function buildTerrestrialMammal(
  speciesId: TerrestrialMammalId,
  draft: RigDraft,
  pool: ModelResourcePool,
  variantSeed: number,
): void {
  const { bodyPivot, headPivot } = draft;
  const eyeGeo = pool.geo('eye', () => new THREE.OctahedronGeometry(0.032, 0));
  const noseGeo = pool.geo('mNose', () => new THREE.DodecahedronGeometry(0.034, 0));
  const darkMat = pool.mat(0x1e2224, 0.48);

  if (speciesId === 'rabbit') {
    const v = Math.abs(variantSeed) % 3;
    const coat = v === 1 ? 0xf1ede4 : v === 2 ? 0xb9936f : 0xcbb292;
    const belly = 0xf7f4ed;
    const pink = 0xe39c96;
    bodyPivot.position.y = 0.28;

    addPart(bodyPivot, loftedGeo(pool, 'rabbit:loft', [[-0.24, 0.16, 0.17, 0.04], [-0.08, 0.19, 0.21, 0.06], [0.08, 0.15, 0.16, 0.03], [0.2, 0.12, 0.13, 0.02]], 7, [0.06, 0.05]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
    addPart(bodyPivot, pool.geo('rab:belly', () => new THREE.OctahedronGeometry(0.15, 0)), pool.mat(belly), [0, -0.05, 0.08], undefined, [0.8, 0.65, 1.35]);
    addPair(bodyPivot, pool.geo('rab:haunch', () => new THREE.DodecahedronGeometry(0.12, 0)), pool.mat(coat), [0.11, 0.02, -0.12], [0.25, 0, 0], [0.72, 0.95, 1.25]);

    headPivot.position.set(0, 0.16, 0.22);
    bodyPivot.add(headPivot);
    addPart(headPivot, loftedGeo(pool, 'rab:skull', [[-0.06, 0.1, 0.1, 0.01], [0.05, 0.11, 0.1, 0.01], [0.15, 0.065, 0.065, -0.01]], 6, [0.04, 0.04]), pool.mat(coat), [0, 0, 0]);
    addPair(headPivot, pool.geo('rab:cheek', () => new THREE.DodecahedronGeometry(0.062, 0)), pool.mat(belly), [0.065, -0.025, 0.08], undefined, [0.9, 0.78, 1.1]);
    addPart(headPivot, noseGeo, pool.mat(pink, 0.6), [0, -0.005, 0.19], undefined, [0.9, 0.75, 0.8]);
    addPair(headPivot, eyeGeo, darkMat, [0.088, 0.032, 0.075]);

    const earOut = pool.geo('rab:earO', () => new THREE.ConeGeometry(0.046, 0.29, 5));
    const earIn = pool.geo('rab:earI', () => new THREE.ConeGeometry(0.026, 0.21, 4));
    addEars(draft, earOut, earIn, pool.mat(coat), pool.mat(pink), [0.055, 0.095, -0.01], [-0.18, 0, 0.18], [[0, 0.13, 0], [0, 0.12, 0.018]]);

    draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, 0.05, -0.28]);
    addPart(draft.tailPivot, pool.geo('rab:tail', () => new THREE.IcosahedronGeometry(0.085, 0)), pool.mat(0xfaf8f4), [0, 0.01, -0.04]);
    attachQuadLimbs(draft, pool, [coat, coat, belly], [0.24, 0.27, 0.04, 0.055], 'paw', [0.085, -0.04, 0.14], [0.11, -0.01, -0.14]);
    return;
  }

  if (speciesId === 'deer') {
    const [coat, cream, spots, antlerHex] = [0xb47b49, 0xe4d0b2, 0xf5ecdc, 0xe2cfb0];
    bodyPivot.position.y = 0.64;

    addPart(bodyPivot, loftedGeo(pool, 'deer:loft', [[-0.31, 0.15, 0.17, 0.05], [-0.12, 0.155, 0.175, 0.04], [0.1, 0.165, 0.2, 0.03], [0.28, 0.145, 0.185, 0.03]], 7, [0.06, 0.07]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
    addPart(bodyPivot, pool.geo('deer:brisket', () => new THREE.DodecahedronGeometry(0.16, 0)), pool.mat(cream), [0, -0.04, 0.24], undefined, [0.76, 0.92, 0.95]);
    addPart(bodyPivot, pool.geo('deer:rump', () => new THREE.OctahedronGeometry(0.12, 0)), pool.mat(spots), [0, 0.03, -0.32], undefined, [0.85, 0.9, 0.55]);
    const spotGeo = pool.geo('deer:spot', () => new THREE.OctahedronGeometry(0.036, 0));
    for (const sz of [0.05, -0.09, -0.22]) {
      addPair(bodyPivot, spotGeo, pool.mat(spots), [0.12, 0.16, sz], undefined, [0.95, 0.38, 1.3]);
    }

    const neck = addPivot(bodyPivot, 'neckPivot', [0, 0.11, 0.27], 0.32);
    draft.neckPivot = neck;
    addPart(neck, loftedGeo(pool, 'deer:neck', [[0, 0.11, 0.12], [0.19, 0.09, 0.1], [0.36, 0.075, 0.082]], 6, [0.03, 0.03]), pool.mat(coat), [0, 0, 0], [-Math.PI / 2, 0, 0]);
    addPart(neck, pool.geo('deer:throat', () => new THREE.CylinderGeometry(0.05, 0.075, 0.34, 4)), pool.mat(cream), [0, 0.17, 0.055]);

    headPivot.position.set(0, 0.35, 0.03);
    headPivot.rotation.x = -0.28;
    neck.add(headPivot);
    addPart(headPivot, loftedGeo(pool, 'deer:head', [[-0.04, 0.095, 0.095, 0.02], [0.08, 0.085, 0.085, 0.01], [0.24, 0.046, 0.048, -0.01]], 6, [0.05, 0.04]), pool.mat(coat), [0, 0, 0]);
    addPart(headPivot, noseGeo, darkMat, [0, -0.01, 0.28]);
    addPair(headPivot, eyeGeo, darkMat, [0.084, 0.035, 0.07]);
    addEars(draft, pool.geo('deer:earO', () => new THREE.ConeGeometry(0.046, 0.19, 4)), pool.geo('deer:earI', () => new THREE.ConeGeometry(0.028, 0.14, 3)), pool.mat(coat), pool.mat(cream), [0.085, 0.075, -0.02], [-0.18, 0, 0.78], [[0, 0.08, 0], [0, 0.075, 0.015]]);

    const beamGeo = pool.geo('deer:beam', () => new THREE.CylinderGeometry(0.015, 0.028, 0.34, 5));
    const tineGeo = pool.geo('deer:tine', () => new THREE.ConeGeometry(0.017, 0.16, 4));
    for (const s of [-1, 1] as const) {
      const ant = addPivot(headPivot, s < 0 ? 'antlerL' : 'antlerR', [s * 0.052, 0.1, 0]);
      ant.rotation.set(-0.2, 0, -s * 0.34);
      addPart(ant, beamGeo, pool.mat(antlerHex, 0.7), [0, 0.16, 0]);
      addPart(ant, tineGeo, pool.mat(antlerHex, 0.7), [0, 0.1, 0.065], [0.72, 0, 0]);
      addPart(ant, tineGeo, pool.mat(antlerHex, 0.7), [s * 0.048, 0.23, -0.01], [-0.15, 0, -s * 0.58]);
      addPart(ant, tineGeo, pool.mat(antlerHex, 0.7), [-s * 0.028, 0.31, 0.025], [0.28, 0, s * 0.32]);
      addPart(ant, tineGeo, pool.mat(antlerHex, 0.7), [s * 0.032, 0.33, -0.02], [-0.22, 0, -s * 0.28]);
    }

    draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, 0.11, -0.34]);
    addPart(draft.tailPivot, pool.geo('deer:tailT', () => new THREE.ConeGeometry(0.052, 0.17, 4)), pool.mat(coat), [0, 0.01, -0.06], [-0.95, 0, 0]);
    addPart(draft.tailPivot, pool.geo('deer:tailU', () => new THREE.ConeGeometry(0.044, 0.15, 4)), pool.mat(spots), [0, -0.01, -0.06], [-0.95, 0, 0]);
    attachQuadLimbs(draft, pool, [coat, cream, 0x33261f], [0.62, 0.64, 0.046, 0.054], 'hoof', [0.115, -0.02, 0.23], [0.125, 0, -0.23]);
    return;
  }

  if (speciesId === 'fox' || speciesId === 'wolf') {
    const isWolf = speciesId === 'wolf';
    const [coat, ruff, dark] = isWolf ? [0x6b737c, 0xa7b0b8, 0x454c54] : [0xd66027, 0xf6f1e8, 0x292220];
    const k = isWolf ? 1.15 : 1;
    bodyPivot.position.y = isWolf ? 0.48 : 0.36;

    addPart(bodyPivot, loftedGeo(pool, `${speciesId}:loft`, [[-0.27 * k, 0.115 * k, 0.13 * k, 0.04], [-0.08 * k, 0.11 * k, 0.125 * k, 0.03], [0.12 * k, 0.145 * k, 0.165 * k, 0.04], [0.25 * k, 0.13 * k, 0.15 * k, 0.03]], 7, [0.05, 0.06]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
    addPart(bodyPivot, pool.geo(`${speciesId}:ruff`, () => new THREE.DodecahedronGeometry(isWolf ? 0.19 : 0.14, 0)), pool.mat(ruff), [0, 0.01, 0.2 * k], undefined, [0.88, 1.04, 0.92]);
    if (isWolf) {
      addPart(bodyPivot, loftedGeo(pool, 'wolf:cape', [[-0.22, 0.13, 0.05, 0.14], [0.02, 0.15, 0.06, 0.15], [0.22, 0.16, 0.065, 0.16]], 5, [0.04, 0.04]), pool.mat(dark), [0, 0, 0]);
    }

    const neck = addPivot(bodyPivot, 'neckPivot', [0, 0.09, 0.23 * k], 0.24);
    draft.neckPivot = neck;
    addPart(neck, pool.geo(`${speciesId}:neck`, () => new THREE.CylinderGeometry(0.085 * k, 0.115 * k, 0.18 * k, 6)), pool.mat(coat), [0, 0.08, 0]);

    headPivot.position.set(0, 0.15 * k, 0.04);
    headPivot.rotation.x = -0.22;
    neck.add(headPivot);
    addPart(headPivot, loftedGeo(pool, `${speciesId}:skull`, [[-0.05, 0.11 * k, 0.1 * k, 0.02], [0.07, 0.105 * k, 0.095 * k, 0.01], [0.22 * k, 0.045 * k, 0.048 * k, -0.01]], 6, [0.04, 0.04]), pool.mat(coat), [0, 0, 0]);
    addPair(headPivot, pool.geo(`${speciesId}:cheek`, () => new THREE.OctahedronGeometry(0.082 * k, 0)), pool.mat(ruff), [0.075 * k, -0.02, 0.04], undefined, [0.95, 0.65, 0.9]);
    addPart(headPivot, noseGeo, darkMat, [0, -0.01, 0.26 * k]);
    addPair(headPivot, eyeGeo, isWolf ? pool.mat(0xe8ba46, 0.38) : darkMat, [0.078 * k, 0.038, 0.08]);

    if (isWolf) {
      draft.jawPivot = addPivot(headPivot, 'jawPivot', [0, -0.038, 0.07]);
      addPart(draft.jawPivot, pool.geo('wolf:jaw', () => new THREE.ConeGeometry(0.048, 0.19, 4).rotateX(Math.PI / 2)), pool.mat(ruff), [0, 0, 0.1]);
    }
    addEars(draft, pool.geo(`${speciesId}:earO`, () => new THREE.ConeGeometry(0.052, 0.155, 4)), pool.geo(`${speciesId}:earI`, () => new THREE.ConeGeometry(0.03, 0.11, 3)), pool.mat(dark), pool.mat(ruff), [0.075 * k, 0.095, -0.01], [0.08, 0, 0.2], [[0, 0.065, 0], [0, 0.06, 0.016]]);

    const tail = addPivot(bodyPivot, 'tailPivot', [0, 0.05, -0.29 * k]);
    addPart(tail, loftedGeo(pool, `${speciesId}:tail1`, [[-0.24, 0.085, 0.085, -0.06], [-0.1, 0.095, 0.095, -0.02], [0, 0.06, 0.06, 0]], 6, [0.02, 0.02]), pool.mat(coat), [0, 0, 0]);
    const tip = addPivot(tail, 'tailTipPivot', [0, -0.06, -0.24]);
    addPart(tip, pool.geo(`${speciesId}:tail2`, () => new THREE.ConeGeometry(0.082, 0.22, 5).rotateX(-Math.PI * 0.62)), pool.mat(isWolf ? dark : ruff), [0, -0.05, -0.08]);
    draft.tailPivot = tail;
    draft.tailTipPivot = tip;

    attachQuadLimbs(draft, pool, [coat, isWolf ? ruff : dark, dark], [isWolf ? 0.46 : 0.34, isWolf ? 0.47 : 0.35, isWolf ? 0.048 : 0.038, isWolf ? 0.052 : 0.042], 'paw', [0.1 * k, -0.02, 0.19 * k], [0.11 * k, -0.01, -0.2 * k]);
    return;
  }

  const [coat, darkFur, muzzle] = [0x543a28, 0x382519, 0xa38262];
  bodyPivot.position.y = 0.52;

  addPart(bodyPivot, loftedGeo(pool, 'bear:loft', [[-0.36, 0.25, 0.25, 0.04], [-0.12, 0.29, 0.28, 0.06], [0.14, 0.28, 0.29, 0.07], [0.32, 0.22, 0.23, 0.04]], 8, [0.08, 0.07]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
  addPart(bodyPivot, pool.geo('bear:hump', () => new THREE.DodecahedronGeometry(0.22, 0)), pool.mat(darkFur), [0, 0.2, 0.17], undefined, [0.96, 0.72, 0.95]);

  const neck = addPivot(bodyPivot, 'neckPivot', [0, 0.11, 0.32]);
  draft.neckPivot = neck;
  addPart(neck, pool.geo('bear:neck', () => new THREE.DodecahedronGeometry(0.18, 0)), pool.mat(coat), [0, 0.02, 0.04], undefined, [1.02, 0.95, 0.85]);

  headPivot.position.set(0, 0.04, 0.1);
  neck.add(headPivot);
  addPart(headPivot, loftedGeo(pool, 'bear:skull', [[-0.05, 0.16, 0.15, 0.02], [0.08, 0.15, 0.14, 0.01], [0.18, 0.095, 0.085, -0.01]], 7, [0.05, 0.03]), pool.mat(coat), [0, 0, 0]);
  addPart(headPivot, pool.geo('bear:snout', () => new THREE.CylinderGeometry(0.068, 0.092, 0.15, 6).rotateX(Math.PI / 2)), pool.mat(muzzle), [0, -0.018, 0.2]);
  addPart(headPivot, noseGeo, darkMat, [0, 0.005, 0.28], undefined, [1.25, 1.0, 0.9]);
  addPair(headPivot, eyeGeo, darkMat, [0.105, 0.05, 0.11]);

  draft.jawPivot = addPivot(headPivot, 'jawPivot', [0, -0.065, 0.1]);
  addPart(draft.jawPivot, pool.geo('bear:jaw', () => new THREE.BoxGeometry(0.11, 0.048, 0.15)), pool.mat(darkFur), [0, 0, 0.07]);

  const [eL, eR] = addPair(headPivot, pool.geo('bear:ear', () => new THREE.DodecahedronGeometry(0.052, 0)), pool.mat(darkFur), [0.135, 0.14, 0.01], undefined, [1, 1, 0.58]);
  eL.name = 'earL';
  eR.name = 'earR';
  draft.earL = eL;
  draft.earR = eR;

  draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, 0.08, -0.43]);
  addPart(draft.tailPivot, pool.geo('bear:tail', () => new THREE.DodecahedronGeometry(0.068, 0)), pool.mat(darkFur), [0, 0, -0.03]);
  attachQuadLimbs(draft, pool, [coat, darkFur, darkFur], [0.48, 0.48, 0.082, 0.088], 'claw', [0.18, -0.04, 0.23], [0.19, -0.03, -0.24]);
}
