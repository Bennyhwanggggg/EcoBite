import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { DEFAULT_POND_WATER_STATE } from '../sim/flora';
import { DEFAULT_MARINE_WATER_STATE, isMarineBiome } from '../sim/marineWater';
import type { MarineWaterState, PondWaterState, TerrainGrid } from '../sim/types';
import {
  computeSculptedFacetColor,
  createMountainFormations,
} from './mountains';
import { groundRockFactor, groundTurfFactor } from '../environment/ground';
import { Palette, RENDER_HORIZONTAL_SCALE, WORLD } from './palette';
import type { LandCoverFractions } from './simAdapter';
import {
  buildClosedIcosphereTopology,
  directionToSpherePoint,
  fibonacciSphereDirection,
  orientOnSphereDirection,
} from './sphereMath';
import {
  createGroundMaterial,
  createVertexMean,
  patchWaterShader,
  writeCoverMaterial,
  writePatchNoise,
} from './surfaceMaterial';
import { createTerrainField, type TerrainField } from './terrain';

export type WaterVisualState = {
  clarity: number;
  opacity: number;
  roughness: number;
  /** Tint of fresh water, from the pond's state. */
  tintHex: number;
  /** Tint of the sea, from the sea's own state. */
  seaTintHex: number;
};

export type BiomeSystem = {
  group: THREE.Group;
  terrain: TerrainField;
  applyLandCover: (
    cover: LandCoverFractions,
    simTerrain?: TerrainGrid,
    pondState?: PondWaterState,
    options?: { immediate?: boolean; marineState?: MarineWaterState },
  ) => void;
  /** Submit globe props that face this anchor. The full placement list stays resident. */
  setViewAnchor: (ux: number, uy: number, uz: number) => void;
  applyPondState: (
    pondState?: PondWaterState,
    options?: { immediate?: boolean; marineState?: MarineWaterState },
  ) => void;
  getWaterVisualState: () => WaterVisualState;
  update: (time: number, reduceMotion: boolean) => void;
  dispose: () => void;
};

type PropPlacement = {
  ux: number;
  uy: number;
  uz: number;
  baseY: number;
  scale: number;
  rotY: number;
  tiltX: number;
  tiltZ: number;
  priority: number;
};

const DEFAULT_COVER: LandCoverFractions = {
  forest: 0.32,
  meadow: 0.24,
  dirt: 0.16,
  water: 0.18,
  lava: 0.06,
  mountain: 0.1,
  grass: 0.26,
};

