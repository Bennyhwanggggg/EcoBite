import * as THREE from 'three';

import {
  metersPerSecToRenderSpeed,
  SPECIES_LOCOMOTION_PROFILES,
} from '../sim/locomotion';
import type { HabitatCategory } from './terrain';

export const RENDER_ANIMAL_SPECIES = [
  // Terrestrial (5)
  'rabbit',
  'deer',
  'fox',
  'wolf',
  'bear',
  // Aquatic (3)
  'fish',
  'dolphin',
  'shark',
  // Amphibious (3)
  'turtle',
  'crocodile',
  'frog',
  // Aerial (3)
  'bird',
  'falcon',
  'seagull',
] as const;

export type RenderAnimalSpeciesId = (typeof RENDER_ANIMAL_SPECIES)[number];

export type AnimalActionState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'swim'
  | 'fly'
  | 'eat'
  | 'hunt'
  | 'dying';

export type SpeciesRenderSpec = {
  id: RenderAnimalSpeciesId;
  habitat: HabitatCategory;
  /** Overall scale multiplier so rabbit < fox < wolf < deer/bear, etc. */
  scale: number;
  /** Natural cruising speed in world units / sec when autonomously roaming. */
  cruiseSpeed: number;
  /** Nominal flight altitude above ground/water for aerial species. */
  flightAltitude: number;
  /** Nominal swim submergence relative to water surface for aquatic species. */
  swimDepth: number;
};

export const SPECIES_RENDER_SPECS: Record<RenderAnimalSpeciesId, SpeciesRenderSpec> = {
  rabbit: {
    id: 'rabbit',
    habitat: 'terrestrial',
    scale: 1.08,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.rabbit.speedsMps.cruise),
    flightAltitude: 0,
    swimDepth: 0,
  },
  deer: {
    id: 'deer',
    habitat: 'terrestrial',
    scale: 1.92,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.deer.speedsMps.cruise),
    flightAltitude: 0,
    swimDepth: 0,
  },
  fox: {
    id: 'fox',
    habitat: 'terrestrial',
    scale: 1.36,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.fox.speedsMps.cruise),
    flightAltitude: 0,
    swimDepth: 0,
  },
  wolf: {
    id: 'wolf',
    habitat: 'terrestrial',
    scale: 1.66,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.wolf.speedsMps.cruise),
    flightAltitude: 0,
    swimDepth: 0,
  },
  bear: {
    id: 'bear',
    habitat: 'terrestrial',
    scale: 2.22,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.bear.speedsMps.cruise),
    flightAltitude: 0,
    swimDepth: 0,
  },
  fish: {
    id: 'fish',
    habitat: 'aquatic',
    scale: 1.02,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.fish.speedsMps.cruise),
    flightAltitude: 0,
    swimDepth: -0.22,
  },
  dolphin: {
    id: 'dolphin',
    habitat: 'aquatic',
    scale: 1.85,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.dolphin.speedsMps.cruise),
    flightAltitude: 0,
    swimDepth: -0.18,
  },
  shark: {
    id: 'shark',
    habitat: 'aquatic',
    scale: 2.18,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.shark.speedsMps.cruise),
    flightAltitude: 0,
    swimDepth: -0.2,
  },
  turtle: {
    id: 'turtle',
    habitat: 'amphibious',
    scale: 1.26,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.turtle.speedsMps.cruise),
    flightAltitude: 0,
    swimDepth: -0.12,
  },
  crocodile: {
    id: 'crocodile',
    habitat: 'amphibious',
    scale: 1.98,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.crocodile.speedsMps.cruise),
    flightAltitude: 0,
    swimDepth: -0.1,
  },
  frog: {
    id: 'frog',
    habitat: 'amphibious',
    scale: 0.92,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.frog.speedsMps.cruise),
    flightAltitude: 0,
    swimDepth: -0.08,
  },
  bird: {
    id: 'bird',
    habitat: 'aerial',
    scale: 1.08,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.bird.speedsMps.cruise),
    flightAltitude: 4.5,
    swimDepth: 0,
  },
  falcon: {
    id: 'falcon',
    habitat: 'aerial',
    scale: 1.52,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.falcon.speedsMps.cruise),
    flightAltitude: 8.6,
    swimDepth: 0,
  },
  seagull: {
    id: 'seagull',
    habitat: 'aerial',
    scale: 1.28,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES.seagull.speedsMps.cruise),
    flightAltitude: 5.6,
    swimDepth: 0,
  },
};

export function isRenderAnimalSpecies(id: string): id is RenderAnimalSpeciesId {
  return Object.prototype.hasOwnProperty.call(SPECIES_RENDER_SPECS, id);
}

export type AnimalRig = {
  speciesId: RenderAnimalSpeciesId;
  spec: SpeciesRenderSpec;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  neckPivot?: THREE.Group;
  headPivot: THREE.Group;
  jawPivot?: THREE.Group;
  tailPivot?: THREE.Group;
  tailTipPivot?: THREE.Group;
  earL?: THREE.Object3D;
  earR?: THREE.Object3D;
  legFL?: THREE.Group;
  legFR?: THREE.Group;
  legBL?: THREE.Group;
  legBR?: THREE.Group;
  wingL?: THREE.Group;
  wingOuterL?: THREE.Group;
  wingR?: THREE.Group;
  wingOuterR?: THREE.Group;
  finL?: THREE.Group;
  finR?: THREE.Group;
  dorsalFin?: THREE.Object3D;
  baseHeadY: number;
  baseHeadRotX: number;
  baseNeckRotX: number;
  baseBodyY: number;
};

/**
 * Shared material & geometry cache so dozens of instances of the 14 species
 * share flat-shaded GPU buffers cleanly without per-spawn shader churn.
 */
export class ModelResourcePool {
  private readonly materials = new Map<number, THREE.MeshStandardMaterial>();
  private readonly geometries = new Map<string, THREE.BufferGeometry>();

  mat(hex: number, roughness = 0.84): THREE.MeshStandardMaterial {
    const key = hex * 1000 + Math.round(roughness * 100);
    let m = this.materials.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: hex,
        flatShading: true,
        roughness,
        metalness: 0.02,
      });
      this.materials.set(key, m);
    }
    return m;
  }

  geo(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let g = this.geometries.get(key);
    if (!g) {
      g = factory();
      this.geometries.set(key, g);
    }
    return g;
  }

  dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
    this.geometries.clear();
    this.materials.clear();
  }
}

function addPart(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pos: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number],
  name?: string,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(pos[0], pos[1], pos[2]);
  if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) mesh.scale.set(scale[0], scale[1], scale[2]);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function makeLeg(
  pool: ModelResourcePool,
  upperColor: number,
  lowerColor: number,
  length: number,
  thickness: number,
  tag: string,
): THREE.Group {
  const pivot = new THREE.Group();
  pivot.name = tag;
  const upperLen = length * 0.56;
  const lowerLen = length * 0.5;

  const upperGeo = pool.geo(`legU:${thickness.toFixed(3)}:${upperLen.toFixed(3)}`, () =>
    new THREE.CylinderGeometry(thickness * 0.78, thickness, upperLen, 5).rotateX(Math.PI),
  );
  const lowerGeo = pool.geo(`legL:${thickness.toFixed(3)}:${lowerLen.toFixed(3)}`, () =>
    new THREE.CylinderGeometry(thickness * 0.56, thickness * 0.75, lowerLen, 5).rotateX(Math.PI),
  );
  const pawGeo = pool.geo(`paw:${thickness.toFixed(3)}`, () =>
    new THREE.DodecahedronGeometry(thickness * 0.72, 0),
  );

  addPart(pivot, upperGeo, pool.mat(upperColor), [0, -upperLen * 0.5, 0]);
  addPart(pivot, lowerGeo, pool.mat(lowerColor), [0, -upperLen - lowerLen * 0.44, 0.01]);
  addPart(
    pivot,
    pawGeo,
    pool.mat(lowerColor),
    [0, -length + thickness * 0.3, thickness * 0.25],
    undefined,
    [0.9, 0.55, 1.25],
  );
  return pivot;
}

/**
 * Construct an articulated, multi-part faceted low-poly animal model facing `+Z`
 * with ground contact at `y = 0` (for terrestrial/amphibious) or center-line at `y = 0`.
 */
