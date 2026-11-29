import * as THREE from 'three';

import { loftedGeo } from './rigHelpers';
import {
  addPart,
  markRestRot,
  type ModelResourcePool,
  type RigDraft,
} from './rigTypes';

export type AerialBirdSpeciesId = 'bird' | 'falcon' | 'seagull';

export function buildAerialBird(
  speciesId: AerialBirdSpeciesId,
  draft: RigDraft,
  pool: ModelResourcePool,
): void {
  const { bodyPivot, headPivot } = draft;
  const isFalcon = speciesId === 'falcon';
  const isGull = speciesId === 'seagull';

  const mantleHex = isGull ? 0x8a9aa6 : isFalcon ? 0x5c4534 : 0x3e8f58;
  const crownHex = isGull ? 0xf6f9fc : isFalcon ? 0x453225 : 0x357d4c;
  const covertHex = isGull ? 0x9aaab6 : isFalcon ? 0x6e533e : 0x4ca368;
  const tipHex = isGull ? 0x262e34 : isFalcon ? 0x342419 : 0x244f33;
  const breastHex = isGull ? 0xf7fafc : isFalcon ? 0xe4d3ba : 0xe0784b;
  const bellyHex = isGull ? 0xf2f6f9 : isFalcon ? 0xd2bda0 : 0xf2eadc;
  const beakHex = isGull ? 0xeab838 : isFalcon ? 0x332924 : 0xe8c247;
  const legHex = isGull ? 0xe29238 : isFalcon ? 0xe0ad34 : 0x8f6b4e;

  const spanInner = isFalcon ? 0.36 : isGull ? 0.34 : 0.24;
  const spanOuter = isFalcon ? 0.44 : isGull ? 0.4 : 0.25;
  const chord = isFalcon ? 0.22 : isGull ? 0.2 : 0.17;

  const eyeGeo = pool.geo('eye', () => new THREE.OctahedronGeometry(0.032, 0));
  const darkMat = pool.mat(0x1d2124, 0.48);

  const torsoGeo = loftedGeo(pool, `bird:loft:${speciesId}`, [
    [-0.22, 0.085, 0.085, 0.02],
    [-0.06, 0.135, 0.13, 0.025],
    [0.1, 0.145, 0.145, 0.02],
    [0.21, 0.1, 0.105, 0.04],
  ], 7, [0.04, 0.04]);
  addPart(bodyPivot, torsoGeo, pool.mat(isGull ? 0xf5f8fb : mantleHex, 0.76), [0, 0, 0], undefined, undefined, 'torso');
  if (isGull) {
    addPart(bodyPivot, pool.geo('gull:saddle', () => new THREE.DodecahedronGeometry(0.135, 0)), pool.mat(mantleHex, 0.76), [0, 0.09, -0.02], undefined, [1.02, 0.45, 1.35]);
  }

  // Prominent sculpted pectoral breast keel + belly!
  const keelGeo = loftedGeo(pool, `bird:keel:${speciesId}`, [
    [-0.14, 0.075, 0.055, -0.05],
    [0.02, 0.115, 0.095, -0.055],
    [0.17, 0.095, 0.08, -0.025],
  ], 6, [0.03, 0.04]);
  addPart(bodyPivot, keelGeo, pool.mat(breastHex, 0.8), [0, 0, 0]);
  addPart(bodyPivot, pool.geo('bird:undertail', () => new THREE.ConeGeometry(0.065, 0.14, 4).rotateX(-Math.PI / 2)), pool.mat(bellyHex, 0.8), [0, -0.03, -0.2]);

  // Tucked perched feet / raptor talons underneath keel.
  const talonGeo = pool.geo('bird:talon', () => new THREE.OctahedronGeometry(0.038, 0));
  addPart(bodyPivot, talonGeo, pool.mat(legHex, 0.65), [-0.055, -0.125, -0.02], undefined, [0.75, 0.75, 1.35]);
  addPart(bodyPivot, talonGeo, pool.mat(legHex, 0.65), [0.055, -0.125, -0.02], undefined, [0.75, 0.75, 1.35]);

  headPivot.position.set(0, 0.095, 0.21);
  bodyPivot.add(headPivot);
  addPart(headPivot, loftedGeo(pool, `bird:skull:${speciesId}`, [
    [-0.04, 0.088, 0.088, 0.02],
    [0.05, 0.092, 0.09, 0.025],
    [0.12, 0.062, 0.062, 0.01],
  ], 6, [0.04, 0.03]), pool.mat(crownHex, 0.76), [0, 0, 0]);
  addPart(headPivot, eyeGeo, darkMat, [-0.074, 0.035, 0.065]);
  addPart(headPivot, eyeGeo, darkMat, [0.074, 0.035, 0.065]);

  if (isFalcon) {
    // Yellow raptor cere + sharply down-hooked dark beak + malar moustache stripes + fierce brow!
    addPart(headPivot, pool.geo('falcon:cere', () => new THREE.DodecahedronGeometry(0.038, 0)), pool.mat(0xe6b438, 0.55), [0, 0.015, 0.135], undefined, [1.0, 0.85, 0.75]);
    addPart(headPivot, pool.geo('falcon:beakU', () => new THREE.ConeGeometry(0.034, 0.1, 4).rotateX(Math.PI * 0.62)), pool.mat(beakHex, 0.5), [0, 0.0, 0.175]);
    addPart(headPivot, pool.geo('falcon:hook', () => new THREE.ConeGeometry(0.02, 0.065, 3).rotateX(Math.PI * 0.88)), pool.mat(0x1b1614, 0.45), [0, -0.032, 0.205]);
    const malarGeo = pool.geo('falcon:malar', () => new THREE.BoxGeometry(0.018, 0.055, 0.048));
    addPart(headPivot, malarGeo, pool.mat(0x241b16), [-0.076, -0.005, 0.065], [0.2, 0, 0]);
    addPart(headPivot, malarGeo, pool.mat(0x241b16), [0.076, -0.005, 0.065], [0.2, 0, 0]);
    const browGeo = pool.geo('falcon:brow', () => new THREE.BoxGeometry(0.035, 0.018, 0.065));
    addPart(headPivot, browGeo, pool.mat(crownHex), [-0.07, 0.058, 0.065], [0, 0, -0.2]);
    addPart(headPivot, browGeo, pool.mat(crownHex), [0.07, 0.058, 0.065], [0, 0, 0.2]);
  } else if (isGull) {
    addPart(headPivot, pool.geo('gull:bill', () => new THREE.ConeGeometry(0.032, 0.16, 4).rotateX(Math.PI * 0.54)), pool.mat(beakHex, 0.52), [0, 0.005, 0.185]);
    addPart(headPivot, pool.geo('gull:gonys', () => new THREE.OctahedronGeometry(0.018, 0)), pool.mat(0xd64232, 0.5), [0, -0.015, 0.22]);
  } else {
    const cheekGeo = pool.geo('song:cheek', () => new THREE.OctahedronGeometry(0.044, 0));
    addPart(headPivot, cheekGeo, pool.mat(breastHex, 0.78), [-0.068, 0.005, 0.055], undefined, [0.5, 0.85, 1]);
    addPart(headPivot, cheekGeo, pool.mat(breastHex, 0.78), [0.068, 0.005, 0.055], undefined, [0.5, 0.85, 1]);
    addPart(headPivot, pool.geo('song:beak', () => new THREE.ConeGeometry(0.032, 0.135, 4).rotateX(Math.PI / 2)), pool.mat(beakHex, 0.52), [0, 0.01, 0.175]);
  }

  // Fanned multi-feather rectrix tail!
  const tail = new THREE.Group();
  tail.name = 'tailPivot';
  tail.position.set(0, 0.02, -0.23);
  markRestRot(tail);
  const rectrixGeo = pool.geo(`bird:rectrix:${speciesId}`, () =>
    new THREE.ConeGeometry(0.065, isFalcon ? 0.32 : 0.27, 4).rotateX(-Math.PI / 2),
  );
  const tailHex = isGull ? 0xf5f8fb : tipHex;
  addPart(tail, rectrixGeo, pool.mat(tailHex, 0.78), [0, 0.005, -0.13], undefined, [0.95, 0.2, 1]);
  addPart(tail, rectrixGeo, pool.mat(tailHex, 0.78), [-0.055, 0, -0.12], [0, 0.28, 0], [0.82, 0.18, 0.96]);
  addPart(tail, rectrixGeo, pool.mat(tailHex, 0.78), [0.055, 0, -0.12], [0, -0.28, 0], [0.82, 0.18, 0.96]);
  addPart(tail, pool.geo('bird:tailCov', () => new THREE.OctahedronGeometry(0.065, 0)), pool.mat(mantleHex, 0.78), [0, 0.022, -0.04], undefined, [1.1, 0.35, 1.1]);
  bodyPivot.add(tail);
  draft.tailPivot = tail;

  // Multi-panel swept wings (`wingL/R` inner covert + secondaries -> `wingOuterL/R` swept primaries + outer finger)!
  const covertGeo = pool.geo(`wingCov:${spanInner}:${chord}`, () =>
    new THREE.BoxGeometry(spanInner * 0.96, 0.036, chord * 0.46),
  );
  const secGeo = pool.geo(`wingSec:${spanInner}:${chord}`, () =>
    new THREE.BoxGeometry(spanInner, 0.022, chord * 0.72),
  );
  const priMainGeo = pool.geo(`wingPri1:${spanOuter}:${chord}`, () =>
    new THREE.ConeGeometry(chord * 0.52, spanOuter, 4),
  );
  const priTrailGeo = pool.geo(`wingPri2:${spanOuter}:${chord}`, () =>
    new THREE.ConeGeometry(chord * 0.38, spanOuter * 0.82, 4),
  );

  for (const s of [-1, 1] as const) {
    const inner = new THREE.Group();
    inner.name = s < 0 ? 'wingL' : 'wingR';
    inner.position.set(s * 0.1, 0.055, 0.035);
    markRestRot(inner);
    addPart(inner, covertGeo, pool.mat(covertHex, 0.76), [s * spanInner * 0.48, 0.01, 0.035], [0, -s * 0.08, 0]);
    addPart(inner, secGeo, pool.mat(mantleHex, 0.78), [s * spanInner * 0.5, -0.004, -0.035], [0, -s * 0.12, 0]);

    const outer = new THREE.Group();
    outer.name = s < 0 ? 'wingOuterL' : 'wingOuterR';
    outer.position.set(s * spanInner, 0, -0.01);
    markRestRot(outer);
    addPart(outer, priMainGeo, pool.mat(tipHex, 0.78), [s * spanOuter * 0.46, 0.002, -0.035], [0, -s * 0.24, -s * (Math.PI / 2)], [1, 1, 0.2]);
    addPart(outer, priTrailGeo, pool.mat(mantleHex, 0.78), [s * spanOuter * 0.34, -0.004, -0.085], [0, -s * 0.38, -s * (Math.PI / 2)], [1, 1, 0.18]);
    inner.add(outer);
    bodyPivot.add(inner);

    if (s < 0) {
      draft.wingL = inner;
      draft.wingOuterL = outer;
    } else {
      draft.wingR = inner;
      draft.wingOuterR = outer;
    }
  }
}
