import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { DEFAULT_POND_WATER_STATE } from '../sim/flora';
import { DEFAULT_MARINE_WATER_STATE } from '../sim/marineWater';
import type { MarineWaterState, PondWaterState, TerrainGrid } from '../sim/types';
import { Palette, RENDER_HORIZONTAL_SCALE, WORLD } from './palette';
import type { LandCoverFractions } from './simAdapter';
import { createTerrainField, type TerrainField } from './terrain';

export type WaterVisualState = {
  clarity: number;
  opacity: number;
  roughness: number;
  tintHex: number;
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
  applyPondState: (
    pondState?: PondWaterState,
    options?: { immediate?: boolean; marineState?: MarineWaterState },
  ) => void;
  getWaterVisualState: () => WaterVisualState;
  update: (time: number, reduceMotion: boolean) => void;
  dispose: () => void;
};

type PropPlacement = {
  x: number;
  z: number;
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

/**
 * Rich spherical low-poly terrain & biome props driven directly by `session.state.terrain`:
 * - Faceted displaced mountain ranges (rocky granite cliffs + snow caps)
 * - Rolling forest hills (multi-tier pine + broadleaf + dead snag trees scaled by `tile.treeDensity`)
 * - Flower meadows + edible grass tufts that visibly thin/regrow per tile (`tile.grassBiomass`)
 * - Sandy shores + crystalline translucent animated water (`water_shallow` turquoise -> `water_deep` sapphire)
 * - Glowing cracked volcanic caldera & dynamic `lava` tiles + rising low-poly smoke/ember plumes
 */
export function createBiome(seed = 20261128, existingTerrain?: TerrainField): BiomeSystem {
  const terrain =
    existingTerrain ?? createTerrainField(seed, undefined, WORLD.sphereRadius, WORLD.worldRadius);
  const group = new THREE.Group();
  group.name = 'biome';

  const rng = mulberry32(seed);
  const scratchPos = new THREE.Vector3();
  const scratchNormal = new THREE.Vector3();
  const upAxis = new THREE.Vector3(0, 1, 0);
  const dummy = new THREE.Object3D();
  const tmpQuat = new THREE.Quaternion();
  const spinQuat = new THREE.Quaternion();
  const hideMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  // --- 1. Faceted Non-Indexed Spherical Terrain Mesh (1 draw call) ---
  const gridSegs = 104;
  const extent = terrain.worldRadius;
  const basePlane = new THREE.PlaneGeometry(extent * 2, extent * 2, gridSegs, gridSegs);
  basePlane.rotateX(-Math.PI / 2);
  const terrainGeo = basePlane.toNonIndexed();
  basePlane.dispose();

  const posAttr = terrainGeo.getAttribute('position') as THREE.BufferAttribute;
  const vertCount = posAttr.count;
  const vertBaseXZ = new Float32Array(vertCount * 2);
  const colorArray = new Float32Array(vertCount * 3);

  const faceCount = vertCount / 3;
  const faceMeta = new Array<{
    cx: number;
    cz: number;
    jitter: number;
  }>(faceCount);

  for (let f = 0; f < faceCount; f += 1) {
    const i0 = f * 3;
    let cx = 0;
    let cz = 0;
    for (let k = 0; k < 3; k += 1) {
      const vi = i0 + k;
      const vx = posAttr.getX(vi);
      const vz = posAttr.getZ(vi);
      vertBaseXZ[vi * 2] = vx;
      vertBaseXZ[vi * 2 + 1] = vz;
      cx += vx / 3;
      cz += vz / 3;
    }
    faceMeta[f] = {
      cx,
      cz,
      jitter: (rng() - 0.5) * 0.08,
    };
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colorArray, 3));

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.9,
    metalness: 0.03,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.name = 'terrain';
  group.add(terrainMesh);

  // --- 2. Translucent Crystalline Faceted Water Surface (1 draw call) ---
  const waterSegs = 72;
  const waterPlane = new THREE.PlaneGeometry(extent * 1.85, extent * 1.85, waterSegs, waterSegs);
  waterPlane.rotateX(-Math.PI / 2);

  const wpPos = waterPlane.getAttribute('position') as THREE.BufferAttribute;
  const wpIndex = waterPlane.getIndex()!;
  const waterPositions: number[] = [];
  const waterBaseXZ: number[] = [];
  const waterColors: number[] = [];
  const waterDepths: number[] = [];

  const cFoam = new THREE.Color(Palette.waterFoam);
  const cShallow = new THREE.Color(Palette.waterShallow);
  const cMid = new THREE.Color(Palette.water);
  const cDeep = new THREE.Color(Palette.deep);
  const cTmp = new THREE.Color();

  for (let t = 0; t < wpIndex.count; t += 3) {
    const ia = wpIndex.getX(t);
    const ib = wpIndex.getX(t + 1);
    const ic = wpIndex.getX(t + 2);

    const ax = wpPos.getX(ia);
    const az = wpPos.getZ(ia);
    const bx = wpPos.getX(ib);
    const bz = wpPos.getZ(ib);
    const cx = wpPos.getX(ic);
    const cz = wpPos.getZ(ic);

    const ha = terrain.heightAt(ax, az);
    const hb = terrain.heightAt(bx, bz);
    const hc = terrain.heightAt(cx, cz);
    // Include shallow margin so dynamic water-level shifts stay covered cleanly.
    if (Math.min(ha, hb, hc) > WORLD.waterLevel + 0.95) continue;

    const avgDepth = Math.max(0, WORLD.waterLevel - (ha + hb + hc) / 3);
    const facetTint = (rng() - 0.5) * 0.06;

    if (avgDepth < 0.35) {
      cTmp.copy(cFoam).lerp(cShallow, avgDepth / 0.35);
    } else if (avgDepth < 1.65) {
      cTmp.copy(cShallow).lerp(cMid, (avgDepth - 0.35) / 1.3);
    } else {
      cTmp.copy(cMid).lerp(cDeep, Math.min(1, (avgDepth - 1.65) / 2.4));
    }
    cTmp.offsetHSL(0, 0, facetTint);

    const coords: [number, number][] = [
      [ax, az],
      [bx, bz],
      [cx, cz],
    ];
    for (const [vx, vz] of coords) {
      terrain.spherePoint(vx, vz, WORLD.waterLevel + 0.02, scratchPos);
      waterPositions.push(scratchPos.x, scratchPos.y, scratchPos.z);
      waterBaseXZ.push(vx, vz);
      waterColors.push(cTmp.r, cTmp.g, cTmp.b);
      waterDepths.push(avgDepth);
    }
  }
  waterPlane.dispose();

  const waterGeo = new THREE.BufferGeometry();
  waterGeo.setAttribute('position', new THREE.Float32BufferAttribute(waterPositions, 3));
  waterGeo.setAttribute('color', new THREE.Float32BufferAttribute(waterColors, 3));
  waterGeo.computeVertexNormals();

  const waterMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    transparent: true,
    opacity: 0.84,
    roughness: 0.24,
    metalness: 0.08,
    depthWrite: false,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.name = 'water';
  waterMesh.renderOrder = 2;
  group.add(waterMesh);

  // --- 3. Glowing Volcanic Caldera & Dynamic Lava Fissure Mesh (1 draw call) ---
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
  group.add(lavaMesh);

  const cLavaEdge = new THREE.Color(Palette.lava);
  const cLavaHot = new THREE.Color(Palette.lavaCore);

  function rebuildLavaFissures(): void {
    const lavaPositions: number[] = [];
    const lavaColors: number[] = [];
    const half = WORLD.simPatchHalfExtent;
    const lavaGrid = 44;
    const step = (half * 2) / lavaGrid;

    for (let gx = 0; gx < lavaGrid; gx += 1) {
      for (let gz = 0; gz < lavaGrid; gz += 1) {
        const x0 = -half + gx * step;
        const z0 = -half + gz * step;
        const x1 = x0 + step;
        const z1 = z0 + step;

        const mx = (x0 + x1) * 0.5;
        const mz = (z0 + z1) * 0.5;
        const s = terrain.sample(mx, mz);
        if (s.lavaIntensity < 0.44) continue;

        const glow = THREE.MathUtils.clamp((s.lavaIntensity - 0.42) * 1.9, 0.15, 1);
        cTmp.copy(cLavaEdge).lerp(cLavaHot, glow);

        const tris: [number, number][][] = [
          [
            [x0, z0],
            [x0, z1],
            [x1, z1],
          ],
          [
            [x0, z0],
            [x1, z1],
            [x1, z0],
          ],
        ];
        for (const tri of tris) {
          for (const [vx, vz] of tri) {
            const vh = terrain.heightAt(vx, vz) + 0.045;
            terrain.spherePoint(vx, vz, vh, scratchPos);
            lavaPositions.push(scratchPos.x, scratchPos.y, scratchPos.z);
            lavaColors.push(cTmp.r, cTmp.g, cTmp.b);
          }
        }
      }
    }

    lavaGeo.setAttribute('position', new THREE.Float32BufferAttribute(lavaPositions, 3));
    lavaGeo.setAttribute('color', new THREE.Float32BufferAttribute(lavaColors, 3));
    lavaGeo.computeVertexNormals();
  }

  // Volcanic smoke & ember puffs rising from the SW caldera vent (-13.5, +12.5 in sim -> -32.4, +30.0).
  const calderaRX = -13.5 * RENDER_HORIZONTAL_SCALE;
  const calderaRZ = 12.5 * RENDER_HORIZONTAL_SCALE;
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
  group.add(smokeMesh);

  // --- 4. Burned-Scar Dead Snags, Subtle Turf Blades & Boulders ---
  // (All live trees, shrubs, flowers, bamboo, reeds & aquatics render via `floraSystem.ts`.)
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

  for (let i = 0; i < 650 && deadPlacements.length < 28; i += 1) {
    const rad = Math.sqrt(rng()) * (extent - 8);
    const ang = rng() * Math.PI * 2;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (Math.hypot(x - 1.5, z - 5) < 5.5) continue;

    const s = terrain.sample(x, z);
    if (s.height < 0.35 || s.slope > 0.62 || s.biome === 'snow_peak') continue;

    if (s.biome === 'dirt' || (s.biome === 'lava' && s.lavaIntensity < 0.18)) {
      deadPlacements.push({
        x,
        z,
        baseY: s.height - 0.05,
        scale: 0.75 + rng() * 0.55,
        rotY: rng() * Math.PI * 2,
        tiltX: (rng() - 0.5) * 0.14,
        tiltZ: (rng() - 0.5) * 0.14,
        priority: rng(),
      });
    }
  }

  for (let i = 0; i < 900 && grassPlacements.length < 320; i += 1) {
    const rad = Math.sqrt(rng()) * (extent - 10);
    const ang = rng() * Math.PI * 2;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const s = terrain.sample(x, z);
    if (
      s.height < 0.18 ||
      s.height > 5.8 ||
      s.biome === 'lava' ||
      s.biome === 'snow_peak' ||
      s.slope > 0.55
    ) {
      continue;
    }
    grassPlacements.push({
      x,
      z,
      baseY: s.height - 0.02,
      scale: 0.58 + rng() * 0.45,
      rotY: rng() * Math.PI * 2,
      tiltX: 0,
      tiltZ: 0,
      priority: rng(),
    });
  }

  for (let i = 0; i < 500 && rockPlacements.length < 105; i += 1) {
    const rad = Math.sqrt(rng()) * (extent - 8);
    const ang = rng() * Math.PI * 2;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const s = terrain.sample(x, z);
    if (s.height < -0.2) continue;
    const wantRock =
      s.biome === 'mountain' ||
      s.biome === 'lava' ||
      s.biome === 'dirt' ||
      s.biome === 'shore' ||
      rng() < 0.2;
    if (!wantRock) continue;
    rockPlacements.push({
      x,
      z,
      baseY: s.height - 0.08,
      scale: 0.45 + rng() * 0.95,
      rotY: rng() * Math.PI * 2,
      tiltX: rng() * 0.6,
      tiltZ: rng() * 0.6,
      priority: rng(),
    });
  }

  function applySphericalMatrix(
    p: PropPlacement,
    liveBaseY: number,
    scaleMul = 1,
    yScaleMul = 1,
  ): THREE.Matrix4 {
    terrain.spherePoint(p.x, p.z, liveBaseY, scratchPos);
    terrain.sphereNormal(p.x, p.z, scratchNormal);
    tmpQuat.setFromUnitVectors(upAxis, scratchNormal);
    spinQuat.setFromEuler(new THREE.Euler(p.tiltX, p.rotY, p.tiltZ));
    tmpQuat.multiply(spinQuat);

    dummy.position.copy(scratchPos);
    dummy.quaternion.copy(tmpQuat);
    const s = p.scale * scaleMul;
    dummy.scale.set(s, s * yScaleMul, s);
    dummy.updateMatrix();
    return dummy.matrix;
  }

  const deadTrees = new THREE.InstancedMesh(deadTreeGeo, deadTreeMat, Math.max(1, deadPlacements.length));
  deadTrees.name = 'dead-trees';
  deadPlacements.forEach((p, idx) => {
    deadTrees.setMatrixAt(idx, applySphericalMatrix(p, p.baseY));
  });
  deadTrees.instanceMatrix.needsUpdate = true;
  group.add(deadTrees);

  // Subtle ground turf blades responding to `tile.grassBiomass`.
  const blade1 = new THREE.ConeGeometry(0.07, 0.36, 3);
  blade1.translate(0, 0.17, 0);
  blade1.rotateZ(0.18);
  const blade2 = new THREE.ConeGeometry(0.065, 0.4, 3);
  blade2.translate(0, 0.19, 0);
  blade2.rotateZ(-0.16);
  blade2.rotateY(2.1);
  const blade3 = new THREE.ConeGeometry(0.06, 0.32, 3);
  blade3.translate(0, 0.15, 0);
  blade3.rotateX(0.2);
  blade3.rotateY(-2.0);
  const grassTuftGeo = mergeGeometries([blade1, blade2, blade3])!;
  blade1.dispose();
  blade2.dispose();
  blade3.dispose();

  const grassMat = new THREE.MeshStandardMaterial({
    color: Palette.meadowLush,
    flatShading: true,
    roughness: 0.88,
  });
  const grassMesh = new THREE.InstancedMesh(grassTuftGeo, grassMat, Math.max(1, grassPlacements.length));
  grassMesh.name = 'edible-grass';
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
  rockPlacements.forEach((p, idx) => {
    rocks.setMatrixAt(idx, applySphericalMatrix(p, p.baseY, 1, 0.72));
    const s = terrain.sample(p.x, p.z);
    const hex =
      s.biome === 'lava'
        ? Palette.basalt
        : s.biome === 'mountain'
          ? Palette.mountainSlate
          : Palette.rock;
    cTmp.setHex(hex);
    cTmp.offsetHSL(0, 0, ((idx * 7) % 5 - 2) * 0.018);
    rocks.setColorAt(idx, cTmp);
  });
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  group.add(rocks);

  // Drifting Low-Poly Sky Clouds.
  const cloudLobeA = new THREE.IcosahedronGeometry(2.6, 0);
  const cloudLobeB = new THREE.IcosahedronGeometry(1.9, 0);
  cloudLobeB.translate(2.3, -0.25, 0.4);
  const cloudLobeC = new THREE.IcosahedronGeometry(1.7, 0);
  cloudLobeC.translate(-2.1, -0.35, -0.3);
  const cloudGeo = mergeGeometries([cloudLobeA, cloudLobeB, cloudLobeC])!;
  cloudLobeA.dispose();
  cloudLobeB.dispose();
  cloudLobeC.dispose();

  const cloudMat = new THREE.MeshStandardMaterial({
    color: Palette.cloud,
    emissive: new THREE.Color(0xdbeaf0),
    emissiveIntensity: 0.52,
    flatShading: true,
    roughness: 0.95,
    transparent: true,
    opacity: 0.88,
  });
  const cloudCount = 14;
  const clouds = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  clouds.name = 'clouds';
  const cloudSeeds = Array.from({ length: cloudCount }, (_, idx) => ({
    angle: (idx / cloudCount) * Math.PI * 2 + rng() * 0.4,
    radius: 34 + rng() * 48,
    altitude: 24 + rng() * 11,
    scale: 0.8 + rng() * 0.75,
    speed: 0.012 + rng() * 0.01,
  }));
  group.add(clouds);

  let currentCover: LandCoverFractions = { ...DEFAULT_COVER };
  let targetCover: LandCoverFractions = { ...DEFAULT_COVER };
  let hasAppliedOnce = false;
  let terrainDirty = true;
  let surfaceMorphing = false;

  const currentVertHeights = new Float32Array(vertCount);
  const targetVertHeights = new Float32Array(vertCount);
  const currentFaceColors = new Float32Array(faceCount * 3);
  const targetFaceColors = new Float32Array(faceCount * 3);
  const currentDeadScale = new Float32Array(deadPlacements.length);
  const targetDeadScale = new Float32Array(deadPlacements.length);
  const currentGrassBio = new Float32Array(grassPlacements.length);
  const targetGrassBio = new Float32Array(grassPlacements.length);

  const colSnow = new THREE.Color(Palette.snow);
  const colSnowShade = new THREE.Color(Palette.snowShadow);
  const colSlate = new THREE.Color(Palette.mountainSlate);
  const colCliff = new THREE.Color(Palette.cliffRock);
  const colForest = new THREE.Color(Palette.moss);
  const colMeadow = new THREE.Color(Palette.meadow);
  const colMeadowLush = new THREE.Color(Palette.meadowLush);
  const colDry = new THREE.Color(Palette.earth);
  const colSand = new THREE.Color(Palette.sand);
  const colSeabed = new THREE.Color(0x4c777e);
  const colCoastalShelf = new THREE.Color(0x78bbb4);
  const colCoralReef = new THREE.Color(0x9bc4b6);
  const colKelpBed = new THREE.Color(0x36625c);
  const colAbyss = new THREE.Color(0x1f495c);
  const colBasalt = new THREE.Color(Palette.basalt);
  const colAsh = new THREE.Color(Palette.ash);
  const colLava = new THREE.Color(Palette.lavaCore);

  function flushSurfaceBuffers(): void {
    for (let v = 0; v < vertCount; v += 1) {
      const vx = vertBaseXZ[v * 2]!;
      const vz = vertBaseXZ[v * 2 + 1]!;
      terrain.spherePoint(vx, vz, currentVertHeights[v]!, scratchPos);
      posAttr.setXYZ(v, scratchPos.x, scratchPos.y, scratchPos.z);
    }
    posAttr.needsUpdate = true;
    terrainGeo.computeVertexNormals();

    const colorAttr = terrainGeo.getAttribute('color') as THREE.BufferAttribute;
    for (let f = 0; f < faceCount; f += 1) {
      const cr = currentFaceColors[f * 3]!;
      const cg = currentFaceColors[f * 3 + 1]!;
      const cb = currentFaceColors[f * 3 + 2]!;
      const base = f * 3;
      colorAttr.setXYZ(base, cr, cg, cb);
      colorAttr.setXYZ(base + 1, cr, cg, cb);
      colorAttr.setXYZ(base + 2, cr, cg, cb);
    }
    colorAttr.needsUpdate = true;

    deadPlacements.forEach((p, idx) => {
      const ds = currentDeadScale[idx]!;
      const liveH = terrain.heightAt(p.x, p.z) - 0.05;
      deadTrees.setMatrixAt(
        idx,
        ds > 0.03 ? applySphericalMatrix(p, liveH, ds, ds) : hideMatrix,
      );
    });
    deadTrees.instanceMatrix.needsUpdate = true;

    let meanGrass = 0;
    grassPlacements.forEach((p, idx) => {
      const bio = currentGrassBio[idx]!;
      meanGrass += bio;
      if (bio > 0.05 && p.priority <= bio * 1.1) {
        const bladeHeight = 0.3 + bio * 0.72;
        const liveH = terrain.heightAt(p.x, p.z) - 0.02;
        grassMesh.setMatrixAt(
          idx,
          applySphericalMatrix(p, liveH, 0.72 + bio * 0.28, bladeHeight),
        );
      } else {
        grassMesh.setMatrixAt(idx, hideMatrix);
      }
    });
    meanGrass /= Math.max(1, grassPlacements.length);
    grassMat.color
      .setHex(Palette.grassDry)
      .lerp(colMeadowLush, THREE.MathUtils.clamp(meanGrass * 1.35, 0, 1));
    grassMesh.instanceMatrix.needsUpdate = true;
  }

  function computeTerrainTargets(snapImmediately: boolean): void {
    for (let v = 0; v < vertCount; v += 1) {
      const vx = vertBaseXZ[v * 2]!;
      const vz = vertBaseXZ[v * 2 + 1]!;
      const h = terrain.heightAt(vx, vz);
      targetVertHeights[v] = h;
      if (snapImmediately) {
        currentVertHeights[v] = h;
      }
    }

    for (let f = 0; f < faceCount; f += 1) {
      const m = faceMeta[f]!;
      const s = terrain.sample(m.cx, m.cz);
      switch (s.biome) {
        case 'snow_peak':
          cTmp.copy(colSnowShade).lerp(colSnow, smoothstep(8.4, 11.5, s.height));
          break;
        case 'mountain':
          cTmp.copy(colCliff).lerp(colSlate, smoothstep(4.8, 8.6, s.height));
          break;
        case 'forest':
          cTmp.copy(colForest).lerp(colDry, Math.max(0, 0.5 - s.treeDensity) * 0.7);
          break;
        case 'flower_meadow':
          cTmp.copy(colMeadowLush).lerp(colDry, (1 - s.grassBiomass) * 0.55);
          break;
        case 'grass':
          cTmp.copy(colMeadow).lerp(colMeadowLush, s.grassBiomass * 0.55).lerp(colDry, (1 - s.grassBiomass) * 0.6);
          break;
        case 'shore':
          cTmp.copy(colSand);
          break;
        case 'coastal_shelf':
          cTmp.copy(colSand).lerp(colCoastalShelf, smoothstep(0, -1.8, s.height));
          break;
        case 'coral_reef':
          cTmp.copy(colCoralReef).lerp(colCoastalShelf, (1 - s.grassBiomass) * 0.45);
          break;
        case 'kelp_forest':
          cTmp.copy(colKelpBed).lerp(colSeabed, (1 - s.grassBiomass) * 0.4);
          break;
        case 'open_ocean':
          cTmp.copy(colSeabed).lerp(colAbyss, smoothstep(-1.5, -5.5, s.height));
          break;
        case 'water_shallow':
        case 'water_deep':
          cTmp.copy(colSand).lerp(colSeabed, smoothstep(0, -2.5, s.height));
          break;
        case 'dirt':
          cTmp.copy(colDry).lerp(colAsh, 0.42);
          break;
        case 'lava': {
          const crackGlow = smoothstep(0.48, 0.85, s.lavaIntensity);
          cTmp.copy(colBasalt).lerp(colAsh, 0.22).lerp(colLava, crackGlow * 0.88);
          break;
        }
      }
      cTmp.offsetHSL(0, 0, m.jitter);
      targetFaceColors[f * 3] = cTmp.r;
      targetFaceColors[f * 3 + 1] = cTmp.g;
      targetFaceColors[f * 3 + 2] = cTmp.b;
      if (snapImmediately) {
        currentFaceColors[f * 3] = cTmp.r;
        currentFaceColors[f * 3 + 1] = cTmp.g;
        currentFaceColors[f * 3 + 2] = cTmp.b;
      }
    }

    rebuildLavaFissures();

    const stressRatio = THREE.MathUtils.clamp(
      0.3 + (targetCover.dirt + targetCover.lava * 2.2) * 1.3,
      0.18,
      1,
    );
    deadPlacements.forEach((p, idx) => {
      const s = terrain.sample(p.x, p.z);
      const show = s.height > 0.15 && s.lavaIntensity < 0.4 && p.priority <= stressRatio;
      targetDeadScale[idx] = show ? 1 : 0;
      if (snapImmediately) {
        currentDeadScale[idx] = targetDeadScale[idx]!;
      }
    });

    grassPlacements.forEach((p, idx) => {
      const s = terrain.sample(p.x, p.z);
      const localBio = s.biome === 'lava' || s.height < 0.12 ? 0 : s.grassBiomass;
      targetGrassBio[idx] = localBio;
      if (snapImmediately) {
        currentGrassBio[idx] = localBio;
      }
    });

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
  } {
    const oxygen = THREE.MathUtils.clamp(pond.dissolvedOxygen, 0, 1);
    const light = THREE.MathUtils.clamp(pond.underwaterLight, 0, 1);
    const cover = THREE.MathUtils.clamp(pond.floatingCover, 0, 1);
    const seaClarity = THREE.MathUtils.clamp(1 - marine.turbidity, 0, 1);

    const pondClarity = THREE.MathUtils.clamp(
      oxygen * 0.48 + light * 0.37 + (1 - cover) * 0.15,
      0,
      1,
    );
    const clarity = THREE.MathUtils.clamp(pondClarity * 0.65 + seaClarity * 0.35, 0, 1);
    const baseOpacity = THREE.MathUtils.lerp(0.92, 0.78, clarity);
    const roughness = THREE.MathUtils.lerp(0.42, 0.21, clarity);

    const eutrophicMix = THREE.MathUtils.clamp(
      cover * 0.5 + (1 - light) * 0.22 + marine.nitrateLoad * 0.22,
      0,
      0.82,
    );
    const hypoxicMix = THREE.MathUtils.clamp(
      (0.48 - oxygen) * 1.2 + Math.max(0, (4.2 - marine.dissolvedOxygenMgL) / 4.2) * 0.28,
      0,
      0.75,
    );

    const tint = colClearTint
      .clone()
      .lerp(colEutrophicTint, eutrophicMix)
      .lerp(colHypoxicTint, hypoxicMix);

    return { clarity, baseOpacity, roughness, tint };
  }

  let waterVisuals = computeWaterVisuals(currentPond, currentMarine);

  const syncWaterMaterialFromCurrentPond = () => {
    waterVisuals = computeWaterVisuals(currentPond, currentMarine);
    waterMat.color.copy(waterVisuals.tint);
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

  // Initial build so first rendered frame has full terrain & props.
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
      const gridChanged = terrain.setSimGrid(simTerrain);
      if (gridChanged || snapImmediately) terrainDirty = true;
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
  let refreshAccum = 0;
  let normalAccum = 0;

  const update = (time: number, reduceMotion: boolean) => {
    const dt = Math.min(Math.max(0, time - lastTime), 0.1);
    lastTime = time;

    const lerpRate = reduceMotion ? 1 : 1 - Math.exp(-dt * 1.6);
    let coverDiff = 0;
    for (const key of ['forest', 'meadow', 'dirt', 'water', 'lava'] as const) {
      const d = targetCover[key] - currentCover[key];
      coverDiff += Math.abs(d);
      currentCover[key] += d * lerpRate;
    }

    refreshAccum += dt;
    if ((terrainDirty || coverDiff > 0.008) && refreshAccum >= 0.2) {
      refreshAccum = 0;
      computeTerrainTargets(reduceMotion);
    }

    if (surfaceMorphing) {
      if (reduceMotion) {
        currentVertHeights.set(targetVertHeights);
        currentFaceColors.set(targetFaceColors);
        currentDeadScale.set(targetDeadScale);
        currentGrassBio.set(targetGrassBio);
        surfaceMorphing = false;
        flushSurfaceBuffers();
      } else {
        const hAlpha = 1 - Math.exp(-dt * 2.6);
        const cAlpha = 1 - Math.exp(-dt * 2.2);
        let maxDiff = 0;

        for (let v = 0; v < vertCount; v += 1) {
          const diff = targetVertHeights[v]! - currentVertHeights[v]!;
          const absD = Math.abs(diff);
          if (absD > maxDiff) maxDiff = absD;
          currentVertHeights[v] += diff * hAlpha;
          const vx = vertBaseXZ[v * 2]!;
          const vz = vertBaseXZ[v * 2 + 1]!;
          terrain.spherePoint(vx, vz, currentVertHeights[v]!, scratchPos);
          posAttr.setXYZ(v, scratchPos.x, scratchPos.y, scratchPos.z);
        }
        posAttr.needsUpdate = true;
        normalAccum += dt;
        if (normalAccum >= 0.08 || maxDiff <= 3e-4) {
          normalAccum = 0;
          terrainGeo.computeVertexNormals();
        }

        const colorAttr = terrainGeo.getAttribute('color') as THREE.BufferAttribute;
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

          colorAttr.setXYZ(idx3, nr, ng, nb);
          colorAttr.setXYZ(idx3 + 1, nr, ng, nb);
          colorAttr.setXYZ(idx3 + 2, nr, ng, nb);
        }
        colorAttr.needsUpdate = true;

        for (let i = 0; i < deadPlacements.length; i += 1) {
          const d = targetDeadScale[i]! - currentDeadScale[i]!;
          if (Math.abs(d) > maxDiff) maxDiff = Math.abs(d);
          currentDeadScale[i] += d * cAlpha;
          const p = deadPlacements[i]!;
          const ds = currentDeadScale[i]!;
          const liveH = terrain.heightAt(p.x, p.z) - 0.05;
          deadTrees.setMatrixAt(
            i,
            ds > 0.03 ? applySphericalMatrix(p, liveH, ds, ds) : hideMatrix,
          );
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
            const liveH = terrain.heightAt(p.x, p.z) - 0.02;
            grassMesh.setMatrixAt(
              i,
              applySphericalMatrix(p, liveH, 0.72 + bio * 0.28, bladeHeight),
            );
          } else {
            grassMesh.setMatrixAt(i, hideMatrix);
          }
        }
        meanGrass /= Math.max(1, grassPlacements.length);
        grassMat.color
          .setHex(Palette.grassDry)
          .lerp(colMeadowLush, THREE.MathUtils.clamp(meanGrass * 1.35, 0, 1));
        grassMesh.instanceMatrix.needsUpdate = true;

        if (maxDiff <= 2.5e-4) {
          surfaceMorphing = false;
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
        for (const k of [
          'dissolvedOxygen',
          'floatingCover',
          'submergedBiomass',
          'plantDetritus',
          'underwaterLight',
        ] as const) {
          const d = targetPond[k] - currentPond[k];
          if (Math.abs(d) > maxPDiff) maxPDiff = Math.abs(d);
          currentPond[k] += d * pAlpha;
        }
        for (const mk of [
          'temperatureC',
          'pH',
          'dissolvedOxygenMgL',
          'salinityPsu',
          'nitrateLoad',
          'turbidity',
          'plasticLoad',
          'carbonateSaturation',
          'acousticDisturbance',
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

    // Drifting sky clouds.
    for (let i = 0; i < cloudCount; i += 1) {
      const cs = cloudSeeds[i]!;
      const ang = cs.angle + (reduceMotion ? 0 : time * cs.speed);
      const cx = Math.cos(ang) * cs.radius;
      const cz = Math.sin(ang) * cs.radius;
      terrain.spherePoint(cx, cz, cs.altitude, scratchPos);
      terrain.sphereNormal(cx, cz, scratchNormal);
      tmpQuat.setFromUnitVectors(upAxis, scratchNormal);
      spinQuat.setFromAxisAngle(upAxis, ang);
      tmpQuat.multiply(spinQuat);
      dummy.position.copy(scratchPos);
      dummy.quaternion.copy(tmpQuat);
      dummy.scale.set(cs.scale * 1.35, cs.scale * 0.55, cs.scale);
      dummy.updateMatrix();
      clouds.setMatrixAt(i, dummy.matrix);
    }
    clouds.instanceMatrix.needsUpdate = true;

    // Rising volcanic smoke puffs above SW caldera.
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

    // Crystalline water facet wave shimmer (damped slightly under dense floating duckweed/pads).
    const waveCoverDamp = 1 - THREE.MathUtils.clamp(currentPond.floatingCover, 0, 1) * 0.55;
    const wPos = waterGeo.getAttribute('position') as THREE.BufferAttribute;
    const wVertCount = wPos.count;
    for (let v = 0; v < wVertCount; v += 1) {
      const vx = waterBaseXZ[v * 2]!;
      const vz = waterBaseXZ[v * 2 + 1]!;
      const depth = waterDepths[v]!;
      const amp = Math.min(0.065, 0.015 + depth * 0.02) * waveCoverDamp;
      const wave =
        Math.sin(vx * 0.42 + time * 1.85) * Math.cos(vz * 0.38 - time * 1.45) * amp;
      terrain.spherePoint(vx, vz, terrain.waterLevel + 0.02 + wave, scratchPos);
      wPos.setXYZ(v, scratchPos.x, scratchPos.y, scratchPos.z);
    }
    wPos.needsUpdate = true;

    waterMat.opacity = waterVisuals.baseOpacity + Math.sin(time * 1.3) * 0.025;
    lavaMat.emissiveIntensity =
      (0.56 + Math.sin(time * 2.9) * 0.18 + Math.cos(time * 5.1) * 0.07) *
      THREE.MathUtils.clamp(0.75 + currentCover.lava * 4.5, 0.7, 1.75);
  };

  const getWaterVisualState = (): WaterVisualState => ({
    clarity: waterVisuals.clarity,
    opacity: waterMat.opacity,
    roughness: waterMat.roughness,
    tintHex: waterMat.color.getHex(),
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
    update,
    dispose,
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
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