/** Closed, watertight 360° low-poly icosphere terrain, water shell, sculpted mountains & biome props. */
export function createBiome(seed = 20261128, existingTerrain?: TerrainField): BiomeSystem {
  const terrain =
    existingTerrain ?? createTerrainField(seed, undefined, WORLD.sphereRadius, WORLD.worldRadius);
  const group = new THREE.Group();
  group.name = 'biome';

  const rng = mulberry32(seed);
  const scratchPos = new THREE.Vector3();
  const scratchDir = new THREE.Vector3();
  const dummy = new THREE.Object3D();
  const tmpQuat = new THREE.Quaternion();
  const tiltQuat = new THREE.Quaternion();
  const hideMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  // --- 1. Closed Watertight Subdivided Icosphere Terrain Mesh (1 draw call, 0 seams/pinch) ---
  const ico = buildClosedIcosphereTopology(54);
  const { uniqueCount, faceCount, uniqueDirs, cornerToUnique, faceDirs } = ico;
  const vertCount = faceCount * 3;

  const posArray = new Float32Array(vertCount * 3);
  const normArray = new Float32Array(vertCount * 3);
  const colorArray = new Float32Array(vertCount * 3);
  const uniquePos = new Float32Array(uniqueCount * 3);
  const faceJitter = new Float32Array(faceCount);
  const faceSteepness = new Float32Array(faceCount);

  for (let f = 0; f < faceCount; f += 1) {
    faceJitter[f] = (rng() - 0.5) * 0.075;
  }

  const terrainGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(posArray, 3);
  const normAttr = new THREE.BufferAttribute(normArray, 3);
  const colorAttr = new THREE.BufferAttribute(colorArray, 3);
  terrainGeo.setAttribute('position', posAttr);
  terrainGeo.setAttribute('normal', normAttr);
  terrainGeo.setAttribute('color', colorAttr);

  const terrainMat = createGroundMaterial(terrain.sphereRadius);
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.name = 'terrain';
  terrainMesh.frustumCulled = false;
  // Master buffer stays for land-cover morph and tests. Cells are what the GPU draws.
  terrainMesh.visible = false;
  group.add(terrainMesh);

  const TERRAIN_CELLS = 64;
  const terrainCellCenters: THREE.Vector3[] = [];
  for (let c = 0; c < TERRAIN_CELLS; c += 1) {
    terrainCellCenters.push(
      fibonacciSphereDirection(c, TERRAIN_CELLS, (seed % 97) * 0.17, new THREE.Vector3()),
    );
  }
  const terrainCellFaces: number[][] = Array.from({ length: TERRAIN_CELLS }, () => []);
  for (let f = 0; f < faceCount; f += 1) {
    const dx = faceDirs[f * 3]!;
    const dy = faceDirs[f * 3 + 1]!;
    const dz = faceDirs[f * 3 + 2]!;
    let best = 0;
    let bestDot = -2;
    for (let c = 0; c < TERRAIN_CELLS; c += 1) {
      const cc = terrainCellCenters[c]!;
      const d = dx * cc.x + dy * cc.y + dz * cc.z;
      if (d > bestDot) {
        bestDot = d;
        best = c;
      }
    }
    terrainCellFaces[best]!.push(f);
  }
  // Cells share vertices between facets: colour, normal and cover are continuous across the surface.
  const uniqueNormal = new Float32Array(uniqueCount * 3);
  const terrainCells: {
    mesh: THREE.Mesh;
    verts: Uint32Array;
    pos: Float32Array;
    norm: Float32Array;
    color: Float32Array;
    cover: Uint8Array;
  }[] = [];
  for (let c = 0; c < TERRAIN_CELLS; c += 1) {
    const faces = terrainCellFaces[c]!;
    if (faces.length === 0) continue;
    const local = new Map<number, number>();
    const index = new Uint32Array(faces.length * 3);
    for (let i = 0; i < faces.length; i += 1) {
      for (let k = 0; k < 3; k += 1) {
        const u = cornerToUnique[faces[i]! * 3 + k]!;
        let at = local.get(u);
        if (at === undefined) {
          at = local.size;
          local.set(u, at);
        }
        index[i * 3 + k] = at;
      }
    }
    const verts = Uint32Array.from(local.keys());
    const pos = new Float32Array(verts.length * 3);
    const norm = new Float32Array(verts.length * 3);
    const color = new Float32Array(verts.length * 3);
    const cover = new Uint8Array(verts.length * 4);
    const patch = new Uint8Array(verts.length * 3);
    for (let i = 0; i < verts.length; i += 1) {
      const u3 = verts[i]! * 3;
      writePatchNoise(seed, terrain.sphereRadius, uniqueDirs[u3]!, uniqueDirs[u3 + 1]!, uniqueDirs[u3 + 2]!, patch, i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setIndex(new THREE.BufferAttribute(verts.length > 65535 ? index : Uint16Array.from(index), 1));
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geo.setAttribute('aCover', new THREE.BufferAttribute(cover, 4, true));
    geo.setAttribute('aPatch', new THREE.BufferAttribute(patch, 3, true));
    const mesh = new THREE.Mesh(geo, terrainMat);
    mesh.name = `terrain-cell-${c}`;
    mesh.frustumCulled = true;
    group.add(mesh);
    terrainCells.push({ mesh, verts, pos, norm, color, cover });
  }

  const vertexColorMean = createVertexMean(cornerToUnique, uniqueCount, faceCount, 3);
  const vertexCoverMean = createVertexMean(cornerToUnique, uniqueCount, faceCount, 4);

  /** Copies the master surface into the drawn cells, one value per vertex. */
  function syncTerrainCells(): void {
    const meanColor = vertexColorMean(currentFaceColors);
    const meanCover = vertexCoverMean(currentFaceCover);
    for (const cell of terrainCells) {
      const { verts, pos, norm, color, cover } = cell;
      for (let i = 0; i < verts.length; i += 1) {
        const u3 = verts[i]! * 3;
        const u4 = verts[i]! * 4;
        const i3 = i * 3;
        const i4 = i * 4;
        pos[i3] = uniquePos[u3]!; pos[i3 + 1] = uniquePos[u3 + 1]!; pos[i3 + 2] = uniquePos[u3 + 2]!;
        norm[i3] = uniqueNormal[u3]!; norm[i3 + 1] = uniqueNormal[u3 + 1]!; norm[i3 + 2] = uniqueNormal[u3 + 2]!;
        color[i3] = meanColor[u3]!; color[i3 + 1] = meanColor[u3 + 1]!; color[i3 + 2] = meanColor[u3 + 2]!;
        cover[i4] = meanCover[u4]! * 255 + 0.5;
        cover[i4 + 1] = meanCover[u4 + 1]! * 255 + 0.5;
        cover[i4 + 2] = meanCover[u4 + 2]! * 255 + 0.5;
        cover[i4 + 3] = meanCover[u4 + 3]! * 255 + 0.5;
      }
      const geo = cell.mesh.geometry;
      (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (geo.getAttribute('normal') as THREE.BufferAttribute).needsUpdate = true;
      (geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
      (geo.getAttribute('aCover') as THREE.BufferAttribute).needsUpdate = true;
      if (!cell.mesh.userData.bounded) {
        geo.computeBoundingSphere();
        cell.mesh.userData.bounded = true;
      }
    }
  }

  // --- 2. Closed 360° Spherical Faceted Water Shell (Freshwater Ponds + Marine Oceans, 1 draw call) ---
  const waterIco = buildClosedIcosphereTopology(42);
  const waterPositions: number[] = [];
  const waterNormals: number[] = [];
  /** Per corner: depth of the bed below the waterline, then 1 for sea or 0 for fresh water. */
  const waterDepths: number[] = [];
  const cTmp = new THREE.Color();

  const waterFaces: { corners: [number, number, number]; beds: [number, number, number] }[] = [];
  /** A water vertex is sea if any facet around it is sea, so a coast facet does not stand out as fresh water. */
  const seaVertex = new Uint8Array(waterIco.uniqueCount);
  for (let f = 0; f < waterIco.faceCount; f += 1) {
    const i0 = waterIco.cornerToUnique[f * 3]!;
    const i1 = waterIco.cornerToUnique[f * 3 + 1]!;
    const i2 = waterIco.cornerToUnique[f * 3 + 2]!;

    const ha = terrain.heightAtDirection(waterIco.uniqueDirs[i0 * 3]!, waterIco.uniqueDirs[i0 * 3 + 1]!, waterIco.uniqueDirs[i0 * 3 + 2]!);
    const hb = terrain.heightAtDirection(waterIco.uniqueDirs[i1 * 3]!, waterIco.uniqueDirs[i1 * 3 + 1]!, waterIco.uniqueDirs[i1 * 3 + 2]!);
    const hc = terrain.heightAtDirection(waterIco.uniqueDirs[i2 * 3]!, waterIco.uniqueDirs[i2 * 3 + 1]!, waterIco.uniqueDirs[i2 * 3 + 2]!);
    if (Math.min(ha, hb, hc) > WORLD.waterLevel + 0.95) continue;

    const mUx = waterIco.faceDirs[f * 3]!, mUy = waterIco.faceDirs[f * 3 + 1]!, mUz = waterIco.faceDirs[f * 3 + 2]!;
    const marine = isMarineBiome(terrain.sampleAtDirection(mUx, mUy, mUz).biome);
    // One draw per water facet, as before, so every prop placed after the water keeps its place.
    rng();
    if (marine) {
      seaVertex[i0] = 1;
      seaVertex[i1] = 1;
      seaVertex[i2] = 1;
    }
    waterFaces.push({ corners: [i0, i1, i2], beds: [ha, hb, hc] });
  }

  for (const face of waterFaces) {
    for (let c = 0; c < 3; c += 1) {
      const u = face.corners[c]!;
      const ux = waterIco.uniqueDirs[u * 3]!, uy = waterIco.uniqueDirs[u * 3 + 1]!, uz = waterIco.uniqueDirs[u * 3 + 2]!;
      directionToSpherePoint(ux, uy, uz, terrain.sphereRadius, WORLD.waterLevel + 0.02, scratchPos);
      waterPositions.push(scratchPos.x, scratchPos.y, scratchPos.z);
      // Radial normals: the water is one smooth sheet, so the sun's glint does not break on facet edges.
      waterNormals.push(ux, uy, uz);
      waterDepths.push(WORLD.waterLevel - face.beds[c]!, seaVertex[u]!);
    }
  }

  const waterGeo = new THREE.BufferGeometry();
  waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(waterPositions, 3));
  waterGeo.setAttribute('normal', new THREE.Float32BufferAttribute(waterNormals, 3));
  waterGeo.setAttribute('aWater', new THREE.Float32BufferAttribute(waterDepths, 2));

  const waterMat = new THREE.MeshStandardMaterial({
    transparent: true,
    opacity: 0.84,
    roughness: 0.24,
    metalness: 0.08,
    depthWrite: false,
  });
  const waterWaveTime = { value: 0 };
  const seaTint = { value: new THREE.Color(0xffffff) };
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaveTime = waterWaveTime;
    shader.uniforms.uSeaTint = seaTint;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWaveTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec3 radial = normalize(vec3(transformed.x, transformed.y + ${terrain.sphereRadius.toFixed(2)}, transformed.z));
         float wave = sin(radial.x * 92.0 + radial.y * 48.0 + uWaveTime * 1.85) * cos(radial.z * 88.0 - uWaveTime * 1.45);
         transformed += radial * wave * 0.045;`,
      );
    patchWaterShader(shader);
  };
  waterMat.customProgramCacheKey = () => 'ecobite-water-surface';

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.name = 'water';
  waterMesh.renderOrder = 2;
  waterMesh.frustumCulled = false;
  waterMesh.visible = false;
  group.add(waterMesh);

  const waterPosAttr = waterGeo.getAttribute('position') as THREE.BufferAttribute;
  const waterNormAttr = waterGeo.getAttribute('normal') as THREE.BufferAttribute;
  const waterDepthAttr = waterGeo.getAttribute('aWater') as THREE.BufferAttribute;
  const waterTriCount = Math.floor(waterPosAttr.count / 3);
  const waterCellTris: number[][] = Array.from({ length: TERRAIN_CELLS }, () => []);
  const waterCentroid = new THREE.Vector3();
  for (let t = 0; t < waterTriCount; t += 1) {
    const i0 = t * 3;
    waterCentroid
      .set(0, 0, 0)
      .add(new THREE.Vector3(waterPosAttr.getX(i0), waterPosAttr.getY(i0) + terrain.sphereRadius, waterPosAttr.getZ(i0)))
      .add(new THREE.Vector3(waterPosAttr.getX(i0 + 1), waterPosAttr.getY(i0 + 1) + terrain.sphereRadius, waterPosAttr.getZ(i0 + 1)))
      .add(new THREE.Vector3(waterPosAttr.getX(i0 + 2), waterPosAttr.getY(i0 + 2) + terrain.sphereRadius, waterPosAttr.getZ(i0 + 2)))
      .normalize();
    let best = 0;
    let bestDot = -2;
    for (let c = 0; c < TERRAIN_CELLS; c += 1) {
      const cc = terrainCellCenters[c]!;
      const d = waterCentroid.x * cc.x + waterCentroid.y * cc.y + waterCentroid.z * cc.z;
      if (d > bestDot) {
        bestDot = d;
        best = c;
      }
    }
    waterCellTris[best]!.push(t);
  }
  for (let c = 0; c < TERRAIN_CELLS; c += 1) {
    const tris = waterCellTris[c]!;
    if (tris.length === 0) continue;
    const pos = new Float32Array(tris.length * 9);
    const nrm = new Float32Array(tris.length * 9);
    const depth = new Float32Array(tris.length * 6);
    let w = 0;
    for (const tri of tris) {
      for (let v = 0; v < 3; v += 1) {
        const src = tri * 3 + v;
        pos[w] = waterPosAttr.getX(src);
        nrm[w] = waterNormAttr.getX(src);
        pos[w + 1] = waterPosAttr.getY(src);
        nrm[w + 1] = waterNormAttr.getY(src);
        pos[w + 2] = waterPosAttr.getZ(src);
        nrm[w + 2] = waterNormAttr.getZ(src);
        depth[(w / 3) * 2] = waterDepthAttr.getX(src);
        depth[(w / 3) * 2 + 1] = waterDepthAttr.getY(src);
        w += 3;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    geo.setAttribute('aWater', new THREE.BufferAttribute(depth, 2));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.name = `water-cell-${c}`;
    mesh.renderOrder = 2;
    mesh.frustumCulled = true;
    group.add(mesh);
  }

  // --- 3. Sculpted Low-Poly Alpine Spires & Talus Clusters (2 draw calls) ---
  const mountainFormations = createMountainFormations(
    seed,
    terrain.sphereRadius,
    (ux, uy, uz) => terrain.sampleAtDirection(ux, uy, uz),
  );
  group.add(mountainFormations.spires);
  group.add(mountainFormations.talus);

  // --- 4. Glowing Volcanic Caldera & Global Lava Fissure Mesh (1 draw call) ---
  const lavaGeo = new THREE.BufferGeometry();
  const lavaMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    emissive: new THREE.Color(0xff5a18),
    emissiveIntensity: 0.68,
    roughness: 0.45,
  });
  const lavaMesh = new THREE.Mesh(lavaGeo, lavaMat);
  lavaMesh.name = 'lava';
  lavaMesh.frustumCulled = false;
  group.add(lavaMesh);

  const cLavaEdge = new THREE.Color(Palette.lava);
  const cLavaHot = new THREE.Color(Palette.lavaCore);

  /**
   * Glowing overlay on exactly the terrain facets the rules call open lava, so
   * the glow can never sit on a facet that carries anything else.
   */
  function rebuildLavaFissures(lavaFaces: readonly number[], glows: readonly number[]): void {
    const lavaPositions: number[] = [];
    const lavaColors: number[] = [];
    for (let i = 0; i < lavaFaces.length; i += 1) {
      const f3 = lavaFaces[i]! * 3;
      cTmp.copy(cLavaEdge).lerp(cLavaHot, glows[i]!);
      for (let c = 0; c < 3; c += 1) {
        const u = cornerToUnique[f3 + c]!;
        const uIdx = u * 3;
        directionToSpherePoint(
          uniqueDirs[uIdx]!,
          uniqueDirs[uIdx + 1]!,
          uniqueDirs[uIdx + 2]!,
          terrain.sphereRadius,
          targetUniqueHeights[u]! + 0.05,
          scratchPos,
        );
        lavaPositions.push(scratchPos.x, scratchPos.y, scratchPos.z);
        lavaColors.push(cTmp.r, cTmp.g, cTmp.b);
      }
    }

    lavaGeo.setAttribute('position', new THREE.Float32BufferAttribute(lavaPositions, 3));
    lavaGeo.setAttribute('color', new THREE.Float32BufferAttribute(lavaColors, 3));
    lavaGeo.computeVertexNormals();
  }

  const calderaRX = -13.2 * RENDER_HORIZONTAL_SCALE;
  const calderaRZ = 12.2 * RENDER_HORIZONTAL_SCALE;
  const smokeCount = 16;
  const smokeGeo = new THREE.DodecahedronGeometry(0.55, 0);
  const smokeMat = new THREE.MeshStandardMaterial({
    color: 0x6f6864,
    flatShading: true,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, smokeCount);
  smokeMesh.name = 'volcano-smoke';
  smokeMesh.frustumCulled = false;
  group.add(smokeMesh);

  // --- 5. Whole-Globe Spherical Dead Snags, Edible Turf Blades & Boulders ---
  const snagMain = new THREE.CylinderGeometry(0.06, 0.17, 1.7, 5);
  snagMain.translate(0, 0.85, 0);
  const snagBranchL = new THREE.CylinderGeometry(0.03, 0.07, 0.72, 4);
  snagBranchL.rotateZ(0.68);
  snagBranchL.translate(-0.24, 1.25, 0);
  const snagBranchR = new THREE.CylinderGeometry(0.03, 0.06, 0.58, 4);
  snagBranchR.rotateZ(-0.62);
  snagBranchR.rotateY(0.9);
  snagBranchR.translate(0.18, 1.42, 0.12);
  const deadTreeGeo = mergeGeometries([snagMain, snagBranchL, snagBranchR])!;
  snagMain.dispose();
  snagBranchL.dispose();
  snagBranchR.dispose();

  const deadTreeMat = new THREE.MeshStandardMaterial({
    color: Palette.deadWood,
    flatShading: true,
    roughness: 0.94,
  });

  const deadPlacements: PropPlacement[] = [];
  const grassPlacements: PropPlacement[] = [];
  const rockPlacements: PropPlacement[] = [];

  const sampleCandidateDir = (idx: number, total: number, homeBiased: boolean): {
    ux: number; uy: number; uz: number;
  } => {
    if (homeBiased) {
      const rad = Math.sqrt(rng()) * 64;
      const ang = rng() * Math.PI * 2;
      terrain.directionFromCoords(Math.cos(ang) * rad, Math.sin(ang) * rad, scratchDir);
      return { ux: scratchDir.x, uy: scratchDir.y, uz: scratchDir.z };
    }
    fibonacciSphereDirection(idx, total, rng() * 0.22, scratchDir);
    return { ux: scratchDir.x, uy: scratchDir.y, uz: scratchDir.z };
  };

  for (let i = 0; i < 2200 && deadPlacements.length < 120; i += 1) {
    const c = sampleCandidateDir(i, 2200, i < 420);
    const s = terrain.sampleAtDirection(c.ux, c.uy, c.uz);
    if (s.height < 0.35 || s.slope > 0.62) continue;
    // Snags stand where trees once could: ash, dry earth and young scrub, never open lava or basalt.
    if (s.ground === 'ash_scree' || s.ground === 'dry_earth' || s.ground === 'pioneer_scrub') {
      deadPlacements.push({
        ...c,
        baseY: s.height - 0.05,
        scale: 0.75 + rng() * 0.55,
        rotY: rng() * Math.PI * 2,
        tiltX: (rng() - 0.5) * 0.14,
        tiltZ: (rng() - 0.5) * 0.14,
        priority: rng(),
      });
    }
  }

  for (let i = 0; i < 4200 && grassPlacements.length < 1850; i += 1) {
    const c = sampleCandidateDir(i, 4200, i < 550);
    const s = terrain.sampleAtDirection(c.ux, c.uy, c.uz);
    if (s.height < 0.18 || s.height > 5.8 || s.slope > 0.55) continue;
    // Turf density follows the ground: full on soil, sparse on young scrub, none on rock, ash or lava.
    if (rng() >= groundTurfFactor(s.ground)) continue;
    grassPlacements.push({
      ...c,
      baseY: s.height - 0.02,
      scale: 0.58 + rng() * 0.45,
      rotY: rng() * Math.PI * 2,
      tiltX: 0,
      tiltZ: 0,
      priority: rng(),
    });
  }

  for (let i = 0; i < 2800 && rockPlacements.length < 520; i += 1) {
    const c = sampleCandidateDir(i, 2800, i < 420);
    const s = terrain.sampleAtDirection(c.ux, c.uy, c.uz);
    if (s.height < 0) continue;
    // Boulders gather on scree, basalt and shingle and thin out over deep soil.
    if (rng() >= Math.max(groundRockFactor(s.ground), s.biome === 'mountain' ? 0.9 : 0)) continue;
    rockPlacements.push({
      ...c,
      baseY: s.height - 0.08,
      scale: 0.45 + rng() * 0.95,
      rotY: rng() * Math.PI * 2,
      tiltX: rng() * 0.55,
      tiltZ: rng() * 0.55,
      priority: rng(),
    });
  }

  function applySphericalMatrix(
    p: PropPlacement,
    liveBaseY: number,
    scaleMul = 1,
    yScaleMul = 1,
  ): THREE.Matrix4 {
    directionToSpherePoint(p.ux, p.uy, p.uz, terrain.sphereRadius, liveBaseY, scratchPos);
    orientOnSphereDirection(p.ux, p.uy, p.uz, p.rotY, tmpQuat);
    if (p.tiltX !== 0 || p.tiltZ !== 0) {
      tiltQuat.setFromEuler(new THREE.Euler(p.tiltX, 0, p.tiltZ));
      tmpQuat.multiply(tiltQuat);
    }
    dummy.position.copy(scratchPos);
    dummy.quaternion.copy(tmpQuat);
    const s = p.scale * scaleMul;
    dummy.scale.set(s, s * yScaleMul, s);
    dummy.updateMatrix();
    return dummy.matrix;
  }

  const deadTrees = new THREE.InstancedMesh(deadTreeGeo, deadTreeMat, Math.max(1, deadPlacements.length));
  deadTrees.name = 'dead-trees';
  deadTrees.frustumCulled = false;
  deadPlacements.forEach((p, idx) => {
    deadTrees.setMatrixAt(idx, applySphericalMatrix(p, p.baseY));
  });
  deadTrees.instanceMatrix.needsUpdate = true;
  group.add(deadTrees);

  const blade1 = new THREE.ConeGeometry(0.07, 0.36, 3);
  blade1.translate(0, 0.17, 0); blade1.rotateZ(0.18);
  const blade2 = new THREE.ConeGeometry(0.065, 0.4, 3);
  blade2.translate(0, 0.19, 0); blade2.rotateZ(-0.16); blade2.rotateY(2.1);
  const blade3 = new THREE.ConeGeometry(0.06, 0.32, 3);
  blade3.translate(0, 0.15, 0); blade3.rotateX(0.2); blade3.rotateY(-2.0);
  const grassTuftGeo = mergeGeometries([blade1, blade2, blade3])!;
  blade1.dispose(); blade2.dispose(); blade3.dispose();

  const grassMat = new THREE.MeshStandardMaterial({
    color: Palette.meadowLush,
    flatShading: true,
    roughness: 0.88,
  });
  const grassMesh = new THREE.InstancedMesh(grassTuftGeo, grassMat, Math.max(1, grassPlacements.length));
  grassMesh.name = 'edible-grass';
  grassMesh.frustumCulled = false;
  grassPlacements.forEach((p, idx) => {
    grassMesh.setMatrixAt(idx, applySphericalMatrix(p, p.baseY));
  });
  grassMesh.instanceMatrix.needsUpdate = true;
  group.add(grassMesh);

  const rockGeo = new THREE.DodecahedronGeometry(0.55, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    flatShading: true,
    roughness: 0.93,
  });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, rockPlacements.length));
  rocks.name = 'boulders';
  rocks.frustumCulled = false;
  rockPlacements.forEach((p, idx) => {
    rocks.setMatrixAt(idx, applySphericalMatrix(p, p.baseY, 1, 0.72));
    const s = terrain.sampleAtDirection(p.ux, p.uy, p.uz);
    const hex =
      s.ground === 'basalt' || s.ground === 'ash_scree'
        ? Palette.basalt
        : s.biome === 'mountain'
          ? Palette.mountainSlate
          : Palette.rock;
    cTmp.setHex(hex).offsetHSL(0, 0, ((idx * 7) % 5 - 2) * 0.018);
    rocks.setColorAt(idx, cTmp);
  });
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  group.add(rocks);

  const capPublishers: ((ax: number, ay: number, az: number) => void)[] = [];
  const rememberInstances = (
    mesh: THREE.InstancedMesh,
    dirs: readonly { ux: number; uy: number; uz: number }[],
    colored: boolean,
  ) => {
    const saved = dirs.map((_, index) => {
      const matrix = new THREE.Matrix4();
      if (index < mesh.count) mesh.getMatrixAt(index, matrix);
      return matrix;
    });
    const savedColors = colored
      ? dirs.map((_, index) => {
          const color = new THREE.Color();
          if (mesh.instanceColor && index < mesh.count) mesh.getColorAt(index, color);
          return color;
        })
      : null;
    const writeMatrix = mesh.setMatrixAt.bind(mesh);
    const writeColor = mesh.setColorAt.bind(mesh);
    mesh.setMatrixAt = (index: number, matrix: THREE.Matrix4) => {
      if (index >= 0 && index < saved.length) saved[index]!.copy(matrix);
      writeMatrix(index, matrix);
    };
    if (colored) {
      mesh.setColorAt = (index: number, color: THREE.Color) => {
        if (savedColors && index >= 0 && index < savedColors.length) savedColors[index]!.copy(color);
        writeColor(index, color);
      };
    }
    capPublishers.push((ax, ay, az) => {
      let n = 0;
      for (let i = 0; i < dirs.length; i += 1) {
        const p = dirs[i]!;
        if (p.ux * ax + p.uy * ay + p.uz * az < 0.62) continue;
        writeMatrix(n, saved[i]!);
        if (savedColors) writeColor(n, savedColors[i]!);
        n += 1;
      }
      mesh.count = Math.max(1, n);
      mesh.instanceMatrix.needsUpdate = true;
      if (savedColors && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
  };
  rememberInstances(deadTrees, deadPlacements, false);
  rememberInstances(grassMesh, grassPlacements, false);
  rememberInstances(rocks, rockPlacements, true);

  // Drifting Low-Poly Sky Clouds uniformly distributed on a Fibonacci sphere around the entire 360° globe.
  const cloudLobeA = new THREE.IcosahedronGeometry(2.6, 0);
  const cloudLobeB = new THREE.IcosahedronGeometry(1.9, 0);
  cloudLobeB.translate(2.3, -0.25, 0.4);
  const cloudLobeC = new THREE.IcosahedronGeometry(1.7, 0);
  cloudLobeC.translate(-2.1, -0.35, -0.3);
  const cloudGeo = mergeGeometries([cloudLobeA, cloudLobeB, cloudLobeC])!;
  cloudLobeA.dispose(); cloudLobeB.dispose(); cloudLobeC.dispose();

  const cloudMat = new THREE.MeshStandardMaterial({
    color: Palette.cloud,
    emissive: new THREE.Color(0xdbeaf0),
    emissiveIntensity: 0.52,
    flatShading: true,
    roughness: 0.95,
    transparent: true,
    opacity: 0.88,
  });
  const cloudCount = 68;
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  clouds.name = 'clouds';
  clouds.frustumCulled = false;

  const cloudDriftAxis = new THREE.Vector3(0.22, 0.94, -0.26).normalize();
  const cloudDriftQuat = new THREE.Quaternion();
  const cloudSeeds = Array.from({ length: cloudCount }, (_, idx) => {
    const baseDir = fibonacciSphereDirection(idx, cloudCount, rng() * 0.35, new THREE.Vector3());
    return {
      baseDir,
      altitude: 23 + rng() * 11,
      scale: 0.8 + rng() * 0.78,
      yaw: rng() * Math.PI * 2,
      speed: 0.0045 + rng() * 0.0055,
    };
  });
  group.add(clouds);

  let currentCover: LandCoverFractions = { ...DEFAULT_COVER };
  let targetCover: LandCoverFractions = { ...DEFAULT_COVER };
  let hasAppliedOnce = false;
  let terrainDirty = true;
  let surfaceMorphing = false;

  const currentUniqueHeights = new Float32Array(uniqueCount);
  const targetUniqueHeights = new Float32Array(uniqueCount);
  const currentFaceColors = new Float32Array(faceCount * 3);
  const targetFaceColors = new Float32Array(faceCount * 3);
  const currentFaceCover = new Float32Array(faceCount * 4);
  const targetFaceCover = new Float32Array(faceCount * 4);
  const currentDeadScale = new Float32Array(deadPlacements.length);
  const targetDeadScale = new Float32Array(deadPlacements.length);
  const currentGrassBio = new Float32Array(grassPlacements.length);
  const targetGrassBio = new Float32Array(grassPlacements.length);
  const colMeadowLush = new THREE.Color(Palette.meadowLush);

  function writePositionsAndNormals(heights: Float32Array, updateSteepness: boolean): void {
    const rad = terrain.sphereRadius;
    for (let u = 0; u < uniqueCount; u += 1) {
      const r = rad + heights[u]!;
      const u3 = u * 3;
      uniquePos[u3] = uniqueDirs[u3]! * r;
      uniquePos[u3 + 1] = uniqueDirs[u3 + 1]! * r - rad;
      uniquePos[u3 + 2] = uniqueDirs[u3 + 2]! * r;
    }

    uniqueNormal.fill(0);
    for (let f = 0; f < faceCount; f += 1) {
      const f3 = f * 3;
      const u0 = cornerToUnique[f3]! * 3;
      const u1 = cornerToUnique[f3 + 1]! * 3;
      const u2 = cornerToUnique[f3 + 2]! * 3;

      const ax = uniquePos[u0]!, ay = uniquePos[u0 + 1]!, az = uniquePos[u0 + 2]!;
      const bx = uniquePos[u1]!, by = uniquePos[u1 + 1]!, bz = uniquePos[u1 + 2]!;
      const cx = uniquePos[u2]!, cy = uniquePos[u2 + 1]!, cz = uniquePos[u2 + 2]!;

      const vBase = f3 * 3;
      posArray[vBase] = ax; posArray[vBase + 1] = ay; posArray[vBase + 2] = az;
      posArray[vBase + 3] = bx; posArray[vBase + 4] = by; posArray[vBase + 5] = bz;
      posArray[vBase + 6] = cx; posArray[vBase + 7] = cy; posArray[vBase + 8] = cz;

      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      // Unnormalised, so larger facets weigh more in the vertex normal.
      uniqueNormal[u0] += nx; uniqueNormal[u0 + 1] += ny; uniqueNormal[u0 + 2] += nz;
      uniqueNormal[u1] += nx; uniqueNormal[u1 + 1] += ny; uniqueNormal[u1 + 2] += nz;
      uniqueNormal[u2] += nx; uniqueNormal[u2 + 1] += ny; uniqueNormal[u2 + 2] += nz;
      const invN = 1 / (Math.hypot(nx, ny, nz) || 1);
      nx *= invN; ny *= invN; nz *= invN;

      normArray[vBase] = nx; normArray[vBase + 1] = ny; normArray[vBase + 2] = nz;
      normArray[vBase + 3] = nx; normArray[vBase + 4] = ny; normArray[vBase + 5] = nz;
      normArray[vBase + 6] = nx; normArray[vBase + 7] = ny; normArray[vBase + 8] = nz;

      if (updateSteepness) {
        const dotUp = Math.abs(nx * faceDirs[f3]! + ny * faceDirs[f3 + 1]! + nz * faceDirs[f3 + 2]!);
        faceSteepness[f] = 1 - Math.min(1, dotUp);
      }
    }
    for (let u = 0; u < uniqueCount; u += 1) {
      const u3 = u * 3;
      const inv = 1 / (Math.hypot(uniqueNormal[u3]!, uniqueNormal[u3 + 1]!, uniqueNormal[u3 + 2]!) || 1);
      uniqueNormal[u3] *= inv; uniqueNormal[u3 + 1] *= inv; uniqueNormal[u3 + 2] *= inv;
    }
    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
  }

  function flushSurfaceBuffers(): void {
    writePositionsAndNormals(currentUniqueHeights, false);

    for (let f = 0; f < faceCount; f += 1) {
      const f3 = f * 3;
      const cr = currentFaceColors[f3]!;
      const cg = currentFaceColors[f3 + 1]!;
      const cb = currentFaceColors[f3 + 2]!;
      const vBase = f3 * 3;
      colorArray[vBase] = cr; colorArray[vBase + 1] = cg; colorArray[vBase + 2] = cb;
      colorArray[vBase + 3] = cr; colorArray[vBase + 4] = cg; colorArray[vBase + 5] = cb;
      colorArray[vBase + 6] = cr; colorArray[vBase + 7] = cg; colorArray[vBase + 8] = cb;
    }
    colorAttr.needsUpdate = true;

    mountainFormations.syncHeights(
      (ux, uy, uz) => terrain.heightAtDirection(ux, uy, uz),
      terrain.sphereRadius,
    );

    deadPlacements.forEach((p, idx) => {
      const ds = currentDeadScale[idx]!;
      const liveH = terrain.heightAtDirection(p.ux, p.uy, p.uz) - 0.05;
      deadTrees.setMatrixAt(idx, ds > 0.03 ? applySphericalMatrix(p, liveH, ds, ds) : hideMatrix);
    });
    deadTrees.instanceMatrix.needsUpdate = true;

    let meanGrass = 0;
    grassPlacements.forEach((p, idx) => {
      const bio = currentGrassBio[idx]!;
      meanGrass += bio;
      if (bio > 0.05 && p.priority <= bio * 1.1) {
        const bladeHeight = 0.3 + bio * 0.72;
        const liveH = terrain.heightAtDirection(p.ux, p.uy, p.uz) - 0.02;
        grassMesh.setMatrixAt(idx, applySphericalMatrix(p, liveH, 0.72 + bio * 0.28, bladeHeight));
      } else {
        grassMesh.setMatrixAt(idx, hideMatrix);
      }
    });
    meanGrass /= Math.max(1, grassPlacements.length);
    grassMat.color.setHex(Palette.grassDry).lerp(colMeadowLush, THREE.MathUtils.clamp(meanGrass * 1.35, 0, 1));
    grassMesh.instanceMatrix.needsUpdate = true;
    syncTerrainCells();
  }

  function computeTerrainTargets(snapImmediately: boolean): void {
    for (let u = 0; u < uniqueCount; u += 1) {
      const u3 = u * 3;
      const h = terrain.heightAtDirection(uniqueDirs[u3]!, uniqueDirs[u3 + 1]!, uniqueDirs[u3 + 2]!);
      targetUniqueHeights[u] = h;
      if (snapImmediately) currentUniqueHeights[u] = h;
    }

    const rad = terrain.sphereRadius;
    const lavaFaces: number[] = [];
    const lavaGlows: number[] = [];
    for (let f = 0; f < faceCount; f += 1) {
      const f3 = f * 3;
      const i0 = cornerToUnique[f3]!, i1 = cornerToUnique[f3 + 1]!, i2 = cornerToUnique[f3 + 2]!;
      const r0 = rad + targetUniqueHeights[i0]!, r1 = rad + targetUniqueHeights[i1]!, r2 = rad + targetUniqueHeights[i2]!;
      const ax = uniqueDirs[i0 * 3]! * r0, ay = uniqueDirs[i0 * 3 + 1]! * r0, az = uniqueDirs[i0 * 3 + 2]! * r0;
      const bx = uniqueDirs[i1 * 3]! * r1, by = uniqueDirs[i1 * 3 + 1]! * r1, bz = uniqueDirs[i1 * 3 + 2]! * r1;
      const cx = uniqueDirs[i2 * 3]! * r2, cy = uniqueDirs[i2 * 3 + 1]! * r2, cz = uniqueDirs[i2 * 3 + 2]! * r2;
      const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
      const e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      const len = Math.hypot(nx, ny, nz) || 1;
      const steep = 1 - Math.min(1, Math.abs((nx * faceDirs[f3]! + ny * faceDirs[f3 + 1]! + nz * faceDirs[f3 + 2]!) / len));
      faceSteepness[f] = steep;

      const s = terrain.sampleAtDirection(faceDirs[f3]!, faceDirs[f3 + 1]!, faceDirs[f3 + 2]!);
      computeSculptedFacetColor(
        s.biome,
        s.height,
        s.grassBiomass,
        s.treeDensity,
        s.lavaIntensity,
        steep,
        faceJitter[f]!,
        cTmp,
        s.ground,
      );
      if (s.ground === 'molten_lava') {
        lavaFaces.push(f);
        lavaGlows.push(THREE.MathUtils.clamp((s.lavaIntensity - 0.42) * 1.9, 0.15, 1));
      }
      targetFaceColors[f3] = cTmp.r;
      targetFaceColors[f3 + 1] = cTmp.g;
      targetFaceColors[f3 + 2] = cTmp.b;
      if (snapImmediately) {
        currentFaceColors[f3] = cTmp.r;
        currentFaceColors[f3 + 1] = cTmp.g;
        currentFaceColors[f3 + 2] = cTmp.b;
      }
      writeCoverMaterial(s.biome, targetFaceCover, f * 4);
    }
    if (snapImmediately) currentFaceCover.set(targetFaceCover);

    rebuildLavaFissures(lavaFaces, lavaGlows);

    const stressRatio = THREE.MathUtils.clamp(0.3 + (targetCover.dirt + targetCover.lava * 2.2) * 1.3, 0.18, 1);
    deadPlacements.forEach((p, idx) => {
      const s = terrain.sampleAtDirection(p.ux, p.uy, p.uz);
      const show =
        s.height > 0.15 &&
        s.ground !== 'molten_lava' &&
        s.ground !== 'basalt' &&
        p.priority <= stressRatio;
      targetDeadScale[idx] = show ? 1 : 0;
      if (snapImmediately) currentDeadScale[idx] = targetDeadScale[idx]!;
    });

    grassPlacements.forEach((p, idx) => {
      const s = terrain.sampleAtDirection(p.ux, p.uy, p.uz);
      const localBio = s.height < 0.12 || groundTurfFactor(s.ground) <= 0 ? 0 : s.grassBiomass;
      targetGrassBio[idx] = localBio;
      if (snapImmediately) currentGrassBio[idx] = localBio;
    });

    // A boulder the flow has reached is swallowed; it returns when the lava cools.
    rockPlacements.forEach((p, idx) => {
      const s = terrain.sampleAtDirection(p.ux, p.uy, p.uz);
      rocks.setMatrixAt(
        idx,
        s.ground === 'molten_lava' || s.height < 0
          ? hideMatrix
          : applySphericalMatrix(p, s.height - 0.08, 1, 0.72),
      );
    });
    rocks.instanceMatrix.needsUpdate = true;

    terrainDirty = false;
    if (snapImmediately) {
      surfaceMorphing = false;
      flushSurfaceBuffers();
    } else {
      surfaceMorphing = true;
    }
  }

  let currentPond: PondWaterState = { ...DEFAULT_POND_WATER_STATE };
  let targetPond: PondWaterState = { ...DEFAULT_POND_WATER_STATE };
  let currentMarine: MarineWaterState = { ...DEFAULT_MARINE_WATER_STATE };
  let targetMarine: MarineWaterState = { ...DEFAULT_MARINE_WATER_STATE };
  let pondMorphing = false;
  const colClearTint = new THREE.Color(0xffffff);
  const colEutrophicTint = new THREE.Color(0x95b884);
  const colHypoxicTint = new THREE.Color(0x6e8575);

  function computeWaterVisuals(
    pond: PondWaterState,
    marine: MarineWaterState = DEFAULT_MARINE_WATER_STATE,
  ): {
    clarity: number;
    baseOpacity: number;
    roughness: number;
    tint: THREE.Color;
    seaTint: THREE.Color;
  } {
    const oxygen = THREE.MathUtils.clamp(pond.dissolvedOxygen, 0, 1);
    const light = THREE.MathUtils.clamp(pond.underwaterLight, 0, 1);
    const cover = THREE.MathUtils.clamp(pond.floatingCover, 0, 1);
    const seaClarity = THREE.MathUtils.clamp(1 - marine.turbidity, 0, 1);

    const pondClarity = THREE.MathUtils.clamp(oxygen * 0.48 + light * 0.37 + (1 - cover) * 0.15, 0, 1);
    const clarity = THREE.MathUtils.clamp(pondClarity * 0.65 + seaClarity * 0.35, 0, 1);
    const baseOpacity = THREE.MathUtils.lerp(0.92, 0.78, clarity);
    const roughness = THREE.MathUtils.lerp(0.42, 0.21, clarity);

    const eutrophicMix = THREE.MathUtils.clamp(cover * 0.5 + (1 - light) * 0.22 + marine.nitrateLoad * 0.22, 0, 0.82);
    const hypoxicMix = THREE.MathUtils.clamp(
      (0.48 - oxygen) * 1.2 + Math.max(0, (4.2 - marine.dissolvedOxygenMgL) / 4.2) * 0.28,
      0,
      0.75,
    );

    const tint = colClearTint.clone().lerp(colEutrophicTint, eutrophicMix).lerp(colHypoxicTint, hypoxicMix);

    // The sea answers to its own water: runoff and silt green it, lost oxygen greys it.
    const seaEutrophicMix = THREE.MathUtils.clamp(marine.nitrateLoad * 0.5 + marine.turbidity * 0.25, 0, 0.7);
    const seaHypoxicMix = THREE.MathUtils.clamp(((4.2 - marine.dissolvedOxygenMgL) / 4.2) * 0.9, 0, 0.75);
    const seaTint = colClearTint.clone().lerp(colEutrophicTint, seaEutrophicMix).lerp(colHypoxicTint, seaHypoxicMix);
    return { clarity, baseOpacity, roughness, tint, seaTint };
  }

  let waterVisuals = computeWaterVisuals(currentPond, currentMarine);

  const syncWaterMaterialFromCurrentPond = () => {
    waterVisuals = computeWaterVisuals(currentPond, currentMarine);
    waterMat.color.copy(waterVisuals.tint);
    seaTint.value.copy(waterVisuals.seaTint);
    waterMat.roughness = waterVisuals.roughness;
    waterMat.opacity = waterVisuals.baseOpacity;
  };

  const applyPondState = (
    pondState?: PondWaterState,
    options?: { immediate?: boolean; marineState?: MarineWaterState },
  ) => {
    if (!pondState && !options?.marineState) return;
    if (pondState) targetPond = { ...pondState };
    if (options?.marineState) targetMarine = { ...options.marineState };
    const immediate = options?.immediate ?? true;
    if (immediate) {
      if (pondState) currentPond = { ...pondState };
      if (options?.marineState) currentMarine = { ...options.marineState };
      pondMorphing = false;
      syncWaterMaterialFromCurrentPond();
    } else {
      pondMorphing = true;
    }
  };

  applyPondState(currentPond, { immediate: true });
  computeTerrainTargets(true);

  const applyLandCover = (
    cover: LandCoverFractions,
    simTerrain?: TerrainGrid,
    pondState?: PondWaterState,
    options?: { immediate?: boolean; marineState?: MarineWaterState },
  ) => {
    const snapImmediately = Boolean(options?.immediate) || !hasAppliedOnce;
    targetCover = { ...cover };
    if (simTerrain) {
      const before = terrain.getGridDigest();
      const gridChanged = terrain.setSimGrid(simTerrain);
      const digestJump = Math.abs(terrain.getGridDigest() - before);
      // Per-tick biomass drift must not rebuild all 58k faces. A real diet edit does.
      if (snapImmediately || digestJump > 25) terrainDirty = true;
      else if (gridChanged) terrainDirty = false;
    }
    if (pondState || options?.marineState) {
      applyPondState(pondState, { immediate: snapImmediately, marineState: options?.marineState });
    }

    if (snapImmediately) {
      hasAppliedOnce = true;
      currentCover = { ...targetCover };
      computeTerrainTargets(true);
    } else if (terrainDirty) {
      computeTerrainTargets(false);
    }
  };

  let lastTime = 0;

  const update = (time: number, reduceMotion: boolean) => {
    const dt = Math.min(Math.max(0, time - lastTime), 0.1);
    lastTime = time;

    const lerpRate = reduceMotion ? 1 : 1 - Math.exp(-dt * 1.6);
    for (const key of ['forest', 'meadow', 'dirt', 'water', 'lava'] as const) {
      const d = targetCover[key] - currentCover[key];
      currentCover[key] += d * lerpRate;
    }

    if (surfaceMorphing) {
      if (reduceMotion) {
        currentUniqueHeights.set(targetUniqueHeights);
        currentFaceColors.set(targetFaceColors);
        currentFaceCover.set(targetFaceCover);
        currentDeadScale.set(targetDeadScale);
        currentGrassBio.set(targetGrassBio);
        surfaceMorphing = false;
        flushSurfaceBuffers();
      } else {
        const hAlpha = 1 - Math.exp(-dt * 2.6);
        const cAlpha = 1 - Math.exp(-dt * 2.2);
        let maxDiff = 0;

        for (let u = 0; u < uniqueCount; u += 1) {
          const diff = targetUniqueHeights[u]! - currentUniqueHeights[u]!;
          const absD = Math.abs(diff);
          if (absD > maxDiff) maxDiff = absD;
          currentUniqueHeights[u] += diff * hAlpha;
        }
        writePositionsAndNormals(currentUniqueHeights, false);

        for (let f = 0; f < faceCount; f += 1) {
          const idx3 = f * 3;
          const dr = targetFaceColors[idx3]! - currentFaceColors[idx3]!;
          const dg = targetFaceColors[idx3 + 1]! - currentFaceColors[idx3 + 1]!;
          const db = targetFaceColors[idx3 + 2]! - currentFaceColors[idx3 + 2]!;
          const cDiff = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db));
          if (cDiff > maxDiff) maxDiff = cDiff;

          const nr = (currentFaceColors[idx3] += dr * cAlpha);
          const ng = (currentFaceColors[idx3 + 1] += dg * cAlpha);
          const nb = (currentFaceColors[idx3 + 2] += db * cAlpha);
          const vBase = idx3 * 3;
          colorArray[vBase] = nr; colorArray[vBase + 1] = ng; colorArray[vBase + 2] = nb;
          colorArray[vBase + 3] = nr; colorArray[vBase + 4] = ng; colorArray[vBase + 5] = nb;
          colorArray[vBase + 6] = nr; colorArray[vBase + 7] = ng; colorArray[vBase + 8] = nb;
        }
        colorAttr.needsUpdate = true;
        for (let i = 0; i < currentFaceCover.length; i += 1) {
          const d = targetFaceCover[i]! - currentFaceCover[i]!;
          if (d !== 0) {
            if (Math.abs(d) > maxDiff) maxDiff = Math.abs(d);
            currentFaceCover[i] += d * cAlpha;
          }
        }
        syncTerrainCells();

        for (let i = 0; i < deadPlacements.length; i += 1) {
          const d = targetDeadScale[i]! - currentDeadScale[i]!;
          if (Math.abs(d) > maxDiff) maxDiff = Math.abs(d);
          currentDeadScale[i] += d * cAlpha;
          const p = deadPlacements[i]!;
          const ds = currentDeadScale[i]!;
          const liveH = terrain.heightAtDirection(p.ux, p.uy, p.uz) - 0.05;
          deadTrees.setMatrixAt(i, ds > 0.03 ? applySphericalMatrix(p, liveH, ds, ds) : hideMatrix);
        }
        deadTrees.instanceMatrix.needsUpdate = true;

        let meanGrass = 0;
        for (let i = 0; i < grassPlacements.length; i += 1) {
          const d = targetGrassBio[i]! - currentGrassBio[i]!;
          if (Math.abs(d) > maxDiff) maxDiff = Math.abs(d);
          currentGrassBio[i] += d * cAlpha;
          const bio = currentGrassBio[i]!;
          meanGrass += bio;
          const p = grassPlacements[i]!;
          if (bio > 0.05 && p.priority <= bio * 1.1) {
            const bladeHeight = 0.3 + bio * 0.72;
            const liveH = terrain.heightAtDirection(p.ux, p.uy, p.uz) - 0.02;
            grassMesh.setMatrixAt(i, applySphericalMatrix(p, liveH, 0.72 + bio * 0.28, bladeHeight));
          } else {
            grassMesh.setMatrixAt(i, hideMatrix);
          }
        }
        meanGrass /= Math.max(1, grassPlacements.length);
        grassMat.color.setHex(Palette.grassDry).lerp(colMeadowLush, THREE.MathUtils.clamp(meanGrass * 1.35, 0, 1));
        grassMesh.instanceMatrix.needsUpdate = true;

        if (maxDiff <= 2.5e-4) {
          surfaceMorphing = false;
          mountainFormations.syncHeights(
            (ux, uy, uz) => terrain.heightAtDirection(ux, uy, uz),
            terrain.sphereRadius,
          );
        }
      }
    }

    if (pondMorphing) {
      if (reduceMotion) {
        currentPond = { ...targetPond };
        currentMarine = { ...targetMarine };
        pondMorphing = false;
      } else {
        const pAlpha = 1 - Math.exp(-dt * 2.4);
        let maxPDiff = 0;
        for (const k of ['dissolvedOxygen', 'floatingCover', 'submergedBiomass', 'plantDetritus', 'underwaterLight'] as const) {
          const d = targetPond[k] - currentPond[k];
          if (Math.abs(d) > maxPDiff) maxPDiff = Math.abs(d);
          currentPond[k] += d * pAlpha;
        }
        for (const mk of [
          'temperatureC', 'pH', 'dissolvedOxygenMgL', 'salinityPsu', 'nitrateLoad',
          'turbidity', 'plasticLoad', 'carbonateSaturation', 'acousticDisturbance',
        ] as const) {
          const md = targetMarine[mk] - currentMarine[mk];
          if (Math.abs(md) > maxPDiff) maxPDiff = Math.abs(md);
          currentMarine[mk] += md * pAlpha;
        }
        if (maxPDiff <= 2.5e-4) {
          currentPond = { ...targetPond };
          currentMarine = { ...targetMarine };
          pondMorphing = false;
        }
      }
      syncWaterMaterialFromCurrentPond();
    }

    // Drifting sky clouds uniformly oriented along local sphere radial normal around the whole globe.
    for (let i = 0; i < cloudCount; i += 1) {
      const cs = cloudSeeds[i]!;
      const driftAngle = reduceMotion ? 0 : time * cs.speed;
      cloudDriftQuat.setFromAxisAngle(cloudDriftAxis, driftAngle);
      scratchDir.copy(cs.baseDir).applyQuaternion(cloudDriftQuat).normalize();
      directionToSpherePoint(
        scratchDir.x,
        scratchDir.y,
        scratchDir.z,
        terrain.sphereRadius,
        cs.altitude,
        scratchPos,
      );
      orientOnSphereDirection(scratchDir.x, scratchDir.y, scratchDir.z, cs.yaw, tmpQuat);
      dummy.position.copy(scratchPos);
      dummy.quaternion.copy(tmpQuat);
      dummy.scale.set(cs.scale * 1.35, cs.scale * 0.55, cs.scale);
      dummy.updateMatrix();
      clouds.setMatrixAt(i, dummy.matrix);
    }
    clouds.instanceMatrix.needsUpdate = true;

    const calderaBaseY = terrain.heightAt(calderaRX, calderaRZ);
    for (let i = 0; i < smokeCount; i += 1) {
      const cycle = reduceMotion ? i / smokeCount : (time * 0.16 + i / smokeCount) % 1;
      const sx = calderaRX + Math.sin(cycle * 5 + i) * (0.9 + cycle * 2.4);
      const sz = calderaRZ + Math.cos(cycle * 4 + i * 1.7) * (0.9 + cycle * 2.0);
      const sy = calderaBaseY + 0.7 + cycle * 9.5;
      terrain.spherePoint(sx, sz, sy, scratchPos);
      dummy.position.copy(scratchPos);
      dummy.rotation.set(cycle * 2, i, cycle);
      const puffScale =
        (0.45 + cycle * 1.35) *
        (1 - Math.pow(cycle, 3)) *
        THREE.MathUtils.clamp(0.6 + currentCover.lava * 6, 0.55, 1.7);
      dummy.scale.setScalar(Math.max(0.01, puffScale));
      dummy.updateMatrix();
      smokeMesh.setMatrixAt(i, dummy.matrix);
    }
    smokeMesh.instanceMatrix.needsUpdate = true;

    if (reduceMotion) {
      waterMat.opacity = waterVisuals.baseOpacity;
      lavaMat.emissiveIntensity = 0.55;
      return;
    }

    waterWaveTime.value = time;
    waterMat.opacity = waterVisuals.baseOpacity + Math.sin(time * 1.3) * 0.025;
    lavaMat.emissiveIntensity =
      (0.56 + Math.sin(time * 2.9) * 0.18 + Math.cos(time * 5.1) * 0.07) *
      THREE.MathUtils.clamp(0.75 + currentCover.lava * 4.5, 0.7, 1.75);
    if (viewAnchorSet) publishViewCaps();
  };

  let viewAx = 0;
  let viewAy = 1;
  let viewAz = 0;
  let viewAnchorSet = false;
  const publishViewCaps = () => {
    for (const publish of capPublishers) publish(viewAx, viewAy, viewAz);
    mountainFormations.publishCap(viewAx, viewAy, viewAz);
  };
  const setViewAnchor = (ux: number, uy: number, uz: number) => {
    const len = Math.hypot(ux, uy, uz) || 1;
    viewAx = ux / len;
    viewAy = uy / len;
    viewAz = uz / len;
    viewAnchorSet = true;
    publishViewCaps();
  };

  const getWaterVisualState = (): WaterVisualState => ({
    clarity: waterVisuals.clarity,
    opacity: waterMat.opacity,
    roughness: waterMat.roughness,
    tintHex: waterMat.color.getHex(),
    seaTintHex: seaTint.value.getHex(),
  });

  const dispose = () => {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geometries.add(obj.geometry);
        const mat = obj.material;
        if (Array.isArray(mat)) mat.forEach((m) => materials.add(m));
        else materials.add(mat);
      }
    });
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    group.clear();
  };

  return {
    group,
    terrain,
    applyLandCover,
    applyPondState,
    getWaterVisualState,
    setViewAnchor,
    update,
    dispose,
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
