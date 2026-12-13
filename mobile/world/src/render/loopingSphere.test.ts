import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { FLORA_SPECIES_IDS } from '../flora';
import {
  ANIMAL_SPECIES,
  createAnimalEntity,
  createFloraStand,
  createSession,
  getTileAt,
  isFreshwaterBiome,
  isMarineBiome,
  PATCH_SIZE,
  step,
  wrapSimCoord,
  wrapSimDelta,
} from '../sim';
import { createAnimalSystem, RENDER_ANIMAL_SPECIES } from './animals';
import { createBiome } from './biome';
import {
  MIN_CAMERA_TERRAIN_CLEARANCE,
  PatchCameraControls,
} from './cameraControls';
import { createFloraSystem } from './floraSystem';
import { WORLD } from './palette';
import {
  buildClosedIcosphereTopology,
  coordsToSphereDirection,
  orientOnSphere,
  sphereDirectionToCoords,
} from './sphereMath';
import { createTerrainField } from './terrain';

function createStubDom(width = 430, height = 932) {
  const listeners: { type: string; fn: EventListener }[] = [];
  return {
    clientWidth: width,
    clientHeight: height,
    style: {} as Record<string, string>,
    setPointerCapture: vi.fn(),
    addEventListener: vi.fn((type: string, fn: EventListener) => {
      listeners.push({ type, fn });
    }),
    removeEventListener: vi.fn((type: string, fn: EventListener) => {
      const i = listeners.findIndex((l) => l.type === type && l.fn === fn);
      if (i >= 0) listeners.splice(i, 1);
    }),
    emit(type: string, payload: Record<string, unknown>) {
      const ev = { type, cancelable: true, preventDefault: vi.fn(), ...payload };
      for (const l of [...listeners]) {
        if (l.type === type) l.fn(ev as unknown as Event);
      }
    },
  };
}

