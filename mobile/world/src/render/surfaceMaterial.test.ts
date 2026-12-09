import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { createSession } from '../sim';
import { createBiome } from './biome';
import { landCoverToFractions } from './simAdapter';
import { buildClosedIcosphereTopology } from './sphereMath';
import {
  SURFACE_CORNER_BLEND,
  createCornerColorBlend,
  patchGroundShader,
  patchWaterShader,
} from './surfaceMaterial';
import { createTerrainField } from './terrain';

function facetColors(faceCount: number, pick: (face: number) => [number, number, number]): Float32Array {
  const colors = new Float32Array(faceCount * 3);
  for (let f = 0; f < faceCount; f += 1) colors.set(pick(f), f * 3);
  return colors;
}

function blendedCorners(
  ico: ReturnType<typeof buildClosedIcosphereTopology>,
  colors: Float32Array,
  blend?: number,
): Float32Array {
  const blender = createCornerColorBlend(ico.cornerToUnique, ico.uniqueCount, ico.faceCount, blend);
  const out = new Float32Array(ico.faceCount * 9);
  blender.accumulate(colors);
  for (let f = 0; f < ico.faceCount; f += 1) blender.write(colors, f, out, f * 9);
  return out;
}

describe('surface corner colour blend', () => {
  const ico = buildClosedIcosphereTopology(6);

  it('leaves a single-cover region exactly as it was', () => {
    const out = blendedCorners(ico, facetColors(ico.faceCount, () => [0.2, 0.5, 0.1]));
    for (let i = 0; i < out.length; i += 3) {
      expect(out[i]).toBeCloseTo(0.2, 6);
      expect(out[i + 1]).toBeCloseTo(0.5, 6);
      expect(out[i + 2]).toBeCloseTo(0.1, 6);
    }
  });

  it('meets without a step at every vertex of the closed sphere when fully blended', () => {
    const colors = facetColors(ico.faceCount, (f) => [(f * 37) % 11 / 11, (f * 17) % 7 / 7, (f * 5) % 13 / 13]);
    const out = blendedCorners(ico, colors, 1);
    const seen = new Map<number, [number, number, number]>();
    for (let corner = 0; corner < ico.faceCount * 3; corner += 1) {
      const unique = ico.cornerToUnique[corner]!;
      const here: [number, number, number] = [out[corner * 3]!, out[corner * 3 + 1]!, out[corner * 3 + 2]!];
      const first = seen.get(unique);
      if (!first) {
        seen.set(unique, here);
        continue;
      }
      for (let c = 0; c < 3; c += 1) expect(here[c]).toBeCloseTo(first[c]!, 6);
    }
    expect(seen.size).toBe(ico.uniqueCount);
  });

  it('keeps each facet closer to its own colour than to its neighbours, and never overshoots them', () => {
    const odd = 123;
    const out = blendedCorners(ico, facetColors(ico.faceCount, (f) => (f === odd ? [1, 1, 1] : [0, 0, 0])));
    for (let c = 0; c < 3; c += 1) {
      const corner = out[odd * 9 + c * 3]!;
      expect(corner).toBeGreaterThan(0.5);
      expect(corner).toBeLessThan(1);
    }
    for (const value of out) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
  });

  it('is linear, so a colour part-way through an ecology change blends to part-way', () => {
    const from = facetColors(ico.faceCount, (f) => [(f % 5) / 5, 0.3, (f % 3) / 3]);
    const to = facetColors(ico.faceCount, (f) => [0.9, (f % 7) / 7, 0.1]);
    const mid = from.map((v, i) => v + (to[i]! - v) * 0.25);
    const a = blendedCorners(ico, from);
    const b = blendedCorners(ico, to);
    const m = blendedCorners(ico, mid);
    for (let i = 0; i < m.length; i += 97) expect(m[i]).toBeCloseTo(a[i]! + (b[i]! - a[i]!) * 0.25, 5);
  });
});

