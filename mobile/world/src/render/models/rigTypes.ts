import * as THREE from 'three';

import {
  metersPerSecToRenderSpeed,
  SPECIES_LOCOMOTION_PROFILES,
} from '../../sim/locomotion';
import { LAND_FAUNA_SPECIES } from '../../sim/landFauna/ids';
import type { HabitatCategory } from '../terrain';

export const RENDER_ANIMAL_SPECIES = [
  'rabbit',
  'deer',
  'fox',
  'wolf',
  'bear',
  'fish',
  'clownfish',
  'sardine',
  'moon_jellyfish',
  'common_octopus',
  'manta_ray',
  'dolphin',
  'shark',
  'humpback_whale',
  'turtle',
  'crocodile',
  'frog',
  'shore_crab',
  'sea_turtle',
  'sea_otter',
  'bird',
  'falcon',
  'seagull',
  ...LAND_FAUNA_SPECIES,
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
  scale: number;
  cruiseSpeed: number;
  flightAltitude: number;
  swimDepth: number;
};

function makeSpec(
  id: RenderAnimalSpeciesId,
  habitat: HabitatCategory,
  scale: number,
  flightAltitude = 0,
  swimDepth = 0,
): SpeciesRenderSpec {
  return {
    id,
    habitat,
    scale,
    cruiseSpeed: metersPerSecToRenderSpeed(SPECIES_LOCOMOTION_PROFILES[id].speedsMps.cruise),
    flightAltitude,
    swimDepth,
  };
}

export const SPECIES_RENDER_SPECS: Record<RenderAnimalSpeciesId, SpeciesRenderSpec> = {
  rabbit: makeSpec('rabbit', 'terrestrial', 1.08),
  deer: makeSpec('deer', 'terrestrial', 1.92),
  fox: makeSpec('fox', 'terrestrial', 1.36),
  wolf: makeSpec('wolf', 'terrestrial', 1.66),
  bear: makeSpec('bear', 'terrestrial', 2.22),
  fish: makeSpec('fish', 'aquatic', 1.02, 0, -0.22),
  clownfish: makeSpec('clownfish', 'aquatic', SPECIES_LOCOMOTION_PROFILES.clownfish.renderScale, 0, -0.24),
  sardine: makeSpec('sardine', 'aquatic', SPECIES_LOCOMOTION_PROFILES.sardine.renderScale, 0, -0.2),
  moon_jellyfish: makeSpec('moon_jellyfish', 'aquatic', SPECIES_LOCOMOTION_PROFILES.moon_jellyfish.renderScale, 0, -0.22),
  common_octopus: makeSpec('common_octopus', 'aquatic', SPECIES_LOCOMOTION_PROFILES.common_octopus.renderScale, 0, -0.34),
  manta_ray: makeSpec('manta_ray', 'aquatic', SPECIES_LOCOMOTION_PROFILES.manta_ray.renderScale, 0, -0.26),
  dolphin: makeSpec('dolphin', 'aquatic', 1.85, 0, -0.18),
  shark: makeSpec('shark', 'aquatic', 2.18, 0, -0.2),
  humpback_whale: makeSpec('humpback_whale', 'aquatic', SPECIES_LOCOMOTION_PROFILES.humpback_whale.renderScale, 0, -0.32),
  turtle: makeSpec('turtle', 'amphibious', 1.26, 0, -0.12),
  crocodile: makeSpec('crocodile', 'amphibious', 1.98, 0, -0.1),
  frog: makeSpec('frog', 'amphibious', 0.92, 0, -0.08),
  shore_crab: makeSpec('shore_crab', 'amphibious', SPECIES_LOCOMOTION_PROFILES.shore_crab.renderScale, 0, -0.14),
  sea_turtle: makeSpec('sea_turtle', 'amphibious', SPECIES_LOCOMOTION_PROFILES.sea_turtle.renderScale, 0, -0.18),
  sea_otter: makeSpec('sea_otter', 'amphibious', SPECIES_LOCOMOTION_PROFILES.sea_otter.renderScale, 0, -0.06),
  bird: makeSpec('bird', 'aerial', 1.08, 4.5),
  falcon: makeSpec('falcon', 'aerial', 1.52, 8.6),
  seagull: makeSpec('seagull', 'aerial', 1.28, 5.6),
  ...(Object.fromEntries(
    LAND_FAUNA_SPECIES.map((id) => [
      id,
      makeSpec(id, 'terrestrial', SPECIES_LOCOMOTION_PROFILES[id].renderScale),
    ]),
  ) as Record<(typeof LAND_FAUNA_SPECIES)[number], SpeciesRenderSpec>),
};

