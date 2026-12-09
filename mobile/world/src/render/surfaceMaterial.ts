import * as THREE from 'three';

import type { BiomeType } from '../sim/types';
import { Palette, WORLD } from './palette';
import { fbm3D } from './sphereMath';
import { SURFACE_NOISE_SIZE, buildSurfaceNoise } from './surfaceNoise';

/**
 * Ground and water surface shading.
 *
 * Cover is decided per facet on the CPU and never by the shader. Each vertex
 * carries the mean colour and the mean cover of the facets around it, so both
 * are continuous across the sphere. The fragment shader turns that into
 * terrain: it breaks each border up with noise, gives turf, soil, sand, rock
 * and snow their own detail, bares rock on steep ground with scree at its
 * foot, and shades the waterline from each fragment's elevation.
 *
 * Fragment cost is bounded on purpose: two reads of one small noise cube,
 * no loops, no discard, no extra pass and no geometry. The lighting model is
 * Lambert, which has no specular lobe to evaluate for matte ground.
 */

/** Per-vertex cover channels. Bare soil is whatever the four leave over. */
export const COVER_CHANNELS = ['turf', 'sand', 'rock', 'snow'] as const;

const COVER_BY_BIOME: Record<BiomeType, readonly [turf: number, sand: number, rock: number, snow: number]> = {
  grass: [1, 0, 0, 0],
  flower_meadow: [1, 0, 0, 0],
  forest: [0.85, 0, 0, 0],
  dirt: [0, 0, 0, 0],
  shore: [0, 1, 0, 0],
  coastal_shelf: [0, 1, 0, 0],
  coral_reef: [0, 1, 0, 0],
  kelp_forest: [0, 1, 0, 0],
  open_ocean: [0, 1, 0, 0],
  water_shallow: [0, 1, 0, 0],
  water_deep: [0, 1, 0, 0],
  mountain: [0, 0, 1, 0],
  lava: [0, 0, 1, 0],
  // Snow lies on rock, and only the snow cover carries it.
  snow_peak: [0, 0, 0, 1],
};

/** Writes the cover channels of one facet at `out[offset..offset + 3]`. */
export function writeCoverMaterial(biome: BiomeType, out: Float32Array, offset: number): void {
  const cover = COVER_BY_BIOME[biome];
  out[offset] = cover[0];
  out[offset + 1] = cover[1];
  out[offset + 2] = cover[2];
  out[offset + 3] = cover[3];
}

/**
 * Mean of a per-facet value over the facets that meet at each vertex.
 * The result is shared by every facet around the vertex, so it has no seams.
 */
export function createVertexMean(
  cornerToUnique: Uint32Array,
  uniqueCount: number,
  faceCount: number,
  itemSize: number,
): (faceValues: Float32Array) => Float32Array {
  const mean = new Float32Array(uniqueCount * itemSize);
  const invValence = new Float32Array(uniqueCount);
  for (let i = 0; i < faceCount * 3; i += 1) invValence[cornerToUnique[i]!]! += 1;
  for (let u = 0; u < uniqueCount; u += 1) invValence[u] = invValence[u]! > 0 ? 1 / invValence[u]! : 0;

  return (faceValues) => {
    mean.fill(0);
    for (let f = 0; f < faceCount; f += 1) {
      const src = f * itemSize;
      for (let c = 0; c < 3; c += 1) {
        const dst = cornerToUnique[f * 3 + c]! * itemSize;
        for (let k = 0; k < itemSize; k += 1) mean[dst + k]! += faceValues[src + k]!;
      }
    }
    for (let u = 0; u < uniqueCount; u += 1) {
      const w = invValence[u]!;
      const dst = u * itemSize;
      for (let k = 0; k < itemSize; k += 1) mean[dst + k]! *= w;
    }
    return mean;
  };
}

type PatchableShader = { vertexShader: string; fragmentShader: string };

function glslVec3(color: THREE.Color | number): string {
  const c = typeof color === 'number' ? new THREE.Color(color) : color;
  return `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`;
}

/** A fixed rotation scaled by `frequency`, so the three noise reads do not line up. */
function glslDetailMatrix(frequency: number, x: number, y: number, z: number): string {
  const e = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z)).elements;
  const m = [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]].map((v) => (v! * frequency).toFixed(6));
  return `mat3(${m.join(', ')})`;
}

function inject(source: string, anchor: string, addition: string): string {
  if (!source.includes(anchor)) {
    throw new Error(`Surface shader anchor ${anchor} is missing from the three.js shader.`);
  }
  return source.replace(anchor, `${anchor}\n${addition}`);
}

