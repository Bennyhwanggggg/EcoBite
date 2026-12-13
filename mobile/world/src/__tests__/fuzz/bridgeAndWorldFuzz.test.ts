import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { createSeededRng } from '../../attributes/providers';
import { createAnimalSystem } from '../../render/animals';
import { PatchCameraControls } from '../../render/cameraControls';
import {
  createCreatureInspector,
  TapGestureTracker,
} from '../../render/creatureInspector';
import { WORLD } from '../../render/palette';
import { createTerrainField } from '../../render/terrain';
import {
  CATCH_UP_PACE_REPEATS,
  catchUpPaceViolation,
  type CatchUpPaceSample,
} from '../../sim/catchUpPace';
import {
  advanceSessionToWallClock,
  applyDiet,
  applyFood,
  applyHealth,
  createSession,
  deserializeSession,
  serializeSession,
  tick,
} from '../../sim';

class SyntheticEventTarget {
  private listeners = new Map<string, Set<(ev: unknown) => void>>();
  clientWidth = 430;
  clientHeight = 932;
  style: Record<string, string> = {};

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: (ev: unknown) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  setPointerCapture(): void {
    // no-op
  }

  getBoundingClientRect() {
    return {
      left: 0,
      top: 0,
      width: this.clientWidth,
      height: this.clientHeight,
      right: this.clientWidth,
      bottom: this.clientHeight,
    };
  }

  emit(type: string, event: Record<string, unknown>): void {
    const payload = {
      type,
      cancelable: true,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
      ...event,
    };
    for (const fn of this.listeners.get(type) ?? []) {
      fn(payload);
    }
  }
}

function assertFiniteCamera(
  camera: THREE.PerspectiveCamera,
  controls: PatchCameraControls,
): void {
  const state = controls.getState();
  expect(Number.isFinite(state.panX)).toBe(true);
  expect(Number.isFinite(state.panZ)).toBe(true);
  expect(Number.isFinite(state.height)).toBe(true);
  expect(state.height).toBeGreaterThanOrEqual(WORLD.minZoom - 1e-4);
  expect(state.height).toBeLessThanOrEqual(WORLD.maxZoom + 1e-4);
  expect(Number.isFinite(state.yaw)).toBe(true);
  expect(Number.isFinite(state.pitch)).toBe(true);

  const [nx, ny, nz] = state.anchorNormal;
  const nLen = Math.hypot(nx, ny, nz);
  expect(Number.isFinite(nLen)).toBe(true);
  expect(nLen).toBeCloseTo(1, 3);

  expect(Number.isFinite(camera.position.x)).toBe(true);
  expect(Number.isFinite(camera.position.y)).toBe(true);
  expect(Number.isFinite(camera.position.z)).toBe(true);
  expect(camera.position.length()).toBeGreaterThan(WORLD.sphereRadius);

  for (const el of camera.matrixWorld.elements) {
    expect(Number.isFinite(el)).toBe(true);
  }
}

