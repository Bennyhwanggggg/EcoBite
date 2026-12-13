import * as THREE from 'three';

import { FLORA_CATALOG } from './catalog';
import {
  computeMarineFloraTint,
  isMarineFloraSpecies,
  MARINE_FLORA_BUILDERS,
} from './marineFlora';
import {
  archedBladeGeo,
  baseConeGeo,
  bellCorollaGeo,
  buttressFinGeo,
  culmNodeRingGeo,
  cuppedLotusPadGeo,
  flutedCactusColumnGeo,
  ginkgoFanPadGeo,
  lobePuffGeo,
  lobsterClawBractGeo,
  notchedLilyPadGeo,
  palmatePadGeo,
  serratedBanksiaLeafGeo,
  stemCylinderGeo,
} from './geometries';
import type {
  FloraBuildOptions,
  FloraMeshGroup,
  FloraSeason,
  FloraSpeciesId,
  FloraVisualSpec,
} from './types';

type InstanceMaterials = {
  bark: THREE.MeshStandardMaterial;
  barkSec: THREE.MeshStandardMaterial;
  foliagePrim: THREE.MeshStandardMaterial;
  foliageSec: THREE.MeshStandardMaterial;
  blossom: THREE.MeshStandardMaterial;
  blossomSec: THREE.MeshStandardMaterial;
  fruit: THREE.MeshStandardMaterial;
};

type FloraPartsContext = {
  spec: FloraVisualSpec;
  structure: THREE.Group;
  foliage: THREE.Group;
  blossom: THREE.Group;
  fruit: THREE.Group;
  mats: InstanceMaterials;
  rng: () => number;
};

const intrinsicHeightCache = new Map<FloraSpeciesId, number>();
const scratchBox = new THREE.Box3();
const scratchColorA = new THREE.Color();
const scratchColorB = new THREE.Color();

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.min(1, Math.max(0, v));
}

function hashSpeciesSeed(speciesId: string, extraSeed = 0): number {
  let h = (2166136261 ^ extraSeed) >>> 0;
  for (let i = 0; i < speciesId.length; i += 1) {
    h ^= speciesId.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function flatMat(color: number, roughness = 0.84): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness,
    metalness: 0.02,
  });
}

function createInstanceMaterials(spec: FloraVisualSpec): InstanceMaterials {
  const { palette } = spec;
  const waxy =
    spec.id === 'japanese_camellia' ||
    spec.id === 'white_water_lily' ||
    spec.id === 'hanging_lobster_claw' ||
    spec.id === 'bromeliad' ||
    spec.id === 'common_ivy';
  return {
    bark: flatMat(palette.bark, 0.9),
    barkSec: flatMat(palette.barkSecondary ?? palette.bark, 0.88),
    foliagePrim: flatMat(palette.foliagePrimary, waxy ? 0.62 : 0.82),
    foliageSec: flatMat(palette.foliageSecondary, waxy ? 0.64 : 0.82),
    blossom: flatMat(palette.blossom ?? palette.foliageSecondary, 0.68),
    blossomSec: flatMat(
      palette.blossomSecondary ?? palette.blossom ?? palette.foliageSecondary,
      0.68,
    ),
    fruit: flatMat(palette.fruitSeed ?? palette.bark, 0.76),
  };
}

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.MeshStandardMaterial,
  pos: [number, number, number],
  rot: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
  name?: string,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(pos[0], pos[1], pos[2]);
  mesh.rotation.set(rot[0], rot[1], rot[2]);
  mesh.scale.set(scale[0], scale[1], scale[2]);
  if (name) mesh.name = name;
  parent.add(mesh);
  return mesh;
}

function addBranch(
  parent: THREE.Object3D,
  mat: THREE.MeshStandardMaterial,
  origin: [number, number, number],
  yaw: number,
  tilt: number,
  length: number,
  rBottom: number,
  rTop: number,
): [number, number, number] {
  const holder = new THREE.Group();
  holder.position.set(origin[0], origin[1], origin[2]);
  holder.rotation.y = yaw;
  holder.rotation.x = tilt;
  const seg = new THREE.Mesh(stemCylinderGeo(rTop, rBottom, length, 5), mat);
  holder.add(seg);
  parent.add(holder);
  const sinT = Math.sin(tilt);
  const cosT = Math.cos(tilt);
  return [
    origin[0] + Math.sin(yaw) * sinT * length,
    origin[1] + cosT * length,
    origin[2] + Math.cos(yaw) * sinT * length,
  ];
}

function addBladeRing(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  matA: THREE.MeshStandardMaterial,
  matB: THREE.MeshStandardMaterial,
  count: number,
  baseY: number,
  baseRadius: number,
  pitch: number,
  yawOffset = 0,
): void {
  for (let i = 0; i < count; i += 1) {
    const yaw = yawOffset + (i / count) * Math.PI * 2;
    addMesh(
      parent,
      geo,
      i % 2 === 0 ? matA : matB,
      [Math.sin(yaw) * baseRadius, baseY, Math.cos(yaw) * baseRadius],
      [pitch, yaw, 0],
    );
  }
}

// ===========================================================================
// 45 Species-Specific Multi-Part Faceted Builders
// ===========================================================================

