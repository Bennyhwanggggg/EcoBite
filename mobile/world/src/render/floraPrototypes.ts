import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import {
  computeMarineFloraTint,
  createFloraMesh,
  disposeFloraMesh,
  FLORA_CATALOG,
  isMarineFloraSpecies,
  type FloraSeason,
  type FloraSpeciesId,
  type FloraVisualSpec,
} from '../flora';

export type FloraSubpartKind = 'structure' | 'foliage' | 'blossom' | 'fruit';

export type FloraPrototype = {
  speciesId: FloraSpeciesId;
  spec: FloraVisualSpec;
  waxy: boolean;
  structureGeo: THREE.BufferGeometry | null;
  foliageGeo: THREE.BufferGeometry | null;
  blossomGeo: THREE.BufferGeometry | null;
  fruitGeo: THREE.BufferGeometry | null;
  blossomCentroid: THREE.Vector3;
  fruitCentroid: THREE.Vector3;
  triangleCount: number;
};

const prototypeCache = new Map<FloraSpeciesId, FloraPrototype>();
const scratchColorA = new THREE.Color();
const scratchColorB = new THREE.Color();

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function computeGeometryCentroid(geo: THREE.BufferGeometry | null): THREE.Vector3 {
  if (!geo) return new THREE.Vector3();
  geo.computeBoundingBox();
  const center = new THREE.Vector3();
  if (geo.boundingBox) {
    geo.boundingBox.getCenter(center);
  }
  return center;
}

/**
 * Merges all `THREE.Mesh` descendants in a `FloraMeshGroup` subpart into a single
 * non-indexed faceted `BufferGeometry` with baked vertex colors.
 *
 * For `'foliage'`, vertex colors store the normalized contrast ratio relative to
 * `spec.palette.foliagePrimary` so per-instance `InstancedMesh.setColorAt(...)`
 * reproduces two-tone foliage in summer while shifting cleanly through spring,
 * autumn senescence, and chlorotic health-stress tints.
 */
function compileSubpartGeometry(
  subgroup: THREE.Object3D | undefined,
  kind: FloraSubpartKind,
  spec: FloraVisualSpec,
): THREE.BufferGeometry | null {
  if (!subgroup) return null;

  const bakedParts: THREE.BufferGeometry[] = [];
  const primBase = new THREE.Color(spec.palette.foliagePrimary);
  const meshColor = new THREE.Color();

  subgroup.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material as THREE.MeshStandardMaterial;
    const rawClone = obj.geometry.clone();
    const nonIndexed = rawClone.index ? rawClone.toNonIndexed() : rawClone;
    if (nonIndexed !== rawClone) rawClone.dispose();

    nonIndexed.applyMatrix4(obj.matrixWorld);
    nonIndexed.computeVertexNormals();

    // Strip any optional attributes so all sub-meshes share identical attribute schemas.
    for (const attrName of Object.keys(nonIndexed.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal') {
        nonIndexed.deleteAttribute(attrName);
      }
    }

    const pos = nonIndexed.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    meshColor.copy(mat.color);

    let r = meshColor.r;
    let g = meshColor.g;
    let b = meshColor.b;

    if (kind === 'foliage') {
      r = clamp(meshColor.r / Math.max(0.06, primBase.r), 0.52, 1.38);
      g = clamp(meshColor.g / Math.max(0.06, primBase.g), 0.52, 1.38);
      b = clamp(meshColor.b / Math.max(0.06, primBase.b), 0.52, 1.38);
    }

    for (let i = 0; i < pos.count; i += 1) {
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
    nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    bakedParts.push(nonIndexed);
  });

  if (bakedParts.length === 0) return null;
  if (bakedParts.length === 1) return bakedParts[0]!;

  const merged = mergeGeometries(bakedParts, false);
  for (const part of bakedParts) part.dispose();
  return merged;
}

/**
 * Lazily compiles and caches a species prototype from `createFloraMesh` + `FLORA_CATALOG`.
 * At instance scale `1`, the compiled geometry matches `spec.worldRenderScale`.
 */
