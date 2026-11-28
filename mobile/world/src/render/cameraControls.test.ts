import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { describeCameraGreybox, PatchCameraControls } from './cameraControls';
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

  it('pans across the sphere surface on 1-finger touch drag and clamps radially to maxPan', () => {
    const dom = createFakeDom();
    const camera = new THREE.PerspectiveCamera(WORLD.fov, 390 / 844, 0.2, 750);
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

    controls.panByScreenDelta(-50_000, 50_000);
    const clamped = controls.getState();
    expect(Math.hypot(clamped.panX, clamped.panZ)).toBeLessThanOrEqual(WORLD.maxPan + 1e-6);
    expect(Math.hypot(clamped.panX, clamped.panZ)).toBeCloseTo(WORLD.maxPan, 3);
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
    dom.emit('touchmove', {
      touches: [
        { identifier: 1, clientX: 90, clientY: 360 },
        { identifier: 2, clientX: 310, clientY: 440 },
      ],
    });
    dom.emit('touchend', { touches: [] });

    const afterPinchIn = controls.getState();
    expect(afterPinchIn.height).toBeLessThan(startHeight);
    expect(afterPinchIn.yaw).not.toBeCloseTo(startYaw, 3);

    controls.zoomByScale(0.001);
    expect(controls.getState().height).toBeCloseTo(WORLD.minZoom, 5);

    controls.zoomByScale(1000);
    expect(controls.getState().height).toBeCloseTo(WORLD.maxZoom, 5);

    dom.emit('wheel', { deltaY: -120, ctrlKey: false });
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

    controls.handleCameraCommand('focusBiome', 'volcano', true);
    expect(controls.getState().panX).toBeLessThan(-10);
    expect(controls.getState().panZ).toBeGreaterThan(10);

    controls.handleCameraCommand('reset', undefined, true);
    expect(Math.hypot(controls.getState().panX, controls.getState().panZ)).toBeLessThan(8);
  });
});