export function buildAnimalRig(
  speciesId: RenderAnimalSpeciesId,
  pool = new ModelResourcePool(),
  variantSeed = 0,
): AnimalRig {
  const spec = SPECIES_RENDER_SPECS[speciesId];
  const root = new THREE.Group();
  root.name = `animal:${speciesId}`;

  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'bodyPivot';
  root.add(bodyPivot);

  const headPivot = new THREE.Group();
  headPivot.name = 'headPivot';

  let neckPivot: THREE.Group | undefined;
  let jawPivot: THREE.Group | undefined;
  let tailPivot: THREE.Group | undefined;
  let tailTipPivot: THREE.Group | undefined;
  let earL: THREE.Object3D | undefined;
  let earR: THREE.Object3D | undefined;
  let legFL: THREE.Group | undefined;
  let legFR: THREE.Group | undefined;
  let legBL: THREE.Group | undefined;
  let legBR: THREE.Group | undefined;
  let wingL: THREE.Group | undefined;
  let wingOuterL: THREE.Group | undefined;
  let wingR: THREE.Group | undefined;
  let wingOuterR: THREE.Group | undefined;
  let finL: THREE.Group | undefined;
  let finR: THREE.Group | undefined;
  let dorsalFin: THREE.Object3D | undefined;

  const eyeGeo = pool.geo('eye', () => new THREE.OctahedronGeometry(0.032, 0));
  const darkMat = pool.mat(0x1f2426, 0.55);

  switch (speciesId) {
    case 'rabbit': {
      // Alternate warm fawn & snowy white rabbits matching the world mockup.
      const isWhite = Math.abs(variantSeed) % 3 === 1;
      const coat = isWhite ? 0xf1ede4 : 0xcbb292;
      const belly = 0xf6f3ec;
      const innerEar = 0xe39e98;

      bodyPivot.position.y = 0.28;

      // Arched faceted rump + torso.
      addPart(
        bodyPivot,
        pool.geo('rabbit:torso', () => new THREE.DodecahedronGeometry(0.22, 0)),
        pool.mat(coat),
        [0, 0.04, -0.04],
        [0.18, 0, 0],
        [0.86, 0.92, 1.28],
        'torso',
      );
      addPart(
        bodyPivot,
        pool.geo('rabbit:chest', () => new THREE.OctahedronGeometry(0.16, 0)),
        pool.mat(belly),
        [0, -0.03, 0.14],
        undefined,
        [0.78, 0.78, 0.9],
      );

      // Head + cheeks + pink nose + long V-splayed ears.
      headPivot.position.set(0, 0.17, 0.24);
      bodyPivot.add(headPivot);
      addPart(
        headPivot,
        pool.geo('rabbit:head', () => new THREE.DodecahedronGeometry(0.135, 0)),
        pool.mat(coat),
        [0, 0, 0.04],
        undefined,
        [0.88, 0.88, 1.08],
      );
      addPart(
        headPivot,
        pool.geo('rabbit:nose', () => new THREE.OctahedronGeometry(0.036, 0)),
        pool.mat(innerEar),
        [0, -0.01, 0.17],
      );
      addPart(headPivot, eyeGeo, darkMat, [-0.085, 0.035, 0.09]);
      addPart(headPivot, eyeGeo, darkMat, [0.085, 0.035, 0.09]);

      const earGeo = pool.geo('rabbit:ear', () => new THREE.ConeGeometry(0.046, 0.28, 4));
      const earInGeo = pool.geo('rabbit:earIn', () => new THREE.ConeGeometry(0.028, 0.21, 3));
      const eL = new THREE.Group();
      eL.name = 'earL';
      eL.position.set(-0.055, 0.11, -0.01);
      eL.rotation.set(-0.18, 0, 0.18);
      addPart(eL, earGeo, pool.mat(coat), [0, 0.12, 0]);
      addPart(eL, earInGeo, pool.mat(innerEar), [0, 0.11, 0.018]);

      const eR = new THREE.Group();
      eR.name = 'earR';
      eR.position.set(0.055, 0.11, -0.01);
      eR.rotation.set(-0.18, 0, -0.18);
      addPart(eR, earGeo, pool.mat(coat), [0, 0.12, 0]);
      addPart(eR, earInGeo, pool.mat(innerEar), [0, 0.11, 0.018]);
      headPivot.add(eL, eR);
      earL = eL;
      earR = eR;

      // Fluffy cotton puff tail.
      tailPivot = new THREE.Group();
      tailPivot.name = 'tailPivot';
      tailPivot.position.set(0, 0.05, -0.28);
      addPart(
        tailPivot,
        pool.geo('rabbit:tail', () => new THREE.IcosahedronGeometry(0.085, 0)),
        pool.mat(0xfaf8f4),
        [0, 0, -0.04],
      );
      bodyPivot.add(tailPivot);

      legFL = makeLeg(pool, coat, coat, 0.24, 0.042, 'legFL');
      legFR = makeLeg(pool, coat, coat, 0.24, 0.042, 'legFR');
      legBL = makeLeg(pool, coat, belly, 0.28, 0.058, 'legBL');
      legBR = makeLeg(pool, coat, belly, 0.28, 0.058, 'legBR');
      legFL.position.set(-0.09, -0.04, 0.14);
      legFR.position.set(0.09, -0.04, 0.14);
      legBL.position.set(-0.11, -0.01, -0.14);
      legBR.position.set(0.11, -0.01, -0.14);
      bodyPivot.add(legFL, legFR, legBL, legBR);
      break;
    }

    case 'deer': {
      const coat = 0xb47b49;
      const chest = 0xd9be9b;
      const spots = 0xf2e7d5;
      const antlerHex = 0xe2cfb0;
      const hoof = 0x3b2e26;

      bodyPivot.position.y = 0.64;

      // Sculpted torso + deep chest + fawn back spots.
      addPart(
        bodyPivot,
        pool.geo('deer:torso', () => new THREE.CylinderGeometry(0.17, 0.19, 0.66, 6).rotateX(Math.PI / 2)),
        pool.mat(coat),
        [0, 0.04, 0],
        undefined,
        [0.92, 1.02, 1],
        'torso',
      );
      addPart(
        bodyPivot,
        pool.geo('deer:chest', () => new THREE.DodecahedronGeometry(0.19, 0)),
        pool.mat(chest),
        [0, 0.02, 0.25],
        undefined,
        [0.84, 0.96, 0.9],
      );
      const spotGeo = pool.geo('deer:spot', () => new THREE.OctahedronGeometry(0.038, 0));
      addPart(bodyPivot, spotGeo, pool.mat(spots), [-0.12, 0.17, -0.06], undefined, [1, 0.4, 1.3]);
      addPart(bodyPivot, spotGeo, pool.mat(spots), [0.12, 0.17, -0.02], undefined, [1, 0.4, 1.3]);
      addPart(bodyPivot, spotGeo, pool.mat(spots), [-0.1, 0.16, -0.2], undefined, [1, 0.4, 1.2]);
      addPart(bodyPivot, spotGeo, pool.mat(spots), [0.11, 0.16, -0.18], undefined, [1, 0.4, 1.2]);

      // Graceful upright neck + head + branched multi-tine antlers.
      neckPivot = new THREE.Group();
      neckPivot.name = 'neckPivot';
      neckPivot.position.set(0, 0.12, 0.28);
      neckPivot.rotation.x = 0.34;
      bodyPivot.add(neckPivot);

      addPart(
        neckPivot,
        pool.geo('deer:neck', () => new THREE.CylinderGeometry(0.085, 0.13, 0.38, 5)),
        pool.mat(coat),
        [0, 0.17, 0],
      );

      headPivot.position.set(0, 0.35, 0.03);
      headPivot.rotation.x = -0.3;
      neckPivot.add(headPivot);

      addPart(
        headPivot,
        pool.geo('deer:head', () => new THREE.DodecahedronGeometry(0.12, 0)),
        pool.mat(coat),
        [0, 0.02, 0.05],
        undefined,
        [0.82, 0.85, 1.25],
      );
      addPart(
        headPivot,
        pool.geo('deer:snout', () => new THREE.ConeGeometry(0.068, 0.2, 5).rotateX(Math.PI / 2)),
        pool.mat(chest),
        [0, -0.01, 0.2],
      );
      addPart(headPivot, eyeGeo, darkMat, [0, 0.01, 0.29]);
      addPart(headPivot, eyeGeo, darkMat, [-0.085, 0.04, 0.08]);
      addPart(headPivot, eyeGeo, darkMat, [0.085, 0.04, 0.08]);

      const deerEarGeo = pool.geo('deer:ear', () => new THREE.ConeGeometry(0.045, 0.18, 4));
      earL = addPart(headPivot, deerEarGeo, pool.mat(coat), [-0.11, 0.09, -0.02], [-0.2, 0, 0.78], undefined, 'earL');
      earR = addPart(headPivot, deerEarGeo, pool.mat(coat), [0.11, 0.09, -0.02], [-0.2, 0, -0.78], undefined, 'earR');

      // Multi-pronged antlers!
      const beamGeo = pool.geo('deer:beam', () => new THREE.CylinderGeometry(0.016, 0.028, 0.32, 4));
      const tineGeo = pool.geo('deer:tine', () => new THREE.ConeGeometry(0.018, 0.16, 4));
      for (const sign of [-1, 1] as const) {
        const antler = new THREE.Group();
        antler.name = sign < 0 ? 'antlerL' : 'antlerR';
        antler.position.set(sign * 0.055, 0.11, 0.0);
        antler.rotation.set(-0.22, 0, -sign * 0.36);
        addPart(antler, beamGeo, pool.mat(antlerHex), [0, 0.15, 0]);
        addPart(antler, tineGeo, pool.mat(antlerHex), [0, 0.12, 0.06], [0.65, 0, 0]);
        addPart(antler, tineGeo, pool.mat(antlerHex), [sign * 0.045, 0.25, -0.02], [-0.2, 0, -sign * 0.55]);
        addPart(antler, tineGeo, pool.mat(antlerHex), [-sign * 0.02, 0.31, 0.02], [0.25, 0, sign * 0.25]);
        headPivot.add(antler);
      }

      tailPivot = new THREE.Group();
      tailPivot.name = 'tailPivot';
      tailPivot.position.set(0, 0.11, -0.34);
      addPart(
        tailPivot,
        pool.geo('deer:tail', () => new THREE.ConeGeometry(0.055, 0.16, 4)),
        pool.mat(spots),
        [0, 0.02, -0.05],
        [-0.9, 0, 0],
      );
      bodyPivot.add(tailPivot);

      legFL = makeLeg(pool, coat, hoof, 0.62, 0.048, 'legFL');
      legFR = makeLeg(pool, coat, hoof, 0.62, 0.048, 'legFR');
      legBL = makeLeg(pool, coat, hoof, 0.64, 0.054, 'legBL');
      legBR = makeLeg(pool, coat, hoof, 0.64, 0.054, 'legBR');
      legFL.position.set(-0.12, -0.02, 0.24);
      legFR.position.set(0.12, -0.02, 0.24);
      legBL.position.set(-0.13, 0.0, -0.24);
      legBR.position.set(0.13, 0.0, -0.24);
      bodyPivot.add(legFL, legFR, legBL, legBR);
      break;
    }

    case 'fox': {
      const coat = 0xd4622b;
      const white = 0xf4efe6;
      const socks = 0x2b2523;

      bodyPivot.position.y = 0.36;

      addPart(
        bodyPivot,
        pool.geo('fox:torso', () => new THREE.CylinderGeometry(0.13, 0.15, 0.54, 6).rotateX(Math.PI / 2)),
        pool.mat(coat),
        [0, 0.03, 0],
        undefined,
        [0.9, 0.95, 1],
        'torso',
      );
      addPart(
        bodyPivot,
        pool.geo('fox:bib', () => new THREE.OctahedronGeometry(0.13, 0)),
        pool.mat(white),
        [0, -0.02, 0.22],
        undefined,
        [0.75, 0.85, 0.85],
      );

      headPivot.position.set(0, 0.14, 0.28);
      bodyPivot.add(headPivot);
      addPart(
        headPivot,
        pool.geo('fox:head', () => new THREE.DodecahedronGeometry(0.125, 0)),
        pool.mat(coat),
        [0, 0.02, 0.04],
        undefined,
        [0.95, 0.84, 1.05],
      );
      // Crisp white cheek ruffs + pointed snout.
      addPart(
        headPivot,
        pool.geo('fox:cheeks', () => new THREE.OctahedronGeometry(0.1, 0)),
        pool.mat(white),
        [0, -0.02, 0.07],
        undefined,
        [1.25, 0.55, 0.85],
      );
      addPart(
        headPivot,
        pool.geo('fox:snout', () => new THREE.ConeGeometry(0.062, 0.2, 4).rotateX(Math.PI / 2)),
        pool.mat(coat),
        [0, -0.01, 0.19],
      );
      addPart(headPivot, eyeGeo, darkMat, [0, -0.01, 0.29]);
      addPart(headPivot, eyeGeo, darkMat, [-0.075, 0.035, 0.09]);
      addPart(headPivot, eyeGeo, darkMat, [0.075, 0.035, 0.09]);

      const foxEarGeo = pool.geo('fox:ear', () => new THREE.ConeGeometry(0.052, 0.15, 4));
      earL = addPart(headPivot, foxEarGeo, pool.mat(socks), [-0.075, 0.13, 0.0], [0.1, 0, 0.22], undefined, 'earL');
      earR = addPart(headPivot, foxEarGeo, pool.mat(socks), [0.075, 0.13, 0.0], [0.1, 0, -0.22], undefined, 'earR');

      // Fluffy white-tipped brush tail!
      tailPivot = new THREE.Group();
      tailPivot.name = 'tailPivot';
      tailPivot.position.set(0, 0.06, -0.26);
      addPart(
        tailPivot,
        pool.geo('fox:tailBase', () => new THREE.DodecahedronGeometry(0.11, 0)),
        pool.mat(coat),
        [0, -0.02, -0.14],
        [-0.35, 0, 0],
        [0.85, 0.85, 1.55],
      );
      tailTipPivot = new THREE.Group();
      tailTipPivot.name = 'tailTipPivot';
      tailTipPivot.position.set(0, -0.06, -0.26);
      addPart(
        tailTipPivot,
        pool.geo('fox:tailTip', () => new THREE.ConeGeometry(0.085, 0.2, 5).rotateX(-Math.PI / 2)),
        pool.mat(white),
        [0, 0, -0.08],
      );
      tailPivot.add(tailTipPivot);
      bodyPivot.add(tailPivot);

      legFL = makeLeg(pool, coat, socks, 0.34, 0.038, 'legFL');
      legFR = makeLeg(pool, coat, socks, 0.34, 0.038, 'legFR');
      legBL = makeLeg(pool, coat, socks, 0.35, 0.042, 'legBL');
      legBR = makeLeg(pool, coat, socks, 0.35, 0.042, 'legBR');
      legFL.position.set(-0.09, -0.02, 0.19);
      legFR.position.set(0.09, -0.02, 0.19);
      legBL.position.set(-0.1, -0.01, -0.19);
      legBR.position.set(0.1, -0.01, -0.19);
      bodyPivot.add(legFL, legFR, legBL, legBR);
      break;
    }

    case 'wolf': {
      const coat = 0x6c747d;
      const ruff = 0x9ea7b0;
      const darkBack = 0x4d545c;

      bodyPivot.position.y = 0.48;

      addPart(
        bodyPivot,
        pool.geo('wolf:torso', () => new THREE.CylinderGeometry(0.15, 0.18, 0.64, 6).rotateX(Math.PI / 2)),
        pool.mat(coat),
        [0, 0.03, -0.02],
        undefined,
        [0.92, 1.02, 1],
        'torso',
      );
      // Thick shoulder ruff & chest.
      addPart(
        bodyPivot,
        pool.geo('wolf:ruff', () => new THREE.DodecahedronGeometry(0.21, 0)),
        pool.mat(ruff),
        [0, 0.05, 0.2],
        undefined,
        [0.92, 1.04, 0.95],
      );
      addPart(
        bodyPivot,
        pool.geo('wolf:saddle', () => new THREE.BoxGeometry(0.22, 0.08, 0.42)),
        pool.mat(darkBack),
        [0, 0.17, -0.02],
      );

      headPivot.position.set(0, 0.18, 0.33);
      bodyPivot.add(headPivot);
      addPart(
        headPivot,
        pool.geo('wolf:head', () => new THREE.DodecahedronGeometry(0.145, 0)),
        pool.mat(coat),
        [0, 0.02, 0.04],
        undefined,
        [0.95, 0.9, 1.1],
      );
      addPart(
        headPivot,
        pool.geo('wolf:muzzle', () => new THREE.ConeGeometry(0.072, 0.22, 5).rotateX(Math.PI / 2)),
        pool.mat(ruff),
        [0, 0.0, 0.2],
      );
      jawPivot = new THREE.Group();
      jawPivot.name = 'jawPivot';
      jawPivot.position.set(0, -0.04, 0.08);
      addPart(
        jawPivot,
        pool.geo('wolf:jaw', () => new THREE.ConeGeometry(0.052, 0.18, 4).rotateX(Math.PI / 2)),
        pool.mat(darkBack),
        [0, 0, 0.1],
      );
      headPivot.add(jawPivot);

      addPart(headPivot, eyeGeo, darkMat, [0, 0.02, 0.3]);
      addPart(headPivot, eyeGeo, pool.mat(0xe6b84c, 0.4), [-0.085, 0.05, 0.09]);
      addPart(headPivot, eyeGeo, pool.mat(0xe6b84c, 0.4), [0.085, 0.05, 0.09]);

      const wolfEarGeo = pool.geo('wolf:ear', () => new THREE.ConeGeometry(0.052, 0.15, 4));
      earL = addPart(headPivot, wolfEarGeo, pool.mat(darkBack), [-0.085, 0.14, -0.01], [0.08, 0, 0.18], undefined, 'earL');
      earR = addPart(headPivot, wolfEarGeo, pool.mat(darkBack), [0.085, 0.14, -0.01], [0.08, 0, -0.18], undefined, 'earR');

      tailPivot = new THREE.Group();
      tailPivot.name = 'tailPivot';
      tailPivot.position.set(0, 0.07, -0.33);
      addPart(
        tailPivot,
        pool.geo('wolf:tail', () => new THREE.ConeGeometry(0.085, 0.38, 5).rotateX(-Math.PI * 0.72)),
        pool.mat(darkBack),
        [0, -0.1, -0.14],
      );
      bodyPivot.add(tailPivot);

      legFL = makeLeg(pool, coat, ruff, 0.46, 0.048, 'legFL');
      legFR = makeLeg(pool, coat, ruff, 0.46, 0.048, 'legFR');
      legBL = makeLeg(pool, coat, ruff, 0.47, 0.052, 'legBL');
      legBR = makeLeg(pool, coat, ruff, 0.47, 0.052, 'legBR');
      legFL.position.set(-0.11, -0.02, 0.22);
      legFR.position.set(0.11, -0.02, 0.22);
      legBL.position.set(-0.12, -0.01, -0.22);
      legBR.position.set(0.12, -0.01, -0.22);
      bodyPivot.add(legFL, legFR, legBL, legBR);
      break;
    }

    case 'bear': {
      const coat = 0x523928;
      const darkFur = 0x3b281c;
      const muzzle = 0x997858;

      bodyPivot.position.y = 0.52;

      // Heavy barrel torso + characteristic grizzly shoulder hump.
      addPart(
        bodyPivot,
        pool.geo('bear:torso', () => new THREE.DodecahedronGeometry(0.31, 0)),
        pool.mat(coat),
        [0, 0.05, -0.03],
        undefined,
        [1.02, 0.96, 1.38],
        'torso',
      );
      addPart(
        bodyPivot,
        pool.geo('bear:hump', () => new THREE.DodecahedronGeometry(0.24, 0)),
        pool.mat(darkFur),
        [0, 0.16, 0.18],
        undefined,
        [0.95, 0.85, 0.92],
      );

      headPivot.position.set(0, 0.14, 0.39);
      bodyPivot.add(headPivot);
      addPart(
        headPivot,
        pool.geo('bear:head', () => new THREE.DodecahedronGeometry(0.175, 0)),
        pool.mat(coat),
        [0, 0.01, 0.04],
        undefined,
        [1.04, 0.95, 0.98],
      );
      addPart(
        headPivot,
        pool.geo('bear:snout', () => new THREE.CylinderGeometry(0.075, 0.1, 0.16, 6).rotateX(Math.PI / 2)),
        pool.mat(muzzle),
        [0, -0.02, 0.18],
      );
      jawPivot = new THREE.Group();
      jawPivot.name = 'jawPivot';
      jawPivot.position.set(0, -0.07, 0.1);
      addPart(
        jawPivot,
        pool.geo('bear:jaw', () => new THREE.BoxGeometry(0.11, 0.05, 0.14)),
        pool.mat(darkFur),
        [0, 0, 0.06],
      );
      headPivot.add(jawPivot);

      addPart(headPivot, eyeGeo, darkMat, [0, 0.01, 0.27]);
      addPart(headPivot, eyeGeo, darkMat, [-0.1, 0.05, 0.12]);
      addPart(headPivot, eyeGeo, darkMat, [0.1, 0.05, 0.12]);

      const bearEarGeo = pool.geo('bear:ear', () => new THREE.DodecahedronGeometry(0.052, 0));
      earL = addPart(headPivot, bearEarGeo, pool.mat(darkFur), [-0.13, 0.14, 0.01], undefined, [1, 1, 0.6], 'earL');
      earR = addPart(headPivot, bearEarGeo, pool.mat(darkFur), [0.13, 0.14, 0.01], undefined, [1, 1, 0.6], 'earR');

      tailPivot = new THREE.Group();
      tailPivot.name = 'tailPivot';
      tailPivot.position.set(0, 0.08, -0.44);
      addPart(
        tailPivot,
        pool.geo('bear:tail', () => new THREE.DodecahedronGeometry(0.065, 0)),
        pool.mat(darkFur),
        [0, 0, -0.02],
      );
      bodyPivot.add(tailPivot);

      legFL = makeLeg(pool, coat, darkFur, 0.48, 0.082, 'legFL');
      legFR = makeLeg(pool, coat, darkFur, 0.48, 0.082, 'legFR');
      legBL = makeLeg(pool, coat, darkFur, 0.48, 0.088, 'legBL');
      legBR = makeLeg(pool, coat, darkFur, 0.48, 0.088, 'legBR');
      legFL.position.set(-0.18, -0.04, 0.24);
      legFR.position.set(0.18, -0.04, 0.24);
      legBL.position.set(-0.19, -0.03, -0.24);
      legBR.position.set(0.19, -0.03, -0.24);
      bodyPivot.add(legFL, legFR, legBL, legBR);
      break;
    }

    case 'fish': {
      const isCoral = Math.abs(variantSeed) % 2 === 1;
      const dorsalHex = isCoral ? 0xe07a5f : 0x2f8fb3;
      const bellyHex = 0xdff0f4;
      const finHex = isCoral ? 0xf0b254 : 0x1e5c75;

      // Streamlined diamond-section fusiform body.
      addPart(
        bodyPivot,
        pool.geo('fish:torso', () => new THREE.OctahedronGeometry(0.22, 1)),
        pool.mat(dorsalHex, 0.55),
        [0, 0.02, 0],
        undefined,
        [0.52, 0.78, 1.55],
        'torso',
      );
      addPart(
        bodyPivot,
        pool.geo('fish:belly', () => new THREE.OctahedronGeometry(0.17, 0)),
        pool.mat(bellyHex, 0.55),
        [0, -0.05, 0.03],
        undefined,
        [0.48, 0.55, 1.35],
      );

      headPivot.position.set(0, 0, 0.24);
      bodyPivot.add(headPivot);
      addPart(
        headPivot,
        pool.geo('fish:head', () => new THREE.ConeGeometry(0.13, 0.22, 5).rotateX(Math.PI / 2)),
        pool.mat(dorsalHex, 0.55),
        [0, 0.01, 0.06],
        undefined,
        [0.75, 1, 1],
      );
      addPart(headPivot, eyeGeo, darkMat, [-0.075, 0.03, 0.06]);
      addPart(headPivot, eyeGeo, darkMat, [0.075, 0.03, 0.06]);

      dorsalFin = addPart(
        bodyPivot,
        pool.geo('fish:dorsal', () => new THREE.ConeGeometry(0.09, 0.22, 3)),
        pool.mat(finHex, 0.6),
        [0, 0.21, -0.03],
        [-0.35, 0, 0],
        [0.32, 1, 1.3],
        'dorsalFin',
      );

      const pectGeo = pool.geo('fish:pect', () => new THREE.ConeGeometry(0.07, 0.18, 3));
      finL = new THREE.Group();
      finL.name = 'finL';
      finL.position.set(-0.1, -0.04, 0.1);
      addPart(finL, pectGeo, pool.mat(finHex), [-0.07, -0.02, -0.02], [-0.3, 0, 1.15], [0.35, 1, 1]);
      finR = new THREE.Group();
      finR.name = 'finR';
      finR.position.set(0.1, -0.04, 0.1);
      addPart(finR, pectGeo, pool.mat(finHex), [0.07, -0.02, -0.02], [-0.3, 0, -1.15], [0.35, 1, 1]);
      bodyPivot.add(finL, finR);

      tailPivot = new THREE.Group();
      tailPivot.name = 'tailPivot';
      tailPivot.position.set(0, 0.01, -0.26);
      addPart(
        tailPivot,
        pool.geo('fish:peduncle', () => new THREE.ConeGeometry(0.085, 0.18, 4).rotateX(-Math.PI / 2)),
        pool.mat(dorsalHex, 0.55),
        [0, 0, -0.06],
        undefined,
        [0.65, 0.85, 1],
      );
      tailTipPivot = new THREE.Group();
      tailTipPivot.name = 'tailTipPivot';
      tailTipPivot.position.set(0, 0, -0.14);
      const lobeGeo = pool.geo('fish:caudal', () => new THREE.ConeGeometry(0.08, 0.24, 3));
      addPart(tailTipPivot, lobeGeo, pool.mat(finHex), [0, 0.09, -0.08], [-0.95, 0, 0], [0.28, 1, 1]);
      addPart(tailTipPivot, lobeGeo, pool.mat(finHex), [0, -0.09, -0.08], [-2.18, 0, 0], [0.28, 1, 1]);
      tailPivot.add(tailTipPivot);
      bodyPivot.add(tailPivot);
      break;
    }

    case 'dolphin': {
      const dorsalHex = 0x5286a6;
      const bellyHex = 0xe3eef4;
      const finHex = 0x3b6985;

      addPart(
        bodyPivot,
        pool.geo('dolphin:torso', () => new THREE.CylinderGeometry(0.17, 0.14, 0.72, 7).rotateX(Math.PI / 2)),
        pool.mat(dorsalHex, 0.48),
        [0, 0.03, 0.02],
        undefined,
        [0.88, 0.96, 1],
        'torso',
      );
      addPart(
        bodyPivot,
        pool.geo('dolphin:belly', () => new THREE.CylinderGeometry(0.14, 0.11, 0.64, 6).rotateX(Math.PI / 2)),
        pool.mat(bellyHex, 0.48),
        [0, -0.04, 0.04],
        undefined,
        [0.82, 0.65, 1],
      );

      // Melon forehead + bottleneck rostrum.
      headPivot.position.set(0, 0.02, 0.36);
      bodyPivot.add(headPivot);
      addPart(
        headPivot,
        pool.geo('dolphin:melon', () => new THREE.DodecahedronGeometry(0.16, 0)),
        pool.mat(dorsalHex, 0.48),
        [0, 0.02, 0.05],
        undefined,
        [0.88, 0.92, 1.1],
      );
      addPart(
        headPivot,
        pool.geo('dolphin:rostrum', () => new THREE.ConeGeometry(0.058, 0.24, 5).rotateX(Math.PI / 2)),
        pool.mat(dorsalHex, 0.48),
        [0, -0.04, 0.22],
      );
      addPart(headPivot, eyeGeo, darkMat, [-0.12, 0.01, 0.08]);
      addPart(headPivot, eyeGeo, darkMat, [0.12, 0.01, 0.08]);

      // Curved falcate dorsal fin.
      dorsalFin = addPart(
        bodyPivot,
        pool.geo('dolphin:dorsal', () => new THREE.ConeGeometry(0.11, 0.28, 4)),
        pool.mat(finHex, 0.5),
        [0, 0.24, -0.04],
        [-0.38, 0, 0],
        [0.28, 1, 1.2],
        'dorsalFin',
      );

      const flipperGeo = pool.geo('dolphin:flipper', () => new THREE.ConeGeometry(0.085, 0.3, 4));
      finL = new THREE.Group();
      finL.name = 'finL';
      finL.position.set(-0.14, -0.06, 0.18);
      addPart(finL, flipperGeo, pool.mat(finHex), [-0.11, -0.05, -0.04], [-0.35, 0, 1.15], [0.3, 1, 1]);
      finR = new THREE.Group();
      finR.name = 'finR';
      finR.position.set(0.14, -0.06, 0.18);
      addPart(finR, flipperGeo, pool.mat(finHex), [0.11, -0.05, -0.04], [-0.35, 0, -1.15], [0.3, 1, 1]);
      bodyPivot.add(finL, finR);

      // Tail stock + horizontal flukes!
      tailPivot = new THREE.Group();
      tailPivot.name = 'tailPivot';
      tailPivot.position.set(0, 0.01, -0.34);
      addPart(
        tailPivot,
        pool.geo('dolphin:stock', () => new THREE.ConeGeometry(0.13, 0.38, 6).rotateX(-Math.PI / 2)),
        pool.mat(dorsalHex, 0.48),
        [0, 0, -0.17],
      );
      tailTipPivot = new THREE.Group();
      tailTipPivot.name = 'tailTipPivot';
      tailTipPivot.position.set(0, 0, -0.34);
      const flukeGeo = pool.geo('dolphin:fluke', () => new THREE.ConeGeometry(0.1, 0.28, 4));
      addPart(tailTipPivot, flukeGeo, pool.mat(finHex), [-0.13, 0, -0.06], [-0.3, 0.45, Math.PI / 2], [0.24, 1, 1]);
      addPart(tailTipPivot, flukeGeo, pool.mat(finHex), [0.13, 0, -0.06], [-0.3, -0.45, -Math.PI / 2], [0.24, 1, 1]);
      tailPivot.add(tailTipPivot);
      bodyPivot.add(tailPivot);
      break;
    }

    case 'shark': {
      const slateHex = 0x455a69;
      const whiteBelly = 0xe3ebef;
      const finHex = 0x354754;

      addPart(
        bodyPivot,
        pool.geo('shark:torso', () => new THREE.CylinderGeometry(0.2, 0.16, 0.82, 6).rotateX(Math.PI / 2)),
        pool.mat(slateHex, 0.55),
        [0, 0.03, 0.02],
        undefined,
        [0.92, 0.92, 1],
        'torso',
      );
      addPart(
        bodyPivot,
        pool.geo('shark:belly', () => new THREE.CylinderGeometry(0.16, 0.12, 0.76, 5).rotateX(Math.PI / 2)),
        pool.mat(whiteBelly, 0.55),
        [0, -0.05, 0.04],
        undefined,
        [0.85, 0.55, 1],
      );

      // Pointed conical snout + underslung hinged jaw.
      headPivot.position.set(0, 0.02, 0.42);
      bodyPivot.add(headPivot);
      addPart(
        headPivot,
        pool.geo('shark:snout', () => new THREE.ConeGeometry(0.19, 0.36, 5).rotateX(Math.PI / 2)),
        pool.mat(slateHex, 0.55),
        [0, 0.02, 0.14],
        undefined,
        [0.95, 0.72, 1],
      );
      jawPivot = new THREE.Group();
      jawPivot.name = 'jawPivot';
      jawPivot.position.set(0, -0.05, 0.02);
      addPart(
        jawPivot,
        pool.geo('shark:jaw', () => new THREE.ConeGeometry(0.13, 0.24, 4).rotateX(Math.PI / 2)),
        pool.mat(whiteBelly, 0.55),
        [0, 0, 0.11],
        undefined,
        [0.95, 0.5, 1],
      );
      headPivot.add(jawPivot);
      addPart(headPivot, eyeGeo, darkMat, [-0.13, 0.04, 0.1]);
      addPart(headPivot, eyeGeo, darkMat, [0.13, 0.04, 0.1]);

      // Tall iconic triangular dorsal fin!
      dorsalFin = addPart(
        bodyPivot,
        pool.geo('shark:dorsal', () => new THREE.ConeGeometry(0.14, 0.38, 4)),
        pool.mat(finHex, 0.55),
        [0, 0.31, -0.02],
        [-0.25, 0, 0],
        [0.24, 1, 1.25],
        'dorsalFin',
      );

      const sharkPectGeo = pool.geo('shark:pect', () => new THREE.ConeGeometry(0.12, 0.38, 4));
      finL = new THREE.Group();
      finL.name = 'finL';
      finL.position.set(-0.16, -0.06, 0.16);
      addPart(finL, sharkPectGeo, pool.mat(finHex), [-0.15, -0.04, -0.05], [-0.25, 0, 1.28], [0.25, 1, 1]);
      finR = new THREE.Group();
      finR.name = 'finR';
      finR.position.set(0.16, -0.06, 0.16);
      addPart(finR, sharkPectGeo, pool.mat(finHex), [0.15, -0.04, -0.05], [-0.25, 0, -1.28], [0.25, 1, 1]);
      bodyPivot.add(finL, finR);

      tailPivot = new THREE.Group();
      tailPivot.name = 'tailPivot';
      tailPivot.position.set(0, 0.02, -0.38);
      addPart(
        tailPivot,
        pool.geo('shark:stock', () => new THREE.ConeGeometry(0.15, 0.4, 5).rotateX(-Math.PI / 2)),
        pool.mat(slateHex, 0.55),
        [0, 0, -0.18],
      );
      tailTipPivot = new THREE.Group();
      tailTipPivot.name = 'tailTipPivot';
      tailTipPivot.position.set(0, 0, -0.35);
      addPart(
        tailTipPivot,
        pool.geo('shark:caudalTop', () => new THREE.ConeGeometry(0.1, 0.36, 4)),
        pool.mat(finHex),
        [0, 0.14, -0.11],
        [-0.75, 0, 0],
        [0.24, 1, 1],
      );
      addPart(
        tailTipPivot,
        pool.geo('shark:caudalBot', () => new THREE.ConeGeometry(0.075, 0.22, 4)),
        pool.mat(finHex),
        [0, -0.09, -0.07],
        [-2.35, 0, 0],
        [0.24, 1, 1],
      );
      tailPivot.add(tailTipPivot);
      bodyPivot.add(tailPivot);
      break;
    }

    case 'turtle': {
      const carapace = 0x3b6e47;
      const rim = 0x8f7349;
      const plastron = 0xd2c39a;
      const skin = 0x5c8a58;

      bodyPivot.position.y = 0.16;

      // Domed hexagonal low-poly carapace + rim + plastron.
      addPart(
        bodyPivot,
        pool.geo('turtle:shell', () => new THREE.DodecahedronGeometry(0.28, 0)),
        pool.mat(carapace, 0.72),
        [0, 0.07, 0],
        undefined,
        [1.04, 0.56, 1.24],
        'shell',
      );
      addPart(
        bodyPivot,
        pool.geo('turtle:rim', () => new THREE.CylinderGeometry(0.29, 0.31, 0.06, 8)),
        pool.mat(rim, 0.8),
        [0, 0.01, 0],
        undefined,
        [1.0, 1, 1.18],
      );
      addPart(
        bodyPivot,
        pool.geo('turtle:plastron', () => new THREE.CylinderGeometry(0.25, 0.24, 0.05, 8)),
        pool.mat(plastron, 0.85),
        [0, -0.03, 0],
        undefined,
        [0.95, 1, 1.14],
      );

      headPivot.position.set(0, 0.02, 0.31);
      bodyPivot.add(headPivot);
      addPart(
        headPivot,
        pool.geo('turtle:neck', () => new THREE.CylinderGeometry(0.055, 0.068, 0.14, 5).rotateX(Math.PI / 2)),
        pool.mat(skin),
        [0, 0, 0.04],
      );
      addPart(
        headPivot,
        pool.geo('turtle:head', () => new THREE.DodecahedronGeometry(0.085, 0)),
        pool.mat(skin),
        [0, 0.02, 0.13],
        undefined,
        [0.88, 0.82, 1.18],
      );
      addPart(headPivot, eyeGeo, darkMat, [-0.06, 0.04, 0.16]);
      addPart(headPivot, eyeGeo, darkMat, [0.06, 0.04, 0.16]);

      tailPivot = new THREE.Group();
      tailPivot.name = 'tailPivot';
      tailPivot.position.set(0, 0.0, -0.33);
      addPart(
        tailPivot,
        pool.geo('turtle:tail', () => new THREE.ConeGeometry(0.042, 0.13, 4).rotateX(-Math.PI / 2)),
        pool.mat(skin),
        [0, 0, -0.05],
      );
      bodyPivot.add(tailPivot);

      const paddleGeo = pool.geo('turtle:flipper', () => new THREE.BoxGeometry(0.22, 0.045, 0.11));
      legFL = new THREE.Group();
      legFL.name = 'legFL';
      legFL.position.set(-0.22, -0.04, 0.17);
      addPart(legFL, paddleGeo, pool.mat(skin), [-0.08, -0.04, 0.02], [0, -0.25, 0.25]);

      legFR = new THREE.Group();
      legFR.name = 'legFR';
      legFR.position.set(0.22, -0.04, 0.17);
      addPart(legFR, paddleGeo, pool.mat(skin), [0.08, -0.04, 0.02], [0, 0.25, -0.25]);

      legBL = new THREE.Group();
      legBL.name = 'legBL';
      legBL.position.set(-0.2, -0.05, -0.17);
      addPart(legBL, paddleGeo, pool.mat(skin), [-0.06, -0.04, -0.02], [0, 0.35, 0.25], [0.8, 1, 0.85]);

      legBR = new THREE.Group();
      legBR.name = 'legBR';
      legBR.position.set(0.2, -0.05, -0.17);
      addPart(legBR, paddleGeo, pool.mat(skin), [0.06, -0.04, -0.02], [0, -0.35, -0.25], [0.8, 1, 0.85]);

      bodyPivot.add(legFL, legFR, legBL, legBR);
      break;
    }

    case 'crocodile': {
      const scales = 0x3b5c38;
      const scuteHex = 0x294227;
      const belly = 0xa8a178;

      bodyPivot.position.y = 0.17;

      // Long low-slung armored torso + dorsal osteoderm ridges.
      addPart(
        bodyPivot,
        pool.geo('croc:torso', () => new THREE.CylinderGeometry(0.16, 0.18, 0.74, 6).rotateX(Math.PI / 2)),
        pool.mat(scales, 0.78),
        [0, 0.02, 0],
        undefined,
        [1.18, 0.62, 1],
        'torso',
      );
      addPart(
        bodyPivot,
        pool.geo('croc:belly', () => new THREE.BoxGeometry(0.28, 0.06, 0.68)),
        pool.mat(belly, 0.85),
        [0, -0.06, 0],
      );
      const scuteGeo = pool.geo('croc:scute', () => new THREE.ConeGeometry(0.042, 0.09, 4));
      for (const zOff of [-0.24, -0.08, 0.08, 0.24]) {
        addPart(bodyPivot, scuteGeo, pool.mat(scuteHex), [-0.06, 0.14, zOff]);
        addPart(bodyPivot, scuteGeo, pool.mat(scuteHex), [0.06, 0.14, zOff]);
      }

      // Elongated snout + eye ridges + hinged toothed lower jaw!
      headPivot.position.set(0, 0.04, 0.36);
      bodyPivot.add(headPivot);
      addPart(
        headPivot,
        pool.geo('croc:cranium', () => new THREE.BoxGeometry(0.24, 0.11, 0.18)),
        pool.mat(scales),
        [0, 0.02, 0.06],
      );
      addPart(
        headPivot,
        pool.geo('croc:upperSnout', () => new THREE.ConeGeometry(0.12, 0.38, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4)),
        pool.mat(scales),
        [0, 0.01, 0.28],
        undefined,
        [1.1, 0.52, 1],
      );
      addPart(headPivot, eyeGeo, pool.mat(0xd9b842, 0.4), [-0.09, 0.085, 0.08]);
      addPart(headPivot, eyeGeo, pool.mat(0xd9b842, 0.4), [0.09, 0.085, 0.08]);

      jawPivot = new THREE.Group();
      jawPivot.name = 'jawPivot';
      jawPivot.position.set(0, -0.03, 0.06);
      addPart(
        jawPivot,
        pool.geo('croc:lowerJaw', () => new THREE.ConeGeometry(0.105, 0.35, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4)),
        pool.mat(belly),
        [0, -0.01, 0.2],
        undefined,
        [1.0, 0.42, 1],
      );
      headPivot.add(jawPivot);

      // 2-segment crested sweeping tail.
      tailPivot = new THREE.Group();
      tailPivot.name = 'tailPivot';
      tailPivot.position.set(0, 0.02, -0.36);
      addPart(
        tailPivot,
        pool.geo('croc:tail1', () => new THREE.ConeGeometry(0.15, 0.42, 5).rotateX(-Math.PI / 2)),
        pool.mat(scales),
        [0, 0, -0.18],
        undefined,
        [0.95, 0.72, 1],
      );
      addPart(tailPivot, scuteGeo, pool.mat(scuteHex), [0, 0.11, -0.14]);
      tailTipPivot = new THREE.Group();
      tailTipPivot.name = 'tailTipPivot';
      tailTipPivot.position.set(0, 0, -0.36);
      addPart(
        tailTipPivot,
        pool.geo('croc:tail2', () => new THREE.ConeGeometry(0.09, 0.36, 4).rotateX(-Math.PI / 2)),
        pool.mat(scuteHex),
        [0, 0, -0.16],
        undefined,
        [0.55, 0.85, 1],
      );
      tailPivot.add(tailTipPivot);
      bodyPivot.add(tailPivot);

      const crocLegGeo = pool.geo('croc:leg', () => new THREE.BoxGeometry(0.16, 0.07, 0.09));
      legFL = new THREE.Group();
      legFL.name = 'legFL';
      legFL.position.set(-0.19, -0.03, 0.21);
      addPart(legFL, crocLegGeo, pool.mat(scales), [-0.07, -0.06, 0], [0, 0, 0.55]);

      legFR = new THREE.Group();
      legFR.name = 'legFR';
      legFR.position.set(0.19, -0.03, 0.21);
      addPart(legFR, crocLegGeo, pool.mat(scales), [0.07, -0.06, 0], [0, 0, -0.55]);

      legBL = new THREE.Group();
      legBL.name = 'legBL';
      legBL.position.set(-0.2, -0.03, -0.21);
      addPart(legBL, crocLegGeo, pool.mat(scales), [-0.07, -0.06, 0], [0, 0, 0.55]);

      legBR = new THREE.Group();
      legBR.name = 'legBR';
      legBR.position.set(0.2, -0.03, -0.21);
      addPart(legBR, crocLegGeo, pool.mat(scales), [0.07, -0.06, 0], [0, 0, -0.55]);

      bodyPivot.add(legFL, legFR, legBL, legBR);
      break;
    }

    case 'frog': {
      const green = 0x56a848;
      const darkSpot = 0x367532;
      const throat = 0xcde376;

      bodyPivot.position.y = 0.16;

      // Squat angled amphibian torso.
      addPart(
        bodyPivot,
        pool.geo('frog:torso', () => new THREE.DodecahedronGeometry(0.2, 0)),
        pool.mat(green, 0.65),
        [0, 0.03, -0.02],
        [-0.36, 0, 0],
        [1.05, 0.78, 1.22],
        'torso',
      );
      addPart(
        bodyPivot,
        pool.geo('frog:spot', () => new THREE.OctahedronGeometry(0.06, 0)),
        pool.mat(darkSpot),
        [0, 0.15, -0.04],
        undefined,
        [1.2, 0.4, 1.4],
      );

      headPivot.position.set(0, 0.1, 0.16);
      bodyPivot.add(headPivot);
      addPart(
        headPivot,
        pool.geo('frog:head', () => new THREE.DodecahedronGeometry(0.15, 0)),
        pool.mat(green, 0.65),
        [0, 0.01, 0.05],
        undefined,
        [1.18, 0.68, 1.05],
      );
      // Pulsing vocal throat sac (`jawPivot`).
      jawPivot = new THREE.Group();
      jawPivot.name = 'jawPivot';
      jawPivot.position.set(0, -0.05, 0.06);
      addPart(
        jawPivot,
        pool.geo('frog:throat', () => new THREE.IcosahedronGeometry(0.11, 0)),
        pool.mat(throat, 0.65),
        [0, 0, 0.02],
        undefined,
        [1.0, 0.65, 0.95],
      );
      headPivot.add(jawPivot);

      // Bulging golden eye domes!
      const eyeDome = pool.geo('frog:eyeDome', () => new THREE.DodecahedronGeometry(0.055, 0));
      addPart(headPivot, eyeDome, pool.mat(0xe6be45, 0.4), [-0.11, 0.09, 0.06]);
      addPart(headPivot, eyeDome, pool.mat(0xe6be45, 0.4), [0.11, 0.09, 0.06]);
      addPart(headPivot, eyeGeo, darkMat, [-0.13, 0.1, 0.09]);
      addPart(headPivot, eyeGeo, darkMat, [0.13, 0.1, 0.09]);

      legFL = makeLeg(pool, green, throat, 0.22, 0.04, 'legFL');
      legFR = makeLeg(pool, green, throat, 0.22, 0.04, 'legFR');
      legFL.position.set(-0.14, 0.04, 0.14);
      legFR.position.set(0.14, 0.04, 0.14);

      // Powerful Z-folded jumping hind legs!
      const thighGeo = pool.geo('frog:thigh', () => new THREE.DodecahedronGeometry(0.11, 0));
      const webFootGeo = pool.geo('frog:foot', () => new THREE.BoxGeometry(0.11, 0.03, 0.19));
      legBL = new THREE.Group();
      legBL.name = 'legBL';
      legBL.position.set(-0.16, 0.0, -0.14);
      addPart(legBL, thighGeo, pool.mat(green), [-0.04, -0.02, 0.04], [0.4, 0, 0.3], [0.8, 0.9, 1.35]);
      addPart(legBL, webFootGeo, pool.mat(throat), [-0.05, -0.13, 0.05]);

      legBR = new THREE.Group();
      legBR.name = 'legBR';
      legBR.position.set(0.16, 0.0, -0.14);
      addPart(legBR, thighGeo, pool.mat(green), [0.04, -0.02, 0.04], [0.4, 0, -0.3], [0.8, 0.9, 1.35]);
      addPart(legBR, webFootGeo, pool.mat(throat), [0.05, -0.13, 0.05]);

      bodyPivot.add(legFL, legFR, legBL, legBR);
      break;
    }

    case 'bird':
    case 'falcon':
    case 'seagull': {
      const isFalcon = speciesId === 'falcon';
      const isGull = speciesId === 'seagull';

      const backHex = isGull ? 0xf2f6f9 : isFalcon ? 0x6b4e37 : 0x4b9963;
      const wingHex = isGull ? 0x8e9da9 : isFalcon ? 0x593f2b : 0x3b8051;
      const tipHex = isGull ? 0x2c343a : isFalcon ? 0x3a281c : 0x275938;
      const breastHex = isGull ? 0xf7fafc : isFalcon ? 0xdecbb2 : 0xdf784d;
      const beakHex = isGull ? 0xeab93b : isFalcon ? 0xd9a838 : 0xe8c247;

      const spanInner = isFalcon ? 0.36 : isGull ? 0.34 : 0.24;
      const spanOuter = isFalcon ? 0.42 : isGull ? 0.38 : 0.24;
      const chord = isFalcon ? 0.22 : isGull ? 0.2 : 0.17;

      // Streamlined avian body + breast + fanned tail.
      addPart(
        bodyPivot,
        pool.geo(`avian:body:${speciesId}`, () => new THREE.DodecahedronGeometry(0.17, 0)),
        pool.mat(backHex, 0.78),
        [0, 0.02, 0],
        [-0.1, 0, 0],
        [0.82, 0.78, 1.48],
        'torso',
      );
      addPart(
        bodyPivot,
        pool.geo(`avian:breast:${speciesId}`, () => new THREE.OctahedronGeometry(0.135, 0)),
        pool.mat(breastHex, 0.8),
        [0, -0.04, 0.08],
        undefined,
        [0.76, 0.68, 1.15],
      );

      headPivot.position.set(0, 0.09, 0.23);
      bodyPivot.add(headPivot);
      addPart(
        headPivot,
        pool.geo('avian:head', () => new THREE.DodecahedronGeometry(0.105, 0)),
        pool.mat(isGull ? 0xf7fafc : backHex, 0.78),
        [0, 0.02, 0.04],
      );
      addPart(
        headPivot,
        pool.geo(`avian:beak:${speciesId}`, () => new THREE.ConeGeometry(0.038, isFalcon ? 0.13 : 0.15, 4).rotateX(Math.PI / 2)),
        pool.mat(beakHex, 0.55),
        [0, 0.0, 0.17],
        [isFalcon ? 0.32 : 0.05, 0, 0],
      );
      addPart(headPivot, eyeGeo, darkMat, [-0.072, 0.035, 0.07]);
      addPart(headPivot, eyeGeo, darkMat, [0.072, 0.035, 0.07]);

      tailPivot = new THREE.Group();
      tailPivot.name = 'tailPivot';
      tailPivot.position.set(0, 0.02, -0.24);
      addPart(
        tailPivot,
        pool.geo(`avian:tail:${speciesId}`, () => new THREE.ConeGeometry(0.13, 0.28, 4).rotateX(-Math.PI / 2)),
        pool.mat(isGull ? 0xf2f6f9 : tipHex, 0.8),
        [0, 0, -0.11],
        undefined,
        [1.15, 0.22, 1],
      );
      bodyPivot.add(tailPivot);

      // 2-segment articulated left & right wings (`wingL` -> `wingOuterL`, `wingR` -> `wingOuterR`).
      const innerGeo = pool.geo(`wingIn:${spanInner}:${chord}`, () =>
        new THREE.BoxGeometry(spanInner, 0.032, chord),
      );
      const outerGeo = pool.geo(`wingOut:${spanOuter}:${chord}`, () =>
        new THREE.ConeGeometry(chord * 0.55, spanOuter, 4),
      );

      wingL = new THREE.Group();
      wingL.name = 'wingL';
      wingL.position.set(-0.1, 0.05, 0.03);
      addPart(wingL, innerGeo, pool.mat(wingHex), [-spanInner * 0.5, 0, -0.01], [0, 0.1, 0]);
      wingOuterL = new THREE.Group();
      wingOuterL.name = 'wingOuterL';
      wingOuterL.position.set(-spanInner, 0, -0.02);
      addPart(
        wingOuterL,
        outerGeo,
        pool.mat(tipHex),
        [-spanOuter * 0.46, 0, -0.04],
        [0, 0.22, Math.PI / 2],
        [1, 1, 0.22],
      );
      wingL.add(wingOuterL);

      wingR = new THREE.Group();
      wingR.name = 'wingR';
      wingR.position.set(0.1, 0.05, 0.03);
      addPart(wingR, innerGeo, pool.mat(wingHex), [spanInner * 0.5, 0, -0.01], [0, -0.1, 0]);
      wingOuterR = new THREE.Group();
      wingOuterR.name = 'wingOuterR';
      wingOuterR.position.set(spanInner, 0, -0.02);
      addPart(
        wingOuterR,
        outerGeo,
        pool.mat(tipHex),
        [spanOuter * 0.46, 0, -0.04],
        [0, -0.22, -Math.PI / 2],
        [1, 1, 0.22],
      );
      wingR.add(wingOuterR);

      bodyPivot.add(wingL, wingR);
      break;
    }
  }

  root.scale.setScalar(spec.scale);

  return {
    speciesId,
    spec,
    root,
    bodyPivot,
    neckPivot,
    headPivot,
    jawPivot,
    tailPivot,
    tailTipPivot,
    earL,
    earR,
    legFL,
    legFR,
    legBL,
    legBR,
    wingL,
    wingOuterL,
    wingR,
    wingOuterR,
    finL,
    finR,
    dorsalFin,
    baseHeadY: headPivot.position.y,
    baseHeadRotX: headPivot.rotation.x,
    baseNeckRotX: neckPivot?.rotation.x ?? 0,
    baseBodyY: bodyPivot.position.y,
  };
}

