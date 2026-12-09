import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { createSession } from '../sim';
import { DEFAULT_MARINE_WATER_STATE } from '../sim/marineWater';
import { BIOME_TYPES } from '../sim/types';
import { createBiome } from './biome';
import { Palette } from './palette';
import { landCoverToFractions } from './simAdapter';
import { buildClosedIcosphereTopology } from './sphereMath';
import {
  COVER_CHANNELS,
  DEEP_FRESH,
  DEEP_SEA,
  WATER_GLINT,
  createGroundMaterial,
  createVertexMean,
  patchGroundShader,
  patchWaterShader,
  writeCoverMaterial,
  writePatchNoise,
} from './surfaceMaterial';
import { buildSurfaceNoise } from './surfaceNoise';
import { createTerrainField } from './terrain';

const SNOW = COVER_CHANNELS.indexOf('snow');

describe('per-vertex mean of facet values', () => {
  const ico = buildClosedIcosphereTopology(6);

  it('leaves a single-cover region exactly as it was', () => {
    const mean = createVertexMean(ico.cornerToUnique, ico.uniqueCount, ico.faceCount, 3);
    const colors = new Float32Array(ico.faceCount * 3);
    for (let f = 0; f < ico.faceCount; f += 1) colors.set([0.2, 0.5, 0.1], f * 3);
    const out = mean(colors);
    for (let i = 0; i < out.length; i += 3) {
      expect(out[i]).toBeCloseTo(0.2, 6);
      expect(out[i + 1]).toBeCloseTo(0.5, 6);
      expect(out[i + 2]).toBeCloseTo(0.1, 6);
    }
  });

  it('spreads one odd facet only to its own three corners, and never overshoots', () => {
    const mean = createVertexMean(ico.cornerToUnique, ico.uniqueCount, ico.faceCount, 4);
    const values = new Float32Array(ico.faceCount * 4);
    const odd = 123;
    values.set([1, 1, 1, 1], odd * 4);
    const out = mean(values);
    const corners = new Set([0, 1, 2].map((c) => ico.cornerToUnique[odd * 3 + c]!));
    for (let u = 0; u < ico.uniqueCount; u += 1) {
      const v = out[u * 4 + 3]!;
      if (corners.has(u)) {
        expect(v).toBeGreaterThan(0.1);
        expect(v).toBeLessThan(0.25);
      } else {
        expect(v).toBe(0);
      }
    }
  });

  it('is linear, so a value part-way through an ecology change averages to part-way', () => {
    const mean = createVertexMean(ico.cornerToUnique, ico.uniqueCount, ico.faceCount, 3);
    const from = new Float32Array(ico.faceCount * 3).map((_, i) => (i % 5) / 5);
    const to = new Float32Array(ico.faceCount * 3).map((_, i) => (i % 7) / 7);
    const mid = from.map((v, i) => v + (to[i]! - v) * 0.25);
    const a = Float32Array.from(mean(from));
    const b = Float32Array.from(mean(to));
    const m = mean(mid);
    for (let i = 0; i < m.length; i += 37) expect(m[i]).toBeCloseTo(a[i]! + (b[i]! - a[i]!) * 0.25, 5);
  });
});

describe('cover channels', () => {
  it('gives every cover at most a whole share, and snow to the snow cover alone', () => {
    const out = new Float32Array(4);
    for (const biome of BIOME_TYPES) {
      writeCoverMaterial(biome, out, 0);
      const total = out[0]! + out[1]! + out[2]! + out[3]!;
      expect(total).toBeGreaterThanOrEqual(0);
      expect(total).toBeLessThanOrEqual(1);
      expect(out[SNOW]! > 0).toBe(biome === 'snow_peak');
    }
  });
});

