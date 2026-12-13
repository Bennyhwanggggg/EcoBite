import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { createSession, tick } from '../sim';
import { createAnimalSystem } from './animals';
import { createBiome } from './biome';
import { PatchCameraControls } from './cameraControls';
import {
  buildInspectorViewModel,
  createCreatureInspector,
} from './creatureInspector';
import { createFloraSystem } from './floraSystem';
import { WORLD } from './palette';
import { buildClosedIcosphereTopology } from './sphereMath';
import { createTerrainField } from './terrain';

function createMobileCanvas(width = 430, height = 932) {
  const listeners: { type: string; fn: EventListener }[] = [];
  return {
    clientWidth: width,
    clientHeight: height,
    style: {} as Record<string, string>,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width,
      height,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
    setPointerCapture: vi.fn(),
    addEventListener: vi.fn((type: string, fn: EventListener) => {
      listeners.push({ type, fn });
    }),
    removeEventListener: vi.fn((type: string, fn: EventListener) => {
      const idx = listeners.findIndex((l) => l.type === type && l.fn === fn);
      if (idx >= 0) listeners.splice(idx, 1);
    }),
    emit(type: string, payload: Record<string, unknown>) {
      const ev = { type, cancelable: true, preventDefault: vi.fn(), ...payload };
      for (const l of [...listeners]) {
        if (l.type === type) l.fn(ev as unknown as Event);
      }
      return ev;
    },
  };
}