/**
 * Create Three.js AnimationClips (`idle` + primary locomotion `move`) bound to `root`
 * so `THREE.AnimationMixer` works seamlessly alongside velocity-driven articulation.
 */
export function buildRigAnimationClips(rig: AnimalRig): {
  idle: THREE.AnimationClip;
  move: THREE.AnimationClip;
} {
  void rig;
  const idle = new THREE.AnimationClip('idle', 2.0, [
    new THREE.NumberKeyframeTrack(
      'bodyPivot.scale[y]',
      [0, 1.0, 2.0],
      [1, 1.035, 1],
    ),
  ]);

  const move = new THREE.AnimationClip('move', 1.0, [
    new THREE.NumberKeyframeTrack(
      'bodyPivot.scale[z]',
      [0, 0.5, 1.0],
      [1, 1.02, 1],
    ),
  ]);

  return { idle, move };
}

export type PoseRigOptions = {
  /** When true, `phase` is already a stride-locked `[0, 2π)` locomotion cycle angle. */
  strideLocked?: boolean;
  /** Separate calm `[0, 2π)` idle/breathing phase so limbs never vibrate when speed changes. */
  idlePhase?: number;
  /** Pre-integrated body-mass roll bank angle (radians). */
  bankRad?: number;
};

/**
 * Articulated procedural animation step driven by entity action state, phase, speed, and turn rate.
 */