/** World units over which each noise read repeats. Far apart, so no beat between them shows. */
export const DETAIL_PERIODS = { clump: 28.6, grain: 1.1 } as const;

/** World units across the largest patches of lusher, drier or paler ground. */
export const PATCH_SPAN = 58;

/**
 * Slow variation for one vertex, three independent channels in 0..1 centred on 0.5.
 * It depends on direction alone, so it is seamless and never moves with the ground.
 */
export function writePatchNoise(
  seed: number,
  sphereRadius: number,
  ux: number,
  uy: number,
  uz: number,
  out: Uint8Array,
  offset: number,
): void {
  const f = sphereRadius / PATCH_SPAN;
  for (let k = 0; k < 3; k += 1) {
    const v = fbm3D(ux * f + k * 19.7, uy * f - k * 7.3, uz * f + k * 3.1, seed + 4099 + k * 131, 3);
    out[offset + k] = Math.min(255, Math.max(0, Math.round((0.5 + (v - 0.5) * 1.45) * 255)));
  }
}

const REEF_SEA = 0x38a8ad;
/**
 * Colour of water over a deep bed. Deep water is darker than the shallows but
 * stays blue, so that under moonlight it still reads as water.
 */
export const DEEP_SEA = 0x1e5f91;
export const DEEP_FRESH = 0x24627e;

/** The plain colour each cover channel is drawn with on the CPU, used to tell the covers apart at a border. */
const PLAIN = {
  soil: new THREE.Color(Palette.earth).lerp(new THREE.Color(Palette.ash), 0.4),
  turf: new THREE.Color(Palette.meadow),
  sand: new THREE.Color(Palette.sand),
  rock: new THREE.Color(Palette.rock),
  snow: new THREE.Color(Palette.snowShadow),
};

const GROUND_VERTEX_PARS = /* glsl */ `
attribute vec4 aCover;
attribute vec3 aPatch;
varying vec4 vCover;
varying vec2 vSurface;
varying vec3 vPatch;
varying vec3 vDetailClump;
varying vec3 vDetailGrain;
`;

function groundVertexMain(sphereRadius: number): string {
  const r = sphereRadius.toFixed(2);
  return /* glsl */ `
  {
    vec3 fromCentre = vec3(position.x, position.y + ${r}, position.z);
    float reach = length(fromCentre);
    // x: height above the waterline. y: 0 on level ground, 1 on a vertical face.
    vSurface = vec2(reach - ${(sphereRadius + WORLD.waterLevel).toFixed(2)}, 1.0 - dot(normalize(normal), fromCentre / reach));
    vCover = aCover;
    vPatch = aPatch;
    vDetailClump = ${glslDetailMatrix(1 / DETAIL_PERIODS.clump, 0.7, 1.9, 0.4)} * fromCentre;
    vDetailGrain = ${glslDetailMatrix(1 / DETAIL_PERIODS.grain, 2.1, 0.5, 1.3)} * fromCentre;
  }`;
}

const GROUND_FRAGMENT_PARS = /* glsl */ `
uniform highp sampler3D uSurfaceNoise;
varying vec4 vCover;
varying vec2 vSurface;
varying vec3 vPatch;
varying vec3 vDetailClump;
varying vec3 vDetailGrain;

#define LUMA vec3(0.2126, 0.7152, 0.0722)

// Turns a soft 0..1 share into a broken edge. Leaves 0 and 1 alone.
float surfaceEdge(float share, float noise) {
  return smoothstep(0.42, 0.58, share + (noise - 0.5) * 5.6 * share * (1.0 - share));
}

// 1 where a cover holds the ground outright, 0 where it only shares it.
float surfaceOwns(float share) {
  return smoothstep(0.45, 0.9, share);
}
`;

