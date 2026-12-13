import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import {
  describeCameraGreybox,
  MIN_CAMERA_TERRAIN_CLEARANCE,
  PatchCameraControls,
} from './cameraControls';
import { WORLD } from './palette';
import { createTerrainField } from './terrain';

type ListenerRecord = {
  type: string;
  listener: EventListener;
};

function createFakeDom(width = 390, height = 844) {
  const listeners: ListenerRecord[] = [];
  const dom = {
    clientWidth: width,
    clientHeight: height,
    style: {} as Record<string, string>,
    setPointerCapture: vi.fn(),
    addEventListener: vi.fn((type: string, listener: EventListener) => {
      listeners.push({ type, listener });
    }),
    removeEventListener: vi.fn((type: string, listener: EventListener) => {
      const idx = listeners.findIndex(
        (l) => l.type === type && l.listener === listener,
      );
      if (idx >= 0) listeners.splice(idx, 1);
    }),
    emit(type: string, eventInit: Record<string, unknown>) {
      const preventDefault = vi.fn();
      const ev = {
        type,
        cancelable: true,
        preventDefault,
        ...eventInit,
      };
      for (const l of [...listeners]) {
        if (l.type === type) {
          l.listener(ev as unknown as Event);
        }
      }
      return preventDefault;
    },
    listenerCount: () => listeners.length,
  };
  return dom;
}

