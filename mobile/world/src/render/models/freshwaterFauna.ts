import * as THREE from 'three';

import { addPair, addPivot, attachSprawledLimbs, loftedGeo } from './rigHelpers';
import { addPart, type ModelResourcePool, type RigDraft } from './rigTypes';

export type FreshwaterSpeciesId = 'fish' | 'frog' | 'turtle' | 'crocodile';

export function buildFreshwaterSpecies(
  speciesId: FreshwaterSpeciesId,
  draft: RigDraft,
  pool: ModelResourcePool,
  variantSeed: number,
): void {
  const { bodyPivot, headPivot } = draft;
  const eyeGeo = pool.geo('eye', () => new THREE.OctahedronGeometry(0.032, 0));
  const darkMat = pool.mat(0x1e2224, 0.48);

  if (speciesId === 'fish') {
    const isCoral = Math.abs(variantSeed) % 2 === 1;
    const [dorsalHex, stripeHex, finHex] = isCoral ? [0xe07858, 0xf6c96b, 0xf0a848] : [0x2d8eb2, 0x76d4e6, 0x1c5d78];

    addPart(bodyPivot, loftedGeo(pool, 'fish:loft', [[-0.24, 0.055, 0.085, 0.01], [-0.1, 0.095, 0.155, 0.015], [0.06, 0.115, 0.175, 0.015], [0.2, 0.09, 0.135, 0.01]], 6, [0.03, 0.04]), pool.mat(dorsalHex, 0.52), [0, 0, 0], undefined, undefined, 'torso');
    addPart(bodyPivot, pool.geo('fish:belly', () => new THREE.OctahedronGeometry(0.16, 0)), pool.mat(0xe2f2f6, 0.52), [0, -0.065, 0.02], undefined, [0.5, 0.48, 1.42]);
    addPair(bodyPivot, pool.geo('fish:stripe', () => new THREE.BoxGeometry(0.02, 0.028, 0.36)), pool.mat(stripeHex, 0.45), [0.1, 0.02, 0]);

    headPivot.position.set(0, 0.005, 0.21);
    bodyPivot.add(headPivot);
    addPart(headPivot, loftedGeo(pool, 'fish:head', [[0, 0.088, 0.125], [0.1, 0.065, 0.09], [0.19, 0.032, 0.042]], 6, [0.02, 0.03]), pool.mat(dorsalHex, 0.52), [0, 0, 0]);
    addPair(headPivot, pool.geo('fish:gill', () => new THREE.OctahedronGeometry(0.055, 0)), pool.mat(stripeHex, 0.5), [0.072, -0.005, 0.03], undefined, [0.3, 1.15, 0.85]);
    addPair(headPivot, eyeGeo, darkMat, [0.068, 0.028, 0.09]);

    draft.dorsalFin = addPart(bodyPivot, pool.geo('fish:dorsal', () => new THREE.ConeGeometry(0.095, 0.24, 4)), pool.mat(finHex, 0.58), [0, 0.22, -0.02], [-0.42, 0, 0], [0.26, 1, 1.35], 'dorsalFin');
    addPart(bodyPivot, pool.geo('fish:adipose', () => new THREE.ConeGeometry(0.045, 0.1, 3)), pool.mat(finHex, 0.58), [0, 0.12, -0.19], [-0.5, 0, 0], [0.25, 1, 1]);
    addPart(bodyPivot, pool.geo('fish:anal', () => new THREE.ConeGeometry(0.055, 0.13, 3)), pool.mat(finHex, 0.58), [0, -0.13, -0.15], [-2.55, 0, 0], [0.25, 1, 1]);

    const pectGeo = pool.geo('fish:pect', () => new THREE.ConeGeometry(0.072, 0.2, 4));
    for (const s of [-1, 1] as const) {
      const fin = addPivot(bodyPivot, s < 0 ? 'finL' : 'finR', [s * 0.095, -0.045, 0.11]);
      addPart(fin, pectGeo, pool.mat(finHex, 0.58), [s * 0.075, -0.02, -0.02], [-0.32, 0, -s * 1.18], [0.28, 1, 1.1]);
      if (s < 0) draft.finL = fin;
      else draft.finR = fin;
    }

    const tail = addPivot(bodyPivot, 'tailPivot', [0, 0.01, -0.24]);
    addPart(tail, pool.geo('fish:peduncle', () => new THREE.ConeGeometry(0.08, 0.18, 5).rotateX(-Math.PI / 2)), pool.mat(dorsalHex, 0.52), [0, 0, -0.07], undefined, [0.58, 0.85, 1]);
    const tip = addPivot(tail, 'tailTipPivot', [0, 0, -0.15]);
    const lobeGeo = pool.geo('fish:caudal', () => new THREE.ConeGeometry(0.078, 0.26, 4));
    addPart(tip, lobeGeo, pool.mat(finHex, 0.58), [0, 0.095, -0.09], [-0.92, 0, 0], [0.24, 1, 1.1]);
    addPart(tip, lobeGeo, pool.mat(finHex, 0.58), [0, -0.095, -0.09], [-2.22, 0, 0], [0.24, 1, 1.1]);
    draft.tailPivot = tail;
    draft.tailTipPivot = tip;
    return;
  }

  if (speciesId === 'frog') {
    const [green, olive, throat] = [0x52a644, 0x34732f, 0xd4e882];
    bodyPivot.position.y = 0.16;

    addPart(bodyPivot, loftedGeo(pool, 'frog:loft', [[-0.18, 0.14, 0.11, -0.02], [-0.04, 0.185, 0.145, 0.03], [0.12, 0.175, 0.135, 0.06]], 7, [0.05, 0.04]), pool.mat(green, 0.62), [0, 0, 0], undefined, undefined, 'torso');
    addPart(bodyPivot, pool.geo('frog:belly', () => new THREE.OctahedronGeometry(0.15, 0)), pool.mat(throat, 0.68), [0, -0.03, 0.01], [-0.28, 0, 0], [1.0, 0.55, 1.15]);
    addPair(bodyPivot, pool.geo('frog:ridge', () => new THREE.BoxGeometry(0.024, 0.026, 0.26)), pool.mat(olive, 0.65), [0.12, 0.12, -0.02], [-0.28, 0, 0]);
    const spotGeo = pool.geo('frog:spot', () => new THREE.OctahedronGeometry(0.048, 0));
    addPart(bodyPivot, spotGeo, pool.mat(olive), [0, 0.16, -0.03], undefined, [1.0, 0.35, 1.2]);
    addPair(bodyPivot, spotGeo, pool.mat(olive), [0.07, 0.13, -0.11], undefined, [0.85, 0.35, 1]);

    headPivot.position.set(0, 0.09, 0.14);
    bodyPivot.add(headPivot);
    addPart(headPivot, loftedGeo(pool, 'frog:head', [[-0.02, 0.16, 0.095, 0.01], [0.09, 0.14, 0.08, 0], [0.2, 0.075, 0.045, -0.01]], 6, [0.03, 0.04]), pool.mat(green, 0.62), [0, 0, 0]);
    draft.jawPivot = addPivot(headPivot, 'jawPivot', [0, -0.045, 0.07]);
    addPart(draft.jawPivot, pool.geo('frog:sac', () => new THREE.IcosahedronGeometry(0.105, 0)), pool.mat(throat, 0.62), [0, 0, 0.02], undefined, [1.05, 0.68, 0.98]);
    addPair(headPivot, pool.geo('frog:dome', () => new THREE.DodecahedronGeometry(0.056, 0)), pool.mat(0xe8c042, 0.36), [0.11, 0.085, 0.06]);
    addPair(headPivot, eyeGeo, darkMat, [0.135, 0.095, 0.085], undefined, [0.8, 0.65, 1.2]);

    const fArmGeo = pool.geo('frog:arm', () => new THREE.CylinderGeometry(0.028, 0.038, 0.12, 5).rotateX(Math.PI));
    const fHandGeo = pool.geo('frog:hand', () => new THREE.BoxGeometry(0.085, 0.024, 0.1));
    const thighGeo = pool.geo('frog:thigh', () => new THREE.DodecahedronGeometry(0.11, 0));
    const calfGeo = pool.geo('frog:calf', () => new THREE.CylinderGeometry(0.036, 0.055, 0.16, 5));
    const webGeo = pool.geo('frog:web', () => new THREE.ConeGeometry(0.08, 0.22, 4).rotateX(Math.PI / 2));
    attachSprawledLimbs(draft, 0.14, 0.155, 0.01, 0.13, -0.13, (isFront, s, leg, shin) => {
      if (isFront) {
        addPart(leg, fArmGeo, pool.mat(green), [0, -0.055, 0.01], [0, 0, -s * 0.15]);
        shin.position.set(0, -0.11, 0.02);
        addPart(shin, fArmGeo, pool.mat(throat), [0, -0.045, 0.02], [-0.35, 0, 0], [0.85, 0.8, 0.85]);
        addPart(shin, fHandGeo, pool.mat(throat), [0, -0.08, 0.055]);
      } else {
        addPart(leg, thighGeo, pool.mat(green), [s * 0.045, 0, 0.05], [0.42, s * 0.2, -s * 0.28], [0.78, 0.86, 1.42]);
        shin.position.set(s * 0.075, -0.03, 0.12);
        addPart(shin, calfGeo, pool.mat(green), [0, -0.055, -0.06], [0.95, 0, 0]);
        addPart(shin, webGeo, pool.mat(throat), [0, -0.135, 0.02], undefined, [1.1, 0.28, 1]);
      }
    });
    return;
  }

  if (speciesId === 'turtle') {
    const [carapace, scuteHex, rim, plastron, skin] = [0x3a6d45, 0x2c5635, 0x8e7248, 0xd6c79e, 0x5d8c59];
    bodyPivot.position.y = 0.16;

    addPart(bodyPivot, loftedGeo(pool, 'turtle:shell', [[-0.29, 0.22, 0.11, 0.03], [-0.12, 0.29, 0.17, 0.06], [0.12, 0.28, 0.165, 0.06], [0.28, 0.21, 0.105, 0.03]], 8, [0.05, 0.05]), pool.mat(carapace, 0.7), [0, 0, 0], undefined, undefined, 'shell');
    const plateGeo = pool.geo('turtle:plate', () => new THREE.CylinderGeometry(0.085, 0.105, 0.035, 6));
    for (const [px, py, pz] of [[0, 0.22, 0], [0, 0.195, 0.14], [0, 0.195, -0.14], [-0.14, 0.17, 0], [0.14, 0.17, 0]] as const) {
      addPart(bodyPivot, plateGeo, pool.mat(scuteHex, 0.74), [px, py, pz]);
    }
    addPart(bodyPivot, pool.geo('turtle:rim', () => new THREE.CylinderGeometry(0.3, 0.32, 0.055, 8)), pool.mat(rim, 0.8), [0, 0.015, 0], undefined, [1.0, 1, 1.18]);
    addPart(bodyPivot, pool.geo('turtle:plastron', () => new THREE.CylinderGeometry(0.25, 0.24, 0.048, 8)), pool.mat(plastron, 0.84), [0, -0.03, 0], undefined, [0.95, 1, 1.14]);

    draft.neckPivot = addPivot(bodyPivot, 'neckPivot', [0, 0.015, 0.3]);
    addPart(draft.neckPivot, pool.geo('turtle:neck', () => new THREE.CylinderGeometry(0.052, 0.068, 0.13, 6).rotateX(Math.PI / 2)), pool.mat(skin), [0, 0, 0.05]);
    headPivot.position.set(0, 0.015, 0.1);
    draft.neckPivot.add(headPivot);
    addPart(headPivot, loftedGeo(pool, 'turtle:head', [[-0.03, 0.072, 0.068, 0.01], [0.06, 0.074, 0.07, 0.01], [0.14, 0.042, 0.042, -0.01]], 6, [0.03, 0.03]), pool.mat(skin), [0, 0, 0]);
    addPart(headPivot, pool.geo('turtle:beak', () => new THREE.ConeGeometry(0.036, 0.07, 4).rotateX(Math.PI * 0.62)), pool.mat(rim, 0.65), [0, -0.015, 0.16]);
    addPair(headPivot, eyeGeo, darkMat, [0.062, 0.032, 0.075]);

    draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, 0, -0.34]);
    addPart(draft.tailPivot, pool.geo('turtle:tail', () => new THREE.ConeGeometry(0.042, 0.14, 4).rotateX(-Math.PI / 2)), pool.mat(skin), [0, 0, -0.06]);

    const flipGeo = pool.geo('turtle:flip', () => new THREE.BoxGeometry(0.2, 0.044, 0.11));
    const clawGeo = pool.geo('turtle:claw', () => new THREE.ConeGeometry(0.016, 0.055, 3).rotateX(Math.PI / 2));
    attachSprawledLimbs(draft, 0.22, 0.2, -0.04, 0.18, -0.18, (isFront, s, _leg, shin) => {
      addPart(shin, flipGeo, pool.mat(skin), [s * 0.08, -0.04, isFront ? 0.02 : -0.02], [0, s * (isFront ? 0.24 : -0.32), -s * 0.24], isFront ? [1.05, 1, 1] : [0.85, 1, 0.88]);
      addPart(shin, clawGeo, pool.mat(plastron, 0.6), [s * 0.17, -0.055, isFront ? 0.07 : 0.03]);
      addPart(shin, clawGeo, pool.mat(plastron, 0.6), [s * 0.14, -0.055, isFront ? 0.085 : 0.045]);
    });
    return;
  }

  const [scales, scuteHex, belly, ivory] = [0x3b5c37, 0x253d23, 0xb0a87e, 0xf4f0e4];
  bodyPivot.position.y = 0.17;

  addPart(bodyPivot, loftedGeo(pool, 'croc:loft', [[-0.36, 0.16, 0.1, 0.02], [-0.12, 0.22, 0.12, 0.03], [0.14, 0.21, 0.115, 0.03], [0.35, 0.17, 0.1, 0.02]], 7, [0.04, 0.04]), pool.mat(scales, 0.76), [0, 0, 0], undefined, undefined, 'torso');
  addPart(bodyPivot, pool.geo('croc:belly', () => new THREE.BoxGeometry(0.3, 0.055, 0.68)), pool.mat(belly, 0.84), [0, -0.065, 0]);
  const scuteGeo = pool.geo('croc:scute', () => new THREE.ConeGeometry(0.042, 0.095, 4));
  for (const zOff of [-0.28, -0.14, 0, 0.14, 0.28]) {
    addPair(bodyPivot, scuteGeo, pool.mat(scuteHex), [0.068, 0.145, zOff]);
  }

  headPivot.position.set(0, 0.035, 0.36);
  bodyPivot.add(headPivot);
  addPart(headPivot, loftedGeo(pool, 'croc:snoutU', [[0, 0.14, 0.075, 0.02], [0.16, 0.105, 0.055, 0.015], [0.38, 0.075, 0.042, 0.01], [0.48, 0.062, 0.038, 0.012]], 6, [0.02, 0.03]), pool.mat(scales, 0.76), [0, 0, 0]);
  addPart(headPivot, pool.geo('croc:boss', () => new THREE.DodecahedronGeometry(0.042, 0)), pool.mat(scuteHex), [0, 0.042, 0.46], undefined, [1.1, 0.65, 1]);
  addPair(headPivot, pool.geo('croc:brow', () => new THREE.DodecahedronGeometry(0.048, 0)), pool.mat(scuteHex), [0.092, 0.078, 0.07]);
  addPair(headPivot, eyeGeo, pool.mat(0xdcb940, 0.38), [0.105, 0.082, 0.08]);

  const toothGeo = pool.geo('croc:tooth', () => new THREE.ConeGeometry(0.014, 0.045, 3).rotateX(Math.PI));
  for (const tz of [0.18, 0.28, 0.38]) {
    addPair(headPivot, toothGeo, pool.mat(ivory, 0.5), [0.068, -0.02, tz]);
  }

  draft.jawPivot = addPivot(headPivot, 'jawPivot', [0, -0.028, 0.05]);
  addPart(draft.jawPivot, loftedGeo(pool, 'croc:jawL', [[0, 0.115, 0.045, -0.01], [0.2, 0.085, 0.036, -0.01], [0.4, 0.055, 0.028, -0.005]], 5, [0.02, 0.03]), pool.mat(belly, 0.8), [0, 0, 0]);
  const lTooth = pool.geo('croc:lTooth', () => new THREE.ConeGeometry(0.013, 0.04, 3));
  for (const tz of [0.18, 0.3]) {
    addPair(draft.jawPivot, lTooth, pool.mat(ivory, 0.5), [0.058, 0.02, tz]);
  }

  const tail = addPivot(bodyPivot, 'tailPivot', [0, 0.02, -0.36]);
  addPart(tail, loftedGeo(pool, 'croc:tail1', [[-0.36, 0.085, 0.075], [-0.16, 0.125, 0.095], [0, 0.15, 0.1]], 6, [0.02, 0.02]), pool.mat(scales, 0.76), [0, 0, 0]);
  addPair(tail, scuteGeo, pool.mat(scuteHex), [0.04, 0.11, -0.14]);
  addPart(tail, scuteGeo, pool.mat(scuteHex), [0, 0.1, -0.28]);

  const tip = addPivot(tail, 'tailTipPivot', [0, 0, -0.36]);
  addPart(tip, loftedGeo(pool, 'croc:tail2', [[-0.36, 0.025, 0.05], [-0.16, 0.05, 0.075], [0, 0.08, 0.08]], 5, [0.05, 0.01]), pool.mat(scuteHex, 0.78), [0, 0, 0]);
  addPart(tip, scuteGeo, pool.mat(scuteHex), [0, 0.085, -0.1], undefined, [0.6, 1.15, 1.2]);
  addPart(tip, scuteGeo, pool.mat(scuteHex), [0, 0.07, -0.24], undefined, [0.55, 1.0, 1.1]);
  draft.tailPivot = tail;
  draft.tailTipPivot = tip;

  const uLeg = pool.geo('croc:uLeg', () => new THREE.BoxGeometry(0.14, 0.068, 0.085));
  const cFoot = pool.geo('croc:foot', () => new THREE.ConeGeometry(0.055, 0.13, 4).rotateX(Math.PI / 2));
  attachSprawledLimbs(draft, 0.19, 0.19, -0.02, 0.21, -0.21, (_isFront, s, leg, shin) => {
    addPart(leg, uLeg, pool.mat(scales), [s * 0.06, -0.04, 0], [0, 0, -s * 0.48]);
    shin.position.set(s * 0.11, -0.08, 0);
    addPart(shin, cFoot, pool.mat(scuteHex), [s * 0.02, -0.05, 0.04], undefined, [1, 0.42, 1]);
  });
}