const GROUND_FRAGMENT_COLOR = /* glsl */ `
  float surfaceHeight;
  {
    // Noise reads: r soft, g ridged, b cellular, a speckle. Each is bent by the slower one before it,
    // so no tile repeats. The slowest, patchN, changes little across a facet and comes from the vertices.
    vec3 patchN = vPatch;
    vec4 clumpN = texture(uSurfaceNoise, vDetailClump + (patchN - 0.5) * 0.3);
    vec4 grainN = texture(uSurfaceNoise, vDetailGrain + (clumpN.rgb - 0.5) * 0.12);
    float elev = vSurface.x;
    float land = smoothstep(0.05, 0.35, elev);
    vec3 base = diffuseColor.rgb;

    // Where one cover owns the ground its colour is the CPU's. At a border each cover
    // keeps its own plain colour, lit or darkened as much as the CPU colour is.
    float soilShare = max(1.0 - dot(vCover, vec4(1.0)), 0.0);
    vec3 plain = soilShare * PLAIN_SOIL + vCover.x * PLAIN_TURF + vCover.y * PLAIN_SAND + vCover.z * PLAIN_ROCK + vCover.w * PLAIN_SNOW;
    float tone = clamp(dot(base, LUMA) / max(dot(plain, LUMA), 0.02), 0.3, 1.7);

    vec3 soil = mix(PLAIN_SOIL * clamp(tone, 0.55, 1.4), base, surfaceOwns(soilShare)) * (0.8 + 0.3 * grainN.r + 0.1 * clumpN.r);
    float cracks = smoothstep(0.64, 0.9, grainN.g);
    soil *= 1.0 - 0.28 * cracks;
    soil *= 1.0 + 0.25 * smoothstep(0.7, 0.86, grainN.b);
    float soilH = 0.02 * grainN.r - 0.012 * cracks + 0.012 * grainN.b;

    vec3 sand = mix(PLAIN_SAND * clamp(tone, 0.72, 1.3), base, surfaceOwns(vCover.y)) * (0.91 + 0.12 * grainN.a + 0.06 * clumpN.r);
    float sandH = 0.035 * clumpN.g + 0.004 * grainN.a;

    vec3 turf = mix(PLAIN_TURF * tone, base, surfaceOwns(vCover.x)) * (0.86 + 0.28 * clumpN.r);
    turf = mix(turf, turf * vec3(1.2, 1.06, 0.7), smoothstep(0.5, 0.74, patchN.r) * 0.5);
    turf = mix(turf, turf * vec3(0.8, 0.93, 0.83), smoothstep(0.5, 0.26, patchN.r) * 0.5);
    turf *= (0.8 + 0.4 * grainN.a) * (0.9 + 0.2 * grainN.r);
    float worn = smoothstep(0.33, 0.2, clumpN.a * 0.6 + grainN.r * 0.4);
    turf = mix(turf, soil, worn * 0.4);
    float turfH = 0.03 * clumpN.r + 0.022 * grainN.a + 0.012 * grainN.b - 0.012 * worn;

    float strata = clumpN.g;
    float fissure = smoothstep(0.6, 0.9, grainN.g);
    float rockShade = (1.02 + 0.6 * strata + 0.12 * patchN.g) * (1.0 - 0.3 * fissure);
    vec3 rock = mix(PLAIN_ROCK * clamp(tone, 0.6, 1.5), base, surfaceOwns(vCover.z)) * rockShade;
    float rockH = 0.3 * strata + 0.014 * grainN.g;

    vec3 snow = mix(PLAIN_SNOW * clamp(tone, 0.8, 1.2), base, surfaceOwns(vCover.w)) * (0.96 + 0.08 * clumpN.r);
    snow = mix(snow, snow * vec3(0.84, 0.91, 1.0), smoothstep(0.56, 0.3, clumpN.r) * 0.5);
    float snowH = 0.16 * clumpN.r + 0.003 * grainN.a;

    // Lay the covers over each other, each edge broken by noise.
    float below = soilShare;
    float edgeN = clumpN.r * 0.6 + clumpN.a * 0.4;
    vec3 ground = soil;
    float height = soilH;
    float share = surfaceEdge(vCover.y / max(vCover.y + below, 0.0001), edgeN);
    ground = mix(ground, sand, share);
    height = mix(height, sandH, share);
    below += vCover.y;
    share = surfaceEdge(vCover.x / max(vCover.x + below, 0.0001), clumpN.r * 0.75 + clumpN.a * 0.25);
    ground = mix(ground, turf, share);
    height = mix(height, turfH + 0.05, share);
    below += vCover.x;
    float alpine = vCover.z + vCover.w;
    float rockShare = alpine / max(alpine + below, 0.0001);
    share = surfaceEdge(rockShare, 1.0 - edgeN);
    // Scree gathers in a belt at the foot of the rock.
    float apron = surfaceEdge(min(rockShare * 1.9, 1.0), grainN.r * 0.5 + clumpN.a * 0.5) * (1.0 - share);
    vec3 screeColor = PLAIN_SCREE * clamp(tone, 0.6, 1.3) * (0.74 + 0.5 * grainN.b) * (0.92 + 0.16 * clumpN.a);
    float screeH = 0.02 * grainN.b + 0.1 * clumpN.g;
    ground = mix(ground, screeColor, apron * 0.85);
    height = mix(height, screeH, apron * 0.85);
    ground = mix(ground, rock, share);
    height = mix(height, rockH, share);

    // Steep ground sheds its cover: scree first, then bare rock.
    float steep = vSurface.y + (clumpN.r - 0.5) * 0.08 + (grainN.r - 0.5) * 0.03;
    float crag = smoothstep(CRAG_FROM, CRAG_TO, steep) * land;
    float scree = smoothstep(SCREE_FROM, SCREE_TO, steep) * (1.0 - crag) * land;
    ground = mix(ground, screeColor, scree * 0.75);
    height = mix(height, screeH, scree * 0.75);
    ground = mix(ground, PLAIN_CRAG * clamp(tone, 0.6, 1.5) * rockShade, crag);
    height = mix(height, rockH, crag);

    // Snow settles where the cover is snow: deeper with height, thinner on steep faces.
    float settle = vCover.w + (edgeN - 0.5) * 5.6 * vCover.w * (1.0 - vCover.w);
    settle += (elev - 8.0) * 0.08 * vCover.w * (1.0 - vCover.w) - smoothstep(CRAG_FROM + 0.02, CRAG_TO + 0.1, steep) * 0.9;
    float snowShare = smoothstep(0.42, 0.58, settle) * step(0.004, vCover.w);
    ground = mix(ground, snow, snowShare);
    height = mix(height, snowH + 0.2, snowShare);

    // Shoreline: damp ground above the water, a broken foam fringe on it, the bed fading with depth.
    float wet = 1.0 - smoothstep(0.0, SHORE_WET_BAND, elev + (clumpN.r - 0.5) * 0.16);
    ground *= 1.0 - wet * 0.28;
    ground = mix(ground, SHORE_DEEP, clamp(elev * -0.2, 0.0, 1.0) * 0.55);
    float foam = 1.0 - smoothstep(0.0, 0.11, abs(elev - 0.05 + (grainN.r - 0.5) * 0.08 + (clumpN.a - 0.5) * 0.08));
    ground = mix(ground, SHORE_FOAM, foam * 0.3);

    diffuseColor.rgb = ground;
    surfaceHeight = height * clamp(1.0 + elev * 0.5, 0.25, 1.0);
  }
`;

