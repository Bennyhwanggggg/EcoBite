import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import type { GroundType } from '../environment/rules';
import type { BiomeType } from '../sim/types';
import { Palette } from './palette';
import {
  directionToSpherePoint,
  fibonacciSphereDirection,
  noise3D,
  orientOnSphereDirection,
  ridgedFbm3D,
} from './sphereMath';

export type MountainFormationsHandle = {
  spires: THREE.InstancedMesh;
  talus: THREE.InstancedMesh;
  syncHeights: (heightAtDir: (ux: number, uy: number, uz: number) => number, sphereRadius: number) => void;
  publishCap: (ax: number, ay: number, az: number, cos?: number) => void;
};

function smoothstep(e0: number, e1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Sculpt 3D spherical micro-relief: alpine ridgelines, talus foothills, cliffs & reef bathymetry. */
export function sculptSphericalRelief(
  ux: number, uy: number, uz: number, simElev: number, biome: BiomeType, seed: number,
): number {
  let h = simElev * 3.8;
  const shoreGuard = smoothstep(0.06, 0.36, Math.abs(simElev));
  const ridgeMain = ridgedFbm3D(ux * 16.5, uy * 16.5, uz * 16.5, seed + 409, 3);
  const ridgeSpur = ridgedFbm3D(ux * 34.0, uy * 34.0, uz * 34.0, seed + 811, 2);
  const facetMicro = noise3D(ux * 44.0, uy * 44.0, uz * 44.0, seed + 173);

  if (simElev > 0.72) {
    const foothill = smoothstep(0.72, 1.42, simElev);
    const alpine = smoothstep(1.38, 2.65, simElev);
    const spireCrest = Math.pow(Math.max(0, ridgeMain * 0.72 + ridgeSpur * 0.28), 1.35);
    const talusScree = (ridgeSpur - 0.38) * 0.85 * foothill * (1 - alpine * 0.45);
    h += (talusScree + (spireCrest - 0.24) * (1.75 + alpine * 3.35) + facetMicro * 0.22) * shoreGuard;
  } else if (simElev > 0) {
    const cliffZone = smoothstep(0.24, 0.72, simElev);
    const strata = Math.floor(simElev * 5.5) / 5.5;
    const stepped = THREE.MathUtils.lerp(simElev, strata + 0.06, cliffZone * 0.28) * 3.8;
    h = stepped + smoothstep(0.04, 0.24, simElev) * 0.14 + facetMicro * 0.32 * shoreGuard;
    if (simElev >= 0.02 && h < 0.05) h = 0.05;
  } else {
    if (biome === 'coral_reef') h += (ridgeSpur - 0.42) * 0.65 * shoreGuard;
    else if (biome === 'kelp_forest' || biome === 'coastal_shelf') h -= ridgeMain * 0.48 * shoreGuard;
    else h -= (ridgeMain * 0.62 + Math.max(0, -simElev - 1.2) * 0.45) * shoreGuard;
    if (simElev <= -0.02 && h > -0.05) h = -0.05;
  }
  return h;
}

const C = {
  snow: new THREE.Color(Palette.snow),
  snowShade: new THREE.Color(Palette.snowShadow),
  glacier: new THREE.Color(0xe3eff7),
  slate: new THREE.Color(Palette.mountainSlate),
  cliff: new THREE.Color(Palette.cliffRock),
  rock: new THREE.Color(Palette.rock),
  highland: new THREE.Color(Palette.highland),
  forest: new THREE.Color(Palette.moss),
  pine: new THREE.Color(Palette.pineDark),
  meadow: new THREE.Color(Palette.meadow),
  meadowLush: new THREE.Color(Palette.meadowLush),
  dry: new THREE.Color(Palette.earth),
  sand: new THREE.Color(Palette.sand),
  sandWet: new THREE.Color(Palette.sandWet),
  seabed: new THREE.Color(0x4c777e),
  shelf: new THREE.Color(0x78bbb4),
  reef: new THREE.Color(0xa2cabe),
  kelp: new THREE.Color(0x335f59),
  abyss: new THREE.Color(0x1b4254),
  basalt: new THREE.Color(Palette.basalt),
  ash: new THREE.Color(Palette.ash),
  lava: new THREE.Color(Palette.lavaCore),
  mud: new THREE.Color(0x7b6850),
  shingle: new THREE.Color(0x8f8a80),
  scrub: new THREE.Color(0x8f9160),
};

/** Slope- and altitude-aware low-poly facet color with alpine snowcaps & exposed granite cliffs. */
export function computeSculptedFacetColor(
  biome: BiomeType, height: number, grassBiomass: number, treeDensity: number,
  lavaIntensity: number, facetSteepness: number, jitter: number, out: THREE.Color,
  ground?: GroundType,
): THREE.Color {
  switch (biome) {
    case 'snow_peak': {
      const snowCap = smoothstep(8.1, 11.8, height);
      out.copy(C.snowShade).lerp(C.snow, snowCap).lerp(C.glacier, (1 - snowCap) * 0.35);
      out.lerp(C.slate, smoothstep(0.54, 0.78, facetSteepness) * 0.72);
      break;
    }
    case 'mountain': {
      if (ground === 'basalt') {
        out.copy(C.basalt).lerp(C.ash, 0.3);
        break;
      }
      // Snow belongs to the snow cover alone. Alpine rock stays rock-coloured however tall it
      // is, so the belt between a snowfield and the land below it reads as a belt.
      const snowDust =
        ground === undefined
          ? smoothstep(7.4, 8.7, height) * (1 - smoothstep(0.32, 0.58, facetSteepness))
          : 0;
      out.copy(C.rock).lerp(C.highland, (1 - smoothstep(3.8, 5.8, height)) * 0.45);
      out.lerp(C.cliff, smoothstep(0.35, 0.7, facetSteepness));
      out.lerp(C.slate, smoothstep(4.6, 8.6, height) * 0.68).lerp(C.snowShade, snowDust * 0.65);
      if (ground === 'scree') out.lerp(C.ash, 0.18);
      break;
    }
    case 'forest':
      out.copy(C.forest).lerp(C.pine, treeDensity * 0.38).lerp(C.dry, Math.max(0, 0.5 - treeDensity) * 0.68);
      break;
    case 'flower_meadow':
      out.copy(C.meadowLush).lerp(C.dry, (1 - grassBiomass) * 0.55);
      break;
    case 'grass':
      if (ground === 'pioneer_scrub') {
        // Thin young soil: olive tussock over ash, not lawn.
        out.copy(C.scrub).lerp(C.ash, 0.22).lerp(C.meadow, grassBiomass * 0.3);
        break;
      }
      out.copy(C.meadow).lerp(C.meadowLush, grassBiomass * 0.58).lerp(C.dry, (1 - grassBiomass) * 0.58);
      if (facetSteepness > 0.46) out.lerp(C.cliff, (facetSteepness - 0.46) * 1.2);
      break;
    case 'shore':
      if (ground === 'mud') out.copy(C.mud).lerp(C.sandWet, height < 0.22 ? 0.15 : 0.4);
      else if (ground === 'shingle') out.copy(C.shingle).lerp(C.sandWet, 0.3);
      else out.copy(height < 0.22 ? C.sandWet : C.sand);
      break;
    case 'coastal_shelf':
      out.copy(C.sand).lerp(C.shelf, smoothstep(0, -1.8, height));
      break;
    case 'coral_reef':
      out.copy(C.reef).lerp(C.shelf, (1 - grassBiomass) * 0.45);
      break;
    case 'kelp_forest':
      out.copy(C.kelp).lerp(C.seabed, (1 - grassBiomass) * 0.4);
      break;
    case 'open_ocean':
      out.copy(C.seabed).lerp(C.abyss, smoothstep(-1.5, -6.0, height));
      break;
    case 'water_shallow':
    case 'water_deep':
      out.copy(C.sand).lerp(C.seabed, smoothstep(0, -2.5, height));
      break;
    case 'dirt':
      if (ground === 'basalt') out.copy(C.basalt).lerp(C.ash, 0.3);
      else if (ground === 'ash_scree') out.copy(C.ash).lerp(C.dry, 0.22);
      else out.copy(C.dry).lerp(C.ash, 0.3);
      break;
    case 'lava':
      out.copy(C.basalt).lerp(C.ash, 0.2).lerp(C.lava, smoothstep(0.46, 0.85, lavaIntensity) * 0.88);
      break;
  }
  return out.offsetHSL(0, 0, jitter);
}

function paintGeoColors(geo: THREE.BufferGeometry, topHex: number, baseHex: number, splitY: number): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  if (nonIdx !== geo) geo.dispose();
  const pos = nonIdx.getAttribute('position') as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const top = new THREE.Color(topHex), base = new THREE.Color(baseHex), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    tmp.copy(base).lerp(top, smoothstep(splitY - 0.25, splitY + 0.35, pos.getY(i)));
    cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
  }
  nonIdx.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  nonIdx.computeVertexNormals();
  return nonIdx;
}