export function isRenderAnimalSpecies(id: string): id is RenderAnimalSpeciesId {
  return Object.prototype.hasOwnProperty.call(SPECIES_RENDER_SPECS, id);
}

/**
 * How a land rig carries itself when the default four-beat walk does not fit:
 * `bound` arches and leaps (squirrel, stoat, mouse), `heavy` rolls its weight (bison,
 * boar), `plod` is a slow sprawled crawl (tortoise), `slither` has no legs (adder).
 */
export type RigGait = 'bound' | 'heavy' | 'plod' | 'slither';

export type AnimalRig = {
  speciesId: RenderAnimalSpeciesId;
  spec: SpeciesRenderSpec;
  root: THREE.Group;
  gait?: RigGait;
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
  shinFL?: THREE.Group;
  shinFR?: THREE.Group;
  shinBL?: THREE.Group;
  shinBR?: THREE.Group;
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

export type RigDraft = Omit<
  AnimalRig,
  'speciesId' | 'spec' | 'root' | 'baseHeadY' | 'baseHeadRotX' | 'baseNeckRotX' | 'baseBodyY'
>;

export class ModelResourcePool {
  private readonly materials = new Map<number, THREE.MeshStandardMaterial>();
  private readonly geometries = new Map<string, THREE.BufferGeometry>();
  private readonly owned = new Set<THREE.Material>();
  private merged: THREE.MeshStandardMaterial | null = null;

  mat(hex: number, roughness = 0.84): THREE.MeshStandardMaterial {
    const key = hex * 1000 + Math.round(roughness * 100);
    let m = this.materials.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, flatShading: true, roughness, metalness: 0.02 });
      this.materials.set(key, m);
      this.owned.add(m);
    }
    return m;
  }

  /** True for a material made by {@link mat}, which a merged mesh can stand in for. */
  owns(material: THREE.Material): boolean {
    return this.owned.has(material);
  }

  /**
   * The one material every merged rig mesh shares. It shades like {@link mat}, reading
   * the colour and the roughness of each baked part from the vertices.
   */
  mergedMaterial(): THREE.MeshStandardMaterial {
    if (!this.merged) {
      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        vertexColors: true,
        flatShading: true,
        roughness: 0.84,
        metalness: 0.02,
      });
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = `attribute float aRough;\nvarying float vRough;\n${shader.vertexShader}`.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n\tvRough = aRough;',
        );
        shader.fragmentShader = `varying float vRough;\n${shader.fragmentShader}`.replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = vRough;',
        );
      };
      this.merged = material;
    }
    return this.merged;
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
    this.merged?.dispose();
    this.merged = null;
    this.geometries.clear();
    this.materials.clear();
    this.owned.clear();
  }
}

export function markRestRot(obj: THREE.Object3D): void {
  obj.userData.restRot = [obj.rotation.x, obj.rotation.y, obj.rotation.z] as [number, number, number];
}

export function buildRigAnimationClips(rig: AnimalRig): {
  idle: THREE.AnimationClip;
  move: THREE.AnimationClip;
} {
  void rig;
  return {
    idle: new THREE.AnimationClip('idle', 2.0, [new THREE.NumberKeyframeTrack('bodyPivot.scale[y]', [0, 1.0, 2.0], [1, 1.035, 1])]),
    move: new THREE.AnimationClip('move', 1.0, [new THREE.NumberKeyframeTrack('bodyPivot.scale[z]', [0, 0.5, 1.0], [1, 1.02, 1])]),
  };
}

export function addPart(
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
  markRestRot(mesh);
  parent.add(mesh);
  return mesh;
}