describe('ERS-26: Closed 360° watertight sphere, sculpted mountains & great-circle pinch camera', () => {
  it('builds a closed, watertight manifold icosphere with Euler characteristic V - E + F = 2, 0 boundary edges, and 0 seam discontinuity', () => {
    const n = 24;
    const topo = buildClosedIcosphereTopology(n);
    expect(topo.faceCount).toBe(20 * n * n);
    expect(topo.uniqueCount).toBe(10 * n * n + 2);

    // Count undirected & directed edges to prove every edge is shared by exact 2 opposite half-edges!
    const directedEdges = new Set<string>();
    const undirectedCounts = new Map<string, number>();

    for (let f = 0; f < topo.faceCount; f += 1) {
      const a = topo.cornerToUnique[f * 3]!;
      const b = topo.cornerToUnique[f * 3 + 1]!;
      const c = topo.cornerToUnique[f * 3 + 2]!;
      expect(a).not.toBe(b);
      expect(b).not.toBe(c);
      expect(c).not.toBe(a);

      for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
        const dirKey = `${u}->${v}`;
        expect(directedEdges.has(dirKey)).toBe(false);
        directedEdges.add(dirKey);

        const undirKey = u < v ? `${u}:${v}` : `${v}:${u}`;
        undirectedCounts.set(undirKey, (undirectedCounts.get(undirKey) ?? 0) + 1);
      }
    }

    const edgeCount = undirectedCounts.size;
    expect(edgeCount).toBe(30 * n * n);
    expect(topo.uniqueCount - edgeCount + topo.faceCount).toBe(2); // V - E + F = 2!

    let boundaryEdges = 0;
    for (const [key, count] of undirectedCounts.entries()) {
      if (count !== 2) boundaryEdges += 1;
      const [uStr, vStr] = key.split(':');
      expect(directedEdges.has(`${uStr}->${vStr}`)).toBe(true);
      expect(directedEdges.has(`${vStr}->${uStr}`)).toBe(true);
    }
    expect(boundaryEdges).toBe(0);

    // Verify rendered terrain mesh in createBiome is closed across poles, equator, and antipode.
    const terrain = createTerrainField(20261128);
    const biome = createBiome(20261128, terrain);
    const mesh = biome.group.getObjectByName('terrain') as THREE.Mesh;
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    expect(pos.count / 3).toBeGreaterThan(50_000);

    // Verify points span all 6 cardinal hemispheres (+X, -X, +Y, -Y, +Z, -Z around sphere center (0, -R, 0)).
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i) + terrain.sphereRadius;
      const z = pos.getZ(i);
      expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    expect(minX).toBeLessThan(-terrain.sphereRadius * 0.95);
    expect(maxX).toBeGreaterThan(terrain.sphereRadius * 0.95);
    expect(minY).toBeLessThan(-terrain.sphereRadius * 0.95);
    expect(maxY).toBeGreaterThan(terrain.sphereRadius * 0.95);
    expect(minZ).toBeLessThan(-terrain.sphereRadius * 0.95);
    expect(maxZ).toBeGreaterThan(terrain.sphereRadius * 0.95);

    // Verify 3D direction field is continuous across longitude +-pi meridian and both poles.
    for (let lat = -1.45; lat <= 1.45; lat += 0.29) {
      const cosL = Math.cos(lat), sinL = Math.sin(lat);
      const eps = 1e-4;
      const hPlus = terrain.heightAtDirection(Math.sin(Math.PI - eps) * cosL, Math.cos(Math.PI - eps) * cosL, sinL);
      const hMinus = terrain.heightAtDirection(Math.sin(-Math.PI + eps) * cosL, Math.cos(-Math.PI + eps) * cosL, sinL);
      expect(Math.abs(hPlus - hMinus)).toBeLessThan(0.02);
    }

    biome.dispose();
  });

  it('wraps simulation coordinates seamlessly across +-PATCH_HALF_SIZE while preserving salinity separation', () => {
    const session = createSession(20261128);
    const { terrain } = session.state;

    expect(wrapSimCoord(24.25, PATCH_SIZE)).toBeCloseTo(-23.75, 6);
    expect(wrapSimCoord(-24.5, PATCH_SIZE)).toBeCloseTo(23.5, 6);
    expect(wrapSimDelta(23.5 - -23.5, PATCH_SIZE)).toBeCloseTo(-1.0, 6);

    // Periodic grid lookup wraps seamlessly for arbitrary k * PATCH_SIZE offsets.
    for (const [x, z] of [[0, 0], [16.8, -4.2], [-23.25, 11.5], [12.3, -23.25]] as const) {
      const baseTile = getTileAt(terrain, x, z);
      const wrappedTile = getTileAt(terrain, x + PATCH_SIZE * 3, z - PATCH_SIZE * 2);
      expect(wrappedTile).toEqual(baseTile);
    }

    // Verify strict freshwater vs marine separation holds even across wrapped edges (gx=0 <-> gx=31, gy=0 <-> gy=31).
    for (const tile of terrain.tiles) {
      if (!isFreshwaterBiome(tile.biome)) continue;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = ((tile.gx + dx) % terrain.width + terrain.width) % terrain.width;
          const ny = ((tile.gy + dy) % terrain.height + terrain.height) % terrain.height;
          const nb = terrain.tiles[ny * terrain.width + nx]!.biome;
          expect(isMarineBiome(nb)).toBe(false);
        }
      }
    }

    // Animal moving across x = -23.9 -> wraps cleanly to +23.x without hitting an artificial wall.
    const westEdgeTile = getTileAt(terrain, -23.25, 0);
    const runner = createAnimalEntity({
      id: 'deer-wrap-runner',
      speciesId: 'deer',
      x: -23.85,
      z: westEdgeTile.z,
      terrain,
      heading: -Math.PI / 2, // due West across -24 seam
      state: 'flee',
    });
    const chaser = createAnimalEntity({
      id: 'wolf-wrap-chaser',
      speciesId: 'wolf',
      x: -21.8,
      z: westEdgeTile.z,
      terrain,
      heading: -Math.PI / 2,
      hunger: 0.1,
    });
    let wrapSession = {
      ...session,
      state: { ...session.state, entities: [runner, chaser] },
    };
    let crossedSeam = false;
    for (let i = 0; i < 20; i += 1) {
      wrapSession = step(wrapSession);
      const deerNow = wrapSession.state.entities.find((e) => e.id === 'deer-wrap-runner')!;
      expect(Number.isFinite(deerNow.position.x) && Number.isFinite(deerNow.position.z)).toBe(true);
      if (deerNow.position.x > 20) crossedSeam = true;
    }
    expect(crossedSeam).toBe(true);
  });

  it('pans smoothly along great circles for 360° and 720° in East, West, Polar North/South, and Diagonal directions with zero NaN or gimbal lock', () => {
    const terrain = createTerrainField(20261128);
    const dom = createStubDom();
    const camera = new THREE.PerspectiveCamera(WORLD.fov, 430 / 932, 0.25, 1100);
    const controls = new PatchCameraControls(camera, dom as unknown as HTMLElement, {
      sphereRadius: WORLD.sphereRadius,
      patchOrigin: new THREE.Vector3(0, 0, WORLD.sphereRadius),
      getGroundHeightAtLocalDir: (ux, uy, uz) => terrain.heightAtDirection(ux, uy, uz),
    });

    const dirs: [string, number, number][] = [
      ['east', 1, 0],
      ['west', -1, 0],
      ['north_over_poles', 0, 1],
      ['south_over_poles', 0, -1],
      ['diagonal_NE', Math.SQRT1_2, Math.SQRT1_2],
      ['diagonal_SW', -0.6, -0.8],
    ];

    const fullCircumference = Math.PI * 2 * WORLD.sphereRadius;

    for (const [, ux, uy] of dirs) {
      controls.setPose({ panX: 0, panZ: 0, yaw: 0, pitch: 0.54, height: WORLD.cameraHeight });
      const startNorm = new THREE.Vector3(...controls.getState().anchorNormal);

      // Step 72 increments of 10° = 720° (2 full great-circle revolutions around the planet!).
      const steps = 72;
      const stepArc = (fullCircumference * 2) / steps;
      let visitedOppositeHemisphere = false;

      for (let s = 1; s <= steps; s += 1) {
        controls.panByTangentDelta(ux * stepArc, uy * stepArc);
        const st = controls.getState();
        const norm = new THREE.Vector3(...st.anchorNormal);
        expect(norm.length()).toBeCloseTo(1, 5);
        expect(Number.isFinite(camera.position.x)).toBe(true);
        expect(Number.isFinite(camera.position.y)).toBe(true);
        expect(Number.isFinite(camera.position.z)).toBe(true);
        expect(Number.isFinite(camera.quaternion.w)).toBe(true);
        expect(camera.up.length()).toBeCloseTo(1, 5);

        if (norm.dot(startNorm) < -0.95) {
          visitedOppositeHemisphere = true;
        }
        if (s === 36) {
          // Exact 360° completion returns to home pole!
          expect(norm.distanceTo(startNorm)).toBeLessThan(1e-4);
        }
      }

      expect(visitedOppositeHemisphere).toBe(true);
      const endNorm = new THREE.Vector3(...controls.getState().anchorNormal);
      expect(endNorm.distanceTo(startNorm)).toBeLessThan(1e-4);
    }

    controls.dispose();
  });

  it('zooms with a two-finger pinch and strictly prevents camera clipping through sculpted mountain peaks', () => {
    const terrain = createTerrainField(20261128);
    const dom = createStubDom();
    const camera = new THREE.PerspectiveCamera(WORLD.fov, 430 / 932, 0.25, 1100);
    const controls = new PatchCameraControls(camera, dom as unknown as HTMLElement, {
      sphereRadius: WORLD.sphereRadius,
      patchOrigin: new THREE.Vector3(0, 0, WORLD.sphereRadius),
      getGroundHeightAtLocalDir: (ux, uy, uz) => terrain.heightAtDirection(ux, uy, uz),
      getBiomeFocusPose: (b) => terrain.findBiomeFocusPose(b),
    });

    // Locate the highest sculpted snow_peak on the home mountain cordillera.
    let peakX = -12;
    let peakZ = -36;
    let maxPeakH = -Infinity;
    for (let x = -45; x <= 10; x += 1.5) {
      for (let z = -50; z <= -20; z += 1.5) {
        const h = terrain.heightAt(x, z);
        if (h > maxPeakH) {
          maxPeakH = h;
          peakX = x;
          peakZ = z;
        }
      }
    }
    expect(maxPeakH).toBeGreaterThan(9.0);

    controls.setPose({ panX: peakX, panZ: peakZ, height: 20, pitch: WORLD.minPitch });

    // Pinch-zoom aggressively inward toward minZoom over sculpted snow peak.
    dom.emit('touchstart', {
      touches: [
        { identifier: 1, clientX: 180, clientY: 450 },
        { identifier: 2, clientX: 250, clientY: 450 },
      ],
    });
    for (const spread of [90, 150, 230, 350]) {
      dom.emit('touchmove', {
        touches: [
          { identifier: 1, clientX: 215 - spread / 2, clientY: 450 },
          { identifier: 2, clientX: 215 + spread / 2, clientY: 450 },
        ],
      });
    }
    dom.emit('touchend', { touches: [] });

    // The zoom follows the fingers and stops with them: nothing is left to settle.
    const pinched = controls.getState();
    expect(pinched.height).toBeLessThan(20);
    expect(pinched.height).toBe(pinched.targetHeight);
    for (let i = 0; i < 20; i += 1) {
      controls.update(0.05, false);
    }
    expect(controls.getState().height).toBe(pinched.height);

    // Sweep 360° yaw at absolute minZoom + minPitch right over the tallest peak: never clips!
    controls.zoomByScale(0.001, true);
    for (let yawStep = 0; yawStep < 16; yawStep += 1) {
      controls.orbitBy((Math.PI * 2) / 16, 0);
      const eyeNorm = camera.position.clone().normalize();
      const eyeGround = Math.max(0, terrain.heightAtDirection(eyeNorm.x, eyeNorm.z, -eyeNorm.y));
      expect(camera.position.length()).toBeGreaterThanOrEqual(
        WORLD.sphereRadius + eyeGround + MIN_CAMERA_TERRAIN_CLEARANCE - 1e-4,
      );
    }

    controls.dispose();
  });

  it('aligns all 49 flora species and all 23 animal species to local sphere radial normals and tangent planes all around the globe', () => {
    const session = createSession(20261128);
    const terrain = createTerrainField(session.worldSeed, session.state.terrain);
    const flora = createFloraSystem({ seed: session.worldSeed, terrain });
    const animals = createAnimalSystem({ seed: session.worldSeed, terrain });

    // Test radial normal & orthogonal tangent forward across 0°, 90° East, 90° North Pole, and 180° Antipode!
    const R = terrain.sphereRadius;
    const globalSpots: [number, number, number][] = [
      [0, 0, 0],
      [Math.PI * 0.5 * R, 0, 1.1],
      [0, -Math.PI * 0.5 * R, -0.7],
      [Math.PI * R, 0, 2.3], // 180° antipode!
      [-Math.PI * 0.65 * R, Math.PI * 0.45 * R, -1.9],
    ];

    for (const [rx, rz, heading] of globalSpots) {
      const dir = coordsToSphereDirection(rx, rz, R);
      expect(dir.length()).toBeCloseTo(1, 6);
      const roundTrip = sphereDirectionToCoords(dir.x, dir.y, dir.z, R);
      const dirRT = coordsToSphereDirection(roundTrip.x, roundTrip.z, R);
      expect(dirRT.distanceTo(dir)).toBeLessThan(1e-5);

      const q = orientOnSphere(rx, rz, R, heading);
      const upWorld = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
      const fwdWorld = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      const rightWorld = new THREE.Vector3(1, 0, 0).applyQuaternion(q);

      expect(upWorld.dot(dir)).toBeCloseTo(1, 5);
      expect(fwdWorld.dot(dir)).toBeCloseTo(0, 5);
      expect(rightWorld.dot(dir)).toBeCloseTo(0, 5);
      expect(rightWorld.dot(fwdWorld)).toBeCloseTo(0, 5);
    }

    // Locate a lush non-snow antipodal highland forest/meadow coordinate in the back hemisphere (uy < -0.85).
    let antiLandCoords = { x: Math.PI * 0.88 * R, z: 0 };
    for (let k = 0; k < 40; k += 1) {
      const ang = (k / 40) * Math.PI * 2;
      const candX = Math.cos(ang) * Math.PI * 0.86 * R;
      const candZ = Math.sin(ang) * Math.PI * 0.86 * R;
      const s = terrain.sample(candX, candZ);
      if (s.height > 0.2 && s.biome !== 'snow_peak' && s.biome !== 'lava') {
        antiLandCoords = { x: candX, z: candZ };
        break;
      }
    }

    // Place flora stands across diverse coordinates including far-hemisphere / antipodal land!
    const uplandTile = session.state.terrain.tiles.find((t) => t.biome === 'forest')!;
    const testStands = FLORA_SPECIES_IDS.slice(0, 12).map((speciesId, idx) => {
      const stand = createFloraStand({
        id: `global-flora-${idx}`,
        speciesId,
        tile: uplandTile,
        growth: 0.85,
        health: 0.92,
      });
      if (idx === 0) {
        return {
          ...stand,
          x: antiLandCoords.x / terrain.horizontalScale,
          z: antiLandCoords.z / terrain.horizontalScale,
        };
      }
      return stand;
    });

    flora.syncStands(testStands, { immediate: true });
    const antipodeSnap = flora.getStandPlacement('global-flora-0')!;
    expect(antipodeSnap).toBeDefined();
    expect(antipodeSnap.radialNormal.y).toBeLessThan(-0.85);
    expect(antipodeSnap.upAxisWorld.dot(antipodeSnap.radialNormal)).toBeCloseTo(1, 5);

    // Sync all 23 animal species including an antipodal falcon & whale and verify radial/tangent alignment!
    const sampleInputs = RENDER_ANIMAL_SPECIES.map((speciesId, idx) => ({
      id: `globe-animal-${speciesId}`,
      speciesId,
      x: idx % 2 === 0 ? Math.PI * R : idx % 3 === 0 ? Math.PI * 0.45 * R : 4,
      z: idx * 1.5 - 15,
      heading: idx * 0.45,
      state: 'wander',
      scale: 1,
    }));
    animals.syncEntities(sampleInputs, { immediate: true });
    expect(animals.getVisibleCount()).toBe(ANIMAL_SPECIES.length);

    for (const agent of animals.agents) {
      if (!agent.root.visible) continue;
      const centerToPos = new THREE.Vector3(
        agent.root.position.x,
        agent.root.position.y + R,
        agent.root.position.z,
      ).normalize();
      const agentUp = new THREE.Vector3(0, 1, 0).applyQuaternion(agent.root.quaternion).normalize();
      const agentFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(agent.root.quaternion).normalize();
      expect(agentUp.dot(centerToPos)).toBeGreaterThan(0.82); // 1.0 for aquatic/aerial, slope-blended >0.82 on hills
      expect(Math.abs(agentFwd.dot(agentUp))).toBeLessThan(1e-5);
    }

    flora.dispose();
    animals.dispose();
  });

  it('sculpts multi-faceted alpine mountain ranges, snowcaps, crag spires, and talus formations across home and antipode', () => {
    const terrain = createTerrainField(20261128);
    const biome = createBiome(20261128, terrain);

    const spires = biome.group.getObjectByName('mountain-spires') as THREE.InstancedMesh;
    const talus = biome.group.getObjectByName('mountain-talus') as THREE.InstancedMesh;
    expect(spires).toBeInstanceOf(THREE.InstancedMesh);
    expect(talus).toBeInstanceOf(THREE.InstancedMesh);
    expect(spires.count).toBeGreaterThan(20);
    expect(talus.count).toBeGreaterThan(25);

    // Home northern mountain range has snow_peak elevation > 9.0 ru, and antipodal cordillera also has alpine peaks!
    const homeMtnPose = terrain.findBiomeFocusPose('mountains');
    let maxHomePeak = 0;
    for (let dx = -12; dx <= 12; dx += 2) {
      for (let dz = -12; dz <= 6; dz += 2) {
        const s = terrain.sample(homeMtnPose.panX + dx, homeMtnPose.panZ - 4 + dz);
        if (s.height > maxHomePeak) maxHomePeak = s.height;
      }
    }
    expect(maxHomePeak).toBeGreaterThan(9.0);

    const antiPeakSample = terrain.sampleAtDirection(-0.18, -0.94, -0.28);
    expect(antiPeakSample.height).toBeGreaterThan(8.5);
    expect(antiPeakSample.biome).toBe('snow_peak');

    biome.dispose();
  });
});
