import * as THREE from 'three';

import { Palette, WORLD } from './palette';

/**
 * Ground and water surface shading.
 *
 * Cover is decided per facet on the CPU. Each facet corner leans toward the
 * average of the facets that meet there, so the GPU's own interpolation
 * blends neighbouring covers per pixel. The waterline is shaded from each
 * fragment's elevation, so it follows the water and not the facet edges.
 *
 * Fragment cost is bounded on purpose: no texture reads, no noise, no loops,
 * no discard, no extra pass, and no geometry. The ground uses the Lambert
 * model, which has no specular lobe to evaluate for a matte surface.
 */

/**
 * How far a facet corner moves toward the average of the facets around it.
 * 0 is one flat colour per facet; 1 is fully smooth colour, which loses the faceted look.
 */
export const SURFACE_CORNER_BLEND = 0.55;

/** Height above the waterline, in world units, over which ground reads as wet. */
export const SHORE_WET_BAND = 0.42;

const REEF_SEA = 0x38a8ad;
const ABYSS_SEA = 0x164158;

export type CornerColorBlend = {
  /** Per-vertex mean of the facet colours around it. Call before `write`. */
  accumulate: (faceColors: Float32Array) => void;
  /** Writes the three blended corner colours of `face` at `out[offset..offset + 8]`. */
  write: (faceColors: Float32Array, face: number, out: Float32Array, offset: number) => void;
};

export function createCornerColorBlend(
  cornerToUnique: Uint32Array,
  uniqueCount: number,
  faceCount: number,
  blend = SURFACE_CORNER_BLEND,
): CornerColorBlend {
  const mean = new Float32Array(uniqueCount * 3);
  const invValence = new Float32Array(uniqueCount);
  for (let i = 0; i < faceCount * 3; i += 1) invValence[cornerToUnique[i]!]! += 1;
  for (let u = 0; u < uniqueCount; u += 1) invValence[u] = invValence[u]! > 0 ? 1 / invValence[u]! : 0;

  return {
    accumulate(faceColors) {
      mean.fill(0);
      for (let f = 0; f < faceCount; f += 1) {
        const f3 = f * 3;
        const r = faceColors[f3]!, g = faceColors[f3 + 1]!, b = faceColors[f3 + 2]!;
        for (let c = 0; c < 3; c += 1) {
          const u3 = cornerToUnique[f3 + c]! * 3;
          mean[u3] += r; mean[u3 + 1] += g; mean[u3 + 2] += b;
        }
      }
      for (let u = 0; u < uniqueCount; u += 1) {
        const w = invValence[u]!;
        const u3 = u * 3;
        mean[u3] *= w; mean[u3 + 1] *= w; mean[u3 + 2] *= w;
      }
    },
    write(faceColors, face, out, offset) {
      const f3 = face * 3;
      const r = faceColors[f3]!, g = faceColors[f3 + 1]!, b = faceColors[f3 + 2]!;
      for (let c = 0; c < 3; c += 1) {
        const u3 = cornerToUnique[f3 + c]! * 3;
        const o = offset + c * 3;
        out[o] = r + (mean[u3]! - r) * blend;
        out[o + 1] = g + (mean[u3 + 1]! - g) * blend;
        out[o + 2] = b + (mean[u3 + 2]! - b) * blend;
      }
    },
  };
}

type PatchableShader = { vertexShader: string; fragmentShader: string };

function glslVec3(hex: number): string {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`;
}

function inject(source: string, anchor: string, addition: string): string {
  if (!source.includes(anchor)) {
    throw new Error(`Surface shader anchor ${anchor} is missing from the three.js shader.`);
  }
  return source.replace(anchor, `${anchor}\n${addition}`);
}

/** Elevation above the waterline for a vertex of the globe, whose centre sits `sphereRadius` below the origin. */
function elevationGlsl(sphereRadius: number): string {
  const r = sphereRadius.toFixed(2);
  return `length(vec3(position.x, position.y + ${r}, position.z)) - ${(sphereRadius + WORLD.waterLevel).toFixed(2)}`;
}

/**
 * Ground: wet band above the waterline, a thin swash line on it, and the bed
 * darkening with depth below it. All three follow the fragment's elevation.
 */
export function patchGroundShader(shader: PatchableShader, sphereRadius: number): void {
  shader.vertexShader = inject(shader.vertexShader, '#include <common>', 'varying float vSurfaceElev;');
  shader.vertexShader = inject(
    shader.vertexShader,
    '#include <begin_vertex>',
    `vSurfaceElev = ${elevationGlsl(sphereRadius)};`,
  );
  shader.fragmentShader = inject(shader.fragmentShader, '#include <common>', 'varying float vSurfaceElev;');
  shader.fragmentShader = inject(
    shader.fragmentShader,
    '#include <color_fragment>',
    `{
      float wet = 1.0 - smoothstep(0.0, ${SHORE_WET_BAND.toFixed(2)}, vSurfaceElev);
      float depth = clamp(vSurfaceElev * -0.2, 0.0, 1.0);
      float hair = clamp(fwidth(vSurfaceElev) * 2.0, 0.01, 0.07);
      float swash = 1.0 - smoothstep(hair, hair * 2.0, abs(vSurfaceElev - 0.07));
      diffuseColor.rgb *= 1.0 - wet * 0.3;
      diffuseColor.rgb = mix(diffuseColor.rgb, ${glslVec3(Palette.deep)}, depth * 0.55);
      diffuseColor.rgb = mix(diffuseColor.rgb, ${glslVec3(Palette.waterFoam)}, swash * 0.4);
    }`,
  );
}

/**
 * Water: colour and opacity follow the interpolated depth of the bed under
 * each fragment. `aWater` is (depth below the waterline, 1 for sea / 0 for fresh water).
 */
export function patchWaterShader(shader: PatchableShader): void {
  shader.vertexShader = inject(
    shader.vertexShader,
    '#include <common>',
    'attribute vec2 aWater;\nvarying vec2 vWater;',
  );
  shader.vertexShader = inject(shader.vertexShader, '#include <begin_vertex>', 'vWater = aWater;');
  shader.fragmentShader = inject(shader.fragmentShader, '#include <common>', 'varying vec2 vWater;');
  shader.fragmentShader = inject(
    shader.fragmentShader,
    '#include <color_fragment>',
    `{
      float d = vWater.x;
      vec3 shallow = mix(${glslVec3(Palette.waterShallow)}, ${glslVec3(REEF_SEA)}, vWater.y);
      vec3 deep = mix(${glslVec3(Palette.deep)}, ${glslVec3(ABYSS_SEA)}, vWater.y);
      vec3 ramp = mix(shallow, ${glslVec3(Palette.water)}, smoothstep(0.35, 1.8, d));
      ramp = mix(ramp, deep, smoothstep(1.8, 4.8, d));
      diffuseColor.rgb *= ramp;
      diffuseColor.a *= 0.2 + 0.8 * smoothstep(0.0, 0.9, d);
    }`,
  );
}

/** Matte faceted ground. The colour attribute carries the blended corner colours. */
export function createGroundMaterial(sphereRadius: number): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  material.onBeforeCompile = (shader) => patchGroundShader(shader, sphereRadius);
  material.customProgramCacheKey = () => `ecobite-ground-surface-${sphereRadius}`;
  return material;
}