const SPECIES_BUILDERS: Record<FloraSpeciesId, (ctx: FloraPartsContext) => void> = {
  // --- 1. TEMPERATE TREES ---
  english_oak: ({ structure, foliage, blossom, fruit, mats }) => {
    // Stout flared trunk + root buttress flares + 4 crooked boughs + wide lobed dome + acorns
    addMesh(structure, stemCylinderGeo(0.15, 0.24, 0.48, 6), mats.bark, [0, 0, 0]);
    for (let i = 0; i < 4; i += 1) {
      addMesh(
        structure,
        buttressFinGeo(0.24, 0.24, 0.08),
        mats.barkSec,
        [0, 0, 0],
        [0, (i * Math.PI) / 2 + 0.3, 0],
      );
    }
    const boughs: [number, number, number][] = [
      [0.2, 0.72, 0.46],
      [1.75, 0.68, 0.48],
      [3.3, 0.75, 0.44],
      [4.85, 0.66, 0.5],
    ];
    const tips: [number, number, number][] = [];
    for (const [yaw, tilt, len] of boughs) {
      tips.push(addBranch(structure, mats.bark, [0, 0.42, 0], yaw, tilt, len, 0.09, 0.05));
    }
    addMesh(foliage, lobePuffGeo(0.36, 'dodec'), mats.foliagePrim, [0, 0.92, 0], [0.2, 0.4, 0], [1.25, 0.82, 1.25]);
    tips.forEach(([tx, ty, tz], idx) => {
      addMesh(
        foliage,
        lobePuffGeo(0.3, idx % 2 === 0 ? 'dodec' : 'ico'),
        idx % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tx * 1.05, ty + 0.08, tz * 1.05],
        [idx * 0.4, idx * 0.8, 0],
        [1.18, 0.78, 1.15],
      );
      // Spring pendulous catkins & autumn acorns in cupules
      addMesh(blossom, stemCylinderGeo(0.015, 0.02, 0.14, 4), mats.blossom, [tx, ty - 0.12, tz]);
      addMesh(fruit, lobePuffGeo(0.042, 'octa'), mats.fruit, [tx * 0.95, ty - 0.08, tz * 0.95], [0, 0, 0], [0.85, 1.25, 0.85]);
      addMesh(fruit, stemCylinderGeo(0.042, 0.03, 0.028, 5), mats.barkSec, [tx * 0.95, ty - 0.055, tz * 0.95]);
    });
  },

  silver_birch: ({ structure, foliage, blossom, fruit, mats }) => {
    // Slender slightly leaning white trunk with dark diamond fissures + weeping branchlet sprays
    addMesh(structure, stemCylinderGeo(0.055, 0.095, 0.98, 6), mats.bark, [0, 0, 0], [0.04, 0, -0.05]);
    for (let i = 0; i < 4; i += 1) {
      addMesh(
        structure,
        culmNodeRingGeo(0.082 - i * 0.01, 0.035),
        mats.barkSec,
        [0.01 * i, 0.08 + i * 0.18, 0],
        [0.12, i * 0.9, 0],
      );
    }
    for (let i = 0; i < 5; i += 1) {
      const yaw = (i / 5) * Math.PI * 2 + 0.25;
      const tip = addBranch(
        structure,
        mats.bark,
        [0.02, 0.56 + (i % 2) * 0.14, 0],
        yaw,
        0.58,
        0.34,
        0.032,
        0.015,
      );
      // Drooping weeping tip spray
      addMesh(
        foliage,
        baseConeGeo(0.16, 0.34, 5),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0], tip[1] - 0.2, tip[2]],
        [Math.PI, yaw, 0],
      );
      addMesh(blossom, stemCylinderGeo(0.014, 0.018, 0.13, 4), mats.blossom, [tip[0], tip[1] - 0.16, tip[2]]);
      addMesh(fruit, stemCylinderGeo(0.018, 0.02, 0.1, 5), mats.fruit, [tip[0] * 0.9, tip[1] - 0.12, tip[2] * 0.9]);
    }
    addMesh(foliage, lobePuffGeo(0.2, 'ico'), mats.foliageSec, [0.04, 1.04, -0.02], [0, 0, 0], [0.9, 1.15, 0.9]);
  },

  scots_pine: ({ structure, foliage, blossom, fruit, mats }) => {
    // Grey-brown lower trunk + flaky orange-ochre upper trunk & limbs + flat-topped blue-green pine pads
    addMesh(structure, stemCylinderGeo(0.085, 0.12, 0.62, 6), mats.bark, [0, 0, 0]);
    addMesh(structure, stemCylinderGeo(0.055, 0.085, 0.44, 6), mats.barkSec, [0, 0.6, 0], [0.04, 0.3, 0]);
    const pads: [number, number, number, number][] = [
      [0, 1.04, 0, 0.34],
      [0.24, 0.92, 0.12, 0.26],
      [-0.22, 0.86, 0.16, 0.25],
      [0.05, 0.8, -0.24, 0.24],
    ];
    pads.forEach(([px, py, pz, r], i) => {
      if (i > 0) {
        addBranch(structure, mats.barkSec, [0, py - 0.12, 0], Math.atan2(px, pz), 0.95, Math.hypot(px, pz), 0.036, 0.02);
      }
      addMesh(
        foliage,
        baseConeGeo(r, 0.2, 6),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [px, py, pz],
        [0, i * 0.7, 0],
        [1.15, 0.72, 1.1],
      );
      addMesh(blossom, baseConeGeo(0.028, 0.065, 5), mats.blossom, [px * 1.1, py + 0.08, pz * 1.1]);
      addMesh(fruit, baseConeGeo(0.04, 0.095, 5), mats.fruit, [px * 0.9, py - 0.05, pz * 0.9], [Math.PI, 0, 0]);
    });
  },

  common_alder: ({ structure, foliage, blossom, fruit, mats }) => {
    // Riparian multi-stem dark trunk + conical glossy crown + catkins & persistent woody barrel cones
    addMesh(structure, stemCylinderGeo(0.075, 0.125, 0.82, 6), mats.bark, [0, 0, 0]);
    addMesh(structure, stemCylinderGeo(0.045, 0.075, 0.58, 5), mats.barkSec, [0.08, 0, 0.05], [0.08, 0.4, -0.14]);
    const tiers: [number, number, number][] = [
      [0.46, 0.32, 0],
      [0.72, 0.26, 0.5],
      [0.95, 0.18, 1.1],
    ];
    tiers.forEach(([y, r, rot], idx) => {
      addMesh(foliage, lobePuffGeo(r, 'dodec'), idx % 2 === 0 ? mats.foliagePrim : mats.foliageSec, [0, y, 0], [0, rot, 0], [1.0, 0.95, 1.0]);
    });
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2;
      const rx = Math.cos(a) * 0.26;
      const rz = Math.sin(a) * 0.26;
      const ry = 0.48 + (i % 3) * 0.15;
      addMesh(blossom, stemCylinderGeo(0.015, 0.02, 0.15, 4), mats.blossom, [rx, ry - 0.1, rz]);
      addMesh(fruit, stemCylinderGeo(0.026, 0.024, 0.05, 5), mats.fruit, [rx * 0.88, ry - 0.02, rz * 0.88], [0.3, a, 0]);
    }
  },

  white_willow: ({ structure, foliage, blossom, fruit, mats }) => {
    // Leaning furrowed trunk + sweeping arched limbs + curtain drapes with pale silvery undersides
    addMesh(structure, stemCylinderGeo(0.095, 0.15, 0.58, 6), mats.bark, [0, 0, 0], [0.08, 0, -0.09]);
    addMesh(foliage, lobePuffGeo(0.3, 'dodec'), mats.foliagePrim, [-0.04, 0.88, 0.02], [0, 0, 0], [1.2, 0.78, 1.2]);
    for (let i = 0; i < 7; i += 1) {
      const yaw = (i / 7) * Math.PI * 2;
      const tip = addBranch(structure, mats.barkSec, [-0.03, 0.52, 0], yaw, 0.78, 0.38, 0.045, 0.02);
      // Long sweeping curtain shoot alternating green upper and pale silver underside
      addMesh(
        foliage,
        stemCylinderGeo(0.02, 0.09, 0.48, 5),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0], tip[1] - 0.38, tip[2]],
        [0.06, yaw, 0],
      );
      addMesh(blossom, baseConeGeo(0.024, 0.09, 5), mats.blossom, [tip[0], tip[1] - 0.04, tip[2]], [0.4, yaw, 0]);
      addMesh(fruit, lobePuffGeo(0.035, 'ico'), mats.fruit, [tip[0], tip[1] - 0.18, tip[2]]);
    }
  },

  rowan: ({ structure, foliage, blossom, fruit, mats }) => {
    // Smooth grey trunk dividing into upright open crown + white corymbs + orange-red berry clusters
    addMesh(structure, stemCylinderGeo(0.065, 0.1, 0.52, 6), mats.bark, [0, 0, 0]);
    for (let i = 0; i < 4; i += 1) {
      const yaw = (i / 4) * Math.PI * 2 + 0.4;
      const tip = addBranch(structure, mats.bark, [0, 0.46, 0], yaw, 0.48, 0.38, 0.04, 0.022);
      addMesh(
        foliage,
        lobePuffGeo(0.21, 'ico'),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0], tip[1] + 0.08, tip[2]],
        [0, yaw, 0],
        [1.1, 0.82, 1.0],
      );
      // Flat white corymb disc
      addMesh(blossom, stemCylinderGeo(0.08, 0.05, 0.03, 6), mats.blossom, [tip[0], tip[1] + 0.21, tip[2]]);
      // Heavy pendulous orange-red berry cluster
      addMesh(fruit, lobePuffGeo(0.062, 'ico'), mats.fruit, [tip[0] * 1.08, tip[1] - 0.05, tip[2] * 1.08], [0, 0, 0], [1.0, 1.2, 1.0]);
    }
    addMesh(foliage, lobePuffGeo(0.2, 'dodec'), mats.foliageSec, [0, 0.96, 0], [0, 0.5, 0], [1.0, 0.8, 1.0]);
  },

  crab_apple: ({ structure, foliage, blossom, fruit, mats }) => {
    // Short crooked trunk + low rounded crown + pink-white blossom + apples hung round the crown
    addMesh(structure, stemCylinderGeo(0.07, 0.115, 0.44, 6), mats.bark, [0, 0, 0], [0.07, 0, -0.06]);
    for (let i = 0; i < 5; i += 1) {
      const yaw = (i / 5) * Math.PI * 2 + 0.2;
      const tip = addBranch(structure, mats.barkSec, [0, 0.4, 0], yaw, 0.82, 0.36, 0.045, 0.022);
      addMesh(
        foliage,
        lobePuffGeo(0.25, i % 2 === 0 ? 'dodec' : 'ico'),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0], tip[1] + 0.1, tip[2]],
        [0, yaw, 0],
        [1.1, 0.86, 1.1],
      );
      addMesh(blossom, lobePuffGeo(0.1, 'ico'), i % 2 === 0 ? mats.blossom : mats.blossomSec, [tip[0] * 1.12, tip[1] + 0.2, tip[2] * 1.12]);
      // Two apples under each bough, large enough to read from the play camera
      addMesh(fruit, lobePuffGeo(0.062, 'ico'), mats.fruit, [tip[0] * 1.3, tip[1] - 0.06, tip[2] * 1.3]);
      addMesh(fruit, lobePuffGeo(0.052, 'ico'), mats.fruit, [tip[0] * 0.82, tip[1] - 0.1, tip[2] * 0.82]);
    }
    addMesh(foliage, lobePuffGeo(0.27, 'dodec'), mats.foliagePrim, [0, 0.9, 0], [0, 0.4, 0], [1.1, 0.82, 1.1]);
    addMesh(fruit, lobePuffGeo(0.055, 'ico'), mats.fruit, [0.05, 1.1, 0.03]);
  },

  // --- 2. EAST ASIAN TREES (Natural mature wild silhouettes) ---
  japanese_maple: ({ structure, foliage, blossom, fruit, mats }) => {
    // Low-forking sinuous grey stems + pagoda horizontal palmate foliage planes
    addMesh(structure, stemCylinderGeo(0.065, 0.105, 0.34, 6), mats.bark, [0, 0, 0], [0.06, 0, 0.05]);
    const tiers: [number, number, number, number][] = [
      [0.45, 0.55, 0.34, 0.34],
      [2.1, 0.62, 0.42, 0.31],
      [3.8, 0.5, 0.46, 0.29],
      [5.1, 0.28, 0.48, 0.32],
    ];
    tiers.forEach(([yaw, tilt, len, padR], idx) => {
      const tip = addBranch(structure, mats.bark, [0, 0.28 + idx * 0.06, 0], yaw, tilt, len, 0.042, 0.02);
      addMesh(
        foliage,
        palmatePadGeo(padR, 0.055),
        idx % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0], tip[1] + 0.02, tip[2]],
        [0, yaw, 0],
        [1.15, 1, 1.1],
      );
      addMesh(blossom, lobePuffGeo(0.032, 'octa'), mats.blossom, [tip[0], tip[1] - 0.04, tip[2]]);
      // Paired winged samaras
      addMesh(fruit, baseConeGeo(0.022, 0.075, 4), mats.fruit, [tip[0], tip[1] - 0.05, tip[2]], [0, yaw, 0.65]);
      addMesh(fruit, baseConeGeo(0.022, 0.075, 4), mats.fruit, [tip[0], tip[1] - 0.05, tip[2]], [0, yaw, -0.65]);
    });
  },

  japanese_mountain_cherry: ({ structure, foliage, blossom, fruit, mats }) => {
    // Lenticel-banded chestnut trunk + vase-rounded crown + bronze shoots + pale pink blossoms
    addMesh(structure, stemCylinderGeo(0.075, 0.12, 0.52, 6), mats.bark, [0, 0, 0]);
    for (let i = 0; i < 3; i += 1) {
      addMesh(structure, culmNodeRingGeo(0.095 - i * 0.01, 0.022), mats.barkSec, [0, 0.14 + i * 0.14, 0]);
    }
    for (let i = 0; i < 5; i += 1) {
      const yaw = (i / 5) * Math.PI * 2;
      const tip = addBranch(structure, mats.bark, [0, 0.46, 0], yaw, 0.56, 0.4, 0.045, 0.022);
      addMesh(
        foliage,
        lobePuffGeo(0.24, i % 2 === 0 ? 'dodec' : 'ico'),
        i % 3 === 0 ? mats.foliageSec : mats.foliagePrim,
        [tip[0], tip[1] + 0.07, tip[2]],
        [0, yaw, 0],
        [1.15, 0.82, 1.1],
      );
      addMesh(blossom, lobePuffGeo(0.11, 'ico'), mats.blossom, [tip[0] * 1.08, tip[1] + 0.14, tip[2] * 1.08]);
      addMesh(blossom, lobePuffGeo(0.05, 'octa'), mats.blossomSec, [tip[0] * 1.15, tip[1] + 0.18, tip[2] * 1.15]);
      addMesh(fruit, lobePuffGeo(0.032, 'octa'), mats.fruit, [tip[0], tip[1] - 0.03, tip[2]]);
    }
    addMesh(foliage, lobePuffGeo(0.24, 'dodec'), mats.foliagePrim, [0, 0.95, 0], [0, 0, 0], [1.1, 0.85, 1.1]);
    addMesh(blossom, lobePuffGeo(0.12, 'ico'), mats.blossom, [0, 1.05, 0]);
  },

  japanese_black_pine: ({ structure, foliage, blossom, fruit, mats }) => {
    // Rugged leaning dark charcoal trunk + asymmetric muscular boughs + stiff dark needle tufts
    addMesh(structure, stemCylinderGeo(0.09, 0.14, 0.48, 6), mats.bark, [0, 0, 0], [0.1, 0, 0.14]);
    addMesh(structure, stemCylinderGeo(0.065, 0.09, 0.44, 6), mats.barkSec, [-0.06, 0.44, 0.04], [-0.06, 0.3, -0.18]);
    const clouds: [number, number, number, number][] = [
      [0.02, 0.96, 0.04, 0.3],
      [0.28, 0.74, 0.1, 0.25],
      [-0.28, 0.62, -0.08, 0.26],
      [0.06, 0.52, -0.26, 0.22],
    ];
    clouds.forEach(([cx, cy, cz, r], i) => {
      if (i > 0) {
        addBranch(structure, mats.bark, [-0.03, cy - 0.08, 0], Math.atan2(cx, cz), 1.05, Math.hypot(cx, cz), 0.045, 0.024);
      }
      addMesh(
        foliage,
        baseConeGeo(r, 0.19, 6),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [cx, cy, cz],
        [0, i * 0.9, 0],
        [1.15, 0.78, 1.05],
      );
      addMesh(blossom, stemCylinderGeo(0.018, 0.024, 0.075, 5), mats.blossom, [cx, cy + 0.12, cz]);
      addMesh(fruit, baseConeGeo(0.042, 0.085, 5), mats.fruit, [cx * 0.85, cy - 0.02, cz * 0.85], [Math.PI * 0.85, i, 0]);
    });
  },

  ginkgo: ({ structure, foliage, blossom, fruit, mats }) => {
    // Straight ash-grey trunk + angular ascending boughs + fan-shaped bilobed leaf clusters
    addMesh(structure, stemCylinderGeo(0.07, 0.125, 0.92, 6), mats.bark, [0, 0, 0]);
    for (let i = 0; i < 6; i += 1) {
      const yaw = (i / 6) * Math.PI * 2 + 0.2;
      const baseY = 0.42 + (i % 3) * 0.16;
      const tip = addBranch(structure, mats.barkSec, [0, baseY, 0], yaw, 0.52, 0.34, 0.038, 0.02);
      addMesh(
        foliage,
        ginkgoFanPadGeo(0.24, 0.055),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0], tip[1] + 0.04, tip[2]],
        [-0.18, yaw, 0],
      );
      addMesh(blossom, stemCylinderGeo(0.014, 0.018, 0.09, 4), mats.blossom, [tip[0], tip[1] - 0.06, tip[2]]);
      addMesh(fruit, lobePuffGeo(0.038, 'octa'), mats.fruit, [tip[0] * 0.9, tip[1] - 0.04, tip[2] * 0.9]);
    }
    addMesh(foliage, ginkgoFanPadGeo(0.22, 0.06), mats.foliageSec, [0, 1.02, -0.05], [0.25, 0, 0]);
  },

  // --- 3. SHRUBS ---
  bramble: ({ structure, foliage, blossom, fruit, mats }) => {
    // Arching prickly canes rooting at the tip + toothed leaflets + berry clusters along each arch
    for (let i = 0; i < 5; i += 1) {
      const yaw = (i / 5) * Math.PI * 2 + 0.5;
      const mid = addBranch(structure, mats.bark, [0, 0, 0], yaw, 0.62, 0.46, 0.028, 0.02);
      const tip = addBranch(structure, mats.barkSec, mid, yaw, 1.75, 0.34, 0.02, 0.012);
      addMesh(
        foliage,
        lobePuffGeo(0.17, i % 2 === 0 ? 'ico' : 'dodec'),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [mid[0], mid[1] + 0.05, mid[2]],
        [0, yaw, 0],
        [1.25, 0.7, 1.05],
      );
      addMesh(foliage, lobePuffGeo(0.11, 'octa'), mats.foliageSec, [tip[0], tip[1] + 0.05, tip[2]], [0, yaw, 0], [1.2, 0.6, 1.0]);
      addMesh(blossom, lobePuffGeo(0.05, 'octa'), i % 2 === 0 ? mats.blossom : mats.blossomSec, [mid[0] * 1.1, mid[1] + 0.14, mid[2] * 1.1]);
      addMesh(fruit, lobePuffGeo(0.05, 'ico'), mats.fruit, [mid[0] * 1.18, mid[1] + 0.02, mid[2] * 1.18], [0, 0, 0], [1.0, 1.15, 1.0]);
      addMesh(fruit, lobePuffGeo(0.042, 'ico'), mats.fruit, [(mid[0] + tip[0]) * 0.5, (mid[1] + tip[1]) * 0.5 + 0.04, (mid[2] + tip[2]) * 0.5]);
    }
    addMesh(foliage, lobePuffGeo(0.2, 'dodec'), mats.foliagePrim, [0, 0.3, 0], [0, 0.3, 0], [1.3, 0.75, 1.3]);
  },

  hawthorn: ({ structure, foliage, blossom, fruit, mats }) => {
    // Dense multi-stem zigzag thorny shrub + white May clusters + crimson haws
    for (let i = 0; i < 4; i += 1) {
      const yaw = (i / 4) * Math.PI * 2 + 0.35;
      const tip = addBranch(structure, mats.bark, [0, 0.02, 0], yaw, 0.46, 0.56, 0.05, 0.025);
      // Visible lateral sharp thorn
      addMesh(
        structure,
        baseConeGeo(0.018, 0.09, 4),
        mats.barkSec,
        [tip[0] * 0.55, tip[1] * 0.55, tip[2] * 0.55],
        [1.1, yaw + 0.8, 0],
      );
      addMesh(
        foliage,
        lobePuffGeo(0.24, i % 2 === 0 ? 'dodec' : 'ico'),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0], tip[1] + 0.08, tip[2]],
      );
      addMesh(blossom, lobePuffGeo(0.09, 'ico'), mats.blossom, [tip[0] * 1.12, tip[1] + 0.16, tip[2] * 1.12]);
      addMesh(fruit, lobePuffGeo(0.048, 'octa'), mats.fruit, [tip[0] * 1.1, tip[1] + 0.02, tip[2] * 1.1]);
    }
    addMesh(foliage, lobePuffGeo(0.25, 'dodec'), mats.foliagePrim, [0, 0.68, 0]);
    addMesh(blossom, lobePuffGeo(0.095, 'ico'), mats.blossom, [0, 0.84, 0]);
  },

  heather: ({ structure, foliage, blossom, fruit, mats }) => {
    // Low billowing wiry moorland cushion + upright mauve-purple flower spikes
    addMesh(structure, stemCylinderGeo(0.04, 0.07, 0.16, 5), mats.bark, [0, 0, 0]);
    addMesh(foliage, lobePuffGeo(0.34, 'dodec'), mats.foliagePrim, [0, 0.18, 0], [0, 0, 0], [1.3, 0.55, 1.3]);
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2;
      const r = i === 0 ? 0 : 0.22;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      addMesh(foliage, lobePuffGeo(0.16, 'ico'), mats.foliageSec, [x, 0.19, z], [0, a, 0], [1.1, 0.65, 1.1]);
      addMesh(
        blossom,
        baseConeGeo(0.045, 0.24, 5),
        i % 2 === 0 ? mats.blossom : mats.blossomSec,
        [x, 0.24, z],
        [r * 0.45, a, 0],
      );
      addMesh(fruit, baseConeGeo(0.028, 0.12, 4), mats.fruit, [x, 0.24, z], [r * 0.45, a, 0]);
    }
  },

  bilberry: ({ structure, foliage, blossom, fruit, mats }) => {
    // Sharply angled green photosynthetic twigs + neat ovate leaves + blue-black berries
    for (let i = 0; i < 6; i += 1) {
      const yaw = (i / 6) * Math.PI * 2;
      const tip = addBranch(structure, mats.bark, [0, 0, 0], yaw, 0.42, 0.42, 0.032, 0.02);
      addMesh(
        foliage,
        lobePuffGeo(0.15, 'octa'),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0], tip[1] + 0.04, tip[2]],
        [0, yaw, 0],
        [1.15, 0.72, 1.15],
      );
      addMesh(blossom, bellCorollaGeo(0.036, 0.06), mats.blossom, [tip[0], tip[1], tip[2]]);
      addMesh(fruit, lobePuffGeo(0.046, 'ico'), mats.fruit, [tip[0] * 1.06, tip[1] - 0.02, tip[2] * 1.06]);
    }
    addMesh(foliage, lobePuffGeo(0.17, 'dodec'), mats.foliagePrim, [0, 0.38, 0], [0, 0, 0], [1.1, 0.75, 1.1]);
  },

  japanese_camellia: ({ structure, foliage, blossom, fruit, mats }) => {
    // Smooth grey stem + glossy emerald tiers + crimson-rose flowers with golden stamen boss
    addMesh(structure, stemCylinderGeo(0.055, 0.09, 0.56, 6), mats.bark, [0, 0, 0]);
    const nodes: [number, number, number, number][] = [
      [0, 0.74, 0, 0.24],
      [0.2, 0.52, 0.14, 0.22],
      [-0.2, 0.5, 0.12, 0.22],
      [0.02, 0.48, -0.22, 0.22],
    ];
    nodes.forEach(([nx, ny, nz, r], idx) => {
      addMesh(foliage, lobePuffGeo(r, 'dodec'), idx % 2 === 0 ? mats.foliagePrim : mats.foliageSec, [nx, ny, nz], [0, idx, 0], [1.1, 0.85, 1.1]);
      const bx = nx * 1.25 + (idx === 0 ? 0 : 0.03);
      const bz = nz * 1.25 + (idx === 0 ? 0.16 : 0);
      addMesh(blossom, stemCylinderGeo(0.09, 0.045, 0.045, 7), mats.blossom, [bx, ny + 0.06, bz], [0.55, idx * 1.5, 0]);
      addMesh(blossom, stemCylinderGeo(0.032, 0.028, 0.055, 6), mats.blossomSec, [bx, ny + 0.075, bz], [0.55, idx * 1.5, 0]);
      addMesh(fruit, lobePuffGeo(0.045, 'octa'), mats.fruit, [nx * 1.1, ny - 0.06, nz * 1.1]);
    });
  },

  satsuki_azalea: ({ structure, foliage, blossom, fruit, mats }) => {
    // Low wide-spreading tiered evergreen mound + coral-rose funnel blossoms
    addMesh(structure, stemCylinderGeo(0.05, 0.085, 0.24, 5), mats.bark, [0, 0, 0], [0.08, 0, -0.06]);
    const pads: [number, number, number, number][] = [
      [0, 0.36, 0, 0.28],
      [0.26, 0.26, 0.12, 0.22],
      [-0.25, 0.25, 0.14, 0.22],
      [0.04, 0.24, -0.26, 0.22],
    ];
    pads.forEach(([px, py, pz, r], i) => {
      addBranch(structure, mats.bark, [0, 0.14, 0], Math.atan2(px, pz), 1.0, Math.hypot(px, pz) + 0.05, 0.03, 0.018);
      addMesh(foliage, lobePuffGeo(r, 'dodec'), i % 2 === 0 ? mats.foliagePrim : mats.foliageSec, [px, py, pz], [0, i, 0], [1.25, 0.56, 1.25]);
      addMesh(blossom, bellCorollaGeo(0.085, 0.075), i % 2 === 0 ? mats.blossom : mats.blossomSec, [px, py + 0.14, pz], [Math.PI + 0.2, i * 1.2, 0]);
      addMesh(fruit, baseConeGeo(0.025, 0.06, 5), mats.fruit, [px * 0.9, py + 0.08, pz * 0.9]);
    });
  },

  bigleaf_hydrangea: ({ structure, foliage, blossom, fruit, mats }) => {
    // Multi-cane shrub + broad serrated leaves + spherical mophead & lacecap periwinkle domes
    for (let i = 0; i < 5; i += 1) {
      const yaw = (i / 5) * Math.PI * 2;
      const tip = addBranch(structure, mats.bark, [0, 0, 0], yaw, 0.42, 0.46, 0.032, 0.024);
      addMesh(
        foliage,
        archedBladeGeo(0.28, 0.18, 0.08, 0.05),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0] * 0.6, tip[1] * 0.65, tip[2] * 0.6],
        [0.15, yaw, 0],
      );
      // Mophead / lacecap dome corymb
      addMesh(
        blossom,
        lobePuffGeo(0.135, 'ico'),
        i % 2 === 0 ? mats.blossom : mats.blossomSec,
        [tip[0], tip[1] + 0.08, tip[2]],
        [0, yaw, 0],
        [1.15, 0.85, 1.15],
      );
      addMesh(fruit, lobePuffGeo(0.1, 'dodec'), mats.fruit, [tip[0], tip[1] + 0.06, tip[2]], [0, yaw, 0], [1.1, 0.7, 1.1]);
    }
    addMesh(blossom, lobePuffGeo(0.14, 'ico'), mats.blossom, [0, 0.58, 0], [0, 0, 0], [1.15, 0.88, 1.15]);
  },

  // --- 4. FLOWERS ---
  english_bluebell: ({ structure, foliage, blossom, fruit, mats }) => {
    // Linear arching basal leaves + shepherd-crook nodding scape + one-sided violet bells
    addBladeRing(foliage, archedBladeGeo(0.32, 0.065, 0.16, 0.1), mats.foliagePrim, mats.foliageSec, 6, 0.01, 0.02, 0.25);
    addMesh(structure, stemCylinderGeo(0.018, 0.026, 0.56, 5), mats.bark, [0, 0, 0], [0, 0, -0.08]);
    // Arching shepherd's-crook tip
    addMesh(structure, stemCylinderGeo(0.012, 0.018, 0.24, 5), mats.bark, [0.04, 0.55, 0], [0, 0, -0.95]);
    for (let i = 0; i < 5; i += 1) {
      const bx = 0.05 + i * 0.042;
      const by = 0.56 + i * 0.022 - i * i * 0.008;
      addMesh(blossom, bellCorollaGeo(0.042, 0.085), mats.blossom, [bx, by, (i % 2 - 0.5) * 0.03], [0, 0, 0.15]);
      addMesh(fruit, lobePuffGeo(0.028, 'octa'), mats.fruit, [bx, by - 0.03, 0]);
    }
  },

  foxglove: ({ structure, foliage, blossom, fruit, mats }) => {
    // Downy basal rosette + tall vertical spire + one-sided rank of spotted purple tubular bells
    addBladeRing(foliage, archedBladeGeo(0.3, 0.14, 0.09, 0.06), mats.foliagePrim, mats.foliageSec, 7, 0.01, 0.03, 0.12);
    addMesh(structure, stemCylinderGeo(0.016, 0.036, 0.96, 6), mats.bark, [0, 0, 0]);
    for (let i = 0; i < 8; i += 1) {
      const y = 0.36 + i * 0.072;
      const scale = 1 - i * 0.065;
      const angle = (i % 3 - 1) * 0.38;
      const x = Math.sin(angle) * 0.035;
      const z = Math.cos(angle) * 0.04;
      addMesh(
        blossom,
        bellCorollaGeo(0.052 * scale, 0.11 * scale),
        mats.blossom,
        [x, y, z],
        [0.62, angle, 0],
      );
      addMesh(
        blossom,
        lobePuffGeo(0.022 * scale, 'octa'),
        mats.blossomSec,
        [x, y - 0.045 * scale, z + 0.035 * scale],
      );
      addMesh(fruit, baseConeGeo(0.026 * scale, 0.065 * scale, 5), mats.fruit, [x, y - 0.02, z], [0.4, angle, 0]);
    }
  },

  oxeye_daisy: ({ structure, foliage, blossom, fruit, mats }) => {
    // Basal spoon leaves + 3 upright stems + radiating white ray petals & golden central disc
    addBladeRing(foliage, archedBladeGeo(0.24, 0.09, 0.08, 0.04), mats.foliagePrim, mats.foliageSec, 6, 0.01, 0.03, 0.2);
    const heads: [number, number, number, number][] = [
      [0, 0.68, 0, 1.0],
      [0.14, 0.56, 0.08, 0.85],
      [-0.13, 0.52, -0.07, 0.82],
    ];
    heads.forEach(([hx, hy, hz, s], idx) => {
      addBranch(structure, mats.bark, [0, 0, 0], Math.atan2(hx, hz), Math.hypot(hx, hz) * 0.45, hy, 0.02, 0.014);
      addMesh(blossom, stemCylinderGeo(0.065 * s, 0.055 * s, 0.032 * s, 7), mats.blossomSec, [hx, hy, hz]);
      for (let p = 0; p < 8; p += 1) {
        const pa = (p / 8) * Math.PI * 2 + idx * 0.2;
        addMesh(
          blossom,
          archedBladeGeo(0.13 * s, 0.048 * s, 0.012, 0.015),
          mats.blossom,
          [hx + Math.sin(pa) * 0.05 * s, hy + 0.016 * s, hz + Math.cos(pa) * 0.05 * s],
          [0, pa, 0],
        );
      }
      addMesh(fruit, stemCylinderGeo(0.06 * s, 0.05 * s, 0.04 * s, 6), mats.fruit, [hx, hy, hz]);
    });
  },

  red_clover: ({ structure, foliage, blossom, fruit, mats }) => {
    // Low sprawling stems + trifoliate 3-leaflet clusters with pale chevrons + rose-magenta globose heads
    for (let i = 0; i < 4; i += 1) {
      const yaw = (i / 4) * Math.PI * 2 + 0.3;
      const tip = addBranch(structure, mats.bark, [0, 0, 0], yaw, 0.58, 0.34, 0.022, 0.015);
      for (let leaf = 0; leaf < 3; leaf += 1) {
        const la = yaw + (leaf - 1) * 1.1;
        addMesh(
          foliage,
          lobePuffGeo(0.065, 'octa'),
          leaf === 1 ? mats.foliageSec : mats.foliagePrim,
          [tip[0] * 0.7 + Math.sin(la) * 0.065, tip[1] * 0.75, tip[2] * 0.7 + Math.cos(la) * 0.065],
          [0, la, 0],
          [1.1, 0.28, 1.35],
        );
      }
      addMesh(
        blossom,
        lobePuffGeo(0.075, 'ico'),
        i % 2 === 0 ? mats.blossom : mats.blossomSec,
        [tip[0], tip[1] + 0.05, tip[2]],
        [0, 0, 0],
        [0.95, 1.2, 0.95],
      );
      addMesh(fruit, lobePuffGeo(0.055, 'dodec'), mats.fruit, [tip[0], tip[1] + 0.04, tip[2]]);
    }
  },

  japanese_iris: ({ structure, foliage, blossom, fruit, mats }) => {
    // Erect sword-shaped leaf fans + tall stalks + flat-flaring 3-fall royal-violet blossoms with gold signals
    for (let i = 0; i < 7; i += 1) {
      const spread = (i - 3) * 0.14;
      addMesh(
        foliage,
        archedBladeGeo(0.62, 0.065, 0.56, 0.04),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [spread * 0.18, 0, 0],
        [-0.92, spread, 0],
      );
    }
    addMesh(structure, stemCylinderGeo(0.018, 0.025, 0.78, 5), mats.bark, [0, 0, 0]);
    for (let f = 0; f < 3; f += 1) {
      const fa = (f / 3) * Math.PI * 2;
      addMesh(
        blossom,
        archedBladeGeo(0.18, 0.12, 0.02, 0.055),
        mats.blossom,
        [Math.sin(fa) * 0.02, 0.78, Math.cos(fa) * 0.02],
        [0.08, fa, 0],
      );
      addMesh(
        blossom,
        archedBladeGeo(0.09, 0.032, 0.028, 0.01),
        mats.blossomSec,
        [Math.sin(fa) * 0.02, 0.785, Math.cos(fa) * 0.02],
        [0.06, fa, 0],
      );
    }
    addMesh(fruit, stemCylinderGeo(0.032, 0.028, 0.11, 6), mats.fruit, [0, 0.72, 0]);
  },

  sacred_lotus: ({ structure, foliage, blossom, fruit, mats }) => {
    // Floating juvenile pad + tall central petioles holding cupped aerial peltate pads + pink lotus + showerhead pod
    addMesh(foliage, cuppedLotusPadGeo(0.24, 0.015), mats.foliageSec, [-0.26, 0.02, 0.16]);
    const pads: [number, number, number, number][] = [
      [0.22, 0.54, 0.08, 0.25],
      [-0.16, 0.44, -0.18, 0.21],
    ];
    for (const [px, py, pz, pr] of pads) {
      addMesh(structure, stemCylinderGeo(0.016, 0.022, py, 5), mats.bark, [px, 0, pz]);
      addMesh(foliage, cuppedLotusPadGeo(pr, 0.055), mats.foliagePrim, [px, py, pz]);
    }
    addMesh(structure, stemCylinderGeo(0.018, 0.024, 0.68, 5), mats.bark, [0, 0, 0]);
    for (let p = 0; p < 8; p += 1) {
      const pa = (p / 8) * Math.PI * 2;
      addMesh(
        blossom,
        archedBladeGeo(0.15, 0.075, 0.09, 0.01),
        mats.blossom,
        [Math.sin(pa) * 0.02, 0.67, Math.cos(pa) * 0.02],
        [-0.35, pa, 0],
      );
    }
    addMesh(blossom, stemCylinderGeo(0.055, 0.028, 0.06, 7), mats.blossomSec, [0, 0.68, 0]);
    // Iconic flat-topped obconical showerhead seed pod
    addMesh(fruit, stemCylinderGeo(0.085, 0.03, 0.095, 7), mats.fruit, [0, 0.67, 0], [0.18, 0, 0]);
  },

  // --- 5. GRASSES, SEDGES & BAMBOO ---
  red_fescue: ({ structure, foliage, blossom, fruit, mats }) => {
    // Reddish-purple basal sheath + dense fountain tussock of bristle blades + airy bronze panicles
    addMesh(structure, stemCylinderGeo(0.07, 0.09, 0.08, 6), mats.bark, [0, 0, 0]);
    addBladeRing(foliage, archedBladeGeo(0.38, 0.036, 0.28, 0.14), mats.foliagePrim, mats.foliageSec, 10, 0.05, 0.04, -0.35);
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const sx = Math.sin(a) * 0.04;
      const sz = Math.cos(a) * 0.04;
      addMesh(blossom, stemCylinderGeo(0.008, 0.012, 0.48, 4), mats.bark, [sx, 0.05, sz], [0.12, a, 0]);
      addMesh(blossom, baseConeGeo(0.035, 0.14, 5), mats.blossom, [sx * 2.2, 0.46, sz * 2.2], [0.15, a, 0]);
      addMesh(fruit, baseConeGeo(0.032, 0.13, 5), mats.fruit, [sx * 2.2, 0.46, sz * 2.2], [0.15, a, 0]);
    }
  },

  lesser_pond_sedge: ({ structure, foliage, blossom, fruit, mats }) => {
    // Triangular stems (3 radial segments!) + V-section arching sedge blades + dark terminal spikes
    addBladeRing(foliage, archedBladeGeo(0.56, 0.065, 0.44, 0.18), mats.foliagePrim, mats.foliageSec, 9, 0.02, 0.05, -0.45);
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * Math.PI * 2;
      const x = Math.sin(a) * 0.05;
      const z = Math.cos(a) * 0.05;
      // 3-sided sedge stem ("sedges have edges")
      addMesh(structure, stemCylinderGeo(0.016, 0.024, 0.66, 3), mats.bark, [x, 0, z], [0.06, a, 0]);
      addMesh(blossom, stemCylinderGeo(0.018, 0.02, 0.11, 5), mats.blossom, [x * 1.6, 0.64, z * 1.6]);
      addMesh(fruit, stemCylinderGeo(0.026, 0.024, 0.12, 5), mats.fruit, [x * 1.5, 0.5, z * 1.5], [0.12, a, 0]);
    }
  },

  madake_bamboo: ({ structure, foliage, blossom, fruit, mats }) => {
    // 5 tall vertical jointed green culms with raised pale node rings + cascading upper bamboo leaf sprays
    const culms: [number, number, number][] = [
      [0, 0, 1.0],
      [0.12, 0.08, 0.92],
      [-0.11, 0.09, 0.86],
      [0.07, -0.12, 0.78],
      [-0.09, -0.08, 0.95],
    ];
    culms.forEach(([cx, cz, h], idx) => {
      addMesh(structure, stemCylinderGeo(0.022, 0.032, h, 6), mats.bark, [cx, 0, cz], [(idx - 2) * 0.015, 0, 0]);
      for (let n = 1; n <= 4; n += 1) {
        const ny = (n / 5) * h;
        addMesh(structure, culmNodeRingGeo(0.028, 0.018), mats.barkSec, [cx, ny, cz]);
        if (n >= 3) {
          const byaw = idx * 1.4 + n * 2.1;
          addMesh(
            foliage,
            archedBladeGeo(0.24, 0.085, 0.05, 0.09),
            (idx + n) % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
            [cx, ny + 0.01, cz],
            [0.12, byaw, 0],
          );
        }
      }
      if (idx < 3) {
        addMesh(blossom, baseConeGeo(0.028, 0.12, 5), mats.blossom, [cx + 0.04, h - 0.06, cz], [2.4, idx, 0]);
        addMesh(fruit, stemCylinderGeo(0.02, 0.014, 0.09, 5), mats.fruit, [cx - 0.03, h - 0.1, cz], [2.2, idx, 0]);
      }
    });
  },

  japanese_forest_grass: ({ structure, foliage, blossom, fruit, mats }) => {
    // Unidirectional cascading waterfall mound of arched chartreuse & lime blades
    addMesh(structure, stemCylinderGeo(0.06, 0.09, 0.07, 6), mats.bark, [0, 0, 0]);
    for (let i = 0; i < 11; i += 1) {
      // Fan predominantly toward +Z waterfall direction
      const yaw = -1.15 + (i / 10) * 2.3;
      const tierY = 0.03 + (i % 3) * 0.045;
      addMesh(
        foliage,
        archedBladeGeo(0.44, 0.065, 0.18, 0.22),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [(i - 5) * 0.022, tierY, -0.04],
        [0.05, yaw, 0],
      );
    }
    for (let s = 0; s < 3; s += 1) {
      const syaw = -0.5 + s * 0.5;
      addMesh(blossom, archedBladeGeo(0.36, 0.025, 0.22, 0.12), mats.blossom, [0, 0.12, 0], [0, syaw, 0]);
      addMesh(fruit, archedBladeGeo(0.34, 0.022, 0.2, 0.12), mats.fruit, [0, 0.11, 0], [0, syaw + 0.1, 0]);
    }
  },

  // --- 6. FERNS, MOSSES & SHADE PERENNIALS ---
  male_fern: ({ structure, foliage, fruit, mats }) => {
    // Scaly russet rhizome crown + coiled fiddleheads + shuttlecock vase of arching bipinnate fronds + rust sori
    addMesh(structure, stemCylinderGeo(0.09, 0.12, 0.12, 6), mats.bark, [0, 0, 0]);
    addMesh(structure, lobePuffGeo(0.045, 'dodec'), mats.bark, [0.02, 0.15, 0.02]);
    const frondCount = 9;
    for (let i = 0; i < frondCount; i += 1) {
      const yaw = (i / frondCount) * Math.PI * 2;
      addMesh(
        foliage,
        archedBladeGeo(0.56, 0.16, 0.36, 0.16),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [Math.sin(yaw) * 0.05, 0.09, Math.cos(yaw) * 0.05],
        [-0.18, yaw, 0],
      );
      if (i % 2 === 0) {
        addMesh(
          fruit,
          lobePuffGeo(0.026, 'octa'),
          mats.fruit,
          [Math.sin(yaw) * 0.26, 0.29, Math.cos(yaw) * 0.26],
          [0, yaw, 0],
          [1.2, 0.45, 2.2],
        );
      }
    }
  },

  sphagnum_moss: ({ structure, foliage, fruit, mats }) => {
    // Spongy bog dome hummock of lime & rosy-crimson star capitula + dark spherical spore capsules
    addMesh(structure, stemCylinderGeo(0.34, 0.4, 0.05, 8), mats.bark, [0, 0, 0]);
    addMesh(foliage, lobePuffGeo(0.36, 'dodec'), mats.foliagePrim, [0, 0.06, 0], [0, 0, 0], [1.15, 0.28, 1.15]);
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const r = i === 0 ? 0 : 0.22 + (i % 2) * 0.08;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = i === 0 ? 0.12 : 0.085;
      addMesh(
        foliage,
        palmatePadGeo(0.11, 0.03),
        i % 3 === 0 ? mats.foliageSec : mats.foliagePrim,
        [x, y, z],
        [0, a, 0],
      );
      if (i % 2 === 0) {
        addMesh(fruit, stemCylinderGeo(0.006, 0.008, 0.055, 4), mats.bark, [x, y + 0.01, z]);
        addMesh(fruit, lobePuffGeo(0.018, 'octa'), mats.fruit, [x, y + 0.068, z]);
      }
    }
  },

  siebold_hosta: ({ structure, foliage, blossom, fruit, mats }) => {
    // Architectural mound of broad corrugated glaucous blue-green heart leaves + tall lilac-bell scape
    const outerCount = 8;
    for (let i = 0; i < outerCount; i += 1) {
      const yaw = (i / outerCount) * Math.PI * 2;
      addMesh(
        foliage,
        archedBladeGeo(0.44, 0.24, 0.19, 0.1),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [Math.sin(yaw) * 0.05, 0.04, Math.cos(yaw) * 0.05],
        [0.05, yaw, 0],
      );
    }
    for (let i = 0; i < 4; i += 1) {
      const yaw = (i / 4) * Math.PI * 2 + 0.4;
      addMesh(
        foliage,
        archedBladeGeo(0.32, 0.19, 0.22, 0.06),
        mats.foliageSec,
        [0, 0.09, 0],
        [-0.1, yaw, 0],
      );
    }
    addMesh(structure, stemCylinderGeo(0.016, 0.024, 0.64, 5), mats.bark, [0, 0, 0]);
    for (let b = 0; b < 4; b += 1) {
      const ba = (b / 4) * Math.PI * 2;
      const by = 0.48 + b * 0.045;
      addMesh(blossom, bellCorollaGeo(0.042, 0.08), mats.blossom, [Math.sin(ba) * 0.04, by, Math.cos(ba) * 0.04], [0.5, ba, 0]);
      addMesh(fruit, stemCylinderGeo(0.016, 0.012, 0.075, 3), mats.fruit, [Math.sin(ba) * 0.04, by - 0.05, Math.cos(ba) * 0.04], [2.5, ba, 0]);
    }
  },

  // --- 7. CLIMBERS & LIANAS ---
  common_ivy: ({ structure, foliage, blossom, fruit, mats }) => {
    // Weathered snag column + spiraling rootlet vine + 5-lobed evergreen leaves + spherical umbels + black berries
    addMesh(structure, stemCylinderGeo(0.075, 0.11, 0.92, 5), mats.barkSec, [0, 0, 0]);
    for (let i = 0; i < 9; i += 1) {
      const t = i / 8;
      const a = t * Math.PI * 3.2;
      const r = 0.1 - t * 0.015;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = 0.08 + t * 0.8;
      addMesh(structure, stemCylinderGeo(0.02, 0.024, 0.14, 4), mats.bark, [x, y - 0.04, z], [0.3, a, 0.35]);
      addMesh(
        foliage,
        palmatePadGeo(0.15, 0.03),
        i % 3 === 0 ? mats.foliageSec : mats.foliagePrim,
        [x * 1.25, y, z * 1.25],
        [0.55, a + Math.PI * 0.5, 0],
      );
      if (i >= 6) {
        addMesh(blossom, lobePuffGeo(0.06, 'ico'), mats.blossom, [x * 1.7, y + 0.06, z * 1.7]);
        addMesh(fruit, lobePuffGeo(0.055, 'dodec'), mats.fruit, [x * 1.65, y + 0.04, z * 1.65]);
      }
    }
  },

  japanese_wisteria: ({ structure, foliage, blossom, fruit, mats }) => {
    // Clockwise-twining woody liana spiraling up support into horizontal arbor crown + hanging purple racemes
    addMesh(structure, stemCylinderGeo(0.055, 0.08, 0.86, 5), mats.barkSec, [0, 0, 0]);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 5) * Math.PI * 2.4;
      addMesh(
        structure,
        stemCylinderGeo(0.028, 0.036, 0.2, 5),
        mats.bark,
        [Math.cos(a) * 0.075, i * 0.14, Math.sin(a) * 0.075],
        [0.35, -a, 0.3],
      );
    }
    for (let i = 0; i < 5; i += 1) {
      const yaw = (i / 5) * Math.PI * 2;
      const tip = addBranch(structure, mats.bark, [0, 0.82, 0], yaw, 1.18, 0.38, 0.035, 0.018);
      addMesh(
        foliage,
        lobePuffGeo(0.22, 'dodec'),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0], tip[1] + 0.08, tip[2]],
        [0, yaw, 0],
        [1.25, 0.52, 1.15],
      );
      // Long cascading violet-lavender tapered flower racemes
      addMesh(blossom, baseConeGeo(0.065, 0.34, 6), mats.blossom, [tip[0], tip[1] - 0.3, tip[2]], [Math.PI, yaw, 0]);
      addMesh(blossom, baseConeGeo(0.038, 0.14, 5), mats.blossomSec, [tip[0], tip[1] - 0.36, tip[2]], [Math.PI, yaw, 0]);
      // Velvety hanging bean pods
      addMesh(fruit, stemCylinderGeo(0.014, 0.022, 0.22, 4), mats.fruit, [tip[0] * 0.85, tip[1] - 0.22, tip[2] * 0.85]);
    }
    addMesh(foliage, lobePuffGeo(0.24, 'dodec'), mats.foliagePrim, [0, 0.94, 0], [0, 0, 0], [1.3, 0.5, 1.3]);
  },

  // --- 8. WETLAND & POND AQUATICS ---
  common_reed: ({ structure, foliage, blossom, fruit, mats }) => {
    // Tall jointed cane stand + alternating flat grey-green lance blades + silky drooping plume panicles
    const canes: [number, number, number][] = [
      [0, 0, 0.86],
      [0.11, 0.07, 0.78],
      [-0.1, 0.06, 0.82],
      [0.05, -0.11, 0.74],
      [-0.08, -0.09, 0.7],
    ];
    canes.forEach(([cx, cz, ch], idx) => {
      addMesh(structure, stemCylinderGeo(0.014, 0.022, ch, 5), mats.bark, [cx, 0, cz], [(idx - 2) * 0.03, 0, 0]);
      addMesh(structure, culmNodeRingGeo(0.02, 0.015), mats.bark, [cx, ch * 0.45, cz]);
      for (let b = 0; b < 2; b += 1) {
        const by = ch * (0.32 + b * 0.28);
        addMesh(
          foliage,
          archedBladeGeo(0.3, 0.052, 0.08, 0.1),
          (idx + b) % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
          [cx, by, cz],
          [0.1, idx * 1.3 + b * Math.PI, 0],
        );
      }
      addMesh(blossom, baseConeGeo(0.052, 0.2, 5), mats.blossom, [cx, ch - 0.02, cz], [0.32, idx * 1.1, 0]);
      addMesh(fruit, baseConeGeo(0.058, 0.21, 5), mats.fruit, [cx, ch - 0.02, cz], [0.36, idx * 1.1, 0]);
    });
  },

  broadleaf_cattail: ({ structure, foliage, blossom, fruit, mats }) => {
    // Upright flat strap blades + round vertical stalks + narrow golden male spike above brown cigar head
    addBladeRing(foliage, archedBladeGeo(0.84, 0.058, 0.8, 0.02), mats.foliagePrim, mats.foliageSec, 8, 0, 0.05, -0.96);
    const stalks: [number, number, number][] = [
      [0, 0, 0.94],
      [0.09, 0.04, 0.84],
    ];
    for (const [sx, sz, sh] of stalks) {
      addMesh(structure, stemCylinderGeo(0.014, 0.02, sh, 6), mats.bark, [sx, 0, sz]);
      // Thick velvety brown cylindrical female seed head ("cigar")
      addMesh(fruit, stemCylinderGeo(0.042, 0.042, 0.2, 7), mats.fruit, [sx, sh - 0.3, sz]);
      // Narrow golden apical male pollen spike
      addMesh(blossom, baseConeGeo(0.022, 0.12, 5), mats.blossom, [sx, sh - 0.1, sz]);
    }
  },

  white_water_lily: ({ structure, foliage, blossom, fruit, mats }) => {
    // 4 flat waxy floating pads with radial V-notch + star-cupped white blossom with golden center
    const pads: [number, number, number, number][] = [
      [-0.24, 0.012, 0.14, 0.3],
      [0.28, 0.015, 0.12, 0.27],
      [-0.04, 0.01, -0.26, 0.26],
      [0.16, 0.014, -0.18, 0.2],
    ];
    pads.forEach(([px, py, pz, pr], idx) => {
      addMesh(
        foliage,
        notchedLilyPadGeo(pr, 0.018),
        mats.foliagePrim,
        [px, py, pz],
        [0, idx * 1.7 + 0.4, 0],
      );
    });
    addMesh(structure, stemCylinderGeo(0.024, 0.028, 0.05, 6), mats.bark, [0.02, 0, 0.02]);
    for (let ring = 0; ring < 2; ring += 1) {
      const count = ring === 0 ? 8 : 6;
      for (let p = 0; p < count; p += 1) {
        const pa = (p / count) * Math.PI * 2 + ring * 0.35;
        addMesh(
          blossom,
          archedBladeGeo(0.16 - ring * 0.03, 0.065, 0.075 + ring * 0.03, 0.005),
          mats.blossom,
          [0.02, 0.035, 0.02],
          [-0.25 - ring * 0.25, pa, 0],
        );
      }
    }
    addMesh(blossom, lobePuffGeo(0.048, 'ico'), mats.blossomSec, [0.02, 0.065, 0.02], [0, 0, 0], [1.1, 0.65, 1.1]);
    addMesh(fruit, lobePuffGeo(0.052, 'dodec'), mats.fruit, [-0.08, 0.035, 0.08]);
  },

  rigid_hornwort: ({ structure, foliage, blossom, fruit, mats }) => {
    // Rootless submerged stems ringed by stacked bottle-brush whorls of forked dark-emerald leaves
    const plumes: [number, number, number, number][] = [
      [0, 0, 0.88, 0.04],
      [0.14, 0.08, 0.74, -0.08],
      [-0.13, 0.06, 0.78, 0.09],
      [0.03, -0.14, 0.68, -0.06],
    ];
    plumes.forEach(([px, pz, ph, lean], idx) => {
      addMesh(structure, stemCylinderGeo(0.012, 0.016, ph, 5), mats.bark, [px, 0, pz], [lean, idx, 0]);
      for (let w = 1; w <= 5; w += 1) {
        const wy = (w / 5.4) * ph;
        const wr = 0.13 * (1 - w * 0.08);
        addMesh(
          foliage,
          palmatePadGeo(wr, 0.028),
          w % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
          [px + Math.sin(idx) * lean * wy, wy, pz + Math.cos(idx) * lean * wy],
          [0.2, w * 0.9 + idx, 0],
        );
      }
      addMesh(blossom, lobePuffGeo(0.022, 'octa'), mats.blossom, [px, ph * 0.65, pz]);
      addMesh(fruit, baseConeGeo(0.02, 0.045, 4), mats.fruit, [px + 0.02, ph * 0.5, pz]);
    });
  },

  common_duckweed: ({ structure, foliage, blossom, fruit, mats }) => {
    // Drifting pond-surface mosaic of oval chartreuse micro-frond clusters with single trailing rootlets
    for (let i = 0; i < 12; i += 1) {
      const a = i * 2.39996; // golden-angle phyllotaxis colony scatter
      const r = i === 0 ? 0 : 0.1 * Math.sqrt(i);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      // Trailing hair-like rootlet under frond
      if (i % 2 === 0) {
        addMesh(structure, stemCylinderGeo(0.005, 0.003, 0.045, 3), mats.bark, [x, 0, z]);
      }
      // Paired budding oval thallus fronds on water surface
      addMesh(
        foliage,
        stemCylinderGeo(0.058, 0.058, 0.012, 6),
        i % 3 === 0 ? mats.foliageSec : mats.foliagePrim,
        [x, 0.045, z],
        [0, a, 0],
        [1.25, 1, 0.9],
      );
      addMesh(
        foliage,
        stemCylinderGeo(0.04, 0.04, 0.011, 6),
        mats.foliageSec,
        [x + Math.cos(a + 0.9) * 0.055, 0.046, z + Math.sin(a + 0.9) * 0.055],
        [0, a + 0.6, 0],
        [1.2, 1, 0.88],
      );
      if (i < 4) {
        addMesh(blossom, lobePuffGeo(0.014, 'octa'), mats.blossom, [x + 0.03, 0.055, z]);
        addMesh(fruit, lobePuffGeo(0.015, 'octa'), mats.fruit, [x - 0.025, 0.042, z]);
      }
    }
  },

  // --- 9. AUSTRALIAN REGIONAL PACK ---
  sydney_red_gum: ({ structure, foliage, blossom, fruit, mats }) => {
    // Twisted smooth salmon-pink/orange trunk with grey shedding patches + airy canopy + ribbed gumnuts
    addMesh(structure, stemCylinderGeo(0.09, 0.14, 0.42, 6), mats.bark, [0, 0, 0], [0.1, 0, -0.14]);
    addMesh(structure, stemCylinderGeo(0.07, 0.09, 0.36, 6), mats.barkSec, [-0.05, 0.39, 0.04], [-0.12, 0.5, 0.22]);
    const limbs: [number, number, number][] = [
      [0.3, 0.68, 0.44],
      [2.0, 0.74, 0.42],
      [3.9, 0.62, 0.4],
      [5.2, 0.42, 0.36],
    ];
    limbs.forEach(([yaw, tilt, len], idx) => {
      const tip = addBranch(
        structure,
        idx % 2 === 0 ? mats.bark : mats.barkSec,
        [0.02, 0.68, 0],
        yaw,
        tilt,
        len,
        0.048,
        0.022,
      );
      addMesh(
        foliage,
        lobePuffGeo(0.24, 'ico'),
        idx % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0], tip[1] + 0.06, tip[2]],
        [0, yaw, 0],
        [1.2, 0.68, 1.1],
      );
      // Fluffy creamy-white staminal bursts & ribbed goblet gumnut capsules
      addMesh(blossom, lobePuffGeo(0.085, 'ico'), mats.blossom, [tip[0], tip[1] + 0.16, tip[2]]);
      addMesh(fruit, stemCylinderGeo(0.036, 0.024, 0.05, 6), mats.fruit, [tip[0], tip[1] - 0.04, tip[2]]);
    });
  },

  old_man_banksia: ({ structure, foliage, blossom, fruit, mats }) => {
    // Gnarled warty trunk + saw-toothed serrated foliage whorls + upright cylindrical golden spikes & woody cones
    addMesh(structure, stemCylinderGeo(0.095, 0.14, 0.46, 6), mats.bark, [0, 0, 0], [0.08, 0, 0.1]);
    addMesh(structure, lobePuffGeo(0.11, 'dodec'), mats.barkSec, [-0.02, 0.24, 0.03]); // warty burl
    const crowns: [number, number, number][] = [
      [0, 0.64, 0],
      [0.24, 0.56, 0.12],
      [-0.22, 0.52, -0.1],
    ];
    crowns.forEach(([cx, cy, cz], idx) => {
      if (idx > 0) {
        addBranch(structure, mats.bark, [-0.02, 0.42, 0], Math.atan2(cx, cz), 0.9, 0.28, 0.05, 0.03);
      }
      addBladeRing(
        foliage,
        serratedBanksiaLeafGeo(0.24, 0.085),
        mats.foliagePrim,
        mats.foliageSec,
        6,
        cy,
        0.03,
        0.15,
        idx * 0.5,
      );
      // Upright cylindrical golden bottle-brush flower spike
      addMesh(blossom, stemCylinderGeo(0.055, 0.058, 0.19, 7), mats.blossom, [cx, cy + 0.03, cz]);
      // Woody "Banksia man" follicle cone
      addMesh(fruit, stemCylinderGeo(0.058, 0.062, 0.17, 6), mats.fruit, [cx + 0.05, cy - 0.02, cz]);
    });
    // Reposition outer leaf rings to their branch crowns
    foliage.children.forEach((child, i) => {
      const crownIdx = Math.floor(i / 6);
      const [cx, , cz] = crowns[crownIdx] ?? [0, 0, 0];
      child.position.x += cx;
      child.position.z += cz;
    });
  },

  flannel_flower: ({ structure, foliage, blossom, fruit, mats }) => {
    // Divided silvery-woolly foliage + velvety creamy-white star bracts tipped with sage green
    addBladeRing(foliage, palmatePadGeo(0.16, 0.024), mats.foliagePrim, mats.foliageSec, 5, 0.08, 0.08, 0.35);
    const stems: [number, number, number, number][] = [
      [0, 0.62, 0, 1.0],
      [0.15, 0.5, 0.08, 0.84],
      [-0.14, 0.48, -0.07, 0.8],
    ];
    stems.forEach(([sx, sy, sz, s], idx) => {
      addBranch(structure, mats.bark, [0, 0, 0], Math.atan2(sx, sz), Math.hypot(sx, sz) * 0.45, sy, 0.02, 0.015);
      addMesh(blossom, lobePuffGeo(0.05 * s, 'ico'), mats.blossom, [sx, sy + 0.015, sz], [0, 0, 0], [1.1, 0.7, 1.1]);
      for (let b = 0; b < 7; b += 1) {
        const ba = (b / 7) * Math.PI * 2 + idx * 0.25;
        addMesh(
          blossom,
          archedBladeGeo(0.14 * s, 0.052 * s, 0.015, 0.02),
          mats.blossom,
          [sx + Math.sin(ba) * 0.035 * s, sy + 0.01, sz + Math.cos(ba) * 0.035 * s],
          [0.05, ba, 0],
        );
        // Green-tipped bract point
        addMesh(
          blossom,
          baseConeGeo(0.016 * s, 0.035 * s, 4),
          mats.blossomSec,
          [sx + Math.sin(ba) * 0.165 * s, sy + 0.005, sz + Math.cos(ba) * 0.165 * s],
          [Math.PI * 0.5, ba, 0],
        );
      }
      addMesh(fruit, lobePuffGeo(0.052 * s, 'dodec'), mats.fruit, [sx, sy + 0.01, sz]);
    });
  },

  // --- 10. TROPICAL REGIONAL PACK ---
  kapok: ({ structure, foliage, blossom, fruit, mats }) => {
    // Towering pale-grey columnar emergent trunk + 5 wide plank buttress roots + vast umbrella crown + kapok pods
    addMesh(structure, stemCylinderGeo(0.08, 0.13, 0.98, 7), mats.bark, [0, 0, 0]);
    for (let i = 0; i < 5; i += 1) {
      addMesh(
        structure,
        buttressFinGeo(0.32, 0.36, 0.055),
        mats.barkSec,
        [0, 0, 0],
        [0, (i / 5) * Math.PI * 2, 0],
      );
    }
    for (let i = 0; i < 5; i += 1) {
      const yaw = (i / 5) * Math.PI * 2 + 0.3;
      const tip = addBranch(structure, mats.bark, [0, 0.88, 0], yaw, 1.15, 0.42, 0.045, 0.022);
      addMesh(
        foliage,
        palmatePadGeo(0.28, 0.055),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [tip[0], tip[1] + 0.05, tip[2]],
        [0, yaw, 0],
        [1.25, 0.85, 1.2],
      );
      addMesh(blossom, lobePuffGeo(0.065, 'ico'), mats.blossom, [tip[0], tip[1] + 0.1, tip[2]]);
      // Hanging pod bursting with white kapok cotton fiber
      addMesh(fruit, lobePuffGeo(0.052, 'ico'), mats.fruit, [tip[0] * 0.85, tip[1] - 0.09, tip[2] * 0.85], [0, 0, 0], [0.9, 1.35, 0.9]);
    }
    addMesh(foliage, lobePuffGeo(0.28, 'dodec'), mats.foliageSec, [0, 1.06, 0], [0, 0, 0], [1.45, 0.48, 1.45]);
  },

  hanging_lobster_claw: ({ structure, foliage, blossom, fruit, mats }) => {
    // Pseudostem clump + large paddle-shaped banana-like leaves + pendulous red-yellow lobster-claw bract chain + blue drupes
    addMesh(structure, stemCylinderGeo(0.045, 0.065, 0.56, 6), mats.bark, [0, 0, 0]);
    const paddles = 6;
    for (let i = 0; i < paddles; i += 1) {
      const yaw = (i / paddles) * Math.PI * 2 + 0.25;
      addMesh(
        foliage,
        archedBladeGeo(0.58, 0.22, 0.38, 0.14),
        i % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
        [Math.sin(yaw) * 0.04, 0.34 + (i % 2) * 0.12, Math.cos(yaw) * 0.04],
        [-0.22, yaw, 0],
      );
    }
    // Arching & hanging zigzag inflorescence stem
    addMesh(structure, stemCylinderGeo(0.012, 0.018, 0.44, 5), mats.blossom, [0.14, 0.18, 0.14], [0.15, 0, 0.12]);
    for (let c = 0; c < 5; c += 1) {
      const side = c % 2 === 0 ? 1 : -1;
      const cy = 0.54 - c * 0.085;
      addMesh(
        blossom,
        lobsterClawBractGeo(0.15, 0.065),
        mats.blossom,
        [0.15, cy, 0.15],
        [0, side > 0 ? 0.3 : Math.PI + 0.3, -0.35],
      );
      addMesh(
        blossom,
        baseConeGeo(0.018, 0.065, 4),
        mats.blossomSec,
        [0.15 + side * 0.08, cy + 0.01, 0.15],
        [0, 0, -side * 1.1],
      );
      addMesh(fruit, lobePuffGeo(0.024, 'octa'), mats.fruit, [0.15 + side * 0.06, cy + 0.025, 0.15]);
    }
  },

  bromeliad: ({ structure, foliage, blossom, fruit, mats }) => {
    // Glossy green arching strap-leaf tank rosette + vivid scarlet star-shaped central bract cup
    addMesh(structure, stemCylinderGeo(0.08, 0.06, 0.14, 6), mats.bark, [0, 0, 0]);
    addBladeRing(foliage, archedBladeGeo(0.42, 0.11, 0.22, 0.12), mats.foliagePrim, mats.foliageSec, 9, 0.05, 0.05, -0.15);
    addBladeRing(foliage, archedBladeGeo(0.3, 0.095, 0.24, 0.06), mats.foliageSec, mats.foliagePrim, 6, 0.1, 0.04, -0.45, 0.35);
    addMesh(structure, stemCylinderGeo(0.024, 0.03, 0.26, 5), mats.blossom, [0, 0.1, 0]);
    // Scarlet star bract cup + tubular yellow-white central florets
    addBladeRing(blossom, archedBladeGeo(0.22, 0.08, 0.11, 0.03), mats.blossom, mats.blossom, 7, 0.32, 0.02, -0.25);
    addMesh(blossom, stemCylinderGeo(0.028, 0.02, 0.07, 6), mats.blossomSec, [0, 0.35, 0]);
    addMesh(fruit, stemCylinderGeo(0.035, 0.025, 0.09, 5), mats.fruit, [0, 0.33, 0]);
  },

  // --- 11. SONORAN DESERT REGIONAL PACK ---
  saguaro: ({ structure, foliage, blossom, fruit, mats }) => {
    // Tall 8-ribbed fluted columnar cactus + 3 elbowed upward-curving fluted arms + crown flowers & ruby fruits
    addMesh(structure, stemCylinderGeo(0.11, 0.13, 0.06, 7), mats.bark, [0, 0, 0]); // woody base collar
    addMesh(foliage, flutedCactusColumnGeo(0.115, 1.0, 8), mats.foliagePrim, [0, 0.04, 0], [0, 0, 0], [1, 1, 1], 'main-stem');

    const arms: { yaw: number; baseY: number; reach: number; rise: number }[] = [
      { yaw: 0.25, baseY: 0.46, reach: 0.19, rise: 0.38 },
      { yaw: 2.55, baseY: 0.56, reach: 0.17, rise: 0.32 },
      { yaw: 4.45, baseY: 0.38, reach: 0.16, rise: 0.28 },
    ];
    const crowns: [number, number, number][] = [[0, 1.04, 0]];

    arms.forEach(({ yaw, baseY, reach, rise }, idx) => {
      const armGroup = new THREE.Group();
      armGroup.name = `saguaro-arm-${idx}`;
      armGroup.position.set(0, baseY, 0);
      armGroup.rotation.y = yaw;
      // Horizontal elbow joint + vertical fluted arm
      addMesh(armGroup, flutedCactusColumnGeo(0.078, reach, 7), mats.foliageSec, [0, 0, 0], [Math.PI * 0.46, 0, 0]);
      addMesh(armGroup, lobePuffGeo(0.078, 'ico'), mats.foliagePrim, [0, 0.015, reach]);
      addMesh(armGroup, flutedCactusColumnGeo(0.082, rise, 7), mats.foliagePrim, [0, 0.01, reach]);
      foliage.add(armGroup);
      crowns.push([Math.sin(yaw) * reach, baseY + rise + 0.01, Math.cos(yaw) * reach]);
    });

    crowns.forEach(([cx, cy, cz]) => {
      for (let f = 0; f < 4; f += 1) {
        const fa = (f / 4) * Math.PI * 2;
        addMesh(
          blossom,
          bellCorollaGeo(0.036, 0.05),
          mats.blossom,
          [cx + Math.cos(fa) * 0.045, cy + 0.045, cz + Math.sin(fa) * 0.045],
          [Math.PI, fa, 0],
        );
        addMesh(
          blossom,
          lobePuffGeo(0.018, 'octa'),
          mats.blossomSec,
          [cx + Math.cos(fa) * 0.045, cy + 0.052, cz + Math.sin(fa) * 0.045],
        );
      }
      // Split ruby-red saguaro fruits at stem/arm apices
      addMesh(fruit, lobePuffGeo(0.045, 'octa'), mats.fruit, [cx, cy + 0.04, cz], [0, 0, 0], [0.9, 1.3, 0.9]);
    });
  },

  foothill_palo_verde: ({ structure, foliage, blossom, fruit, mats }) => {
    // Multi-stemmed photosynthetic green-bark desert tree + airy lacy canopy + clouds of yellow blossoms + bean pods
    for (let i = 0; i < 4; i += 1) {
      const yaw = (i / 4) * Math.PI * 2 + 0.2;
      const mid = addBranch(structure, mats.bark, [0, 0, 0], yaw, 0.48, 0.44, 0.052, 0.032);
      for (let sub = -1; sub <= 1; sub += 2) {
        const subYaw = yaw + sub * 0.55;
        const tip = addBranch(structure, mats.barkSec, mid, subYaw, 0.62, 0.34, 0.028, 0.014);
        addMesh(
          foliage,
          lobePuffGeo(0.18, 'ico'),
          (i + sub) % 2 === 0 ? mats.foliagePrim : mats.foliageSec,
          [tip[0], tip[1] + 0.05, tip[2]],
          [0, subYaw, 0],
          [1.25, 0.62, 1.2],
        );
        addMesh(blossom, lobePuffGeo(0.13, 'ico'), mats.blossom, [tip[0], tip[1] + 0.1, tip[2]], [0, 0, 0], [1.2, 0.68, 1.2]);
        addMesh(fruit, stemCylinderGeo(0.012, 0.014, 0.12, 4), mats.fruit, [tip[0], tip[1] - 0.06, tip[2]], [0.2, subYaw, 0]);
      }
    }
  },

  brittlebush: ({ structure, foliage, blossom, fruit, mats }) => {
    // Hemispherical rounded mound of silver-grey foliage + bright yellow daisies on slender stalks above dome
    addMesh(structure, stemCylinderGeo(0.06, 0.09, 0.16, 6), mats.bark, [0, 0, 0]);
    addMesh(foliage, lobePuffGeo(0.36, 'dodec'), mats.foliagePrim, [0, 0.2, 0], [0, 0, 0], [1.22, 0.68, 1.22]);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      addMesh(
        foliage,
        lobePuffGeo(0.18, 'ico'),
        mats.foliageSec,
        [Math.cos(a) * 0.22, 0.18, Math.sin(a) * 0.22],
        [0, a, 0],
        [1.1, 0.72, 1.1],
      );
      // Slender naked flower stalk rising clear above silver dome
      const sx = Math.cos(a + 0.3) * (i === 0 ? 0.02 : 0.18);
      const sz = Math.sin(a + 0.3) * (i === 0 ? 0.02 : 0.18);
      const topY = i === 0 ? 0.62 : 0.56;
      addMesh(blossom, stemCylinderGeo(0.008, 0.012, topY - 0.28, 4), mats.bark, [sx, 0.28, sz]);
      addMesh(blossom, stemCylinderGeo(0.065, 0.04, 0.024, 7), mats.blossom, [sx, topY, sz]);
      addMesh(blossom, lobePuffGeo(0.028, 'octa'), mats.blossomSec, [sx, topY + 0.02, sz]);
      addMesh(fruit, stemCylinderGeo(0.045, 0.035, 0.03, 6), mats.fruit, [sx, topY, sz]);
    }
  },
  ...MARINE_FLORA_BUILDERS,
};