describe('detail noise', () => {
  const size = 32;
  const data = buildSurfaceNoise(size, 7);
  const at = (x: number, y: number, z: number, c: number) =>
    data[((((z + size) % size) * size + ((y + size) % size)) * size + ((x + size) % size)) * 4 + c]!;

  it('is the same cube every time', () => {
    expect(buildSurfaceNoise(size, 7)).toEqual(data);
    expect(buildSurfaceNoise(size, 8)).not.toEqual(data);
  });

  it('centres every channel on one half, so distant ground falls back to its plain colour', () => {
    for (let c = 0; c < 4; c += 1) {
      let sum = 0;
      let low = 255;
      let high = 0;
      for (let i = c; i < data.length; i += 4) {
        sum += data[i]!;
        low = Math.min(low, data[i]!);
        high = Math.max(high, data[i]!);
      }
      expect(sum / (data.length / 4)).toBeGreaterThan(125.5);
      expect(sum / (data.length / 4)).toBeLessThan(129.5);
      expect(high - low).toBeGreaterThan(120);
    }
  });

  it('tiles: the step across each wrapped face is no larger than the steps inside the cube', () => {
    for (let c = 0; c < 3; c += 1) {
      let inside = 0;
      let across = 0;
      for (let a = 0; a < size; a += 1) {
        for (let b = 0; b < size; b += 1) {
          for (let k = 1; k < size; k += 1) {
            inside = Math.max(inside, Math.abs(at(k, a, b, c) - at(k - 1, a, b, c)));
          }
          across = Math.max(
            across,
            Math.abs(at(0, a, b, c) - at(-1, a, b, c)),
            Math.abs(at(a, 0, b, c) - at(a, -1, b, c)),
            Math.abs(at(a, b, 0, c) - at(a, b, -1, c)),
          );
        }
      }
      expect(across).toBeLessThanOrEqual(inside);
    }
  });
});