export function getFloraPrototype(speciesId: FloraSpeciesId): FloraPrototype {
  const cached = prototypeCache.get(speciesId);
  if (cached) return cached;

  const spec = FLORA_CATALOG[speciesId];
  const sourceGroup = createFloraMesh(speciesId, {
    growth: 1,
    health: 1,
    season: 'summer',
    flowering: true,
    fruiting: true,
  });

  sourceGroup.position.set(0, 0, 0);
  sourceGroup.rotation.set(0, 0, 0);
  sourceGroup.updateMatrixWorld(true);

  const structureGeo = compileSubpartGeometry(
    sourceGroup.getObjectByName('structure'),
    'structure',
    spec,
  );
  const foliageGeo = compileSubpartGeometry(
    sourceGroup.getObjectByName('foliage'),
    'foliage',
    spec,
  );
  const blossomGeo =
    spec.palette.blossom !== null
      ? compileSubpartGeometry(sourceGroup.getObjectByName('blossom'), 'blossom', spec)
      : null;
  const fruitGeo =
    spec.palette.fruitSeed !== null
      ? compileSubpartGeometry(sourceGroup.getObjectByName('fruit'), 'fruit', spec)
      : null;

  const triangleCount = sourceGroup.userData.triangleCount;
  disposeFloraMesh(sourceGroup);

  const waxy =
    speciesId === 'japanese_camellia' ||
    speciesId === 'white_water_lily' ||
    speciesId === 'hanging_lobster_claw' ||
    speciesId === 'bromeliad' ||
    speciesId === 'common_ivy';

  const prototype: FloraPrototype = {
    speciesId,
    spec,
    waxy,
    structureGeo,
    foliageGeo,
    blossomGeo,
    fruitGeo,
    blossomCentroid: computeGeometryCentroid(blossomGeo),
    fruitCentroid: computeGeometryCentroid(fruitGeo),
    triangleCount,
  };

  prototypeCache.set(speciesId, prototype);
  return prototype;
}

/** Compute seasonal + health-stress (and progressive coral bleaching) foliage tint for a stand instance. */
export function computeFloraFoliageTint(
  spec: FloraVisualSpec,
  season: FloraSeason,
  health: number,
  out = new THREE.Color(),
  bleaching = 0,
): THREE.Color {
  if (isMarineFloraSpecies(spec.id)) {
    return computeMarineFloraTint(spec.id, health, bleaching, out);
  }
  const clampedHealth = clamp(health, 0, 1);
  const stress = 1 - clampedHealth;

  let baseHex = spec.palette.foliagePrimary;
  if (season === 'autumn' && spec.leafPersistence === 'deciduous') {
    baseHex = spec.palette.autumnTint;
  } else if (season === 'autumn' && spec.leafPersistence === 'herbaceous_perennial') {
    scratchColorA.setHex(spec.palette.foliagePrimary);
    scratchColorB.setHex(spec.palette.autumnTint);
    baseHex = scratchColorA.lerp(scratchColorB, 0.72).getHex();
  } else if (season === 'spring') {
    scratchColorA.setHex(spec.palette.foliagePrimary);
    scratchColorB.setHex(spec.palette.foliageSecondary);
    baseHex = scratchColorA.lerp(scratchColorB, 0.28).getHex();
  } else if (season === 'winter' && spec.leafPersistence !== 'evergreen') {
    scratchColorA.setHex(spec.palette.autumnTint);
    scratchColorB.setHex(spec.palette.stressTint);
    baseHex = scratchColorA.lerp(scratchColorB, 0.5).getHex();
  }

  out.setHex(baseHex);
  scratchColorB.setHex(spec.palette.stressTint);
  return out.lerp(scratchColorB, stress * 0.85);
}

/** Subtle bud-to-full-bloom intensity multiplier in vertex-color space. */
export function computeSubpartIntensityTint(
  intensity: number,
  health: number,
  out = new THREE.Color(),
): THREE.Color {
  const v = clamp(intensity, 0, 1);
  const h = clamp(health, 0, 1);
  const bright = (0.76 + 0.24 * v) * (0.72 + 0.28 * h);
  return out.setRGB(bright, bright, bright);
}

export function getFloraPrototypeCacheSize(): number {
  return prototypeCache.size;
}

export function clearFloraPrototypeCache(): void {
  for (const proto of prototypeCache.values()) {
    proto.structureGeo?.dispose();
    proto.foliageGeo?.dispose();
    proto.blossomGeo?.dispose();
    proto.fruitGeo?.dispose();
  }
  prototypeCache.clear();
}