function computeGeometryBudget(root: THREE.Object3D): {
  vertexCount: number;
  triangleCount: number;
} {
  let vertexCount = 0;
  let triangleCount = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const pos = obj.geometry.getAttribute('position');
    if (!pos) return;
    vertexCount += pos.count;
    const index = obj.geometry.getIndex();
    triangleCount += index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
  });
  return { vertexCount, triangleCount };
}

function measureIntrinsicHeight(speciesId: FloraSpeciesId, root: THREE.Group): number {
  const cached = intrinsicHeightCache.get(speciesId);
  if (cached !== undefined) return cached;

  const prevScale = root.scale.clone();
  root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);
  scratchBox.setFromObject(root);
  root.scale.copy(prevScale);

  const rawHeight = scratchBox.max.y - Math.min(0, scratchBox.min.y);
  const safeHeight = rawHeight > 0.001 ? rawHeight : 1;
  intrinsicHeightCache.set(speciesId, safeHeight);
  return safeHeight;
}

/**
 * Dynamically updates an existing `FloraMeshGroup` in-place for growth, health,
 * seasonal foliage/leaf-drop, and flowering/fruiting toggles without rebuilding geometries.
 */
export function updateFloraMeshState(
  group: FloraMeshGroup,
  options?: FloraBuildOptions,
): FloraMeshGroup {
  const spec = FLORA_CATALOG[group.userData.speciesId];
  const mats = (group as THREE.Group & { __floraMats?: InstanceMaterials }).__floraMats;
  const intrinsicHeight =
    (group as THREE.Group & { __intrinsicHeight?: number }).__intrinsicHeight ?? 1;

  const growth = clamp01(options?.growth ?? group.userData.growth ?? 1);
  const health = clamp01(options?.health ?? group.userData.health ?? 1);
  const season: FloraSeason = options?.season ?? group.userData.season ?? 'summer';

  const hasBlossom = spec.palette.blossom !== null;
  const hasFruit = spec.palette.fruitSeed !== null;

  const flowering =
    hasBlossom &&
    (options?.flowering !== undefined
      ? options.flowering
      : spec.bloomSeasons.includes(season) && growth >= 0.35);

  const fruiting =
    hasFruit &&
    (options?.fruiting !== undefined
      ? options.fruiting
      : spec.fruitSeasons.includes(season) && growth >= 0.45);

  const baseScale = spec.worldRenderScale / intrinsicHeight;
  const growthFactor = 0.22 + 0.78 * growth;
  group.scale.setScalar(baseScale * growthFactor);

  const foliage = group.getObjectByName('foliage');
  const blossom = group.getObjectByName('blossom');
  const fruit = group.getObjectByName('fruit');

  const stress = 1 - health;

  if (foliage) {
    const winterBare =
      season === 'winter' && spec.leafPersistence === 'deciduous';
    foliage.visible = !winterBare;

    // Stress droop + winter herbaceous compaction
    const winterCompact =
      season === 'winter' && spec.leafPersistence === 'herbaceous_perennial'
        ? 0.45
        : 1;
    foliage.rotation.set(stress * 0.16, 0, -stress * 0.22);
    foliage.scale.set(1, winterCompact * (1 - stress * 0.18), 1);

    if (spec.id === 'saguaro') {
      const armScale = clamp01((growth - 0.25) / 0.75);
      for (let i = 0; i < 3; i += 1) {
        const arm = foliage.getObjectByName(`saguaro-arm-${i}`);
        if (arm) {
          arm.visible = armScale > 0.05;
          arm.scale.setScalar(Math.max(0.15, armScale));
        }
      }
    }
  }

  if (mats) {
    if (isMarineFloraSpecies(spec.id)) {
      const bleach = clamp01(options?.bleaching ?? 0);
      mats.foliagePrim.color.copy(
        computeMarineFloraTint(spec.id, health, bleach, scratchColorA),
      );
      scratchColorB.setHex(spec.palette.foliageSecondary);
      mats.foliageSec.color.copy(
        scratchColorB.lerp(mats.foliagePrim.color, Math.max(stress * 0.7, bleach * 0.85)),
      );
    } else {
      let targetPrim = spec.palette.foliagePrimary;
      let targetSec = spec.palette.foliageSecondary;

      if (season === 'autumn') {
        targetPrim = spec.palette.autumnTint;
        scratchColorA.setHex(spec.palette.autumnTint);
        scratchColorB.setHex(spec.palette.foliageSecondary);
        targetSec = scratchColorA.lerp(scratchColorB, 0.35).getHex();
      } else if (season === 'spring') {
        scratchColorA.setHex(spec.palette.foliagePrimary);
        scratchColorB.setHex(spec.palette.foliageSecondary);
        targetPrim = scratchColorA.lerp(scratchColorB, 0.35).getHex();
      } else if (season === 'winter' && spec.leafPersistence !== 'evergreen') {
        scratchColorA.setHex(spec.palette.autumnTint);
        scratchColorB.setHex(spec.palette.stressTint);
        targetPrim = scratchColorA.lerp(scratchColorB, 0.5).getHex();
        targetSec = targetPrim;
      }

      scratchColorA.setHex(targetPrim);
      scratchColorB.setHex(spec.palette.stressTint);
      mats.foliagePrim.color.copy(scratchColorA.lerp(scratchColorB, stress * 0.85));

      scratchColorA.setHex(targetSec);
      scratchColorB.setHex(spec.palette.stressTint);
      mats.foliageSec.color.copy(scratchColorA.lerp(scratchColorB, stress * 0.85));
    }
  }

  if (blossom) blossom.visible = flowering;
  if (fruit) fruit.visible = fruiting;

  group.userData.growth = growth;
  group.userData.health = health;
  group.userData.season = season;
  group.userData.flowering = flowering;
  group.userData.fruiting = fruiting;

  return group;
}