describe('surface shader patches', () => {
  const count = (source: string, needle: RegExp) => (source.match(needle) ?? []).length;
  const reads = /\btexture(2D)?\s*\(/g;
  const costly = /\bdiscard\b|\bfor\s*\(|\bwhile\s*\(/g;

  it('gives the ground two noise reads and no loop or discard', () => {
    const base = THREE.ShaderLib.lambert;
    const shader = { vertexShader: base.vertexShader, fragmentShader: base.fragmentShader };
    patchGroundShader(shader, 264);
    expect(shader.vertexShader).toContain('vec3 fromCentre = vec3(position.x, position.y + 264.00, position.z);');
    expect(shader.fragmentShader).toContain('uniform highp sampler3D uSurfaceNoise;');
    expect(count(shader.fragmentShader, reads) - count(base.fragmentShader, reads)).toBe(2);
    expect(count(shader.fragmentShader, costly)).toBe(count(base.fragmentShader, costly));
    expect(shader.fragmentShader.indexOf('surfaceHeight = ')).toBeLessThan(
      shader.fragmentShader.indexOf('dFdx(surfaceHeight)'),
    );
  });

  it('shades water from the depth attribute without a texture read, loop or discard', () => {
    const base = THREE.ShaderLib.standard;
    const shader = { vertexShader: base.vertexShader, fragmentShader: base.fragmentShader };
    patchWaterShader(shader);
    expect(shader.vertexShader).toContain('vWater = aWater;');
    expect(shader.fragmentShader).toContain('diffuseColor.a *=');
    expect(count(shader.fragmentShader, reads)).toBe(count(base.fragmentShader, reads));
    expect(count(shader.fragmentShader, costly)).toBe(count(base.fragmentShader, costly));
  });

  it('tints the sea from its own uniform and keeps a fifth of the key light\'s glint', () => {
    const base = THREE.ShaderLib.standard;
    const shader = { vertexShader: base.vertexShader, fragmentShader: base.fragmentShader };
    patchWaterShader(shader);
    expect(shader.fragmentShader).toContain('uniform vec3 uSeaTint;');
    expect(shader.fragmentShader).toContain('diffuseColor.rgb = ramp * mix(diffuseColor.rgb, uSeaTint, vWater.y);');
    expect(WATER_GLINT).toBe(0.2);
    const dimmed = shader.fragmentShader.indexOf('reflectedLight.directSpecular *= 0.20;');
    expect(dimmed).toBeGreaterThan(shader.fragmentShader.indexOf('#include <lights_fragment_end>'));
    expect(dimmed).toBeLessThan(shader.fragmentShader.indexOf('vec3 totalSpecular'));
  });

  it('keeps deep water blue and no darker than two fifths of mid water', () => {
    const mid = new THREE.Color(Palette.water);
    for (const hex of [DEEP_SEA, DEEP_FRESH]) {
      const deep = new THREE.Color(hex);
      expect(deep.b).toBeGreaterThan(deep.g);
      expect(deep.g).toBeGreaterThan(deep.r);
      expect(deep.b).toBeLessThan(mid.b);
      expect(deep.b).toBeGreaterThan(mid.b * 0.4);
      expect(deep.g).toBeGreaterThan(mid.g * 0.4);
    }
    expect(new THREE.Color(DEEP_SEA).b).toBeGreaterThan(new THREE.Color(DEEP_FRESH).b);
  });

  it('fails loudly if a three.js upgrade removes an injection point', () => {
    expect(() => patchGroundShader({ vertexShader: 'void main() {}', fragmentShader: 'void main() {}' }, 264)).toThrow(
      /anchor/,
    );
  });

  it('builds the noise only when a renderer asks for the program', () => {
    const material = createGroundMaterial(264);
    expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
    expect(material.flatShading).toBe(false);
    const base = THREE.ShaderLib.lambert;
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader: base.vertexShader,
      fragmentShader: base.fragmentShader,
    };
    (material.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    const noise = shader.uniforms.uSurfaceNoise!.value as THREE.Data3DTexture;
    expect(noise.image.width).toBe(64);
    expect(noise.wrapS).toBe(THREE.RepeatWrapping);
    expect(noise.wrapR).toBe(THREE.RepeatWrapping);
    expect(noise.generateMipmaps).toBe(true);
    material.dispose();
  });
});

describe('slow patch variation', () => {
  it('depends on direction alone and differs between channels', () => {
    const a = new Uint8Array(3);
    const b = new Uint8Array(3);
    writePatchNoise(42, 264, 0.6, 0.0, 0.8, a, 0);
    writePatchNoise(42, 264, 0.6, 0.0, 0.8, b, 0);
    expect(b).toEqual(a);
    let spread = 0;
    let mean = 0;
    const out = new Uint8Array(3);
    for (let i = 0; i < 400; i += 1) {
      const t = i * 0.37;
      const x = Math.cos(t) * Math.sin(i * 0.11);
      const y = Math.sin(t) * Math.sin(i * 0.11);
      const z = Math.cos(i * 0.11);
      writePatchNoise(42, 264, x, y, z, out, 0);
      spread = Math.max(spread, Math.abs(out[0]! - out[1]!));
      mean += out[0]! / 400;
    }
    expect(spread).toBeGreaterThan(40);
    expect(mean).toBeGreaterThan(105);
    expect(mean).toBeLessThan(150);
  });
});

describe('drawn surface', () => {
  const session = createSession(20261128);
  const terrain = createTerrainField(session.worldSeed, session.state.terrain);
  const biome = createBiome(session.worldSeed, terrain);
  biome.applyLandCover(landCoverToFractions(session.state.landCover), session.state.terrain, undefined, {
    immediate: true,
  });

  const ico = buildClosedIcosphereTopology(54);
  const master = biome.group.getObjectByName('terrain') as THREE.Mesh;
  const cells = biome.group.children.filter((child) => child.name.startsWith('terrain-cell-')) as THREE.Mesh[];
  const waterMaster = biome.group.getObjectByName('water') as THREE.Mesh;
  const waterCells = biome.group.children.filter((child) => child.name.startsWith('water-cell-')) as THREE.Mesh[];
  const key = (x: number, y: number, z: number) => `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;

  /** Every drawn vertex, keyed by position, with the values the shader reads there. */
  function drawnVertices(): Map<string, number[][]> {
    const byPosition = new Map<string, number[][]>();
    for (const cell of cells) {
      const g = cell.geometry;
      const pos = g.getAttribute('position');
      const col = g.getAttribute('color');
      const nrm = g.getAttribute('normal');
      const cov = g.getAttribute('aCover');
      const pat = g.getAttribute('aPatch');
      for (let i = 0; i < pos.count; i += 1) {
        const k = key(pos.getX(i), pos.getY(i), pos.getZ(i));
        const list = byPosition.get(k) ?? [];
        list.push([
          col.getX(i), col.getY(i), col.getZ(i),
          nrm.getX(i), nrm.getY(i), nrm.getZ(i),
          cov.getX(i), cov.getY(i), cov.getZ(i), cov.getW(i),
          pat.getX(i), pat.getY(i), pat.getZ(i),
        ]);
        byPosition.set(k, list);
      }
    }
    return byPosition;
  }

  it('adds no triangles to the ground or the water', () => {
    const drawn = cells.reduce((sum, cell) => sum + cell.geometry.getIndex()!.count / 3, 0);
    expect(drawn).toBe(58320);
    expect(drawn).toBe(master.geometry.getAttribute('position').count / 3);
    const water = waterCells.reduce((sum, cell) => sum + cell.geometry.getAttribute('position').count, 0);
    expect(water).toBe(waterMaster.geometry.getAttribute('position').count);
  });

  it('has no seam: wherever cells meet, colour, normal, cover and patch are identical', () => {
    const vertices = drawnVertices();
    expect(vertices.size).toBe(ico.uniqueCount);
    let shared = 0;
    for (const copies of vertices.values()) {
      if (copies.length < 2) continue;
      shared += 1;
      for (const copy of copies) {
        copy.forEach((value, n) => expect(value).toBeCloseTo(copies[0]![n]!, 6));
      }
    }
    expect(shared).toBeGreaterThan(500);
  });

  it('carries snow only on vertices of a snow facet, and keeps every share within the whole', () => {
    const snowVertex = new Set<string>();
    let snowFacets = 0;
    for (let f = 0; f < ico.faceCount; f += 1) {
      const s = terrain.sampleAtDirection(ico.faceDirs[f * 3]!, ico.faceDirs[f * 3 + 1]!, ico.faceDirs[f * 3 + 2]!);
      if (s.biome !== 'snow_peak') continue;
      snowFacets += 1;
      const pos = master.geometry.getAttribute('position');
      for (let c = 0; c < 3; c += 1) snowVertex.add(key(pos.getX(f * 3 + c), pos.getY(f * 3 + c), pos.getZ(f * 3 + c)));
    }
    expect(snowFacets).toBeGreaterThan(100);
    let snowy = 0;
    for (const [position, copies] of drawnVertices()) {
      const [turf, sand, rock, snow] = copies[0]!.slice(6, 10) as [number, number, number, number];
      expect(turf + sand + rock + snow).toBeLessThanOrEqual(1.012);
      if (snow > 0) {
        snowy += 1;
        expect(snowVertex.has(position)).toBe(true);
      }
    }
    expect(snowy).toBeGreaterThan(100);
  });

  it('eases colour and cover toward a change over frames', () => {
    const snapshot = () =>
      cells.map((cell) => ({
        color: Float32Array.from(cell.geometry.getAttribute('color').array as Float32Array),
        cover: Uint8Array.from(cell.geometry.getAttribute('aCover').array as Uint8Array),
      }));
    const largest = (from: ReturnType<typeof snapshot>, to: ReturnType<typeof snapshot>, what: 'color' | 'cover') => {
      let most = 0;
      from.forEach((cell, n) => {
        const a = cell[what];
        const b = to[n]![what];
        for (let i = 0; i < a.length; i += 1) most = Math.max(most, Math.abs(a[i]! - b[i]!));
      });
      return what === 'cover' ? most / 255 : most;
    };

    const before = snapshot();
    const tiles = session.state.terrain.tiles.map((tile) =>
      tile.biome === 'forest' || tile.biome === 'flower_meadow'
        ? { ...tile, biome: 'dirt' as const, elevation: tile.elevation + 0.45, grassBiomass: 0.04, treeDensity: 0 }
        : tile,
    );
    biome.applyLandCover(landCoverToFractions(session.state.landCover), { ...session.state.terrain, tiles });
    biome.update(1, false);
    biome.update(1.05, false);
    const partWay = snapshot();
    biome.update(1.1, true);
    const arrived = snapshot();

    for (const what of ['color', 'cover'] as const) {
      const whole = largest(before, arrived, what);
      expect(whole).toBeGreaterThan(0.02);
      expect(largest(before, partWay, what)).toBeGreaterThan(0);
      expect(largest(before, partWay, what)).toBeLessThan(whole * 0.5);
    }
  });

  it('gives every water corner its bed depth, a sea or fresh-water flag, and a normal that points straight up', () => {
    expect(waterCells.length).toBeGreaterThan(0);
    let submerged = 0;
    let total = 0;
    for (const cell of waterCells) {
      const water = cell.geometry.getAttribute('aWater');
      const pos = cell.geometry.getAttribute('position');
      const nrm = cell.geometry.getAttribute('normal');
      expect(water.count).toBe(pos.count);
      for (let i = 0; i < water.count; i += 1) {
        expect(Number.isFinite(water.getX(i))).toBe(true);
        expect([0, 1]).toContain(water.getY(i));
        if (water.getX(i) > 0) submerged += 1;
        total += 1;
        if (i % 97 === 0) {
          const up = new THREE.Vector3(pos.getX(i), pos.getY(i) + terrain.sphereRadius, pos.getZ(i)).normalize();
          expect(up.dot(new THREE.Vector3(nrm.getX(i), nrm.getY(i), nrm.getZ(i)))).toBeCloseTo(1, 4);
        }
      }
    }
    expect(submerged / total).toBeGreaterThan(0.5);
  });

  it('marks a water vertex as sea the same way in every facet around it, with both sea and fresh water present', () => {
    const flagAt = new Map<string, number>();
    let sea = 0;
    let fresh = 0;
    for (const cell of waterCells) {
      const water = cell.geometry.getAttribute('aWater');
      const pos = cell.geometry.getAttribute('position');
      for (let i = 0; i < water.count; i += 1) {
        const k = key(pos.getX(i), pos.getY(i), pos.getZ(i));
        const flag = water.getY(i);
        const seen = flagAt.get(k);
        if (seen === undefined) flagAt.set(k, flag);
        else expect(flag).toBe(seen);
        if (flag === 1) sea += 1;
        else fresh += 1;
      }
    }
    expect(sea).toBeGreaterThan(1000);
    expect(fresh).toBeGreaterThan(30);
  });

  it('colours the sea from the sea\'s state: a dead pond leaves it clear, and fouled sea water turns it', () => {
    const channels = (hex: number) => new THREE.Color(hex);
    const healthyPond = { dissolvedOxygen: 0.88, floatingCover: 0.08, underwaterLight: 0.84, submergedBiomass: 0.6, plantDetritus: 0.04 };
    const deadPond = { dissolvedOxygen: 0, floatingCover: 1, underwaterLight: 0.04, submergedBiomass: 0, plantDetritus: 0.6 };

    biome.applyPondState(healthyPond, { immediate: true, marineState: DEFAULT_MARINE_WATER_STATE });
    const healthy = biome.getWaterVisualState();
    biome.applyPondState(deadPond, { immediate: true, marineState: DEFAULT_MARINE_WATER_STATE });
    const pondDied = biome.getWaterVisualState();

    expect(pondDied.seaTintHex).toBe(healthy.seaTintHex);
    expect(pondDied.tintHex).not.toBe(healthy.tintHex);
    expect(channels(pondDied.tintHex).b).toBeLessThan(0.5);
    const clearSea = channels(healthy.seaTintHex);
    expect(Math.min(clearSea.r, clearSea.g, clearSea.b)).toBeGreaterThan(0.75);

    biome.applyPondState(healthyPond, {
      immediate: true,
      marineState: { ...DEFAULT_MARINE_WATER_STATE, nitrateLoad: 0.9, turbidity: 0.8, dissolvedOxygenMgL: 1.5 },
    });
    const seaFouled = biome.getWaterVisualState();
    const fouled = channels(seaFouled.seaTintHex);
    expect(fouled.b).toBeLessThan(clearSea.b * 0.5);
    expect(fouled.g).toBeGreaterThan(fouled.b);
    expect(seaFouled.tintHex).not.toBe(healthy.tintHex);
  });
});