/** Lights the detail: the surface normal leans with the slope of the detail height. */
const GROUND_FRAGMENT_NORMAL = /* glsl */ `
  {
    vec3 surfaceAt = -vViewPosition;
    vec3 acrossX = dFdx(surfaceAt);
    vec3 acrossY = dFdy(surfaceAt);
    vec3 r1 = cross(acrossY, normal);
    vec3 r2 = cross(normal, acrossX);
    float det = dot(acrossX, r1);
    vec3 lean = sign(det) * (dFdx(surfaceHeight) * r1 + dFdy(surfaceHeight) * r2);
    normal = normalize(abs(det) * normal - lean);
  }
`;

/** Height above the waterline, in world units, over which ground reads as damp. */
export const SHORE_WET_BAND = 0.5;

/** Vertex steepness (0 level, 1 vertical) at which scree and then bare rock take over. */
export const STEEP_BANDS = { screeFrom: 0.05, screeTo: 0.12, cragFrom: 0.12, cragTo: 0.24 } as const;

function groundDefines(): string {
  const f = (n: number) => n.toFixed(3);
  return [
    `#define PLAIN_SOIL ${glslVec3(PLAIN.soil)}`,
    `#define PLAIN_TURF ${glslVec3(PLAIN.turf)}`,
    `#define PLAIN_SAND ${glslVec3(PLAIN.sand)}`,
    `#define PLAIN_ROCK ${glslVec3(PLAIN.rock)}`,
    `#define PLAIN_SNOW ${glslVec3(PLAIN.snow)}`,
    `#define PLAIN_SCREE ${glslVec3(Palette.mountainSlate)}`,
    `#define PLAIN_CRAG ${glslVec3(Palette.cliffRock)}`,
    `#define SHORE_DEEP ${glslVec3(Palette.deep)}`,
    `#define SHORE_FOAM ${glslVec3(Palette.waterFoam)}`,
    `#define SHORE_WET_BAND ${f(SHORE_WET_BAND)}`,
    `#define SCREE_FROM ${f(STEEP_BANDS.screeFrom)}`,
    `#define SCREE_TO ${f(STEEP_BANDS.screeTo)}`,
    `#define CRAG_FROM ${f(STEEP_BANDS.cragFrom)}`,
    `#define CRAG_TO ${f(STEEP_BANDS.cragTo)}`,
  ].join('\n');
}