/**
 * Builds a complete faceted low-poly `THREE.Group` for any of the canonical
 * EcoBite flora species using shared cached `BufferGeometry` primitives.
 */
export function buildFloraMesh(
  speciesId: FloraSpeciesId,
  options?: FloraBuildOptions,
): FloraMeshGroup {
  const spec = FLORA_CATALOG[speciesId];
  const root = new THREE.Group() as FloraMeshGroup & {
    __floraMats?: InstanceMaterials;
    __intrinsicHeight?: number;
  };
  root.name = `flora:${speciesId}`;

  const structure = new THREE.Group();
  structure.name = 'structure';
  const foliage = new THREE.Group();
  foliage.name = 'foliage';
  const blossom = new THREE.Group();
  blossom.name = 'blossom';
  const fruit = new THREE.Group();
  fruit.name = 'fruit';

  root.add(structure, foliage, blossom, fruit);

  const mats = createInstanceMaterials(spec);
  const rng = mulberry32(hashSpeciesSeed(speciesId, options?.seed ?? 0));

  SPECIES_BUILDERS[speciesId]({
    spec,
    structure,
    foliage,
    blossom,
    fruit,
    mats,
    rng,
  });

  const intrinsicHeight = measureIntrinsicHeight(speciesId, root);
  const { vertexCount, triangleCount } = computeGeometryBudget(root);

  root.__floraMats = mats;
  root.__intrinsicHeight = intrinsicHeight;
  root.userData = {
    speciesId,
    category: spec.category,
    archetype: spec.archetype,
    growth: 1,
    health: 1,
    season: 'summer',
    flowering: false,
    fruiting: false,
    worldRenderScale: spec.worldRenderScale,
    vertexCount,
    triangleCount,
  };

  return updateFloraMeshState(root, {
    growth: options?.growth ?? 1,
    health: options?.health ?? 1,
    season: options?.season ?? 'summer',
    flowering: options?.flowering,
    fruiting: options?.fruiting,
    seed: options?.seed,
  });
}

/** Alias for `buildFloraMesh` matching world renderer factory conventions. */
export const createFloraMesh = buildFloraMesh;

/**
 * Disposes instance materials on a `FloraMeshGroup` without destroying shared
 * cached `BufferGeometry` buffers (unless `disposeSharedGeometries: true`).
 */
export function disposeFloraMesh(
  group: THREE.Object3D,
  options?: { disposeSharedGeometries?: boolean },
): void {
  const disposedMats = new Set<THREE.Material>();
  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (options?.disposeSharedGeometries || !obj.geometry.userData.sharedFloraGeometry) {
      obj.geometry.dispose();
    }
    const mat = obj.material;
    if (Array.isArray(mat)) {
      for (const m of mat) {
        if (!disposedMats.has(m)) {
          disposedMats.add(m);
          m.dispose();
        }
      }
    } else if (!disposedMats.has(mat)) {
      disposedMats.add(mat);
      mat.dispose();
    }
  });
  group.clear();
}
