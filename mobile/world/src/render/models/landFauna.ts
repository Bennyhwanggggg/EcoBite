import * as THREE from 'three';

import {
  addEars,
  addPair,
  addPivot,
  attachQuadLimbs,
  attachSprawledLimbs,
  loftedGeo,
} from './rigHelpers';
import { addPart, markRestRot, type ModelResourcePool, type RigDraft } from './rigTypes';

/**
 * Thirteen land animals sculpted to the standard of the first five mammals: a lofted torso,
 * a separate head with eyes, nose and ears, jointed legs, and the features each species is
 * known by. The research behind them is in `docs/land-animal-species.md`.
 */
export const LAND_FAUNA_IDS = [
  'mouse',
  'squirrel',
  'marmot',
  'hedgehog',
  'stoat',
  'badger',
  'wolverine',
  'lynx',
  'boar',
  'ibex',
  'bison',
  'tortoise',
  'adder',
] as const;

export type LandFaunaId = (typeof LAND_FAUNA_IDS)[number];

export type LandFaunaModelSpec = {
  id: LandFaunaId;
  displayName: string;
  scientificName: string;
  /** Head and body length of a typical adult, in metres. */
  bodyLengthMeters: number;
  /** Model scale on the sphere, compressed the way the existing cast is. */
  renderScale: number;
};

export const LAND_FAUNA_MODELS: Record<LandFaunaId, LandFaunaModelSpec> = {
  mouse: { id: 'mouse', displayName: 'Wood Mouse', scientificName: 'Apodemus sylvaticus', bodyLengthMeters: 0.09, renderScale: 0.82 },
  squirrel: { id: 'squirrel', displayName: 'Red Squirrel', scientificName: 'Sciurus vulgaris', bodyLengthMeters: 0.22, renderScale: 0.98 },
  marmot: { id: 'marmot', displayName: 'Alpine Marmot', scientificName: 'Marmota marmota', bodyLengthMeters: 0.5, renderScale: 1.2 },
  hedgehog: { id: 'hedgehog', displayName: 'European Hedgehog', scientificName: 'Erinaceus europaeus', bodyLengthMeters: 0.25, renderScale: 1.0 },
  stoat: { id: 'stoat', displayName: 'Stoat', scientificName: 'Mustela erminea', bodyLengthMeters: 0.28, renderScale: 1.0 },
  badger: { id: 'badger', displayName: 'European Badger', scientificName: 'Meles meles', bodyLengthMeters: 0.75, renderScale: 1.46 },
  wolverine: { id: 'wolverine', displayName: 'Wolverine', scientificName: 'Gulo gulo', bodyLengthMeters: 0.85, renderScale: 1.54 },
  lynx: { id: 'lynx', displayName: 'Eurasian Lynx', scientificName: 'Lynx lynx', bodyLengthMeters: 1.0, renderScale: 1.62 },
  boar: { id: 'boar', displayName: 'Wild Boar', scientificName: 'Sus scrofa', bodyLengthMeters: 1.5, renderScale: 1.86 },
  ibex: { id: 'ibex', displayName: 'Alpine Ibex', scientificName: 'Capra ibex', bodyLengthMeters: 1.4, renderScale: 1.84 },
  bison: { id: 'bison', displayName: 'European Bison', scientificName: 'Bison bonasus', bodyLengthMeters: 2.9, renderScale: 2.36 },
  tortoise: { id: 'tortoise', displayName: "Hermann's Tortoise", scientificName: 'Testudo hermanni', bodyLengthMeters: 0.18, renderScale: 0.96 },
  adder: { id: 'adder', displayName: 'Common Adder', scientificName: 'Vipera berus', bodyLengthMeters: 0.6, renderScale: 0.74 },
};

const LAND_FAUNA_SET = new Set<string>(LAND_FAUNA_IDS);

export function isLandFaunaId(id: string): id is LandFaunaId {
  return LAND_FAUNA_SET.has(id);
}

const HALF_PI = Math.PI / 2;