export function patchGroundShader(shader: PatchableShader, sphereRadius: number): void {
  shader.vertexShader = inject(shader.vertexShader, '#include <common>', GROUND_VERTEX_PARS);
  shader.vertexShader = inject(shader.vertexShader, '#include <begin_vertex>', groundVertexMain(sphereRadius));
  shader.fragmentShader = inject(
    shader.fragmentShader,
    '#include <common>',
    `${groundDefines()}\n${GROUND_FRAGMENT_PARS}`,
  );
  shader.fragmentShader = inject(shader.fragmentShader, '#include <color_fragment>', GROUND_FRAGMENT_COLOR);
  shader.fragmentShader = inject(shader.fragmentShader, '#include <normal_fragment_maps>', GROUND_FRAGMENT_NORMAL);
}

/**
 * Share of the key light's glint the water keeps. At full strength the sun's
 * highlight is a white disc across the middle of the sea and the moon's a pale
 * patch in a corner of the screen; at this share it is a sheen over blue water.
 */
export const WATER_GLINT = 0.2;

/**
 * Water: colour, foam and opacity follow the interpolated depth of the bed under
 * each fragment. `aWater` is (depth below the waterline, 1 for sea / 0 for fresh water).
 * Fresh water takes the material's colour as its tint and the sea takes `uSeaTint`,
 * so the state of the pond does not colour the ocean.
 */
export function patchWaterShader(shader: PatchableShader): void {
  shader.vertexShader = inject(
    shader.vertexShader,
    '#include <common>',
    'attribute vec2 aWater;\nvarying vec2 vWater;',
  );
  shader.vertexShader = inject(shader.vertexShader, '#include <begin_vertex>', 'vWater = aWater;');
  shader.fragmentShader = inject(
    shader.fragmentShader,
    '#include <common>',
    'varying vec2 vWater;\nuniform vec3 uSeaTint;',
  );
  shader.fragmentShader = inject(
    shader.fragmentShader,
    '#include <color_fragment>',
    `{
      float d = vWater.x;
      vec3 shallow = mix(${glslVec3(Palette.waterShallow)}, ${glslVec3(REEF_SEA)}, vWater.y);
      vec3 deep = mix(${glslVec3(DEEP_FRESH)}, ${glslVec3(DEEP_SEA)}, vWater.y);
      vec3 ramp = mix(shallow, ${glslVec3(Palette.water)}, smoothstep(0.35, 1.8, d));
      ramp = mix(ramp, deep, smoothstep(1.8, 4.8, d));
      diffuseColor.rgb = ramp * mix(diffuseColor.rgb, uSeaTint, vWater.y);
      diffuseColor.rgb = mix(diffuseColor.rgb, ${glslVec3(Palette.waterFoam)}, (1.0 - smoothstep(0.0, 0.3, d)) * 0.35);
      diffuseColor.a *= 0.1 + 0.9 * smoothstep(0.0, 1.5, d);
    }`,
  );
  shader.fragmentShader = inject(
    shader.fragmentShader,
    '#include <lights_fragment_end>',
    `reflectedLight.directSpecular *= ${WATER_GLINT.toFixed(2)};`,
  );
}

function createNoiseTexture(): THREE.Data3DTexture {
  const size = SURFACE_NOISE_SIZE;
  const texture = new THREE.Data3DTexture(buildSurfaceNoise(size), size, size, size);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.wrapR = THREE.RepeatWrapping;
  // One mip level per read, not a blend of two: half the texel fetches, and in noise the step between levels does not show.
  texture.minFilter = THREE.LinearMipmapNearestFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Matte ground. Expects `color`, `normal` and `aCover` per vertex, all continuous across the surface. */
export function createGroundMaterial(sphereRadius: number): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  // Built on first use: only a renderer needs the noise, and it takes a moment to generate.
  let noise: THREE.Data3DTexture | null = null;
  material.onBeforeCompile = (shader) => {
    noise ??= createNoiseTexture();
    shader.uniforms.uSurfaceNoise = { value: noise };
    patchGroundShader(shader, sphereRadius);
  };
  material.customProgramCacheKey = () => `ecobite-ground-surface-${sphereRadius}`;
  material.addEventListener('dispose', () => {
    noise?.dispose();
    noise = null;
  });
  return material;
}