describe('surface shader patches', () => {
  const count = (source: string, needle: RegExp) => (source.match(needle) ?? []).length;
  const costly = /texture2D\s*\(|texture\s*\(|\bdiscard\b|\bfor\s*\(|\bwhile\s*\(/g;

  it('shades the ground waterline from elevation without a texture read, loop or discard', () => {
    const base = THREE.ShaderLib.lambert;
    const shader = { vertexShader: base.vertexShader, fragmentShader: base.fragmentShader };
    patchGroundShader(shader, 264);
    expect(shader.vertexShader).toContain('vSurfaceElev = length(vec3(position.x, position.y + 264.00, position.z)) - 264.00;');
    expect(shader.fragmentShader).toContain('varying float vSurfaceElev;');
    expect(shader.fragmentShader.indexOf('float swash')).toBeGreaterThan(
      shader.fragmentShader.indexOf('#include <color_fragment>'),
    );
    expect(count(shader.fragmentShader, costly)).toBe(count(base.fragmentShader, costly));
  });

  it('shades water from the depth attribute without a texture read, loop or discard', () => {
    const base = THREE.ShaderLib.standard;
    const shader = { vertexShader: base.vertexShader, fragmentShader: base.fragmentShader };
    patchWaterShader(shader);
    expect(shader.vertexShader).toContain('attribute vec2 aWater;');
    expect(shader.vertexShader).toContain('vWater = aWater;');
    expect(shader.fragmentShader).toContain('diffuseColor.a *=');
    expect(count(shader.fragmentShader, costly)).toBe(count(base.fragmentShader, costly));
  });

  it('fails loudly if a three.js upgrade removes an injection point', () => {
    expect(() => patchGroundShader({ vertexShader: 'void main() {}', fragmentShader: 'void main() {}' }, 264)).toThrow(
      /anchor/,
    );
  });
});

describe('drawn surface', () => {
  const session = createSession(20261128);
  const terrain = createTerrainField(session.worldSeed, session.state.terrain);
  const biome = createBiome(session.worldSeed, terrain);
  biome.applyLandCover(landCoverToFractions(session.state.landCover), session.state.terrain, undefined, {
    immediate: true,
  });

  const master = biome.group.getObjectByName('terrain') as THREE.Mesh;
  const cells = biome.group.children.filter((child) => child.name.startsWith('terrain-cell-')) as THREE.Mesh[];
  const waterMaster = biome.group.getObjectByName('water') as THREE.Mesh;
  const waterCells = biome.group.children.filter((child) => child.name.startsWith('water-cell-')) as THREE.Mesh[];

  const vertexCount = (meshes: THREE.Mesh[]) =>
    meshes.reduce((sum, mesh) => sum + mesh.geometry.getAttribute('position').count, 0);

  /** Largest colour step between facet corners that share a position, over a sample of positions. */
  function largestSteps(meshes: THREE.Mesh[]): Map<string, number> {
    const byPosition = new Map<string, number[][]>();
    for (const mesh of meshes) {
      const pos = mesh.geometry.getAttribute('position');
      const col = mesh.geometry.getAttribute('color');
      for (let i = 0; i < pos.count; i += 1) {
        const key = `${Math.round(pos.getX(i) * 100)},${Math.round(pos.getY(i) * 100)},${Math.round(pos.getZ(i) * 100)}`;
        const list = byPosition.get(key) ?? [];
        list.push([col.getX(i), col.getY(i), col.getZ(i)]);
        byPosition.set(key, list);
      }
    }
    const steps = new Map<string, number>();
    for (const [key, corners] of byPosition) {
      let step = 0;
      for (const a of corners) {
        for (const b of corners) {
          step = Math.max(step, Math.abs(a[0]! - b[0]!), Math.abs(a[1]! - b[1]!), Math.abs(a[2]! - b[2]!));
        }
      }
      steps.set(key, step);
    }
    return steps;
  }

  function expectStepsSoftened(): void {
    const flat = largestSteps([master]);
    const drawn = largestSteps(cells);
    expect(drawn.size).toBe(flat.size);
    let compared = 0;
    for (const [key, flatStep] of flat) {
      const drawnStep = drawn.get(key);
      expect(drawnStep).toBeDefined();
      expect(drawnStep!).toBeCloseTo(flatStep * (1 - SURFACE_CORNER_BLEND), 4);
      if (flatStep > 0.05) compared += 1;
    }
    expect(compared).toBeGreaterThan(1000);
  }

  it('adds no triangles to the ground or the water', () => {
    expect(vertexCount(cells)).toBe(master.geometry.getAttribute('position').count);
    expect(vertexCount(cells)).toBe(58320 * 3);
    expect(vertexCount(waterCells)).toBe(waterMaster.geometry.getAttribute('position').count);
  });

  it('draws the ground matte and flat shaded, with no per-vertex normals to upload', () => {
    for (const cell of cells) {
      const material = cell.material as THREE.MeshLambertMaterial;
      expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
      expect(material.flatShading).toBe(true);
      expect(material.vertexColors).toBe(true);
      expect(cell.geometry.getAttribute('normal')).toBeUndefined();
    }
  });

  it('softens every colour step between neighbouring facets by the blend, everywhere on the sphere', () => {
    // Above 0 the borders soften; below 1 each facet still reads as a facet.
    expect(SURFACE_CORNER_BLEND).toBeGreaterThan(0);
    expect(SURFACE_CORNER_BLEND).toBeLessThan(1);
    expectStepsSoftened();
  });

  it('keeps the softened steps in step with the master surface while cover changes gradually', () => {
    const drawnColors = () =>
      cells.map((cell) => Float32Array.from(cell.geometry.getAttribute('color').array as Float32Array));
    const largestChange = (from: Float32Array[], to: Float32Array[]) => {
      let largest = 0;
      from.forEach((colors, n) => {
        for (let i = 0; i < colors.length; i += 1) largest = Math.max(largest, Math.abs(colors[i]! - to[n]![i]!));
      });
      return largest;
    };

    const before = drawnColors();
    const tiles = session.state.terrain.tiles.map((tile) =>
      tile.biome === 'forest' || tile.biome === 'flower_meadow'
        ? { ...tile, biome: 'dirt' as const, elevation: tile.elevation + 0.45, grassBiomass: 0.04, treeDensity: 0 }
        : tile,
    );
    biome.applyLandCover(landCoverToFractions(session.state.landCover), { ...session.state.terrain, tiles });
    biome.update(1, false);
    biome.update(1.05, false);
    const partWay = drawnColors();
    expectStepsSoftened();

    biome.update(1.1, true);
    const arrived = drawnColors();
    expectStepsSoftened();

    const whole = largestChange(before, arrived);
    expect(whole).toBeGreaterThan(0.02);
    expect(largestChange(before, partWay)).toBeGreaterThan(0);
    expect(largestChange(before, partWay)).toBeLessThan(whole * 0.5);
  });

  it('gives every water corner its bed depth and a sea or fresh-water flag', () => {
    expect(waterCells.length).toBeGreaterThan(0);
    let submerged = 0;
    let total = 0;
    for (const cell of waterCells) {
      const water = cell.geometry.getAttribute('aWater');
      expect(water.itemSize).toBe(2);
      expect(water.count).toBe(cell.geometry.getAttribute('position').count);
      for (let i = 0; i < water.count; i += 1) {
        expect(Number.isFinite(water.getX(i))).toBe(true);
        expect([0, 1]).toContain(water.getY(i));
        if (water.getX(i) > 0) submerged += 1;
        total += 1;
      }
    }
    expect(submerged / total).toBeGreaterThan(0.5);
  });
});
