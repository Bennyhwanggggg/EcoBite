import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import type { TerrainGrid } from '../sim/types';
import { Palette, RENDER_HORIZONTAL_SCALE, WORLD } from './palette';
import type { LandCoverFractions } from './simAdapter';
import { createTerrainField, type TerrainField } from './terrain';

export type BiomeSystem = {
  group: THREE.Group;
  terrain: TerrainField;
  applyLandCover: (cover: LandCoverFractions, simTerrain?: TerrainGrid) => void;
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

  // --- 4. Multi-Tier Pine Trees, Broadleaf Trees & Dead Snags ---
  const pineTrunkGeo = new THREE.CylinderGeometry(0.11, 0.2, 1.05, 5);
  pineTrunkGeo.translate(0, 0.52, 0);

  const tier1 = new THREE.ConeGeometry(0.88, 1.35, 6);
  tier1.translate(0, 1.45, 0);
  const tier2 = new THREE.ConeGeometry(0.68, 1.18, 6);
  tier2.translate(0, 2.2, 0);
  const tier3 = new THREE.ConeGeometry(0.46, 0.96, 6);
  tier3.translate(0, 2.86, 0);
  const pineCanopyGeo = mergeGeometries([tier1, tier2, tier3])!;
  tier1.dispose();
  tier2.dispose();
  tier3.dispose();

  const trunkMat = new THREE.MeshStandardMaterial({
    color: Palette.trunk,
    flatShading: true,
    roughness: 0.92,
  });
  const pineCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    flatShading: true,
    roughness: 0.86,
  });

  const broadTrunkGeo = new THREE.CylinderGeometry(0.12, 0.22, 1.25, 5);
  broadTrunkGeo.translate(0, 0.62, 0);

  const lobeA = new THREE.IcosahedronGeometry(0.78, 0);
  lobeA.translate(0, 1.75, 0);
  const lobeB = new THREE.IcosahedronGeometry(0.56, 0);
  lobeB.translate(0.42, 1.55, 0.22);
  const lobeC = new THREE.IcosahedronGeometry(0.52, 0);
  lobeC.translate(-0.38, 1.62, -0.2);
  const broadCrownGeo = mergeGeometries([lobeA, lobeB, lobeC])!;
  lobeA.dispose();
  lobeB.dispose();
  lobeC.dispose();

  const broadCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    flatShading: true,
    roughness: 0.84,
  });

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

  const pinePlacements: PropPlacement[] = [];
  const broadPlacements: PropPlacement[] = [];
  const deadPlacements: PropPlacement[] = [];
  const grassPlacements: PropPlacement[] = [];
  const flowerPlacements: PropPlacement[] = [];
  const reedPlacements: PropPlacement[] = [];
  const rockPlacements: PropPlacement[] = [];

  for (let i = 0; i < 850; i += 1) {
    const rad = Math.sqrt(rng()) * (extent - 8);
    const ang = rng() * Math.PI * 2;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    // Keep foreground preview corridor open so meadow/cove animals read clearly.
    if (Math.hypot(x - 1.5, z - 5) < 5.5) continue;

    const s = terrain.sample(x, z);
    if (s.height < 0.35 || s.slope > 0.62 || s.biome === 'snow_peak') continue;

    if ((s.biome === 'dirt' || (s.biome === 'lava' && s.lavaIntensity < 0.18)) && deadPlacements.length < 34) {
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
      continue;
    }

    if (s.biome === 'lava' || s.lavaIntensity > 0.08) continue;

    if ((s.biome === 'forest' || s.biome === 'mountain' || s.treeDensity > 0.18) && pinePlacements.length < 185) {
      pinePlacements.push({
        x,
        z,
        baseY: s.height - 0.06,
        scale: 0.76 + rng() * 0.68,
        rotY: rng() * Math.PI * 2,
        tiltX: 0,
        tiltZ: 0,
        priority: rng(),
      });
    } else if (
      (s.biome === 'forest' || s.biome === 'flower_meadow' || (s.biome === 'grass' && rng() < 0.3)) &&
      s.height < 4.8 &&
      broadPlacements.length < 84
    ) {
      broadPlacements.push({
        x,
        z,
        baseY: s.height - 0.06,
        scale: 0.74 + rng() * 0.6,
        rotY: rng() * Math.PI * 2,
        tiltX: 0,
        tiltZ: 0,
        priority: rng(),
      });
    }
  }

  for (let i = 0; i < 1200 && grassPlacements.length < 520; i += 1) {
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
      scale: 0.72 + rng() * 0.68,
      rotY: rng() * Math.PI * 2,
      tiltX: 0,
      tiltZ: 0,
      priority: rng(),
    });
  }

  for (let i = 0; i < 800 && flowerPlacements.length < 210; i += 1) {
    const rad = Math.sqrt(rng()) * (extent - 12);
    const ang = rng() * Math.PI * 2;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const s = terrain.sample(x, z);
    if (
      (s.biome !== 'flower_meadow' && s.biome !== 'grass' && s.biome !== 'forest') ||
      s.height < 0.28 ||
      s.height > 4.6
    ) {
      continue;
    }
    flowerPlacements.push({
      x,
      z,
      baseY: s.height,
      scale: 0.75 + rng() * 0.65,
      rotY: rng() * Math.PI * 2,
      tiltX: 0,
      tiltZ: 0,
      priority: rng(),
    });
  }

  for (let i = 0; i < 950 && reedPlacements.length < 130; i += 1) {
    const rad = Math.sqrt(rng()) * (extent - 10);
    const ang = rng() * Math.PI * 2;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const s = terrain.sample(x, z);
    if (s.height < -0.35 || s.height > 0.35 || s.biome === 'lava') continue;
    reedPlacements.push({
      x,
      z,
      baseY: Math.max(s.height, WORLD.waterLevel - 0.18),
      scale: 0.75 + rng() * 0.65,
      rotY: rng() * Math.PI * 2,
      tiltX: (rng() - 0.5) * 0.14,
      tiltZ: (rng() - 0.5) * 0.14,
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

  const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, trunkMat, Math.max(1, pinePlacements.length));
  const pineCanopies = new THREE.InstancedMesh(pineCanopyGeo, pineCanopyMat, Math.max(1, pinePlacements.length));
  pineTrunks.name = 'trees-trunks';
  pineCanopies.name = 'trees-canopies';

  const pineHues = [Palette.moss, Palette.pineDark, 0x357a56];
  pinePlacements.forEach((p, idx) => {
    const mat = applySphericalMatrix(p, p.baseY);
    pineTrunks.setMatrixAt(idx, mat);
    pineCanopies.setMatrixAt(idx, mat);
    cTmp.setHex(pineHues[idx % pineHues.length]!);
    cTmp.offsetHSL(0, 0, ((idx * 13) % 7 - 3) * 0.012);
    pineCanopies.setColorAt(idx, cTmp);
  });
  pineTrunks.instanceMatrix.needsUpdate = true;
  pineCanopies.instanceMatrix.needsUpdate = true;
  if (pineCanopies.instanceColor) pineCanopies.instanceColor.needsUpdate = true;
  group.add(pineTrunks, pineCanopies);

  const broadTrunks = new THREE.InstancedMesh(broadTrunkGeo, trunkMat, Math.max(1, broadPlacements.length));
  const broadCanopies = new THREE.InstancedMesh(broadCrownGeo, broadCanopyMat, Math.max(1, broadPlacements.length));
  broadTrunks.name = 'broadleaf-trunks';
  broadCanopies.name = 'broadleaf-canopies';

  const broadHues = [Palette.leaf, Palette.meadowLush, Palette.moss];
  broadPlacements.forEach((p, idx) => {
    const mat = applySphericalMatrix(p, p.baseY);
    broadTrunks.setMatrixAt(idx, mat);
    broadCanopies.setMatrixAt(idx, mat);
    cTmp.setHex(broadHues[idx % broadHues.length]!);
    cTmp.offsetHSL(0, 0, ((idx * 19) % 7 - 3) * 0.015);
    broadCanopies.setColorAt(idx, cTmp);
  });
  broadTrunks.instanceMatrix.needsUpdate = true;
  broadCanopies.instanceMatrix.needsUpdate = true;
  if (broadCanopies.instanceColor) broadCanopies.instanceColor.needsUpdate = true;
  group.add(broadTrunks, broadCanopies);

  const deadTrees = new THREE.InstancedMesh(deadTreeGeo, deadTreeMat, Math.max(1, deadPlacements.length));
  deadTrees.name = 'dead-trees';
  deadPlacements.forEach((p, idx) => {
    deadTrees.setMatrixAt(idx, applySphericalMatrix(p, p.baseY));
  });
  deadTrees.instanceMatrix.needsUpdate = true;
  group.add(deadTrees);

  // Edible Grass Tufts (3-blade cluster InstancedMesh).
  const blade1 = new THREE.ConeGeometry(0.08, 0.46, 3);
  blade1.translate(0, 0.22, 0);
  blade1.rotateZ(0.18);
  const blade2 = new THREE.ConeGeometry(0.075, 0.52, 3);
  blade2.translate(0, 0.25, 0);
  blade2.rotateZ(-0.16);
  blade2.rotateY(2.1);
  const blade3 = new THREE.ConeGeometry(0.07, 0.4, 3);
  blade3.translate(0, 0.19, 0);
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

  // Wildflowers.
  const bloomCenter = new THREE.OctahedronGeometry(0.13, 0);
  bloomCenter.translate(0, 0.28, 0);
  const bloomSide = new THREE.OctahedronGeometry(0.1, 0);
  bloomSide.translate(0.13, 0.22, 0.06);
  const flowerGeo = mergeGeometries([bloomCenter, bloomSide])!;
  bloomCenter.dispose();
  bloomSide.dispose();

  const flowerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    flatShading: true,
    roughness: 0.8,
  });
  const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, Math.max(1, flowerPlacements.length));
  flowers.name = 'flowers';
  const flowerPalette = [Palette.flowerPink, Palette.flowerYellow, Palette.flowerWhite];
  flowerPlacements.forEach((p, idx) => {
    flowers.setMatrixAt(idx, applySphericalMatrix(p, p.baseY));
    cTmp.setHex(flowerPalette[idx % flowerPalette.length]!);
    flowers.setColorAt(idx, cTmp);
  });
  flowers.instanceMatrix.needsUpdate = true;
  if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
  group.add(flowers);

  // Reeds & Boulders.
  const reedStalkA = new THREE.CylinderGeometry(0.025, 0.04, 0.95, 4);
  reedStalkA.translate(0, 0.47, 0);
  const reedStalkB = new THREE.CylinderGeometry(0.022, 0.035, 0.82, 4);
  reedStalkB.rotateZ(0.14);
  reedStalkB.translate(0.09, 0.4, 0.05);
  const reedGeo = mergeGeometries([reedStalkA, reedStalkB])!;
  reedStalkA.dispose();
  reedStalkB.dispose();

  const reedMat = new THREE.MeshStandardMaterial({
    color: Palette.reed,
    flatShading: true,
    roughness: 0.88,
  });
  const reeds = new THREE.InstancedMesh(reedGeo, reedMat, Math.max(1, reedPlacements.length));
  reeds.name = 'reeds';
  reedPlacements.forEach((p, idx) => {
    reeds.setMatrixAt(idx, applySphericalMatrix(p, p.baseY));
  });
  reeds.instanceMatrix.needsUpdate = true;
  group.add(reeds);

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
  const colBasalt = new THREE.Color(Palette.basalt);
  const colAsh = new THREE.Color(Palette.ash);
  const colLava = new THREE.Color(Palette.lavaCore);

  function rebuildTerrainSurfaceAndProps(): void {
    // 1. Update vertex elevations & per-facet biome colors from live `TerrainField`.
    for (let v = 0; v < vertCount; v += 1) {
      const vx = vertBaseXZ[v * 2]!;
      const vz = vertBaseXZ[v * 2 + 1]!;
      const h = terrain.heightAt(vx, vz);
      terrain.spherePoint(vx, vz, h, scratchPos);
      posAttr.setXYZ(v, scratchPos.x, scratchPos.y, scratchPos.z);
    }
    posAttr.needsUpdate = true;
    terrainGeo.computeVertexNormals();

    const colorAttr = terrainGeo.getAttribute('color') as THREE.BufferAttribute;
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
      const base = f * 3;
      colorAttr.setXYZ(base, cTmp.r, cTmp.g, cTmp.b);
      colorAttr.setXYZ(base + 1, cTmp.r, cTmp.g, cTmp.b);
      colorAttr.setXYZ(base + 2, cTmp.r, cTmp.g, cTmp.b);
    }
    colorAttr.needsUpdate = true;

    // 2. Rebuild molten lava fissure veins for active `lava` tiles & SW caldera.
    rebuildLavaFissures();

    // 3. Per-tile `treeDensity` drives multi-tier pines & broadleaf trees!
    const globalForestMul = THREE.MathUtils.clamp(0.55 + currentCover.forest * 1.9, 0.25, 1.35);
    pinePlacements.forEach((p, idx) => {
      const s = terrain.sample(p.x, p.z);
      const density =
        s.biome === 'lava' || s.height < 0.2
          ? 0
          : Math.max(s.treeDensity, s.biome === 'mountain' ? 0.25 : 0.12) * globalForestMul;
      if (p.priority <= density) {
        const m = applySphericalMatrix(p, s.height - 0.06, 0.78 + Math.min(0.4, density * 0.35));
        pineTrunks.setMatrixAt(idx, m);
        pineCanopies.setMatrixAt(idx, m);
      } else {
        pineTrunks.setMatrixAt(idx, hideMatrix);
        pineCanopies.setMatrixAt(idx, hideMatrix);
      }
    });
    pineTrunks.instanceMatrix.needsUpdate = true;
    pineCanopies.instanceMatrix.needsUpdate = true;

    broadPlacements.forEach((p, idx) => {
      const s = terrain.sample(p.x, p.z);
      const density =
        s.biome === 'lava' || s.height < 0.2
          ? 0
          : Math.max(s.treeDensity, s.biome === 'flower_meadow' ? 0.32 : 0.14) * globalForestMul;
      if (p.priority <= density) {
        const m = applySphericalMatrix(p, s.height - 0.06, 0.76 + Math.min(0.38, density * 0.32));
        broadTrunks.setMatrixAt(idx, m);
        broadCanopies.setMatrixAt(idx, m);
      } else {
        broadTrunks.setMatrixAt(idx, hideMatrix);
        broadCanopies.setMatrixAt(idx, hideMatrix);
      }
    });
    broadTrunks.instanceMatrix.needsUpdate = true;
    broadCanopies.instanceMatrix.needsUpdate = true;

    // 4. Dead snags appear on stressed dirt / cooled lava edges.
    const stressRatio = THREE.MathUtils.clamp(
      0.3 + (currentCover.dirt + currentCover.lava * 2.2) * 1.3,
      0.18,
      1,
    );
    deadPlacements.forEach((p, idx) => {
      const s = terrain.sample(p.x, p.z);
      const show = s.height > 0.15 && s.lavaIntensity < 0.4 && p.priority <= stressRatio;
      deadTrees.setMatrixAt(idx, show ? applySphericalMatrix(p, s.height - 0.05) : hideMatrix);
    });
    deadTrees.instanceMatrix.needsUpdate = true;

    // 5. Edible grass tufts respond directly to local `tile.grassBiomass` (visibly thinning when grazed & regrowing)!
    let meanGrass = 0;
    grassPlacements.forEach((p, idx) => {
      const s = terrain.sample(p.x, p.z);
      const localBio = s.biome === 'lava' || s.height < 0.12 ? 0 : s.grassBiomass;
      meanGrass += localBio;
      if (localBio > 0.05 && p.priority <= localBio * 1.15) {
        const bladeHeight = 0.32 + localBio * 0.88;
        grassMesh.setMatrixAt(
          idx,
          applySphericalMatrix(p, s.height - 0.02, 0.75 + localBio * 0.35, bladeHeight),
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

    // 6. Wildflower clusters scale with `flower_meadow` & local `grassBiomass`.
    const flowerGlobal = THREE.MathUtils.clamp(0.45 + currentCover.meadow * 2.4, 0.12, 1.25);
    flowerPlacements.forEach((p, idx) => {
      const s = terrain.sample(p.x, p.z);
      const bloomChance =
        s.biome === 'lava' || s.height < 0.2
          ? 0
          : (s.biome === 'flower_meadow' ? 0.95 : 0.42) * s.grassBiomass * flowerGlobal;
      flowers.setMatrixAt(
        idx,
        p.priority <= bloomChance
          ? applySphericalMatrix(p, s.height, 0.72 + Math.min(0.4, s.grassBiomass * 0.4))
          : hideMatrix,
      );
    });
    flowers.instanceMatrix.needsUpdate = true;

    terrainDirty = false;
  }

  // Initial build so first rendered frame has full terrain & flora.
  rebuildTerrainSurfaceAndProps();

  const applyLandCover = (cover: LandCoverFractions, simTerrain?: TerrainGrid) => {
    targetCover = { ...cover };
    if (simTerrain) {
      const gridChanged = terrain.setSimGrid(simTerrain);
      if (gridChanged) terrainDirty = true;
    }

    if (!hasAppliedOnce) {
      hasAppliedOnce = true;
      currentCover = { ...targetCover };
      rebuildTerrainSurfaceAndProps();
    }
  };

  let lastTime = 0;
  let refreshAccum = 0;

  const update = (time: number, reduceMotion: boolean) => {
    const dt = Math.min(Math.max(0, time - lastTime), 0.1);
    lastTime = time;

    const lerpRate = reduceMotion ? 1 : 1 - Math.exp(-dt * 1.2);
    let coverDiff = 0;
    for (const key of ['forest', 'meadow', 'dirt', 'water', 'lava'] as const) {
      const d = targetCover[key] - currentCover[key];
      coverDiff += Math.abs(d);
      currentCover[key] += d * lerpRate;
    }

    refreshAccum += dt;
    if ((terrainDirty || coverDiff > 0.008) && refreshAccum >= 0.22) {
      refreshAccum = 0;
      rebuildTerrainSurfaceAndProps();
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
      waterMat.opacity = 0.84;
      lavaMat.emissiveIntensity = 0.55;
      return;
    }

    // Crystalline water facet wave shimmer.
    const wPos = waterGeo.getAttribute('position') as THREE.BufferAttribute;
    const wVertCount = wPos.count;
    for (let v = 0; v < wVertCount; v += 1) {
      const vx = waterBaseXZ[v * 2]!;
      const vz = waterBaseXZ[v * 2 + 1]!;
      const depth = waterDepths[v]!;
      const amp = Math.min(0.065, 0.015 + depth * 0.02);
      const wave =
        Math.sin(vx * 0.42 + time * 1.85) * Math.cos(vz * 0.38 - time * 1.45) * amp;
      terrain.spherePoint(vx, vz, terrain.waterLevel + 0.02 + wave, scratchPos);
      wPos.setXYZ(v, scratchPos.x, scratchPos.y, scratchPos.z);
    }
    wPos.needsUpdate = true;

    waterMat.opacity = 0.82 + Math.sin(time * 1.3) * 0.04;
    lavaMat.emissiveIntensity =
      (0.56 + Math.sin(time * 2.9) * 0.18 + Math.cos(time * 5.1) * 0.07) *
      THREE.MathUtils.clamp(0.75 + currentCover.lava * 4.5, 0.7, 1.75);
  };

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

  return { group, terrain, applyLandCover, update, dispose };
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