describe('PatchCameraControls & WebView touch/pan/zoom/shell:camera', () => {
  it('documents a large sphere radius ≫ camera height ratio and safe maxZoom', () => {
    expect(WORLD.sphereRadius / WORLD.cameraHeight).toBeGreaterThan(15);
    expect(WORLD.maxZoom).toBeLessThan(WORLD.sphereRadius * 0.2);
    expect(WORLD.maxPan).toBeGreaterThanOrEqual(60);
    const label = describeCameraGreybox();
    expect(label).toContain(`r=${WORLD.sphereRadius}`);
    expect(label).toContain(`h=${WORLD.cameraHeight}`);
  });

  it('sets touch-action: none on the canvas element and prevents default on iOS touch gestures', () => {
    const dom = createFakeDom();
    const camera = new THREE.PerspectiveCamera(WORLD.fov, 390 / 844, 0.2, 750);
    const controls = new PatchCameraControls(camera, dom as unknown as HTMLElement, {
      sphereRadius: WORLD.sphereRadius,
      patchOrigin: new THREE.Vector3(0, 0, WORLD.sphereRadius),
    });

    expect(dom.style.touchAction).toBe('none');

    const startPrevent = dom.emit('touchstart', {
      touches: [{ identifier: 1, clientX: 200, clientY: 400 }],
    });
    const movePrevent = dom.emit('touchmove', {
      touches: [{ identifier: 1, clientX: 120, clientY: 500 }],
    });
    const gesturePrevent = dom.emit('gesturechange', {});

    expect(startPrevent).toHaveBeenCalled();
    expect(movePrevent).toHaveBeenCalled();
    expect(gesturePrevent).toHaveBeenCalled();

    controls.dispose();
    expect(dom.listenerCount()).toBe(0);
  });

  it('pans seamlessly along great-circle arcs on 1-finger drag for 360° and 720° with zero edge clamp', () => {
    const dom = createFakeDom();
    const camera = new THREE.PerspectiveCamera(WORLD.fov, 390 / 844, 0.25, 1100);
    const controls = new PatchCameraControls(camera, dom as unknown as HTMLElement, {
      sphereRadius: WORLD.sphereRadius,
      patchOrigin: new THREE.Vector3(0, 0, WORLD.sphereRadius),
    });

    const initial = controls.getState();
    dom.emit('touchstart', {
      touches: [{ identifier: 0, clientX: 195, clientY: 420 }],
    });
    dom.emit('touchmove', {
      touches: [{ identifier: 0, clientX: 95, clientY: 540 }],
    });
    dom.emit('touchend', { touches: [] });

    const moved = controls.getState();
    expect(Math.hypot(moved.panX - initial.panX, moved.panZ - initial.panZ)).toBeGreaterThan(2);

    // Pan past legacy maxPan (90° = pi/2 * R >> 66) with zero radial clamp!
    controls.setPose({ panX: 0, panZ: 0, yaw: 0 });
    const arcStart = controls.getState().greatCircleArcRad;
    const quarterTurn = (Math.PI * 0.5) * WORLD.sphereRadius;
    controls.panByTangentDelta(quarterTurn, 0);
    const at90 = controls.getState();
    expect(at90.panX).toBeGreaterThan(WORLD.maxPan * 4);
    expect(at90.anchorNormal[0]).toBeCloseTo(1, 4);
    expect(at90.anchorNormal[2]).toBeCloseTo(0, 4);

    // Complete 360° and 720° great-circle revolutions back to home pole!
    controls.panByTangentDelta(quarterTurn * 3, 0);
    const at360 = controls.getState();
    expect(at360.anchorNormal[2]).toBeCloseTo(1, 5);
    expect(Math.hypot(at360.panX, at360.panZ)).toBeLessThan(1e-4);

    controls.panByTangentDelta(0, Math.PI * 2 * WORLD.sphereRadius);
    const at720 = controls.getState();
    expect(at720.anchorNormal[2]).toBeCloseTo(1, 5);
    expect(at720.greatCircleArcRad - arcStart).toBeCloseTo(Math.PI * 4, 4);
  });

  it('supports 2-finger pinch-to-zoom, 2-finger twist orbit, and wheel zoom within [minZoom, maxZoom]', () => {
    const dom = createFakeDom();
    const camera = new THREE.PerspectiveCamera(WORLD.fov, 390 / 844, 0.2, 750);
    const controls = new PatchCameraControls(camera, dom as unknown as HTMLElement, {
      sphereRadius: WORLD.sphereRadius,
      patchOrigin: new THREE.Vector3(0, 0, WORLD.sphereRadius),
    });

    const startHeight = controls.getState().height;
    const startYaw = controls.getState().yaw;

    dom.emit('touchstart', {
      touches: [
        { identifier: 1, clientX: 150, clientY: 400 },
        { identifier: 2, clientX: 250, clientY: 400 },
      ],
    });
    // The first move takes the fingers past their slop; the pinch and twist follow from there.
    dom.emit('touchmove', {
      touches: [
        { identifier: 1, clientX: 135, clientY: 380 },
        { identifier: 2, clientX: 265, clientY: 420 },
      ],
    });
    dom.emit('touchmove', {
      touches: [
        { identifier: 1, clientX: 90, clientY: 330 },
        { identifier: 2, clientX: 310, clientY: 470 },
      ],
    });
    dom.emit('touchend', { touches: [] });

    const afterPinchIn = controls.getState();
    expect(afterPinchIn.height).toBeLessThan(startHeight);
    expect(afterPinchIn.yaw).not.toBeCloseTo(startYaw, 3);
    // Lifting both fingers leaves nothing running.
    controls.update(1 / 60, false);
    expect(controls.getState().height).toBe(afterPinchIn.height);
    expect(controls.getState().yaw).toBe(afterPinchIn.yaw);

    controls.zoomByScale(0.001);
    expect(controls.getState().height).toBeCloseTo(WORLD.minZoom, 5);

    controls.zoomByScale(1000);
    expect(controls.getState().height).toBeCloseTo(WORLD.maxZoom, 5);

    dom.emit('wheel', { deltaY: -120, ctrlKey: true });
    expect(controls.getState().height).toBeLessThan(WORLD.maxZoom);

    controls.orbitBy(0, -10);
    expect(controls.getState().pitch).toBeCloseTo(WORLD.minPitch, 5);
    controls.orbitBy(0, 10);
    expect(controls.getState().pitch).toBeCloseTo(WORLD.maxPitch, 5);
  });

  it('handles shell:mode (preview vs play) and shell:camera actions (zoom, reset, biome focus)', () => {
    const terrain = createTerrainField(20261128);
    const dom = createFakeDom();
    const camera = new THREE.PerspectiveCamera(WORLD.fov, 390 / 844, 0.2, 750);
    const controls = new PatchCameraControls(camera, dom as unknown as HTMLElement, {
      sphereRadius: WORLD.sphereRadius,
      patchOrigin: new THREE.Vector3(0, 0, WORLD.sphereRadius),
      mode: 'preview',
      getGroundHeight: (x, z) => terrain.heightAt(x, z),
      getBiomeFocusPose: (b) => terrain.findBiomeFocusPose(b),
    });

    expect(controls.getMode()).toBe('preview');
    const previewBefore = controls.getState();

    // Touch drag is suppressed during Homescreen preview mode.
    dom.emit('touchstart', { touches: [{ identifier: 1, clientX: 200, clientY: 400 }] });
    dom.emit('touchmove', { touches: [{ identifier: 1, clientX: 40, clientY: 200 }] });
    expect(controls.getState().panX).toBeCloseTo(previewBefore.panX, 5);

    // Gentle drift advances when reduceMotion is false, freezes when reduceMotion is true.
    controls.update(1.2, false);
    expect(controls.getState().yaw).not.toBeCloseTo(previewBefore.yaw, 4);

    controls.update(1.0, true);
    expect(controls.getState().panX).toBeCloseTo(previewBefore.panX, 5);

    // Switch into play mode and test HUD camera helper commands (both camelCase & snake_case).
    controls.setMode('play', true);
    expect(controls.getMode()).toBe('play');

    const baseH = controls.getState().height;
    controls.handleCameraCommand('zoomIn', undefined, true);
    expect(controls.getState().height).toBeLessThan(baseH);

    controls.handleCameraCommand('zoom_out', undefined, true);
    expect(controls.getState().height).toBeGreaterThan(WORLD.minZoom);

    controls.handleCameraCommand('focusBiome', 'mountains', true);
    const mtnPose = controls.getState();
    expect(mtnPose.panZ).toBeLessThan(-10);
    expect(camera.position.length()).toBeGreaterThan(WORLD.sphereRadius + 1.8);

    controls.handleCameraCommand('focus_biome', 'lake', true);
    expect(controls.getState().panX).toBeGreaterThan(5);

    controls.handleCameraCommand('pond', undefined, true);
    expect(controls.getState().panX).toBeGreaterThan(5);

    controls.handleCameraCommand('ocean', undefined, true);
    expect(controls.getState().panX).toBeGreaterThan(25);

    controls.handleCameraCommand('focusBiome', 'volcano', true);
    expect(controls.getState().panX).toBeLessThan(-10);
    expect(controls.getState().panZ).toBeGreaterThan(10);

    controls.handleCameraCommand('default', undefined, true);
    expect(Math.hypot(controls.getState().panX, controls.getState().panZ)).toBeLessThan(8);

    controls.handleCameraCommand('reset', undefined, true);
    expect(Math.hypot(controls.getState().panX, controls.getState().panZ)).toBeLessThan(8);
  });

  it('pans on an unmodified trackpad wheel and smoothly damps pinch/modifier wheel zoom with MIN_CAMERA_TERRAIN_CLEARANCE', () => {
    const peakElevation = 9.5;
    const dom = createFakeDom();
    const camera = new THREE.PerspectiveCamera(WORLD.fov, 390 / 844, 0.2, 750);
    const controls = new PatchCameraControls(camera, dom as unknown as HTMLElement, {
      sphereRadius: WORLD.sphereRadius,
      patchOrigin: new THREE.Vector3(0, 0, WORLD.sphereRadius),
      getGroundHeightAtLocalDir: () => peakElevation,
    });

    const initial = controls.getState();

    // Unmodified two-finger trackpad scroll (`ctrlKey: false`) pans across the globe without zooming!
    const scrollPrevent = dom.emit('wheel', {
      deltaX: 80,
      deltaY: -160,
      deltaMode: 0,
      ctrlKey: false,
    });
    expect(scrollPrevent).toHaveBeenCalled();
    const afterScroll = controls.getState();
    expect(afterScroll.targetHeight).toBeCloseTo(initial.targetHeight, 5);
    expect(afterScroll.greatCircleArcRad).toBeGreaterThan(0.01);
    // A scroll moves the view by the scroll and then stops: no coasting.
    controls.update(1 / 60, false);
    expect(controls.getState().greatCircleArcRad).toBe(afterScroll.greatCircleArcRad);

    // Ctrl-pinch wheel zoom in -> immediate partial step + damped convergence over update(dt)
    const wheelPrevent = dom.emit('wheel', {
      deltaY: -45,
      deltaMode: 0,
      ctrlKey: true,
    });
    expect(wheelPrevent).toHaveBeenCalled();
    const afterWheelEvent = controls.getState();
    expect(afterWheelEvent.targetHeight).toBeLessThan(initial.height);
    expect(afterWheelEvent.height).toBeLessThan(initial.height);
    expect(afterWheelEvent.height).toBeGreaterThan(afterWheelEvent.targetHeight);

    for (let i = 0; i < 45; i += 1) {
      controls.update(1 / 60, false);
    }
    expect(controls.getState().height).toBeCloseTo(
      controls.getState().targetHeight,
      2,
    );

    // Line-mode alt+wheel (`deltaMode = 1`) & WebKit `gesturechange` pinch zoom out/in cleanly
    const beforeLine = controls.getState().targetHeight;
    dom.emit('wheel', { deltaY: 3, deltaMode: 1, altKey: true });
    expect(controls.getState().targetHeight).toBeGreaterThan(beforeLine);

    const beforeGesture = controls.getState().targetHeight;
    dom.emit('gesturestart', { scale: 1 });
    dom.emit('gesturechange', { scale: 1.25 });
    dom.emit('gestureend', { scale: 1.25 });
    expect(controls.getState().targetHeight).toBeLessThan(beforeGesture);

    // HUD +/- zoom commands without `immediate` also damp smoothly and enforce mountain clearance
    controls.handleCameraCommand('zoomIn');
    controls.update(1 / 30, false);

    // Aggressive inward wheel zoom over high peak never violates MIN_CAMERA_TERRAIN_CLEARANCE
    for (let i = 0; i < 25; i += 1) {
      dom.emit('wheel', { deltaY: -800, deltaMode: 0, ctrlKey: true });
      controls.update(1 / 60, false);
    }
    expect(controls.getState().height).toBeGreaterThanOrEqual(WORLD.minZoom);
    expect(camera.position.length()).toBeGreaterThanOrEqual(
      WORLD.sphereRadius + peakElevation + MIN_CAMERA_TERRAIN_CLEARANCE - 1e-4,
    );
  });
});