/** Instanced sculpted low-poly rocky crags/spires & talus scree clusters across the 360° sphere. */
export function createMountainFormations(
  seed: number,
  sphereRadius: number,
  sampleDir: (ux: number, uy: number, uz: number) => { height: number; biome: BiomeType; slope: number },
): MountainFormationsHandle {
  const p0 = new THREE.ConeGeometry(1.15, 3.1, 5); p0.translate(0, 1.35, 0);
  const p1 = new THREE.ConeGeometry(0.82, 2.0, 4); p1.rotateZ(0.22); p1.translate(0.62, 0.82, 0.18);
  const p2 = new THREE.ConeGeometry(0.74, 1.75, 5); p2.rotateZ(-0.26); p2.translate(-0.55, 0.72, -0.22);
  const spireGeo = paintGeoColors(mergeGeometries([p0, p1, p2])!, Palette.snow, Palette.cliffRock, 1.75);
  p0.dispose(); p1.dispose(); p2.dispose();

  const b0 = new THREE.DodecahedronGeometry(0.62, 0); b0.scale(1.15, 0.65, 0.95); b0.translate(0, 0.22, 0);
  const b1 = new THREE.DodecahedronGeometry(0.46, 0); b1.scale(0.95, 0.58, 1.1); b1.translate(0.52, 0.16, 0.26);
  const talusGeo = paintGeoColors(mergeGeometries([b0, b1])!, Palette.mountainSlate, Palette.rock, 0.35);
  b0.dispose(); b1.dispose();

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0.03 });
  type Anchor = { ux: number; uy: number; uz: number; scale: number; yMul: number; yaw: number };
  const spireAnchors: Anchor[] = [], talusAnchors: Anchor[] = [];
  const probeVec = new THREE.Vector3();
  const probes = 4600;
  const phase = (seed % 97) * 0.13;

  for (let i = 0; i < probes; i += 1) {
    fibonacciSphereDirection(i, probes, phase, probeVec);
    const ux = probeVec.x, uy = probeVec.y, uz = probeVec.z;
    const s = sampleDir(ux, uy, uz);
    const hHash = Math.abs(Math.sin(i * 12.9898 + seed * 0.017) * 43758.5453) % 1;
    if ((s.biome === 'snow_peak' || (s.biome === 'mountain' && s.height > 6.0)) && spireAnchors.length < 340 && hHash < 0.72) {
      spireAnchors.push({ ux, uy, uz, scale: 0.85 + hHash * 0.85, yMul: s.biome === 'snow_peak' ? 1.32 : 0.96, yaw: hHash * Math.PI * 2 });
    } else if ((s.biome === 'mountain' || (s.height > 2.6 && s.slope > 0.36 && s.biome !== 'lava' && s.biome !== 'snow_peak')) && talusAnchors.length < 420 && hHash < 0.58) {
      talusAnchors.push({ ux, uy, uz, scale: 0.7 + hHash * 0.75, yMul: 0.82, yaw: hHash * Math.PI * 2 });
    }
  }

  const spires = new THREE.InstancedMesh(spireGeo, mat, Math.max(1, spireAnchors.length));
  spires.name = 'mountain-spires'; spires.count = spireAnchors.length; spires.frustumCulled = false;
  const talus = new THREE.InstancedMesh(talusGeo, mat.clone(), Math.max(1, talusAnchors.length));
  talus.name = 'mountain-talus'; talus.count = talusAnchors.length; talus.frustumCulled = false;

  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3(), mtx = new THREE.Matrix4();
  const spireSaved = spireAnchors.map(() => new THREE.Matrix4());
  const talusSaved = talusAnchors.map(() => new THREE.Matrix4());
  const syncSet = (
    mesh: THREE.InstancedMesh,
    list: Anchor[],
    saved: THREE.Matrix4[],
    sink: number,
    heightAtDir: (ux: number, uy: number, uz: number) => number,
    radius: number,
  ) => {
    mesh.count = Math.max(1, list.length);
    for (let i = 0; i < list.length; i += 1) {
      const a = list[i]!;
      directionToSpherePoint(a.ux, a.uy, a.uz, radius, heightAtDir(a.ux, a.uy, a.uz) - sink, pos);
      orientOnSphereDirection(a.ux, a.uy, a.uz, a.yaw, quat);
      const matrix = mtx.compose(pos, quat, scl.set(a.scale, a.scale * a.yMul, a.scale));
      saved[i]!.copy(matrix);
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  const syncHeights = (heightAtDir: (ux: number, uy: number, uz: number) => number, radius: number) => {
    syncSet(spires, spireAnchors, spireSaved, 0.38, heightAtDir, radius);
    syncSet(talus, talusAnchors, talusSaved, 0.15, heightAtDir, radius);
  };
  const publishCap = (ax: number, ay: number, az: number, cos = 0.62) => {
    const compact = (mesh: THREE.InstancedMesh, list: Anchor[], saved: THREE.Matrix4[]) => {
      let n = 0;
      for (let i = 0; i < list.length; i += 1) {
        const a = list[i]!;
        if (a.ux * ax + a.uy * ay + a.uz * az < cos) continue;
        mesh.setMatrixAt(n, saved[i]!);
        n += 1;
      }
      mesh.count = Math.max(1, n);
      mesh.instanceMatrix.needsUpdate = true;
    };
    compact(spires, spireAnchors, spireSaved);
    compact(talus, talusAnchors, talusSaved);
  };
  syncHeights((ux, uy, uz) => sampleDir(ux, uy, uz).height, sphereRadius);
  return { spires, talus, syncHeights, publishCap };
}