export function buildLandFauna(
  speciesId: LandFaunaId,
  draft: RigDraft,
  pool: ModelResourcePool,
): void {
  const { bodyPivot, headPivot } = draft;
  const eyeGeo = pool.geo('eye', () => new THREE.OctahedronGeometry(0.032, 0));
  const noseGeo = pool.geo('mNose', () => new THREE.DodecahedronGeometry(0.034, 0));
  const darkMat = pool.mat(0x1e2224, 0.48);

  switch (speciesId) {
    case 'mouse': {
      const [coat, belly, pink] = [0xa9793f, 0xf4efe4, 0xdba79a];
      draft.gait = 'bound';
      bodyPivot.position.y = 0.13;

      addPart(bodyPivot, loftedGeo(pool, 'mouse:loft', [[-0.17, 0.085, 0.085, 0], [-0.04, 0.108, 0.102, 0.01], [0.1, 0.086, 0.082, 0]], 7, [0.05, 0.04]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
      addPart(bodyPivot, pool.geo('mouse:belly', () => new THREE.OctahedronGeometry(0.09, 0)), pool.mat(belly), [0, -0.04, 0], undefined, [0.85, 0.6, 1.6]);
      addPair(bodyPivot, pool.geo('mouse:haunch', () => new THREE.DodecahedronGeometry(0.065, 0)), pool.mat(coat), [0.065, 0, -0.09], undefined, [0.7, 0.95, 1.2]);

      headPivot.position.set(0, 0.03, 0.14);
      bodyPivot.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'mouse:skull', [[-0.04, 0.07, 0.068, 0.005], [0.05, 0.062, 0.058, 0], [0.14, 0.022, 0.022, -0.012]], 6, [0.03, 0.02]), pool.mat(coat), [0, 0, 0]);
      addPart(headPivot, pool.geo('mouse:chin', () => new THREE.OctahedronGeometry(0.05, 0)), pool.mat(belly), [0, -0.035, 0.05], undefined, [0.9, 0.5, 1.5]);
      addPart(headPivot, noseGeo, pool.mat(pink, 0.6), [0, -0.01, 0.165], undefined, [0.45, 0.45, 0.45]);
      addPair(headPivot, eyeGeo, darkMat, [0.05, 0.03, 0.06], undefined, [1.15, 1.15, 1.15]);
      const whisker = pool.geo('mouse:whisker', () => new THREE.ConeGeometry(0.004, 0.1, 3));
      addPair(headPivot, whisker, pool.mat(0xe8e2d6), [0.06, -0.005, 0.125], [0.25, 0, -1.25]);
      addPair(headPivot, whisker, pool.mat(0xe8e2d6), [0.06, -0.02, 0.115], [-0.15, 0, -1.5]);
      addEars(
        draft,
        pool.geo('mouse:earO', () => new THREE.CylinderGeometry(0.066, 0.05, 0.012, 7).rotateX(HALF_PI)),
        pool.geo('mouse:earI', () => new THREE.CylinderGeometry(0.046, 0.034, 0.012, 6).rotateX(HALF_PI)),
        pool.mat(coat),
        pool.mat(pink),
        [0.055, 0.062, -0.012],
        [-0.25, 0.4, 0.3],
        [[0, 0.04, 0], [0, 0.04, 0.006]],
      );

      draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, 0, -0.2]);
      addPart(draft.tailPivot, pool.geo('mouse:tail1', () => new THREE.CylinderGeometry(0.012, 0.019, 0.2, 5).rotateX(HALF_PI)), pool.mat(pink), [0, 0, -0.1]);
      draft.tailTipPivot = addPivot(draft.tailPivot, 'tailTipPivot', [0, 0, -0.2]);
      addPart(draft.tailTipPivot, pool.geo('mouse:tail2', () => new THREE.ConeGeometry(0.012, 0.2, 5).rotateX(-HALF_PI)), pool.mat(pink), [0, 0, -0.1]);
      attachQuadLimbs(draft, pool, [coat, coat, pink], [0.11, 0.12, 0.026, 0.034], 'paw', [0.06, -0.02, 0.07], [0.07, -0.01, -0.1]);
      return;
    }

    case 'squirrel': {
      const [coat, belly, dark] = [0xb5532a, 0xf3e7d3, 0x7a3418];
      draft.gait = 'bound';
      bodyPivot.position.y = 0.2;

      addPart(bodyPivot, loftedGeo(pool, 'squirrel:loft', [[-0.18, 0.1, 0.11, 0], [-0.05, 0.115, 0.125, 0.02], [0.09, 0.095, 0.105, 0.03], [0.17, 0.08, 0.085, 0.035]], 7, [0.05, 0.04]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
      addPart(bodyPivot, pool.geo('squirrel:belly', () => new THREE.OctahedronGeometry(0.1, 0)), pool.mat(belly), [0, -0.035, 0.05], undefined, [0.8, 0.7, 1.6]);
      addPair(bodyPivot, pool.geo('squirrel:haunch', () => new THREE.DodecahedronGeometry(0.088, 0)), pool.mat(coat), [0.085, -0.01, -0.1], [0.2, 0, 0], [0.72, 1, 1.2]);

      headPivot.position.set(0, 0.1, 0.2);
      bodyPivot.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'squirrel:skull', [[-0.05, 0.078, 0.078, 0.01], [0.04, 0.08, 0.075, 0.005], [0.13, 0.04, 0.04, -0.015]], 6, [0.03, 0.03]), pool.mat(coat), [0, 0, 0]);
      addPair(headPivot, pool.geo('squirrel:cheek', () => new THREE.DodecahedronGeometry(0.046, 0)), pool.mat(belly), [0.045, -0.028, 0.07], undefined, [0.9, 0.8, 1.1]);
      addPart(headPivot, noseGeo, darkMat, [0, -0.005, 0.158], undefined, [0.65, 0.6, 0.6]);
      addPair(headPivot, eyeGeo, darkMat, [0.064, 0.03, 0.06], undefined, [1.2, 1.2, 1.2]);
      addEars(
        draft,
        pool.geo('squirrel:earO', () => new THREE.ConeGeometry(0.032, 0.1, 4)),
        pool.geo('squirrel:tuft', () => new THREE.ConeGeometry(0.014, 0.06, 3)),
        pool.mat(coat),
        pool.mat(dark),
        [0.046, 0.072, -0.012],
        [-0.12, 0, 0.16],
        [[0, 0.05, 0], [0, 0.112, 0]],
      );

      const tail = addPivot(bodyPivot, 'tailPivot', [0, 0.05, -0.19], 1.15);
      addPart(tail, loftedGeo(pool, 'squirrel:tail1', [[-0.22, 0.08, 0.085, 0], [-0.1, 0.09, 0.095, 0], [0, 0.05, 0.05, 0]], 6, [0.01, 0.02]), pool.mat(coat), [0, 0, 0]);
      const tip = addPivot(tail, 'tailTipPivot', [0, 0, -0.22], 0.85);
      addPart(tip, loftedGeo(pool, 'squirrel:tail2', [[-0.2, 0.04, 0.045, 0], [-0.1, 0.085, 0.09, 0], [0, 0.078, 0.082, 0]], 6, [0.06, 0.01]), pool.mat(dark), [0, 0, 0]);
      draft.tailPivot = tail;
      draft.tailTipPivot = tip;
      attachQuadLimbs(draft, pool, [coat, coat, dark], [0.17, 0.19, 0.03, 0.04], 'paw', [0.065, -0.03, 0.11], [0.08, -0.01, -0.11]);
      return;
    }

    case 'marmot': {
      const [coat, saddle, buff, crown] = [0x8a7355, 0x5e4a36, 0xc9a66b, 0x4f4034];
      bodyPivot.position.y = 0.19;

      addPart(bodyPivot, loftedGeo(pool, 'marmot:loft', [[-0.24, 0.15, 0.13, 0], [-0.08, 0.18, 0.155, 0.02], [0.1, 0.16, 0.14, 0.02], [0.22, 0.12, 0.11, 0.01]], 8, [0.06, 0.05]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
      addPart(bodyPivot, pool.geo('marmot:saddle', () => new THREE.DodecahedronGeometry(0.14, 0)), pool.mat(saddle), [0, 0.105, -0.03], undefined, [1.0, 0.45, 1.5]);
      addPart(bodyPivot, pool.geo('marmot:belly', () => new THREE.OctahedronGeometry(0.15, 0)), pool.mat(buff), [0, -0.055, 0.04], undefined, [0.9, 0.6, 1.5]);

      headPivot.position.set(0, 0.07, 0.25);
      bodyPivot.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'marmot:skull', [[-0.05, 0.105, 0.095, 0.01], [0.05, 0.1, 0.09, 0.005], [0.14, 0.06, 0.055, -0.01]], 7, [0.04, 0.03]), pool.mat(coat), [0, 0, 0]);
      addPart(headPivot, pool.geo('marmot:crown', () => new THREE.DodecahedronGeometry(0.07, 0)), pool.mat(crown), [0, 0.065, 0.02], undefined, [1.15, 0.5, 1.15]);
      addPart(headPivot, pool.geo('marmot:muzzle', () => new THREE.DodecahedronGeometry(0.05, 0)), pool.mat(0xb9a184), [0, -0.02, 0.135], undefined, [1.15, 0.8, 0.9]);
      addPart(headPivot, noseGeo, darkMat, [0, 0.005, 0.178], undefined, [0.8, 0.7, 0.7]);
      addPart(headPivot, pool.geo('marmot:incisor', () => new THREE.BoxGeometry(0.03, 0.036, 0.012)), pool.mat(0xd98b2b, 0.5), [0, -0.055, 0.16]);
      addPair(headPivot, eyeGeo, darkMat, [0.078, 0.04, 0.07]);
      const [eL, eR] = addPair(headPivot, pool.geo('marmot:ear', () => new THREE.DodecahedronGeometry(0.03, 0)), pool.mat(crown), [0.088, 0.085, -0.01], undefined, [1, 1, 0.5]);
      eL.name = 'earL';
      eR.name = 'earR';
      draft.earL = eL;
      draft.earR = eR;

      draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, 0.02, -0.26]);
      addPart(draft.tailPivot, pool.geo('marmot:tail', () => new THREE.ConeGeometry(0.052, 0.17, 5).rotateX(-HALF_PI)), pool.mat(coat), [0, 0, -0.07]);
      addPart(draft.tailPivot, pool.geo('marmot:tailTip', () => new THREE.DodecahedronGeometry(0.04, 0)), pool.mat(crown), [0, 0, -0.15]);
      attachQuadLimbs(draft, pool, [coat, saddle, 0x3a2e24], [0.17, 0.17, 0.05, 0.055], 'claw', [0.11, -0.02, 0.14], [0.12, -0.02, -0.14]);
      return;
    }

    case 'hedgehog': {
      const [fur, quill, quillTip, dark] = [0xb89f7e, 0x5a4a3a, 0xd6c6a4, 0x6e5a48];
      bodyPivot.position.y = 0.15;

      addPart(bodyPivot, loftedGeo(pool, 'hog:under', [[-0.2, 0.12, 0.09, -0.01], [-0.04, 0.15, 0.11, 0], [0.12, 0.13, 0.1, 0], [0.2, 0.09, 0.075, -0.01]], 7, [0.04, 0.03]), pool.mat(fur), [0, 0, 0], undefined, undefined, 'torso');
      addPart(bodyPivot, loftedGeo(pool, 'hog:dome', [[-0.21, 0.125, 0.1, 0.035], [-0.05, 0.165, 0.14, 0.055], [0.1, 0.15, 0.125, 0.05], [0.17, 0.11, 0.09, 0.035]], 8, [0.05, 0.03]), pool.mat(quill), [0, 0, 0]);
      const spine = pool.geo('hog:spine', () => new THREE.ConeGeometry(0.02, 0.09, 3, 1, true));
      const rows = [-0.2, -0.14, -0.08, -0.02, 0.04, 0.1, 0.155];
      rows.forEach((z, row) => {
        const taper = 1 - Math.abs(z + 0.02) * 1.6;
        const across = [-1.15, -0.6, 0, 0.6, 1.15];
        across.forEach((angle, column) => {
          const lean = angle + (row % 2 === 0 ? 0.14 : -0.14);
          addPart(
            bodyPivot,
            spine,
            pool.mat((row + column) % 2 === 0 ? quill : quillTip),
            [Math.sin(lean) * 0.15 * taper, 0.05 + Math.cos(lean) * 0.13 * taper, z],
            [-0.6, 0, -lean],
          );
        });
      });

      headPivot.position.set(0, 0, 0.2);
      bodyPivot.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'hog:snout', [[-0.04, 0.085, 0.075, 0.01], [0.05, 0.07, 0.06, 0], [0.15, 0.025, 0.025, -0.015]], 6, [0.02, 0.02]), pool.mat(fur), [0, 0, 0]);
      addPart(headPivot, noseGeo, darkMat, [0, -0.012, 0.178], undefined, [0.7, 0.65, 0.65]);
      addPair(headPivot, eyeGeo, darkMat, [0.052, 0.03, 0.06]);
      for (const [x, lean] of [[-0.045, 0.35], [0, 0], [0.045, -0.35]] as const) {
        addPart(headPivot, spine, pool.mat(quill), [x, 0.085, -0.02], [0.35, 0, lean]);
      }
      const [eL, eR] = addPair(headPivot, pool.geo('hog:ear', () => new THREE.DodecahedronGeometry(0.028, 0)), pool.mat(dark), [0.075, 0.055, 0.005], undefined, [1, 1, 0.5]);
      eL.name = 'earL';
      eR.name = 'earR';
      draft.earL = eL;
      draft.earR = eR;

      draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, -0.01, -0.22]);
      addPart(draft.tailPivot, pool.geo('hog:tail', () => new THREE.ConeGeometry(0.02, 0.05, 4).rotateX(-HALF_PI)), pool.mat(fur), [0, 0, -0.02]);
      attachQuadLimbs(draft, pool, [fur, fur, dark], [0.13, 0.13, 0.035, 0.04], 'paw', [0.085, -0.02, 0.1], [0.09, -0.02, -0.11]);
      return;
    }

    case 'stoat': {
      const [coat, cream, black] = [0x9a5b2e, 0xf3e9cf, 0x1b1512];
      draft.gait = 'bound';
      bodyPivot.position.y = 0.14;

      addPart(bodyPivot, loftedGeo(pool, 'stoat:loft', [[-0.27, 0.06, 0.062, 0], [-0.14, 0.07, 0.072, 0.015], [0, 0.065, 0.068, 0.02], [0.14, 0.068, 0.07, 0.01], [0.24, 0.06, 0.062, 0]], 7, [0.04, 0.03]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
      addPart(bodyPivot, loftedGeo(pool, 'stoat:belly', [[-0.25, 0.04, 0.03, -0.04], [0, 0.048, 0.035, -0.035], [0.24, 0.045, 0.035, -0.035]], 5, [0.03, 0.03]), pool.mat(cream), [0, 0, 0]);

      const neck = addPivot(bodyPivot, 'neckPivot', [0, 0.02, 0.24], 0.75);
      draft.neckPivot = neck;
      addPart(neck, loftedGeo(pool, 'stoat:neck', [[0, 0.062, 0.062], [0.1, 0.055, 0.055], [0.18, 0.05, 0.05]], 6, [0.02, 0.02]), pool.mat(coat), [0, 0, 0], [-HALF_PI, 0, 0]);
      addPart(neck, pool.geo('stoat:throat', () => new THREE.CylinderGeometry(0.03, 0.042, 0.18, 4)), pool.mat(cream), [0, 0.09, 0.036]);

      headPivot.position.set(0, 0.17, 0.02);
      headPivot.rotation.x = -0.62;
      neck.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'stoat:skull', [[-0.04, 0.055, 0.05, 0.005], [0.04, 0.055, 0.048, 0], [0.12, 0.028, 0.026, -0.008]], 6, [0.03, 0.02]), pool.mat(coat), [0, 0, 0]);
      addPart(headPivot, pool.geo('stoat:chin', () => new THREE.OctahedronGeometry(0.04, 0)), pool.mat(cream), [0, -0.03, 0.05], undefined, [1, 0.5, 1.7]);
      addPart(headPivot, noseGeo, darkMat, [0, -0.002, 0.14], undefined, [0.55, 0.5, 0.5]);
      addPair(headPivot, eyeGeo, darkMat, [0.043, 0.022, 0.062], undefined, [0.9, 0.9, 0.9]);
      addEars(
        draft,
        pool.geo('stoat:earO', () => new THREE.CylinderGeometry(0.027, 0.022, 0.01, 6).rotateX(HALF_PI)),
        pool.geo('stoat:earI', () => new THREE.CylinderGeometry(0.017, 0.013, 0.01, 5).rotateX(HALF_PI)),
        pool.mat(coat),
        pool.mat(cream),
        [0.04, 0.045, -0.012],
        [-0.1, 0.45, 0.3],
        [[0, 0.014, 0], [0, 0.014, 0.005]],
      );

      const tail = addPivot(bodyPivot, 'tailPivot', [0, 0, -0.28]);
      addPart(tail, pool.geo('stoat:tail1', () => new THREE.CylinderGeometry(0.022, 0.03, 0.18, 5).rotateX(HALF_PI)), pool.mat(coat), [0, 0, -0.09]);
      const tip = addPivot(tail, 'tailTipPivot', [0, 0, -0.18]);
      addPart(tip, pool.geo('stoat:tail2', () => new THREE.ConeGeometry(0.036, 0.14, 5).rotateX(-HALF_PI)), pool.mat(black), [0, 0, -0.06]);
      draft.tailPivot = tail;
      draft.tailTipPivot = tip;
      attachQuadLimbs(draft, pool, [coat, coat, cream], [0.12, 0.13, 0.028, 0.032], 'paw', [0.05, -0.02, 0.17], [0.055, -0.01, -0.2]);
      return;
    }

    case 'badger': {
      const [grey, black, white] = [0x8d8f8c, 0x1d1d1f, 0xf2efe8];
      bodyPivot.position.y = 0.22;

      addPart(bodyPivot, loftedGeo(pool, 'badger:loft', [[-0.3, 0.16, 0.12, 0], [-0.1, 0.2, 0.145, 0.015], [0.12, 0.18, 0.135, 0.015], [0.28, 0.13, 0.11, 0]], 8, [0.05, 0.04]), pool.mat(grey), [0, 0, 0], undefined, undefined, 'torso');
      addPart(bodyPivot, pool.geo('badger:under', () => new THREE.OctahedronGeometry(0.2, 0)), pool.mat(black), [0, -0.075, 0], undefined, [0.85, 0.4, 1.75]);

      headPivot.position.set(0, 0.02, 0.3);
      bodyPivot.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'badger:skull', [[-0.05, 0.1, 0.085, 0.01], [0.06, 0.085, 0.07, 0], [0.2, 0.04, 0.035, -0.015]], 7, [0.04, 0.02]), pool.mat(white), [0, 0, 0]);
      addPair(headPivot, pool.geo('badger:stripe', () => new THREE.OctahedronGeometry(0.06, 0)), pool.mat(black), [0.06, 0.03, 0.06], [0, 0.3, 0], [0.45, 0.6, 2.3]);
      addPart(headPivot, noseGeo, darkMat, [0, -0.008, 0.225], undefined, [0.9, 0.8, 0.8]);
      addPair(headPivot, eyeGeo, pool.mat(0x4a3520, 0.4), [0.072, 0.042, 0.095], undefined, [0.8, 0.8, 0.8]);
      addEars(
        draft,
        pool.geo('badger:earO', () => new THREE.DodecahedronGeometry(0.032, 0)),
        pool.geo('badger:earI', () => new THREE.DodecahedronGeometry(0.018, 0)),
        pool.mat(black),
        pool.mat(white),
        [0.088, 0.07, -0.025],
        [0, 0, 0.2],
        [[0, 0.012, 0], [0, 0.034, 0]],
      );

      draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, 0.02, -0.32]);
      addPart(draft.tailPivot, pool.geo('badger:tail', () => new THREE.ConeGeometry(0.052, 0.15, 5).rotateX(-HALF_PI)), pool.mat(0xb9bab6), [0, 0, -0.06]);
      attachQuadLimbs(draft, pool, [black, black, black], [0.2, 0.2, 0.055, 0.06], 'claw', [0.12, -0.02, 0.17], [0.13, -0.02, -0.18]);
      return;
    }

    case 'wolverine': {
      const [coat, darker, buff, muzzle] = [0x4d3727, 0x34251a, 0xc2a472, 0x1f1610];
      bodyPivot.position.y = 0.34;

      addPart(bodyPivot, loftedGeo(pool, 'wolv:loft', [[-0.3, 0.15, 0.15, 0.02], [-0.1, 0.18, 0.18, 0.04], [0.12, 0.17, 0.17, 0.03], [0.28, 0.13, 0.14, 0.01]], 8, [0.06, 0.05]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
      addPair(bodyPivot, pool.geo('wolv:stripe', () => new THREE.OctahedronGeometry(0.09, 0)), pool.mat(buff), [0.158, 0.075, -0.03], [0, 0, 0.2], [0.4, 0.75, 3.3]);
      addPart(bodyPivot, pool.geo('wolv:rump', () => new THREE.DodecahedronGeometry(0.1, 0)), pool.mat(buff), [0, 0.12, -0.27], undefined, [1.5, 0.5, 0.7]);

      const neck = addPivot(bodyPivot, 'neckPivot', [0, 0.05, 0.27], 0.5);
      draft.neckPivot = neck;
      addPart(neck, pool.geo('wolv:neck', () => new THREE.CylinderGeometry(0.09, 0.125, 0.15, 6)), pool.mat(coat), [0, 0.06, 0]);

      headPivot.position.set(0, 0.13, 0.03);
      headPivot.rotation.x = -0.42;
      neck.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'wolv:skull', [[-0.05, 0.105, 0.095, 0.01], [0.06, 0.1, 0.088, 0.005], [0.17, 0.055, 0.05, -0.01]], 7, [0.04, 0.03]), pool.mat(darker), [0, 0, 0]);
      addPart(headPivot, pool.geo('wolv:brow', () => new THREE.DodecahedronGeometry(0.06, 0)), pool.mat(buff), [0, 0.068, 0.03], undefined, [1.5, 0.4, 0.9]);
      addPart(headPivot, pool.geo('wolv:muzzle', () => new THREE.CylinderGeometry(0.04, 0.056, 0.1, 6).rotateX(HALF_PI)), pool.mat(muzzle), [0, -0.015, 0.18]);
      addPart(headPivot, noseGeo, darkMat, [0, 0.002, 0.235]);
      addPair(headPivot, eyeGeo, darkMat, [0.072, 0.035, 0.09]);
      const [eL, eR] = addPair(headPivot, pool.geo('wolv:ear', () => new THREE.DodecahedronGeometry(0.036, 0)), pool.mat(darker), [0.098, 0.085, 0], undefined, [1, 1, 0.55]);
      eL.name = 'earL';
      eR.name = 'earR';
      draft.earL = eL;
      draft.earR = eR;
      draft.jawPivot = addPivot(headPivot, 'jawPivot', [0, -0.05, 0.08]);
      addPart(draft.jawPivot, pool.geo('wolv:jaw', () => new THREE.BoxGeometry(0.07, 0.03, 0.12)), pool.mat(muzzle), [0, 0, 0.06]);

      const tail = addPivot(bodyPivot, 'tailPivot', [0, 0.06, -0.3]);
      addPart(tail, loftedGeo(pool, 'wolv:tail1', [[-0.24, 0.075, 0.085, -0.05], [-0.1, 0.09, 0.095, -0.02], [0, 0.06, 0.06, 0]], 6, [0.02, 0.02]), pool.mat(coat), [0, 0, 0]);
      const tip = addPivot(tail, 'tailTipPivot', [0, -0.05, -0.24]);
      addPart(tip, pool.geo('wolv:tail2', () => new THREE.ConeGeometry(0.075, 0.2, 5).rotateX(-Math.PI * 0.62)), pool.mat(darker), [0, -0.04, -0.07]);
      draft.tailPivot = tail;
      draft.tailTipPivot = tip;
      attachQuadLimbs(draft, pool, [coat, darker, muzzle], [0.32, 0.32, 0.06, 0.066], 'claw', [0.13, -0.02, 0.18], [0.14, -0.02, -0.19]);
      return;
    }

    case 'lynx': {
      const [coat, white, spot, earBack] = [0xb98d5a, 0xf1e9da, 0x5c4326, 0x3a2d20];
      bodyPivot.position.y = 0.43;

      addPart(bodyPivot, loftedGeo(pool, 'lynx:loft', [[-0.3, 0.125, 0.145, 0.05], [-0.1, 0.135, 0.155, 0.03], [0.1, 0.14, 0.165, 0.01], [0.26, 0.12, 0.145, 0]], 7, [0.05, 0.05]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
      addPart(bodyPivot, pool.geo('lynx:belly', () => new THREE.OctahedronGeometry(0.15, 0)), pool.mat(white), [0, -0.08, 0.02], undefined, [0.7, 0.5, 1.9]);
      const spotGeo = pool.geo('lynx:spot', () => new THREE.OctahedronGeometry(0.03, 0));
      for (const [sy, sz] of [[0.09, 0.14], [0.04, 0.03], [0.1, -0.08], [0.06, -0.2]] as const) {
        addPair(bodyPivot, spotGeo, pool.mat(spot), [0.13, sy, sz], undefined, [0.45, 1, 1.25]);
      }

      const neck = addPivot(bodyPivot, 'neckPivot', [0, 0.06, 0.25], 0.3);
      draft.neckPivot = neck;
      addPart(neck, pool.geo('lynx:neck', () => new THREE.CylinderGeometry(0.078, 0.105, 0.17, 6)), pool.mat(coat), [0, 0.07, 0]);

      headPivot.position.set(0, 0.16, 0.03);
      headPivot.rotation.x = -0.3;
      neck.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'lynx:skull', [[-0.05, 0.095, 0.09, 0.01], [0.05, 0.095, 0.088, 0.005], [0.14, 0.055, 0.05, -0.01]], 7, [0.04, 0.03]), pool.mat(coat), [0, 0, 0]);
      addPair(headPivot, pool.geo('lynx:ruff', () => new THREE.ConeGeometry(0.046, 0.14, 4)), pool.mat(white), [0.088, -0.05, 0.02], [0.2, 0, -2.55]);
      addPart(headPivot, pool.geo('lynx:muzzle', () => new THREE.DodecahedronGeometry(0.046, 0)), pool.mat(white), [0, -0.022, 0.135], undefined, [1.2, 0.8, 0.9]);
      addPart(headPivot, noseGeo, pool.mat(0x8a5a4a, 0.6), [0, 0, 0.178], undefined, [0.7, 0.6, 0.6]);
      addPair(headPivot, eyeGeo, pool.mat(0xd9a441, 0.38), [0.062, 0.036, 0.088]);
      addEars(
        draft,
        pool.geo('lynx:earO', () => new THREE.ConeGeometry(0.046, 0.13, 4)),
        pool.geo('lynx:tuft', () => new THREE.ConeGeometry(0.012, 0.1, 3)),
        pool.mat(earBack),
        pool.mat(0x15110e),
        [0.07, 0.085, -0.012],
        [-0.05, 0, 0.26],
        [[0, 0.055, 0], [0, 0.16, 0]],
      );

      draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, 0.1, -0.31]);
      addPart(draft.tailPivot, pool.geo('lynx:tail', () => new THREE.CylinderGeometry(0.035, 0.042, 0.1, 5).rotateX(HALF_PI)), pool.mat(coat), [0, -0.012, -0.045], [0.45, 0, 0]);
      addPart(draft.tailPivot, pool.geo('lynx:tailTip', () => new THREE.DodecahedronGeometry(0.04, 0)), pool.mat(0x15110e), [0, -0.04, -0.105]);
      attachQuadLimbs(draft, pool, [coat, coat, 0xcfae80], [0.43, 0.46, 0.054, 0.062], 'paw', [0.105, -0.01, 0.18], [0.115, 0.02, -0.2]);
      return;
    }

    case 'boar': {
      const [coat, mane, jaw, snout] = [0x3d3229, 0x241c17, 0x2c241e, 0x8a6f66];
      draft.gait = 'heavy';
      bodyPivot.position.y = 0.4;

      addPart(bodyPivot, loftedGeo(pool, 'boar:loft', [[-0.32, 0.15, 0.17, 0], [-0.1, 0.17, 0.2, 0.02], [0.12, 0.19, 0.23, 0.05], [0.3, 0.16, 0.2, 0.04]], 8, [0.06, 0.05]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
      addPart(bodyPivot, loftedGeo(pool, 'boar:mane', [[-0.28, 0.035, 0.045, 0.145], [0, 0.042, 0.055, 0.195], [0.28, 0.045, 0.06, 0.25]], 5, [0.04, 0.05]), pool.mat(mane), [0, 0, 0]);

      headPivot.position.set(0, 0.02, 0.33);
      headPivot.rotation.x = 0.12;
      bodyPivot.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'boar:skull', [[-0.06, 0.14, 0.15, 0.03], [0.08, 0.11, 0.115, 0], [0.26, 0.055, 0.055, -0.04], [0.36, 0.05, 0.048, -0.045]], 7, [0.05, 0.005]), pool.mat(coat), [0, 0, 0]);
      addPart(headPivot, pool.geo('boar:disc', () => new THREE.CylinderGeometry(0.052, 0.052, 0.03, 7).rotateX(HALF_PI)), pool.mat(snout, 0.7), [0, -0.045, 0.375]);
      addPair(headPivot, pool.geo('boar:tusk', () => new THREE.ConeGeometry(0.02, 0.1, 4)), pool.mat(0xefe6d2, 0.5), [0.066, -0.02, 0.27], [-0.2, 0, -0.5]);
      addPair(headPivot, eyeGeo, darkMat, [0.098, 0.055, 0.075], undefined, [0.85, 0.85, 0.85]);
      addEars(
        draft,
        pool.geo('boar:earO', () => new THREE.ConeGeometry(0.052, 0.14, 4)),
        pool.geo('boar:earI', () => new THREE.ConeGeometry(0.028, 0.095, 3)),
        pool.mat(mane),
        pool.mat(0x6b5248),
        [0.1, 0.14, -0.02],
        [-0.25, 0, 0.45],
        [[0, 0.055, 0], [0, 0.05, 0.015]],
      );
      draft.jawPivot = addPivot(headPivot, 'jawPivot', [0, -0.065, 0.06]);
      addPart(draft.jawPivot, pool.geo('boar:jaw', () => new THREE.ConeGeometry(0.05, 0.27, 4).rotateX(HALF_PI)), pool.mat(jaw), [0, 0, 0.135]);

      draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, 0.1, -0.33]);
      addPart(draft.tailPivot, pool.geo('boar:tail', () => new THREE.CylinderGeometry(0.012, 0.018, 0.16, 4)), pool.mat(coat), [0, -0.07, -0.02], [0.3, 0, 0]);
      addPart(draft.tailPivot, pool.geo('boar:tuft', () => new THREE.DodecahedronGeometry(0.028, 0)), pool.mat(mane), [0, -0.16, -0.045]);
      attachQuadLimbs(draft, pool, [coat, jaw, 0x1a1512], [0.38, 0.4, 0.05, 0.056], 'hoof', [0.13, -0.02, 0.2], [0.13, 0, -0.22]);
      return;
    }

    case 'ibex': {
      const [coat, pale, dark, horn, ridge] = [0xa08c6c, 0xd9cdb4, 0x4a3d2e, 0x7d6a52, 0x5c4c3a];
      bodyPivot.position.y = 0.5;

      addPart(bodyPivot, loftedGeo(pool, 'ibex:loft', [[-0.3, 0.145, 0.165, 0.03], [-0.1, 0.16, 0.18, 0.03], [0.1, 0.165, 0.19, 0.03], [0.27, 0.14, 0.17, 0.04]], 7, [0.06, 0.06]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
      addPart(bodyPivot, pool.geo('ibex:belly', () => new THREE.DodecahedronGeometry(0.16, 0)), pool.mat(pale), [0, -0.08, 0], undefined, [0.75, 0.55, 1.8]);
      addPair(bodyPivot, pool.geo('ibex:flank', () => new THREE.BoxGeometry(0.014, 0.034, 0.42)), pool.mat(dark), [0.152, -0.03, 0]);

      const neck = addPivot(bodyPivot, 'neckPivot', [0, 0.1, 0.26], 0.4);
      draft.neckPivot = neck;
      addPart(neck, loftedGeo(pool, 'ibex:neck', [[0, 0.1, 0.11], [0.16, 0.08, 0.09], [0.28, 0.07, 0.075]], 6, [0.03, 0.03]), pool.mat(coat), [0, 0, 0], [-HALF_PI, 0, 0]);

      headPivot.position.set(0, 0.28, 0.03);
      headPivot.rotation.x = -0.4;
      neck.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'ibex:head', [[-0.04, 0.08, 0.085, 0.02], [0.07, 0.07, 0.075, 0.01], [0.2, 0.04, 0.042, -0.01]], 6, [0.04, 0.03]), pool.mat(coat), [0, 0, 0]);
      addPart(headPivot, noseGeo, darkMat, [0, -0.008, 0.235], undefined, [0.9, 0.8, 0.8]);
      addPair(headPivot, eyeGeo, pool.mat(0xc79a3c, 0.38), [0.072, 0.04, 0.06]);
      addPart(headPivot, pool.geo('ibex:beard', () => new THREE.ConeGeometry(0.03, 0.12, 4)), pool.mat(dark), [0, -0.1, 0.1], [Math.PI - 0.2, 0, 0]);
      addEars(
        draft,
        pool.geo('ibex:earO', () => new THREE.ConeGeometry(0.036, 0.11, 4)),
        pool.geo('ibex:earI', () => new THREE.ConeGeometry(0.02, 0.08, 3)),
        pool.mat(coat),
        pool.mat(pale),
        [0.08, 0.04, -0.035],
        [-0.3, 0, 1.15],
        [[0, 0.05, 0], [0, 0.045, 0.012]],
      );

      // Long ridged horns sweeping up and back in an arc, five tapering lengths a side.
      const knob = pool.geo('ibex:knob', () => new THREE.BoxGeometry(0.052, 0.02, 0.03));
      for (const s of [-1, 1] as const) {
        const hornPivot = addPivot(headPivot, s < 0 ? 'hornL' : 'hornR', [s * 0.045, 0.08, -0.01]);
        hornPivot.rotation.set(-0.3, 0, -s * 0.2);
        let y = 0;
        let z = 0;
        let bend = 0;
        for (let i = 0; i < 5; i += 1) {
          const length = 0.115 - i * 0.008;
          const radius = 0.032 - i * 0.0045;
          bend += 0.3;
          const dy = Math.cos(bend) * length;
          const dz = -Math.sin(bend) * length;
          const segment = pool.geo(`ibex:horn${i}`, () => new THREE.CylinderGeometry(radius * 0.82, radius, length * 1.12, 5, 1, true));
          addPart(hornPivot, segment, pool.mat(horn, 0.7), [0, y + dy / 2, z + dz / 2], [-bend, 0, 0]);
          addPart(hornPivot, knob, pool.mat(ridge, 0.7), [0, y + dy * 0.5 + Math.sin(bend) * radius, z + dz * 0.5 + Math.cos(bend) * radius], [-bend, 0, 0], [1 - i * 0.12, 1, 1]);
          y += dy;
          z += dz;
        }
      }

      draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, 0.1, -0.31]);
      addPart(draft.tailPivot, pool.geo('ibex:tail', () => new THREE.ConeGeometry(0.036, 0.1, 4)), pool.mat(dark), [0, -0.02, -0.03], [-2.3, 0, 0]);
      attachQuadLimbs(draft, pool, [coat, dark, 0x2b241c], [0.5, 0.5, 0.045, 0.05], 'hoof', [0.115, -0.01, 0.19], [0.12, 0, -0.2]);
      return;
    }

    case 'bison': {
      const [coat, hump, mane, beard, hornHex] = [0x5a3d28, 0x4a3020, 0x3b2718, 0x2a1c12, 0x2b2622];
      draft.gait = 'heavy';
      bodyPivot.position.y = 0.56;

      addPart(bodyPivot, loftedGeo(pool, 'bison:loft', [[-0.36, 0.18, 0.21, 0], [-0.14, 0.21, 0.25, 0.02], [0.1, 0.25, 0.31, 0.06], [0.3, 0.21, 0.27, 0.05]], 8, [0.07, 0.06]), pool.mat(coat), [0, 0, 0], undefined, undefined, 'torso');
      addPart(bodyPivot, pool.geo('bison:hump', () => new THREE.DodecahedronGeometry(0.24, 0)), pool.mat(hump), [0, 0.27, 0.12], undefined, [0.85, 0.62, 1.25]);
      addPart(bodyPivot, pool.geo('bison:cape', () => new THREE.DodecahedronGeometry(0.22, 0)), pool.mat(mane), [0, 0.01, 0.3], undefined, [1.1, 1.3, 0.8]);

      headPivot.position.set(0, -0.02, 0.44);
      headPivot.rotation.x = 0.35;
      bodyPivot.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'bison:skull', [[-0.06, 0.14, 0.15, 0.03], [0.08, 0.12, 0.13, 0], [0.24, 0.075, 0.07, -0.03]], 7, [0.05, 0.02]), pool.mat(mane), [0, 0, 0]);
      addPart(headPivot, pool.geo('bison:forelock', () => new THREE.DodecahedronGeometry(0.1, 0)), pool.mat(beard), [0, 0.13, 0.03], undefined, [1.2, 0.8, 0.9]);
      addPart(headPivot, pool.geo('bison:muzzle', () => new THREE.CylinderGeometry(0.06, 0.076, 0.085, 6).rotateX(HALF_PI)), pool.mat(beard), [0, -0.035, 0.27]);
      addPart(headPivot, noseGeo, darkMat, [0, -0.025, 0.32], undefined, [1.6, 1, 0.8]);
      addPart(headPivot, pool.geo('bison:beard', () => new THREE.ConeGeometry(0.06, 0.2, 5)), pool.mat(beard), [0, -0.2, 0.1], [Math.PI, 0, 0]);
      addPair(headPivot, eyeGeo, darkMat, [0.118, 0.03, 0.09]);
      const hornBase = pool.geo('bison:horn1', () => new THREE.CylinderGeometry(0.02, 0.03, 0.1, 5));
      const hornTip = pool.geo('bison:horn2', () => new THREE.ConeGeometry(0.02, 0.12, 5));
      for (const s of [-1, 1] as const) {
        const hornPivot = addPivot(headPivot, s < 0 ? 'hornL' : 'hornR', [s * 0.125, 0.1, 0]);
        addPart(hornPivot, hornBase, pool.mat(hornHex, 0.6), [s * 0.045, 0.01, 0], [0, 0, -s * 1.35]);
        addPart(hornPivot, hornTip, pool.mat(hornHex, 0.6), [s * 0.105, 0.07, 0], [0, 0, s * 0.3]);
      }
      const [eL, eR] = addPair(headPivot, pool.geo('bison:ear', () => new THREE.DodecahedronGeometry(0.04, 0)), pool.mat(mane), [0.155, 0.05, -0.04], undefined, [1.3, 0.7, 0.6]);
      eL.name = 'earL';
      eR.name = 'earR';
      draft.earL = eL;
      draft.earR = eR;

      draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, 0.1, -0.39]);
      addPart(draft.tailPivot, pool.geo('bison:tail', () => new THREE.CylinderGeometry(0.014, 0.02, 0.26, 4)), pool.mat(coat), [0, -0.13, -0.02]);
      addPart(draft.tailPivot, pool.geo('bison:tuft', () => new THREE.ConeGeometry(0.036, 0.1, 4)), pool.mat(beard), [0, -0.3, -0.02], [Math.PI, 0, 0]);
      attachQuadLimbs(draft, pool, [hump, mane, 0x1c1410], [0.5, 0.52, 0.064, 0.072], 'hoof', [0.16, -0.06, 0.24], [0.16, -0.04, -0.26]);
      return;
    }

    case 'tortoise': {
      const [shell, scute, rim, plastron, skin, scale] = [0xb9a04a, 0x4b4024, 0x8f7a3a, 0xd6c48a, 0x8a7d4e, 0x6b5d34];
      draft.gait = 'plod';
      bodyPivot.position.y = 0.17;

      addPart(bodyPivot, loftedGeo(pool, 'tortoise:shell', [[-0.24, 0.2, 0.17, 0.07], [-0.1, 0.25, 0.24, 0.1], [0.08, 0.25, 0.24, 0.1], [0.22, 0.2, 0.16, 0.07]], 8, [0.04, 0.04]), pool.mat(shell, 0.7), [0, 0, 0], undefined, undefined, 'shell');
      const plate = pool.geo('tortoise:plate', () => new THREE.CylinderGeometry(0.06, 0.085, 0.03, 6));
      const scutes: readonly [number, number, number, number, number][] = [
        [0, 0.335, -0.01, 0, 0],
        [0, 0.305, 0.14, 0.45, 0],
        [0, 0.305, -0.16, -0.45, 0],
        [-0.16, 0.26, 0.07, 0.2, 0.75],
        [0.16, 0.26, 0.07, 0.2, -0.75],
        [-0.16, 0.26, -0.09, -0.2, 0.75],
        [0.16, 0.26, -0.09, -0.2, -0.75],
      ];
      for (const [px, py, pz, rx, rz] of scutes) {
        addPart(bodyPivot, plate, pool.mat(scute, 0.74), [px, py, pz], [rx, 0, rz]);
      }
      addPart(bodyPivot, pool.geo('tortoise:rim', () => new THREE.CylinderGeometry(0.27, 0.29, 0.05, 8)), pool.mat(rim, 0.8), [0, 0.005, -0.01], undefined, [1, 1, 1.08]);
      addPart(bodyPivot, pool.geo('tortoise:plastron', () => new THREE.CylinderGeometry(0.22, 0.21, 0.04, 8)), pool.mat(plastron), [0, -0.035, -0.01], undefined, [0.95, 1, 1.1]);

      draft.neckPivot = addPivot(bodyPivot, 'neckPivot', [0, 0, 0.26]);
      addPart(draft.neckPivot, pool.geo('tortoise:neck', () => new THREE.CylinderGeometry(0.04, 0.056, 0.13, 6).rotateX(HALF_PI)), pool.mat(skin), [0, 0.01, 0.05]);
      headPivot.position.set(0, 0.02, 0.1);
      draft.neckPivot.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'tortoise:head', [[-0.03, 0.06, 0.058, 0.01], [0.05, 0.062, 0.06, 0.01], [0.12, 0.038, 0.038, -0.005]], 6, [0.03, 0.02]), pool.mat(skin), [0, 0, 0]);
      addPart(headPivot, pool.geo('tortoise:beak', () => new THREE.ConeGeometry(0.03, 0.06, 4).rotateX(Math.PI * 0.62)), pool.mat(scale, 0.65), [0, -0.012, 0.135]);
      addPair(headPivot, eyeGeo, darkMat, [0.05, 0.03, 0.065], undefined, [0.9, 0.9, 0.9]);
      addPair(headPivot, pool.geo('tortoise:cheek', () => new THREE.OctahedronGeometry(0.02, 0)), pool.mat(0xe0c24a), [0.058, 0.002, 0.045], undefined, [0.5, 1, 1.2]);

      draft.tailPivot = addPivot(bodyPivot, 'tailPivot', [0, -0.02, -0.27]);
      addPart(draft.tailPivot, pool.geo('tortoise:tail', () => new THREE.ConeGeometry(0.03, 0.1, 4).rotateX(-HALF_PI)), pool.mat(skin), [0, 0, -0.04]);
      addPart(draft.tailPivot, pool.geo('tortoise:spur', () => new THREE.ConeGeometry(0.012, 0.04, 3).rotateX(-HALF_PI)), pool.mat(scute), [0, 0, -0.1]);

      const upper = pool.geo('tortoise:upper', () => new THREE.CylinderGeometry(0.046, 0.05, 0.1, 6));
      const lower = pool.geo('tortoise:lower', () => new THREE.CylinderGeometry(0.052, 0.058, 0.09, 6));
      const claw = pool.geo('tortoise:claw', () => new THREE.ConeGeometry(0.014, 0.04, 3).rotateX(HALF_PI));
      attachSprawledLimbs(draft, 0.17, 0.16, -0.02, 0.15, -0.16, (isFront, s, leg, shin) => {
        addPart(leg, upper, pool.mat(skin), [s * 0.03, -0.03, 0], [0, 0, -s * 0.5]);
        shin.position.set(s * 0.065, -0.07, 0);
        addPart(shin, lower, pool.mat(scale), [0, -0.035, 0]);
        for (const cx of [-0.03, 0, 0.03]) {
          addPart(shin, claw, pool.mat(scute, 0.6), [cx, -0.07, isFront ? 0.05 : 0.045]);
        }
      });
      return;
    }

    case 'adder': {
      const [scales, zigzag, belly] = [0x9a9480, 0x2b2a26, 0x5c5a52];
      draft.gait = 'slither';
      bodyPivot.position.y = 0.05;
      const diamond = pool.geo('adder:diamond', () => new THREE.OctahedronGeometry(0.03, 0));
      const zig = (parent: THREE.Object3D, from: number, to: number, height: number, start: number): void => {
        let side = start;
        for (let z = from; z <= to + 1e-6; z += 0.075) {
          addPart(parent, diamond, pool.mat(zigzag, 0.7), [side * 0.014, height, z], [0, side * 0.5, 0], [0.85, 0.22, 1.4]);
          side = -side;
        }
      };

      addPart(bodyPivot, loftedGeo(pool, 'adder:body', [[-0.2, 0.058, 0.044], [0, 0.066, 0.05], [0.2, 0.06, 0.046]], 6, [0.01, 0.01]), pool.mat(scales, 0.7), [0, 0, 0], undefined, undefined, 'torso');
      addPart(bodyPivot, pool.geo('adder:bellyMid', () => new THREE.BoxGeometry(0.07, 0.012, 0.4)), pool.mat(belly, 0.7), [0, -0.042, 0]);
      zig(bodyPivot, -0.17, 0.17, 0.044, 1);

      const neck = addPivot(bodyPivot, 'neckPivot', [0, 0, 0.2]);
      draft.neckPivot = neck;
      addPart(neck, loftedGeo(pool, 'adder:neck', [[0, 0.06, 0.046], [0.2, 0.044, 0.036]], 6, [0.01, 0.01]), pool.mat(scales, 0.7), [0, 0, 0]);
      zig(neck, 0.03, 0.17, 0.04, -1);

      headPivot.position.set(0, 0.006, 0.2);
      neck.add(headPivot);
      addPart(headPivot, loftedGeo(pool, 'adder:head', [[-0.02, 0.044, 0.032, 0], [0.05, 0.066, 0.038, 0.002], [0.13, 0.03, 0.022, -0.004]], 6, [0.02, 0.02]), pool.mat(scales, 0.7), [0, 0, 0]);
      addPair(headPivot, pool.geo('adder:vMark', () => new THREE.BoxGeometry(0.014, 0.01, 0.075)), pool.mat(zigzag, 0.7), [0.02, 0.038, 0.03], [0, 0.42, 0]);
      addPair(headPivot, eyeGeo, pool.mat(0xb5482a, 0.38), [0.048, 0.022, 0.075], undefined, [0.7, 0.7, 0.7]);
      draft.jawPivot = addPivot(headPivot, 'jawPivot', [0, -0.012, 0.13]);
      addPair(draft.jawPivot, pool.geo('adder:tongue', () => new THREE.ConeGeometry(0.005, 0.06, 3).rotateX(HALF_PI)), pool.mat(0x5a1a1a, 0.5), [0.008, 0, 0.03], [0, 0.28, 0]);

      const tail = addPivot(bodyPivot, 'tailPivot', [0, 0, -0.2]);
      addPart(tail, loftedGeo(pool, 'adder:tail1', [[-0.22, 0.044, 0.035], [0, 0.058, 0.044]], 6, [0.01, 0.01]), pool.mat(scales, 0.7), [0, 0, 0]);
      zig(tail, -0.2, -0.04, 0.038, -1);
      const tip = addPivot(tail, 'tailTipPivot', [0, 0, -0.22]);
      addPart(tip, loftedGeo(pool, 'adder:tail2', [[-0.24, 0.008, 0.008], [-0.1, 0.026, 0.022], [0, 0.044, 0.035]], 6, [0.02, 0.01]), pool.mat(scales, 0.7), [0, 0, 0]);
      zig(tip, -0.14, -0.03, 0.026, 1);
      draft.tailPivot = tail;
      draft.tailTipPivot = tip;

      // A resting S: each joint yawed against the next, as an adder lies when basking.
      neck.rotation.y = 0.55;
      headPivot.rotation.y = -0.4;
      tail.rotation.y = 0.6;
      tip.rotation.y = -0.75;
      markRestRot(neck);
      markRestRot(tail);
      markRestRot(tip);
      return;
    }
  }
}