export function poseAnimalRig(
  rig: AnimalRig,
  state: AnimalActionState,
  phase: number,
  speedNorm: number,
  turnRate = 0,
  dyingProgress = 0,
  options?: PoseRigOptions,
): { verticalOffset: number } {
  // Reset baseline pose cleanly before applying state channels.
  rig.bodyPivot.position.set(0, rig.baseBodyY, 0);
  rig.bodyPivot.rotation.set(0, 0, 0);
  rig.headPivot.position.y = rig.baseHeadY;
  rig.headPivot.rotation.set(rig.baseHeadRotX, 0, 0);
  if (rig.neckPivot) rig.neckPivot.rotation.set(rig.baseNeckRotX, 0, 0);
  if (rig.jawPivot) {
    rig.jawPivot.rotation.set(0, 0, 0);
    rig.jawPivot.scale.setScalar(1);
  }
  if (rig.tailPivot) rig.tailPivot.rotation.set(0, 0, 0);
  if (rig.tailTipPivot) rig.tailTipPivot.rotation.set(0, 0, 0);
  if (rig.legFL) rig.legFL.rotation.set(0, 0, 0);
  if (rig.legFR) rig.legFR.rotation.set(0, 0, 0);
  if (rig.legBL) rig.legBL.rotation.set(0, 0, 0);
  if (rig.legBR) rig.legBR.rotation.set(0, 0, 0);
  if (rig.wingL) rig.wingL.rotation.set(0, 0, 0);
  if (rig.wingOuterL) rig.wingOuterL.rotation.set(0, 0, 0);
  if (rig.wingR) rig.wingR.rotation.set(0, 0, 0);
  if (rig.wingOuterR) rig.wingOuterR.rotation.set(0, 0, 0);
  if (rig.finL) rig.finL.rotation.set(0, 0, 0);
  if (rig.finR) rig.finR.rotation.set(0, 0, 0);

  if (state === 'dying') {
    const p = THREE.MathUtils.clamp(dyingProgress, 0.25, 1);
    rig.bodyPivot.rotation.z = (Math.PI * 0.48) * p;
    rig.bodyPivot.position.y = rig.baseBodyY * (1 - p * 0.55);
    rig.headPivot.rotation.x = rig.baseHeadRotX + 0.35 * p;
    if (rig.wingL) rig.wingL.rotation.z = 0.5 * p;
    if (rig.wingR) rig.wingR.rotation.z = -0.5 * p;
    return { verticalOffset: -0.18 * p };
  }

  let verticalOffset = 0;
  const id = rig.speciesId;
  const strideLocked = Boolean(options?.strideLocked);
  const idlePhase = options?.idlePhase ?? phase;

  // --- Aerial locomotion (`fly` / `hunt` airborne vs perched `idle` / `eat` / `walk`) ---
  if (rig.spec.habitat === 'aerial') {
    if (state === 'idle' || state === 'eat' || state === 'walk') {
      // Perched on land / shore: wings folded neatly against flanks + head pecking/looking!
      if (rig.wingL) rig.wingL.rotation.set(0.18, 0.35, 0.42);
      if (rig.wingOuterL) rig.wingOuterL.rotation.set(0, 0.25, 0.55);
      if (rig.wingR) rig.wingR.rotation.set(0.18, -0.35, -0.42);
      if (rig.wingOuterR) rig.wingOuterR.rotation.set(0, -0.25, -0.55);
      if (state === 'eat') {
        const peck = Math.max(0, Math.sin(idlePhase * 5.0));
        rig.bodyPivot.rotation.x = 0.28 + peck * 0.22;
        rig.headPivot.rotation.x = rig.baseHeadRotX + 0.38 + peck * 0.25;
      } else {
        rig.headPivot.rotation.y = Math.sin(idlePhase * 1.4) * 0.3;
        const hopW = strideLocked ? phase : phase * 4.5;
        const moveAmp = strideLocked ? THREE.MathUtils.clamp(speedNorm * 4, 0, 1) : 1;
        verticalOffset = state === 'walk' ? Math.max(0, Math.sin(hopW)) * 0.12 * moveAmp : 0;
      }
      return { verticalOffset };
    }

    const isGliding =
      (id === 'falcon' || id === 'seagull') &&
      state === 'fly' &&
      Math.sin(idlePhase * 0.55) > 0.22;

    const flapFreq = id === 'bird' ? 3.2 : id === 'seagull' ? 2.1 : 2.5;
    const flapAmp = state === 'hunt' ? 0.38 : isGliding ? 0.08 : 0.68;
    const w = strideLocked ? phase : phase * flapFreq;
    const innerFlap = Math.sin(w) * flapAmp;
    const outerFlap = Math.sin(w - 0.55) * flapAmp * 0.85;

    if (rig.wingL) rig.wingL.rotation.z = -innerFlap;
    if (rig.wingOuterL) rig.wingOuterL.rotation.z = -outerFlap;
    if (rig.wingR) rig.wingR.rotation.z = innerFlap;
    if (rig.wingOuterR) rig.wingOuterR.rotation.z = outerFlap;

    // Aerodynamic banking roll on turns + dive pitch when hunting!
    const bankRoll =
      typeof options?.bankRad === 'number'
        ? options.bankRad
        : THREE.MathUtils.clamp(-turnRate * 0.55, -0.58, 0.58);
    rig.bodyPivot.rotation.z = bankRoll;
    if (state === 'hunt') {
      rig.bodyPivot.rotation.x = 0.42 + Math.sin(w) * 0.1;
      rig.headPivot.rotation.x = rig.baseHeadRotX + 0.25;
      verticalOffset = -1.2;
    } else {
      verticalOffset = Math.sin(w) * -0.08 + Math.sin(idlePhase * 0.9) * 0.16;
    }
    if (rig.tailPivot) {
      rig.tailPivot.rotation.x = Math.sin(w - 0.8) * 0.08;
      rig.tailPivot.rotation.z = -bankRoll * 0.35;
    }
    return { verticalOffset };
  }

  // --- Aquatic locomotion (`swim`, `hunt`, `eat`, `idle`) ---
  if (rig.spec.habitat === 'aquatic') {
    const swimSpeed = Math.max(0.45, speedNorm);
    const w = strideLocked ? phase : phase * (2.4 + swimSpeed * 1.4);

    if (id === 'dolphin') {
      // Cetacean vertical dorso-ventral undulation + periodic breach arc!
      const wave = Math.sin(w);
      rig.bodyPivot.rotation.x = wave * 0.14;
      if (rig.tailPivot) rig.tailPivot.rotation.x = Math.sin(w - 0.8) * 0.34;
      if (rig.tailTipPivot) rig.tailTipPivot.rotation.x = Math.sin(w - 1.4) * 0.42;
      if (rig.finL) rig.finL.rotation.z = Math.sin(w) * 0.16;
      if (rig.finR) rig.finR.rotation.z = -Math.sin(w) * 0.16;

      const breachWave = Math.sin(idlePhase * 0.65);
      if (breachWave > 0.68 && state !== 'idle' && speedNorm > 0.4) {
        const b = (breachWave - 0.68) / 0.32;
        const arc = Math.sin(b * Math.PI);
        verticalOffset = arc * 0.92;
        rig.bodyPivot.rotation.x = -Math.cos(b * Math.PI) * 0.5;
      } else {
        verticalOffset = Math.sin(idlePhase * 1.4) * 0.05;
      }
    } else {
      // Fish & Shark: lateral S-curve body + peduncle + caudal fin sweep!
      const amp = id === 'shark' ? 0.18 : 0.24;
      rig.bodyPivot.rotation.y = Math.sin(w) * amp * 0.55;
      rig.headPivot.rotation.y = -Math.sin(w) * amp * 0.35;
      if (rig.tailPivot) rig.tailPivot.rotation.y = Math.sin(w - 0.95) * amp * 1.65;
      if (rig.tailTipPivot) rig.tailTipPivot.rotation.y = Math.sin(w - 1.75) * amp * 2.1;
      if (rig.finL) rig.finL.rotation.x = Math.sin(w) * 0.18;
      if (rig.finR) rig.finR.rotation.x = -Math.sin(w) * 0.18;

      if ((state === 'hunt' || state === 'eat') && rig.jawPivot) {
        rig.jawPivot.rotation.x = Math.max(0, Math.sin(idlePhase * 5.0)) * 0.48;
      }
      verticalOffset = Math.sin(idlePhase * 1.5) * 0.04;
    }
    rig.bodyPivot.rotation.z =
      typeof options?.bankRad === 'number'
        ? options.bankRad
        : THREE.MathUtils.clamp(-turnRate * 0.35, -0.35, 0.35);
    return { verticalOffset };
  }

  // --- Amphibious swimming when `state === 'swim'` ---
  if (rig.spec.habitat === 'amphibious' && state === 'swim') {
    const w = strideLocked ? phase : phase * 2.8;
    if (id === 'crocodile') {
      rig.bodyPivot.rotation.y = Math.sin(w) * 0.14;
      if (rig.tailPivot) rig.tailPivot.rotation.y = Math.sin(w - 0.9) * 0.38;
      if (rig.tailTipPivot) rig.tailTipPivot.rotation.y = Math.sin(w - 1.7) * 0.48;
      // Tuck legs backward while swimming.
      if (rig.legFL) rig.legFL.rotation.y = 0.45;
      if (rig.legFR) rig.legFR.rotation.y = -0.45;
      if (rig.legBL) rig.legBL.rotation.y = 0.5;
      if (rig.legBR) rig.legBR.rotation.y = -0.5;
    } else if (id === 'turtle') {
      const sweep = Math.sin(w) * 0.45;
      if (rig.legFL) rig.legFL.rotation.z = sweep;
      if (rig.legFR) rig.legFR.rotation.z = -sweep;
      if (rig.legBL) rig.legBL.rotation.x = -sweep * 0.6;
      if (rig.legBR) rig.legBR.rotation.x = sweep * 0.6;
    } else {
      // Frog breaststroke kick in water!
      const kick = Math.max(0, Math.sin(w));
      if (rig.legBL) rig.legBL.rotation.x = kick * 0.95;
      if (rig.legBR) rig.legBR.rotation.x = kick * 0.95;
      if (rig.legFL) rig.legFL.rotation.x = -kick * 0.55;
      if (rig.legFR) rig.legFR.rotation.x = -kick * 0.55;
    }
    return { verticalOffset: Math.sin(idlePhase * 1.8) * 0.025 };
  }

  // --- Terrestrial & Amphibious Land States (`idle`, `eat`, `hunt`, `walk`, `run`) ---
  if (state === 'idle') {
    rig.headPivot.rotation.y = Math.sin(idlePhase * 0.9) * 0.22;
    rig.headPivot.rotation.x = rig.baseHeadRotX + Math.sin(idlePhase * 1.4) * 0.06;
    if (rig.tailPivot) rig.tailPivot.rotation.y = Math.sin(idlePhase * 1.6) * 0.16;
    if (id === 'rabbit' && rig.earL && rig.earR) {
      rig.earL.rotation.x = -0.18 + Math.sin(idlePhase * 2.5) * 0.1;
      rig.earR.rotation.x = -0.18 + Math.cos(idlePhase * 2.1) * 0.1;
    }
    if (id === 'frog' && rig.jawPivot) {
      const sac = 1 + Math.max(0, Math.sin(idlePhase * 2.8)) * 0.35;
      rig.jawPivot.scale.setScalar(sac);
    }
    return { verticalOffset: 0 };
  }

  if (state === 'eat' || (state === 'hunt' && speedNorm < 0.12)) {
    const nibble = Math.sin(idlePhase * 4.8);
    if (rig.neckPivot) {
      rig.neckPivot.rotation.x = rig.baseNeckRotX + 0.72 + nibble * 0.08;
      rig.headPivot.rotation.x = rig.baseHeadRotX + 0.28 + nibble * 0.12;
    } else {
      rig.headPivot.rotation.x = rig.baseHeadRotX + 0.52 + nibble * 0.14;
      rig.bodyPivot.rotation.x = 0.14;
    }
    if (rig.jawPivot) {
      rig.jawPivot.rotation.x = Math.max(0, nibble) * (id === 'crocodile' ? 0.58 : 0.38);
    }
    if (rig.tailPivot) {
      rig.tailPivot.rotation.y = Math.sin(idlePhase * 3.0) * 0.22;
    }
    return { verticalOffset: 0 };
  }

  // `walk`, `run`, or active `hunt` chase on land!
  const isRun = state === 'run' || state === 'hunt';
  const gaitFreq = isRun ? 4.2 : 2.6;
  const w = strideLocked ? phase : phase * gaitFreq;
  const moveAmp = strideLocked ? THREE.MathUtils.clamp(speedNorm * 5.0, 0, 1) : 1;

  if (id === 'rabbit' || id === 'frog') {
    // Bunny-hop / Frog-leap parabolic bound!
    const hop = Math.max(0, Math.sin(w)) * moveAmp;
    const hopHeight = (id === 'frog' ? 0.26 : 0.2) * (isRun ? 1.35 : 1);
    verticalOffset = hop * hopHeight;
    rig.bodyPivot.rotation.x = -Math.cos(w) * 0.22 * moveAmp;
    if (rig.legFL) rig.legFL.rotation.x = -Math.sin(w + 0.4) * 0.65 * moveAmp;
    if (rig.legFR) rig.legFR.rotation.x = -Math.sin(w + 0.4) * 0.65 * moveAmp;
    if (rig.legBL) rig.legBL.rotation.x = Math.sin(w) * 0.85 * moveAmp;
    if (rig.legBR) rig.legBR.rotation.x = Math.sin(w) * 0.85 * moveAmp;
    if (id === 'rabbit' && rig.earL && rig.earR) {
      const earBack = -0.22 - (isRun ? 0.25 : 0.08) * moveAmp - hop * 0.15;
      rig.earL.rotation.x = earBack;
      rig.earR.rotation.x = earBack;
    }
    return { verticalOffset };
  }

  if (isRun) {
    // Bounding quadruped gallop: fore-pair & hind-pair phase offset + spine flex!
    const stride = 0.68 * moveAmp;
    if (rig.legFL) rig.legFL.rotation.x = Math.sin(w) * stride;
    if (rig.legFR) rig.legFR.rotation.x = Math.sin(w + 0.35) * stride;
    if (rig.legBL) rig.legBL.rotation.x = Math.sin(w + Math.PI) * stride;
    if (rig.legBR) rig.legBR.rotation.x = Math.sin(w + Math.PI + 0.35) * stride;
    rig.bodyPivot.rotation.x = Math.cos(w) * 0.12 * moveAmp;
    rig.bodyPivot.position.y = rig.baseBodyY + Math.abs(Math.sin(w)) * 0.07 * moveAmp;
    if (rig.neckPivot) rig.neckPivot.rotation.x = rig.baseNeckRotX + (0.18 + Math.sin(w) * 0.08) * moveAmp;
    if (rig.tailPivot) rig.tailPivot.rotation.x = (-0.35 + Math.sin(w) * 0.18) * moveAmp;
  } else {
    // Diagonal 4-beat quadruped stride (`FL+BR` opposite `FR+BL`).
    const stride = (id === 'turtle' ? 0.34 : id === 'bear' ? 0.44 : 0.52) * moveAmp;
    const sA = Math.sin(w) * stride;
    const sB = Math.sin(w + Math.PI) * stride;
    if (rig.legFL) rig.legFL.rotation.x = sA;
    if (rig.legBR) rig.legBR.rotation.x = sA;
    if (rig.legFR) rig.legFR.rotation.x = sB;
    if (rig.legBL) rig.legBL.rotation.x = sB;

    rig.bodyPivot.position.y = rig.baseBodyY + Math.abs(Math.cos(w)) * 0.035 * moveAmp;
    rig.bodyPivot.rotation.z =
      Math.sin(w) * (id === 'bear' ? 0.07 : 0.035) * moveAmp +
      (options?.bankRad ?? 0) * 0.5;
    rig.headPivot.rotation.x = rig.baseHeadRotX + Math.sin(w * 2) * 0.05 * moveAmp;
    if (rig.tailPivot) rig.tailPivot.rotation.y = Math.sin(w) * 0.24 * moveAmp;
    if (rig.tailTipPivot) rig.tailTipPivot.rotation.y = Math.sin(w - 0.6) * 0.28 * moveAmp;
  }

  return { verticalOffset };
}
