import * as THREE from 'three';
import { vi } from 'vitest';

import { PatchCameraControls, type PatchCameraOptions } from '../../render/cameraControls';
import { WORLD } from '../../render/palette';

export type Finger = { id: number; x: number; y: number };

/** CSS viewports of the phones the pan report came from. */
export const PHONE_SCREENS = {
  galaxyS25: { width: 360, height: 780 },
  pixel6: { width: 412, height: 915 },
} as const;

type Listener = (event: unknown) => void;

/**
 * Camera controls on a canvas stand-in, with a clock the test owns. Events carry that
 * clock's time the way browser touch events carry the time the finger moved.
 */
export function createTouchRig(
  options: {
    width?: number;
    height?: number;
    controls?: Partial<PatchCameraOptions>;
  } = {},
) {
  const width = options.width ?? 390;
  const height = options.height ?? 844;
  let nowMs = 1000;
  const clockSpy = vi.spyOn(performance, 'now').mockImplementation(() => nowMs);

  const makeTarget = () => {
    const listeners = new Map<string, Set<Listener>>();
    return {
      addEventListener(type: string, fn: Listener) {
        let set = listeners.get(type);
        if (!set) listeners.set(type, (set = new Set()));
        set.add(fn);
      },
      removeEventListener(type: string, fn: Listener) {
        listeners.get(type)?.delete(fn);
      },
      emit(type: string, init: Record<string, unknown> = {}) {
        const event = { type, cancelable: true, preventDefault() {}, timeStamp: nowMs, ...init };
        for (const fn of [...(listeners.get(type) ?? [])]) fn(event);
      },
    };
  };

  const hostWindow = makeTarget();
  const hostDocument = { ...makeTarget(), defaultView: hostWindow, visibilityState: 'visible' };
  const dom = {
    ...makeTarget(),
    clientWidth: width,
    clientHeight: height,
    style: {} as Record<string, string>,
    ownerDocument: hostDocument,
    setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height, right: width, bottom: height }),
  };

  const camera = new THREE.PerspectiveCamera(WORLD.fov, width / height, 0.25, 1100);
  const controls = new PatchCameraControls(camera, dom as unknown as HTMLElement, {
    sphereRadius: WORLD.sphereRadius,
    patchOrigin: new THREE.Vector3(0, 0, WORLD.sphereRadius),
    ...options.controls,
  });

  const touches = (fingers: readonly Finger[]) =>
    fingers.map((f) => ({ identifier: f.id, clientX: f.x, clientY: f.y }));

  const rig = {
    dom,
    hostWindow,
    hostDocument,
    camera,
    controls,
    width,
    height,
    centre: { x: width / 2, y: height / 2 },
    now: () => nowMs,
    wait(ms: number) {
      nowMs += ms;
    },
    /** Fingers on the screen after one lands. */
    down(fingers: readonly Finger[]) {
      dom.emit('touchstart', { touches: touches(fingers) });
    },
    move(fingers: readonly Finger[], afterMs = 8) {
      nowMs += afterMs;
      dom.emit('touchmove', { touches: touches(fingers) });
    },
    /** Fingers still on the screen after one lifts. */
    up(remaining: readonly Finger[] = [], afterMs = 8) {
      nowMs += afterMs;
      dom.emit('touchend', { touches: touches(remaining) });
    },
    cancel(remaining: readonly Finger[] = [], afterMs = 8) {
      nowMs += afterMs;
      dom.emit('touchcancel', { touches: touches(remaining) });
    },
    /**
     * One finger from `from` to `to` at a steady speed, a move every `stepMs`. The finger
     * stays down; follow with `up()` or `wait()` then `up()`.
     */
    drag(from: { x: number; y: number }, to: { x: number; y: number }, speedPxPerSec: number, stepMs = 8) {
      const distance = Math.hypot(to.x - from.x, to.y - from.y);
      const steps = Math.max(1, Math.round(distance / ((speedPxPerSec * stepMs) / 1000)));
      rig.down([{ id: 1, x: from.x, y: from.y }]);
      for (let i = 1; i <= steps; i += 1) {
        const k = i / steps;
        rig.move([{ id: 1, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }], stepMs);
      }
    },
    /** Render frames with nobody touching the screen. Returns how long the camera kept moving. */
    frames(count: number, fps = 60): { movedForMs: number; groundRu: number } {
      let movedForMs = 0;
      const start = rig.anchor();
      let last = rig.pose();
      for (let i = 1; i <= count; i += 1) {
        nowMs += 1000 / fps;
        controls.update(1 / fps);
        const next = rig.pose();
        if (!samePose(last, next)) movedForMs = (i * 1000) / fps;
        last = next;
      }
      return { movedForMs, groundRu: rig.groundBetween(start, rig.anchor()) };
    },
    anchor: () => controls.getAnchorNormal(new THREE.Vector3()),
    pose() {
      const s = controls.getState();
      return {
        anchor: new THREE.Vector3(...s.anchorNormal),
        height: s.height,
        yaw: s.yaw,
        pitch: s.pitch,
        eye: camera.position.clone(),
      };
    },
    /** Ground distance, in render units, between two look-anchor normals. */
    groundBetween: (a: THREE.Vector3, b: THREE.Vector3) => a.angleTo(b) * WORLD.sphereRadius,
    /** How far, in CSS pixels, a ground point is now drawn from a client point. */
    driftPx(ground: { direction: [number, number, number]; radius: number }, at: { x: number; y: number }) {
      const drawn = controls.clientPointOfGround(ground.direction, ground.radius);
      return Math.hypot(drawn.x - at.x, drawn.y - at.y);
    },
    dispose() {
      controls.dispose();
      clockSpy.mockRestore();
    },
  };
  return rig;
}

export type TouchRig = ReturnType<typeof createTouchRig>;
export type CameraPose = ReturnType<TouchRig['pose']>;

export function samePose(a: CameraPose, b: CameraPose, tolerance = 1e-9): boolean {
  return (
    a.anchor.distanceTo(b.anchor) <= tolerance &&
    a.eye.distanceTo(b.eye) <= tolerance * 1e3 &&
    Math.abs(a.height - b.height) <= tolerance * 1e3 &&
    Math.abs(a.yaw - b.yaw) <= tolerance * 1e3 &&
    Math.abs(a.pitch - b.pitch) <= tolerance * 1e3
  );
}