describe('Fuzz Suite 3B: 3D Spherical World Simulation, Camera & Creature Inspector Fuzzing', () => {
  // Usually about 20s. A busy runner has been seen at 35s, past the 30s default.
  it('fuzzes 2,500+ ecological simulation ticks, starvation/predation extremes & 24h–365d offline catch-up with 0 NaNs', () => {
    const rng = createSeededRng(0xec0_572e55);
    let session = createSession(20261130);

    for (let step = 0; step < 2500; step += 1) {
      if (step % 125 === 0) {
        const mode = Math.floor(rng() * 5);
        if (mode === 0) {
          session = applyDiet(session, {
            landIntensity: 0.98,
            waterDemand: 0.95,
            trophicPressure: 0.96,
            pollution: 0.98,
            recovery: 0.02,
            energy: 0.15,
          });
        } else if (mode === 1) {
          session = applyDiet(session, {
            landIntensity: 0.05,
            waterDemand: 0.15,
            trophicPressure: 0.05,
            pollution: 0.01,
            recovery: 0.98,
            energy: 0.92,
          });
        } else if (mode === 2) {
          session = applyFood(session, {
            pollution: Number.NaN,
            trophicPressure: Number.POSITIVE_INFINITY,
            recovery: -5,
          });
        } else if (mode === 3) {
          session = applyHealth(session, {
            energy: 1.5,
            recovery: 0.95,
          });
        } else {
          const blob = serializeSession(session, {
            nowMs: 1_796_000_000_000 + step * 1000,
          });
          session = deserializeSession(blob);
        }
      }

      session = tick(session, 0.05 + rng() * 0.12);

      if (step % 250 === 249) {
        expect(Number.isFinite(session.simTime)).toBe(true);
        for (const entity of session.state.entities) {
          expect(Number.isFinite(entity.position.x)).toBe(true);
          expect(Number.isFinite(entity.position.y)).toBe(true);
          expect(Number.isFinite(entity.position.z)).toBe(true);
          expect(Number.isFinite(entity.health)).toBe(true);
          expect(entity.health).toBeGreaterThan(0);
          expect(entity.health).toBeLessThanOrEqual(1);
          expect(Number.isFinite(entity.hunger)).toBe(true);
          expect(entity.hunger).toBeGreaterThanOrEqual(0);
          expect(entity.hunger).toBeLessThanOrEqual(1);
          expect(Number.isFinite(entity.ageDays)).toBe(true);
          expect(entity.ageDays).toBeGreaterThanOrEqual(0);
        }
        for (const v of Object.values(session.state.landCover)) {
          expect(Number.isFinite(v)).toBe(true);
        }
      }
    }

    // Offline catch-up fuzzing: clock rollback (-3h), 0s, 24h, 30d, and 365d.
    // Pace is the median of several repeats plus the substep cap, not one wall-clock sample.
    const anchorMs = 1_796_000_000_000;
    for (const jumpSec of [-10_800, 0, 86_400, 30 * 86_400, 365 * 86_400]) {
      const paceSamples: CatchUpPaceSample[] = [];
      let res!: ReturnType<typeof advanceSessionToWallClock>;
      for (let repeat = 0; repeat < CATCH_UP_PACE_REPEATS; repeat += 1) {
        res = advanceSessionToWallClock(session, {
          lastSimulatedAtMs: anchorMs,
          nowMs: anchorMs + jumpSec * 1000,
        });
        paceSamples.push({
          cpuDurationMs: res.cpuDurationMs,
          integratedSubsteps: res.integratedSubsteps,
        });
      }
      expect(catchUpPaceViolation(paceSamples, { medianCpuMs: 120 })).toBeNull();
      session = res.session;
      expect(Number.isFinite(session.simTime)).toBe(true);
      for (const e of session.state.entities) {
        expect(Number.isFinite(e.health)).toBe(true);
        expect(Number.isFinite(e.position.x)).toBe(true);
        expect(Number.isFinite(e.position.z)).toBe(true);
      }
    }
  }, 120_000);

  it('fuzzes 1,050+ randomized mobile touch/swipe/pinch/pointercancel/creature-tap gestures across 360°, ±90° poles, and 180° antipode', () => {
    const rng = createSeededRng(0x360_910be);
    const seed = 20261130;
    const sphereRadius = WORLD.sphereRadius;
    const camera = new THREE.PerspectiveCamera(WORLD.fov, 430 / 932, 0.25, 1100);
    const surfacePoint = new THREE.Vector3(0, 0, sphereRadius);
    const localRoot = new THREE.Group();
    localRoot.position.copy(surfacePoint);
    localRoot.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      surfacePoint.clone().normalize(),
    );

    const terrain = createTerrainField(
      seed,
      undefined,
      sphereRadius,
      WORLD.worldRadius,
    );
    const animals = createAnimalSystem({
      maxAgents: 256,
      seed,
      terrain,
      enableGlobalBiosphere: true,
    });
    localRoot.add(animals.group);

    const session = createSession(seed);
    animals.syncEntities(session.state.entities, { immediate: true });

    const dom = new SyntheticEventTarget();
    const controls = new PatchCameraControls(
      camera,
      dom as unknown as HTMLElement,
      {
        sphereRadius,
        patchOrigin: surfacePoint,
        height: WORLD.cameraHeight,
        mode: 'play',
        getGroundHeightAtLocalDir: (ux, uy, uz) =>
          terrain.heightAtDirection(ux, uy, uz),
        getGroundHeight: (x, z) => terrain.heightAt(x, z),
        getBiomeFocusPose: (b) => terrain.findBiomeFocusPose(b),
        waterLevel: WORLD.waterLevel,
      },
    );

    const inspector = createCreatureInspector({
      container: null,
      canvas: dom as unknown as HTMLElement,
      camera,
      animals,
      getMode: () => controls.getMode(),
      sphereRadius,
    });
    localRoot.add(inspector.ringGroup);

    const anchorScratch = new THREE.Vector3();
    const syncGlobalAnchor = () => {
      controls.getAnchorNormal(anchorScratch);
      animals.setViewAnchorNormal(
        anchorScratch.x,
        anchorScratch.z,
        -anchorScratch.y,
      );
      animals.update(1 / 60, false);
      localRoot.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
    };
    syncGlobalAnchor();

    // Sweep across 0°, +90° East, 180° Antipode, -90° West, +90° North Pole, -90° South Pole!
    const quarterArc = Math.PI * 0.5 * sphereRadius;
    const poleAndAntipodeSweeps: [number, number][] = [
      [quarterArc, 0],
      [quarterArc, 0], // 180° antipode!
      [quarterArc, 0],
      [quarterArc, 0], // full 360°!
      [0, quarterArc], // +90° North Pole!
      [0, -quarterArc * 2], // -90° South Pole!
      [0, quarterArc],
    ];
    for (const [eastDelta, northDelta] of poleAndAntipodeSweeps) {
      controls.panByTangentDelta(eastDelta, northDelta);
      syncGlobalAnchor();
      assertFiniteCamera(camera, controls);
      expect(animals.getVisibleCount()).toBeGreaterThan(0);
    }

    const tapTracker = new TapGestureTracker();
    for (let i = 0; i < 1050; i += 1) {
      const op = i % 10;
      if (op === 0) {
        const x0 = rng() * 430;
        const y0 = rng() * 932;
        const x1 = x0 + (rng() - 0.5) * 420;
        const y1 = y0 + (rng() - 0.5) * 700;
        dom.emit('touchstart', {
          touches: [{ identifier: 1, clientX: x0, clientY: y0 }],
        });
        dom.emit('touchmove', {
          touches: [{ identifier: 1, clientX: x1, clientY: y1 }],
        });
        dom.emit(rng() > 0.2 ? 'touchend' : 'touchcancel', {
          touches: [],
          changedTouches: [{ identifier: 1, clientX: x1, clientY: y1 }],
        });
      } else if (op === 1) {
        const zeroPinch = rng() < 0.2;
        const ax = rng() * 430;
        const ay = rng() * 932;
        const bx = zeroPinch ? ax : rng() * 430;
        const by = zeroPinch ? ay : rng() * 932;
        dom.emit('touchstart', {
          touches: [
            { identifier: 1, clientX: ax, clientY: ay },
            { identifier: 2, clientX: bx, clientY: by },
          ],
        });
        dom.emit('touchmove', {
          touches: [
            { identifier: 1, clientX: ax - 35, clientY: ay + 20 },
            { identifier: 2, clientX: bx + 45, clientY: by - 25 },
          ],
        });
        dom.emit('touchend', {
          touches: [],
          changedTouches: [{ identifier: 1, clientX: ax, clientY: ay }],
        });
      } else if (op === 2) {
        const px = rng() * 430;
        const py = rng() * 932;
        dom.emit('pointerdown', {
          pointerId: 7,
          pointerType: 'mouse',
          button: rng() > 0.7 ? 2 : 0,
          clientX: px,
          clientY: py,
        });
        dom.emit('pointermove', {
          pointerId: 7,
          pointerType: 'mouse',
          clientX: px + (rng() - 0.5) * 300,
          clientY: py + (rng() - 0.5) * 300,
        });
        dom.emit(rng() > 0.3 ? 'pointerup' : 'pointercancel', {
          pointerId: 7,
          pointerType: 'mouse',
          clientX: px,
          clientY: py,
        });
      } else if (op === 3) {
        dom.emit('touchmove', {
          touches: [
            {
              identifier: 1,
              clientX: Number.NaN,
              clientY: Number.POSITIVE_INFINITY,
            },
          ],
        });
        controls.orbitBy(Number.NaN, Number.POSITIVE_INFINITY);
        controls.setPose({
          panX: Number.NaN,
          panZ: Number.NEGATIVE_INFINITY,
          height: Number.NaN,
          yaw: Number.POSITIVE_INFINITY,
          pitch: Number.NaN,
        });
        controls.zoomByScale(rng() > 0.5 ? -5 : Number.NaN);
        controls.handleCameraCommand(123 as unknown as string);
        controls.handleCameraCommand('unknown_command');
      } else if (op === 4) {
        const cmds = [
          'zoomIn',
          'zoomOut',
          'reset',
          'forest',
          'lake',
          'ocean',
          'mountains',
          'volcano',
        ];
        controls.handleCameraCommand(
          cmds[Math.floor(rng() * cmds.length)]!,
          undefined,
          rng() > 0.5,
        );
      } else if (op === 5) {
        dom.emit('wheel', {
          deltaMode: i % 3,
          deltaX: (rng() - 0.5) * 200,
          deltaY: (rng() - 0.5) * 200,
          ctrlKey: rng() > 0.5,
        });
      } else if (op === 6) {
        controls.setMode(rng() > 0.5 ? 'preview' : 'play', rng() > 0.5);
        controls.setMode('play', true);
      } else if (op === 7) {
        const tx = rng() > 0.9 ? Number.NaN : rng() * 430;
        const ty = rng() > 0.9 ? Number.POSITIVE_INFINITY : rng() * 932;
        const vm = inspector.tapAtClientPoint(tx, ty);
        if (vm) {
          expect(Number.isFinite(vm.healthPercent)).toBe(true);
          expect(Number.isFinite(vm.satietyPercent)).toBe(true);
          expect(Number.isFinite(vm.lifespanProgressPercent)).toBe(true);
        }
      } else if (op === 8) {
        const visibleAgent = animals.agents.find((a) => a.root.visible);
        if (visibleAgent) {
          const vm = inspector.selectEntity(visibleAgent.id);
          expect(vm).not.toBeNull();
          expect(vm!.healthPercent).toBeGreaterThanOrEqual(0);
          expect(vm!.healthPercent).toBeLessThanOrEqual(100);
          inspector.update(1 / 60, rng() > 0.5);
        }
      } else {
        tapTracker.start(
          1,
          rng() * 430,
          rng() * 932,
          i * 10,
          rng() > 0.7 ? 2 : 1,
          0,
        );
        tapTracker.move(
          1,
          rng() > 0.85 ? Number.NaN : rng() * 430,
          rng() * 932,
          1,
        );
        const evalRes = tapTracker.end(
          1,
          rng() * 430,
          rng() * 932,
          i * 10 + 45,
          0,
        );
        expect(typeof evalRes.isTap).toBe('boolean');
      }

      controls.update(rng() > 0.9 ? Number.NaN : 1 / 60, rng() > 0.7);
      syncGlobalAnchor();
      inspector.update(1 / 60, false);
      assertFiniteCamera(camera, controls);
    }

    inspector.dispose();
    controls.dispose();
    animals.dispose();
  });
});
