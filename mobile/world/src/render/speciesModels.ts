import * as THREE from 'three';

import { buildAerialBird } from './models/aerialBirds';
import { buildFreshwaterSpecies } from './models/freshwaterFauna';
import { buildLandFauna } from './models/landFauna';
import { buildPelagicSpecies } from './models/pelagicFauna';
import { buildMarineSpecies } from './marineModels';
import { consolidateRigMeshes } from './models/rigMerge';
import { poseAnimalRig, type PoseRigOptions, type RigPosture } from './models/rigPose';
import {
  buildRigAnimationClips,
  isRenderAnimalSpecies,
  ModelResourcePool,
  RENDER_ANIMAL_SPECIES,
  SPECIES_RENDER_SPECS,
  type AnimalActionState,
  type AnimalRig,
  type RenderAnimalSpeciesId,
  type RigDraft,
  type SpeciesRenderSpec,
} from './models/rigTypes';
import { buildTerrestrialMammal } from './models/terrestrialMammals';

export {
  buildRigAnimationClips,
  isRenderAnimalSpecies,
  ModelResourcePool,
  poseAnimalRig,
  RENDER_ANIMAL_SPECIES,
  SPECIES_RENDER_SPECS,
  type AnimalActionState,
  type AnimalRig,
  type PoseRigOptions,
  type RigPosture,
  type RenderAnimalSpeciesId,
  type SpeciesRenderSpec,
};

/**
 * Construct an articulated, multi-segment sculpted low-poly animal rig facing `+Z`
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

  const draft: RigDraft = { bodyPivot, headPivot };

  switch (speciesId) {
    case 'rabbit':
    case 'deer':
    case 'fox':
    case 'wolf':
    case 'bear':
      buildTerrestrialMammal(speciesId, draft, pool, variantSeed);
      break;
    case 'fish':
    case 'frog':
    case 'turtle':
    case 'crocodile':
      buildFreshwaterSpecies(speciesId, draft, pool, variantSeed);
      break;
    case 'bird':
    case 'falcon':
    case 'seagull':
      buildAerialBird(speciesId, draft, pool);
      break;
    case 'dolphin':
    case 'shark':
      buildPelagicSpecies(speciesId, draft, pool);
      break;
    case 'mouse':
    case 'squirrel':
    case 'marmot':
    case 'hedgehog':
    case 'stoat':
    case 'badger':
    case 'wolverine':
    case 'lynx':
    case 'boar':
    case 'ibex':
    case 'bison':
    case 'tortoise':
    case 'adder':
      buildLandFauna(speciesId, draft, pool);
      break;
    default:
      buildMarineSpecies(speciesId, draft, pool);
      break;
  }

  consolidateRigMeshes(root, draft, pool);
  root.scale.setScalar(spec.scale);

  return {
    speciesId,
    spec,
    root,
    ...draft,
    baseHeadY: headPivot.position.y,
    baseHeadRotX: headPivot.rotation.x,
    baseNeckRotX: draft.neckPivot?.rotation.x ?? 0,
    baseBodyY: bodyPivot.position.y,
  };
}