describe('Unrestricted 360°/720° whole-globe swiping, scrolling, flora/fauna coverage & tap inspector', () => {
  it('swipes and scrolls continuously across 360° and 720° horizontally, across North & South poles, and diagonally with zero clamp', () => {
    const width = 430;
    const height = 932;
    const terrain = createTerrainField(20261128);
    const canvas = createMobileCanvas(width, height);
    const camera = new THREE.PerspectiveCamera(WORLD.fov, width / height, 0.25, 1100);
    const controls = new PatchCameraControls(camera, canvas as unknown as HTMLElement, {
      sphereRadius: WORLD.sphereRadius,
      patchOrigin: new THREE.Vector3(0, 0, WORLD.sphereRadius),
      getGroundHeightAtLocalDir: (ux, uy, uz) => terrain.heightAtDirection(ux, uy, uz),
    });

    // 1. Full-width horizontal finger swipes, zoomed right out, go all the way round and round again.
    controls.setPose({ panX: 0, panZ: 0, yaw: 0, pitch: 0.54, height: WORLD.maxZoom });
    const startNorm = new THREE.Vector3(...controls.getState().anchorNormal);
    const arcStart = controls.getState().greatCircleArcRad;

    let visitedEast = false;
    let visitedAntipode = false;
    let visitedWest = false;
    let returnedHome = 0;
    let leftHome = false;
    let swipes = 0;
    let smallestSwipeRad = Infinity;
    let largestSwipeRad = 0;

    let northMost = 0;
    while (returnedHome < 2 && swipes < 600) {
      swipes += 1;
      const s = swipes;
      const arcBefore = controls.getState().greatCircleArcRad;
      // Interleave WebKit-order `pointerdown(touch)` before `touchstart` to prove zero touch/pointer conflict!
      canvas.emit('pointerdown', { pointerId: s, pointerType: 'touch', clientX: width, clientY: height / 2 });
      canvas.emit('touchstart', { touches: [{ identifier: s, clientX: width, clientY: height / 2 }] });
      for (let x = width - 43; x >= 0; x -= 43) {
        canvas.emit('pointermove', { pointerId: s, pointerType: 'touch', clientX: x, clientY: height / 2 });
        canvas.emit('touchmove', { touches: [{ identifier: s, clientX: x, clientY: height / 2 }] });
      }
      canvas.emit('pointerup', { pointerId: s, pointerType: 'touch', clientX: 0, clientY: height / 2 });
      canvas.emit('touchend', { touches: [], changedTouches: [{ identifier: s, clientX: 0, clientY: height / 2 }] });

      const swipeRad = controls.getState().greatCircleArcRad - arcBefore;
      smallestSwipeRad = Math.min(smallestSwipeRad, swipeRad);
      largestSwipeRad = Math.max(largestSwipeRad, swipeRad);

      const n = new THREE.Vector3(...controls.getState().anchorNormal);
      if (n.x > 0.92) visitedEast = true;
      if (n.z < -0.92) visitedAntipode = true;
      if (n.x < -0.92) visitedWest = true;
      northMost = Math.max(northMost, Math.abs(n.y));
      const nearHome = n.dot(startNorm) > 0.9;
      if (!nearHome) leftHome = true;
      if (nearHome && leftHome) {
        returnedHome += 1;
        leftHome = false;
      }
    }
    expect(visitedEast).toBe(true);
    expect(visitedAntipode).toBe(true);
    expect(visitedWest).toBe(true);
    // Round the globe twice, passing the starting landmark each time.
    expect(returnedHome).toBeGreaterThanOrEqual(2);
    // A swipe moves the ground the finger covers: dozens of them go round once, zoomed right out.
    expect(swipes).toBeGreaterThan(60);
    expect(swipes).toBeLessThan(600);
    expect(controls.getState().greatCircleArcRad - arcStart).toBeGreaterThan(Math.PI * 3.5);
    // No swipe stalls at a seam or a clamp, and none leaps: the ground speed only follows the terrain.
    expect(smallestSwipeRad).toBeGreaterThan(0);
    expect(largestSwipeRad / smallestSwipeRad).toBeLessThan(2);
    // Swiping straight across keeps to the equator it started on.
    expect(northMost).toBeLessThan(0.2);

    // 2. Vertical swiping straight across North Pole -> Antipode -> South Pole -> Home (720°, zero polar clamp!)
    controls.setPose({ panX: 0, panZ: 0, yaw: 0, pitch: 0.54, height: WORLD.cameraHeight });
    let visitedNorthPole = false;
    let visitedSouthPole = false;
    let visitedBackside = false;

    controls.setPose({ panX: 0, panZ: 0, yaw: 0, pitch: 0.54, height: WORLD.maxZoom });
    const polarArcStart = controls.getState().greatCircleArcRad;
    for (let i = 0; i < 400 && controls.getState().greatCircleArcRad - polarArcStart < Math.PI * 2; i += 1) {
      canvas.emit('touchstart', { touches: [{ identifier: 1000 + i, clientX: 215, clientY: 420 }] });
      for (let y = 462; y <= 840; y += 42) {
        canvas.emit('touchmove', { touches: [{ identifier: 1000 + i, clientX: 215, clientY: y }] });
      }
      canvas.emit('touchend', { touches: [] });

      const n = new THREE.Vector3(...controls.getState().anchorNormal);
      if (n.y > 0.95) visitedNorthPole = true;
      if (n.z < -0.95) visitedBackside = true;
      if (n.y < -0.95) visitedSouthPole = true;
    }
    expect(visitedNorthPole).toBe(true);
    expect(visitedBackside).toBe(true);
    expect(visitedSouthPole).toBe(true);

    // 3. Unmodified two-finger trackpad `wheel` scroll (`ctrlKey: false`) orbits 360°+ diagonally without hitting minZoom/maxZoom!
    controls.setPose({ panX: 0, panZ: 0, yaw: 0, pitch: 0.54, height: WORLD.cameraHeight });
    const arcBeforeWheel = controls.getState().greatCircleArcRad;
    let wheelReachedOppositeHemisphere = false;
    for (let w = 0; w < 4000; w += 1) {
      canvas.emit('wheel', {
        deltaX: 95,
        deltaY: -110,
        deltaMode: 1,
        ctrlKey: false,
      });
      const st = controls.getState();
      expect(st.height).toBeCloseTo(WORLD.cameraHeight, 5);
      if (st.anchorNormal[2] < -0.85) {
        wheelReachedOppositeHemisphere = true;
      }
      if (st.greatCircleArcRad - arcBeforeWheel > Math.PI * 2) break;
    }
    expect(wheelReachedOppositeHemisphere).toBe(true);
    expect(controls.getState().greatCircleArcRad - arcBeforeWheel).toBeGreaterThan(Math.PI * 2);

    controls.dispose();
  });

  it('populates visible flora stands, animated 3D animal rigs, and diverse biomes at 0°, +90° East, -90° West, +90° North, -90° South, and 180° Antipode with 0 seam', () => {
    let session = createSession(20261128);
    session = tick(session, 0.5);

    const sphereRadius = WORLD.sphereRadius;
    const terrain = createTerrainField(session.worldSeed, session.state.terrain, sphereRadius, WORLD.worldRadius);
    const biome = createBiome(session.worldSeed, terrain);
    const flora = createFloraSystem({
      seed: session.worldSeed,
      terrain,
      enableGlobalBiosphere: true,
    });
    const animals = createAnimalSystem({
      maxAgents: 512,
      seed: session.worldSeed,
      terrain,
      enableGlobalBiosphere: true,
    });

    flora.syncStands(session.state.floraStands, { season: 'spring', immediate: true });
    animals.syncEntities(session.state.entities, { immediate: true });

    // Closed icosphere topology & continuity across +-180° meridian, equator, and poles
    const topo = buildClosedIcosphereTopology(18);
    const edgeUse = new Map<string, number>();
    for (let f = 0; f < topo.faceCount; f += 1) {
      const a = topo.cornerToUnique[f * 3]!;
      const b = topo.cornerToUnique[f * 3 + 1]!;
      const c = topo.cornerToUnique[f * 3 + 2]!;
      for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
        const k = u < v ? `${u}:${v}` : `${v}:${u}`;
        edgeUse.set(k, (edgeUse.get(k) ?? 0) + 1);
      }
    }
    for (const count of edgeUse.values()) {
      expect(count).toBe(2); // 0 boundary edges!
    }

    // World-space anchor normals `[wx, wy, wz]` -> `localRoot` unit directions `(wx, wz, -wy)`
    const cardinalWorldViews: { label: string; worldNorm: [number, number, number] }[] = [
      { label: '0° Home [0, 0, 1]', worldNorm: [0, 0, 1] },
      { label: '+90° East [1, 0, 0]', worldNorm: [1, 0, 0] },
      { label: '+90° North Pole [0, 1, 0]', worldNorm: [0, 1, 0] },
      { label: '180° Antipode [0, 0, -1]', worldNorm: [0, 0, -1] },
      { label: '-90° West [-1, 0, 0]', worldNorm: [-1, 0, 0] },
      { label: '-90° South Pole [0, -1, 0]', worldNorm: [0, -1, 0] },
    ];

    for (const view of cardinalWorldViews) {
      const [wx, wy, wz] = view.worldNorm;
      const ux = wx, uy = wz, uz = -wy;

      flora.setViewAnchorNormal(ux, uy, uz);
      animals.setViewAnchorNormal(ux, uy, uz);
      animals.update(0.1, false);

      const capFlora = flora.getVisibleStandCountInCap(ux, uy, uz, 0.72);
      const capAnimals = animals.getVisibleCountInCap(ux, uy, uz, 0.72);

      expect(capFlora, `${view.label} flora count`).toBeGreaterThan(60);
      expect(capAnimals, `${view.label} animal count`).toBeGreaterThan(20);

      // Verify rich biome diversity (both land & water biomes present!) in every 90° quadrant
      const biomesInCap = new Set<string>();
      const base = new THREE.Vector3(ux, uy, uz).normalize();
      const perpA = Math.abs(uy) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const t1 = new THREE.Vector3().crossVectors(perpA, base).normalize();
      const t2 = new THREE.Vector3().crossVectors(base, t1).normalize();

      for (let r = 0; r <= 0.48; r += 0.08) {
        for (let a = 0; a < 12; a += 1) {
          const phi = (a / 12) * Math.PI * 2;
          const dir = base
            .clone()
            .multiplyScalar(Math.cos(r))
            .addScaledVector(t1, Math.cos(phi) * Math.sin(r))
            .addScaledVector(t2, Math.sin(phi) * Math.sin(r))
            .normalize();
          biomesInCap.add(terrain.sampleAtDirection(dir.x, dir.y, dir.z).biome);
        }
      }
      expect(biomesInCap.size, `${view.label} biome variety`).toBeGreaterThanOrEqual(4);
    }

    animals.dispose();
    flora.dispose();
    biome.dispose();
  });

  it('supports accurate tap-to-inspect creature selection at 0° Home, 90° East, and 180° Antipode', () => {
    const width = 430;
    const height = 932;
    let session = createSession(20261128);
    session = tick(session, 0.5);

    const sphereRadius = WORLD.sphereRadius;
    const scene = new THREE.Scene();
    const surfacePoint = new THREE.Vector3(0, 0, sphereRadius);
    const localRoot = new THREE.Group();
    localRoot.position.copy(surfacePoint);
    localRoot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1));
    scene.add(localRoot);

    const terrain = createTerrainField(session.worldSeed, session.state.terrain, sphereRadius, WORLD.worldRadius);
    const animals = createAnimalSystem({
      maxAgents: 512,
      seed: session.worldSeed,
      terrain,
      enableGlobalBiosphere: true,
    });
    localRoot.add(animals.group);

    const canvas = createMobileCanvas(width, height);
    const camera = new THREE.PerspectiveCamera(WORLD.fov, width / height, 0.25, 1100);
    const controls = new PatchCameraControls(camera, canvas as unknown as HTMLElement, {
      sphereRadius,
      patchOrigin: surfacePoint,
      height: WORLD.cameraHeight,
      mode: 'play',
      getGroundHeightAtLocalDir: (ux, uy, uz) => terrain.heightAtDirection(ux, uy, uz),
    });

    const inspector = createCreatureInspector({
      container: null,
      canvas: canvas as unknown as HTMLElement,
      camera,
      animals,
      getMode: () => 'play',
      sphereRadius,
    });
    localRoot.add(inspector.ringGroup);

    animals.syncEntities(session.state.entities, { immediate: true });

    const testAnglesDeg = [0, 90, 180];
    for (const deg of testAnglesDeg) {
      controls.setPose({ panX: 0, panZ: 0, yaw: 0, pitch: 0.62, height: 22 });
      if (deg > 0) {
        controls.panByTangentDelta((deg * Math.PI * sphereRadius) / 180, 0);
      }
      const worldNorm = controls.getAnchorNormal();
      animals.setViewAnchorNormal(worldNorm.x, worldNorm.z, -worldNorm.y);
      animals.update(0.05, false);
      scene.updateMatrixWorld(true);

      // Find an on-screen, non-occluded creature at this globe longitude (`0°`, `90°`, `180°` antipode!)
      const candidate = animals.agents
        .filter((a) => a.root.visible)
        .map((agent) =>
          buildInspectorViewModel({
            agent,
            camera,
            animalsGroup: animals.group,
            viewportWidth: width,
            viewportHeight: height,
            sphereRadius,
          }),
        )
        .find(
          (vm) =>
            vm.visibleOnScreen &&
            !vm.occludedBehindGlobe &&
            vm.screenX >= 24 &&
            vm.screenX <= width - 24 &&
            vm.screenY >= 24 &&
            vm.screenY <= height - 24,
        );

      expect(candidate, `on-screen inspectable creature at ${deg}°`).toBeDefined();

      // Simulate real WebKit interleaved `pointerdown(touch)` + `touchstart` -> `touchend` tap!
      const tapX = candidate!.screenX;
      const tapY = candidate!.screenY;
      const id = 500 + deg;
      canvas.emit('pointerdown', { pointerId: id, pointerType: 'touch', clientX: tapX, clientY: tapY });
      canvas.emit('touchstart', { touches: [{ identifier: id, clientX: tapX, clientY: tapY }] });
      canvas.emit('pointerup', { pointerId: id, pointerType: 'touch', clientX: tapX + 1, clientY: tapY + 1 });
      canvas.emit('touchend', {
        touches: [],
        changedTouches: [{ identifier: id, clientX: tapX + 1, clientY: tapY + 1 }],
      });

      const selected = inspector.getSelectedViewModel();
      expect(selected, `selected inspector card at ${deg}°`).not.toBeNull();
      expect(selected!.visibleOnScreen).toBe(true);
      expect(selected!.occludedBehindGlobe).toBe(false);
      expect(selected!.healthPercent).toBeGreaterThan(0);
      expect(selected!.lifespanSummary.length).toBeGreaterThan(5);
      expect(inspector.ringGroup.visible).toBe(true);
    }

    inspector.dispose();
    controls.dispose();
    animals.dispose();
  });
});
