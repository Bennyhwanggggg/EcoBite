import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';

import { createTouchRig, PHONE_SCREENS, samePose, type TouchRig } from '../__tests__/helpers/touchRig';
import { CAMERA_TUNING } from './cameraTuning';
import { MAX_TAP_TRAVEL_PX } from './creatureInspector';
import { WORLD } from './palette';

const ZOOMS = [WORLD.minZoom, 8, WORLD.cameraHeight, 32, WORLD.maxZoom];
const SCREENS = Object.entries(PHONE_SCREENS);
const HOME = { panX: 0, panZ: 0, yaw: 0, pitch: 0.54 };

let rig: TouchRig | null = null;
const open = (options?: Parameters<typeof createTouchRig>[0]): TouchRig => {
  rig = createTouchRig(options);
  return rig;
};
afterEach(() => {
  rig?.dispose();
  rig = null;
});

/** Ground moved per finger pixel by a drag across mid-screen, measured after the tap slop. */
function measureDragGain(r: TouchRig, dx: number, dy: number): number {
  const from = { x: r.centre.x - dx / 2, y: r.centre.y - dy / 2 };
  const to = { x: r.centre.x + dx / 2, y: r.centre.y + dy / 2 };
  const before = r.anchor();
  r.drag(from, to, 400);
  r.wait(300);
  r.up();
  return r.groundBetween(before, r.anchor()) / (Math.hypot(dx, dy) - CAMERA_TUNING.tapSlopPx);
}

describe('pan feel: the ground follows the finger', () => {
  it.each(SCREENS)('keeps the grabbed ground under the finger at every zoom (%s)', (_name, screen) => {
    const r = open(screen);
    const drags = [
      { from: { x: screen.width * 0.8, y: screen.height * 0.55 }, to: { x: screen.width * 0.2, y: screen.height * 0.55 } },
      { from: { x: screen.width * 0.5, y: screen.height * 0.42 }, to: { x: screen.width * 0.5, y: screen.height * 0.8 } },
      { from: { x: screen.width * 0.2, y: screen.height * 0.85 }, to: { x: screen.width * 0.75, y: screen.height * 0.5 } },
    ];
    for (const height of ZOOMS) {
      for (const { from, to } of drags) {
        r.controls.setPose({ ...HOME, height });
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        const at = (px: number) => ({
          id: 1,
          x: from.x + ((to.x - from.x) * px) / length,
          y: from.y + ((to.y - from.y) * px) / length,
        });
        r.down([at(0)]);
        r.move([at(CAMERA_TUNING.tapSlopPx + 2)]);
        const held = r.controls.groundAtClientPoint(at(12).x, at(12).y);
        expect(held, `ground under the finger at zoom ${height}`).not.toBeNull();
        let px = 20;
        for (; px <= length; px += 8) {
          r.move([at(px)]);
          expect(r.driftPx(held!, at(px)), `drift at zoom ${height}, ${px}px in`).toBeLessThan(0.05);
        }
        r.wait(200);
        r.up();
        expect(r.frames(30).movedForMs).toBe(0);
        expect(r.driftPx(held!, at(px - 8))).toBeLessThan(0.05);
      }
    }
  });

  it.each(SCREENS)('moves ground in proportion to the zoom, with no screen-density factor (%s)', (_name, screen) => {
    const r = open(screen);
    const gains = ZOOMS.map((height) => {
      r.controls.setPose({ ...HOME, height });
      const centre = r.controls.getScreenCentreGroundPerPx();
      const across = measureDragGain(r, -60, 0);
      r.controls.setPose({ ...HOME, height });
      const along = measureDragGain(r, 0, 60);
      // A short drag across mid-screen moves the ground at the mid-screen rate.
      expect(across / centre.across).toBeGreaterThan(0.97);
      expect(across / centre.across).toBeLessThan(1.03);
      expect(along / centre.along).toBeGreaterThan(0.9);
      expect(along / centre.along).toBeLessThan(1.1);
      return across;
    });
    for (let i = 0; i < ZOOMS.length; i += 1) {
      const expected = (gains[2]! * ZOOMS[i]!) / ZOOMS[2]!;
      expect(gains[i]! / expected).toBeGreaterThan(0.98);
      expect(gains[i]! / expected).toBeLessThan(1.02);
    }
  });

  it('is far slower than the old fixed gain: about 0.02 render units per pixel at the default zoom', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    const across = measureDragGain(r, -120, 0);
    // The old mapping moved 0.33 render units per pixel on this screen at this zoom.
    expect(across).toBeGreaterThan(0.015);
    expect(across).toBeLessThan(0.025);
  });

  it('caps how fast ground near the horizon can be dragged', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    r.controls.setPose({ ...HOME, height: WORLD.maxZoom });
    const centre = r.controls.getScreenCentreGroundPerPx();
    const before = r.anchor();
    // The top of the screen is sky and horizon at this zoom.
    r.drag({ x: r.centre.x, y: 30 }, { x: r.centre.x, y: 230 }, 400);
    r.wait(300);
    r.up();
    const perPx = r.groundBetween(before, r.anchor()) / (200 - CAMERA_TUNING.tapSlopPx);
    expect(perPx).toBeGreaterThan(0);
    expect(perPx).toBeLessThanOrEqual(centre.along * CAMERA_TUNING.drag.maxGainVsScreenCentre * 1.01);
  });
});

describe('glide: only from the finger release speed, modest, soon over', () => {
  const across = (r: TouchRig, px: number) => ({
    from: { x: r.centre.x + px / 2, y: r.centre.y },
    to: { x: r.centre.x - px / 2, y: r.centre.y },
  });

  /** Flick across mid-screen, lift while moving, and report the glide in finger pixels. */
  function flick(r: TouchRig, speedPxPerSec: number, fps = 60) {
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    const { from, to } = across(r, 240);
    const start = r.anchor();
    r.drag(from, to, speedPxPerSec);
    const atLift = r.anchor();
    r.up();
    const groundPerPx = r.groundBetween(start, atLift) / (240 - CAMERA_TUNING.tapSlopPx);
    const glide = r.frames(Math.ceil(fps * 2), fps);
    const dragDir = atLift.clone().sub(start).normalize();
    const glideDir = r.anchor().sub(atLift).normalize();
    return { glidePx: glide.groundRu / groundPerPx, movedForMs: glide.movedForMs, sameWay: dragDir.dot(glideDir) };
  }

  it('a slow drag that stops before lifting does not glide at all', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    for (const stopMs of [CAMERA_TUNING.glide.stillBeforeLiftMs + 1, 100, 300, 1000]) {
      r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
      const { from, to } = across(r, 150);
      r.drag(from, to, 250);
      const atLift = r.pose();
      r.up([], stopMs);
      expect(r.controls.isGliding()).toBe(false);
      expect(r.frames(120).movedForMs, `stopped ${stopMs}ms before lifting`).toBe(0);
      expect(samePose(atLift, r.pose())).toBe(true);
    }
  });

  it('a fast drag that stops before lifting does not glide either', () => {
    const r = open(PHONE_SCREENS.pixel6);
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    const { from, to } = across(r, 300);
    r.drag(from, to, 2500);
    r.up([], 80);
    expect(r.frames(120).movedForMs).toBe(0);
  });

  it('a slow drag does not glide even when lifted while moving', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    const { from, to } = across(r, 150);
    r.drag(from, to, CAMERA_TUNING.glide.minReleaseSpeedPxPerSec * 0.8);
    r.up();
    expect(r.frames(120).movedForMs).toBe(0);
  });

  it('a flick glides on in its own direction, by less than the flick, and ends within the limit', () => {
    const tune = CAMERA_TUNING.glide;
    for (const [, screen] of SCREENS) {
      const r = open(screen);
      const result = flick(r, 2000);
      expect(result.sameWay).toBeGreaterThan(0.999);
      expect(result.glidePx).toBeGreaterThan(120);
      expect(result.glidePx).toBeLessThanOrEqual((tune.carry * 2000) / tune.decayPerSec);
      expect(result.movedForMs).toBeGreaterThan(200);
      expect(result.movedForMs).toBeLessThanOrEqual(tune.maxDurationMs + 1000 / 60);
      expect(r.controls.isGliding()).toBe(false);
      r.dispose();
    }
    rig = null;
  });

  it('a faster flick glides further, up to a ceiling', () => {
    const tune = CAMERA_TUNING.glide;
    const r = open(PHONE_SCREENS.galaxyS25);
    const gentle = flick(r, 700);
    const brisk = flick(r, 1500);
    const wild = flick(r, 9000);
    const wilder = flick(r, 14000);
    expect(gentle.glidePx).toBeGreaterThan(20);
    expect(brisk.glidePx).toBeGreaterThan(gentle.glidePx * 1.5);
    expect(wild.glidePx).toBeGreaterThan(brisk.glidePx);
    const ceiling = (tune.carry * tune.maxReleaseSpeedPxPerSec) / tune.decayPerSec;
    for (const result of [gentle, brisk, wild, wilder]) {
      expect(result.glidePx).toBeLessThanOrEqual(ceiling * 1.01);
      expect(result.movedForMs).toBeLessThanOrEqual(tune.maxDurationMs + 1000 / 60);
      // Whatever the tuning says, the wildest flick coasts about a screen width for under a second.
      expect(result.glidePx).toBeLessThan(450);
      expect(result.movedForMs).toBeLessThanOrEqual(1000);
    }
    expect(Math.abs(wild.glidePx - wilder.glidePx)).toBeLessThan(ceiling * 0.05);
  });

  it('glides the same distance at 30, 60 and 120 frames per second', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    const at60 = flick(r, 2000, 60);
    for (const fps of [30, 120]) {
      const other = flick(r, 2000, fps);
      expect(other.glidePx / at60.glidePx).toBeGreaterThan(0.97);
      expect(other.glidePx / at60.glidePx).toBeLessThan(1.03);
    }
  });

  it('a touch stops a glide at once, and a cancelled touch never starts one', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    let swipe = across(r, 240);
    r.drag(swipe.from, swipe.to, 2000);
    r.up();
    r.frames(6);
    expect(r.controls.isGliding()).toBe(true);
    r.down([{ id: 2, x: 100, y: 400 }]);
    expect(r.controls.isGliding()).toBe(false);
    const held = r.pose();
    r.controls.update(1 / 60);
    r.up();
    expect(r.frames(60).movedForMs).toBe(0);
    expect(samePose(held, r.pose())).toBe(true);

    swipe = across(r, 240);
    r.drag(swipe.from, swipe.to, 2000);
    r.cancel();
    expect(r.controls.isGliding()).toBe(false);
    expect(r.frames(60).movedForMs).toBe(0);
  });

  it('does not glide with reduce motion on', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    const swipe = across(r, 240);
    r.drag(swipe.from, swipe.to, 2000);
    r.up();
    const lifted = r.anchor();
    for (let i = 0; i < 60; i += 1) r.controls.update(1 / 60, true);
    expect(r.groundBetween(lifted, r.anchor())).toBe(0);
  });
});

describe('the camera moves only because of a gesture', () => {
  it('a tap never moves the camera, however the finger rolls inside the tap slop', () => {
    expect(CAMERA_TUNING.tapSlopPx).toBe(MAX_TAP_TRAVEL_PX);
    for (const [, screen] of SCREENS) {
      const r = open(screen);
      for (const height of ZOOMS) {
        r.controls.setPose({ ...HOME, height });
        const rest = r.pose();
        const x = r.centre.x;
        const y = r.centre.y;
        const rolls: [number, number][][] = [
          [],
          [[2, 2]],
          [[3, 2], [5, 4]],
          [[6, 6]],
          [[-4, 3], [1, -6], [7, 0], [-7, 5]],
          [[9.9, 0]],
          [[0, -9.9]],
        ];
        for (const roll of rolls) {
          r.down([{ id: 1, x, y }]);
          for (const [dx, dy] of roll) r.move([{ id: 1, x: x + dx, y: y + dy }], 4);
          r.up([], 4);
          expect(samePose(rest, r.pose()), `tap with roll ${JSON.stringify(roll)}`).toBe(true);
          expect(r.frames(90).movedForMs).toBe(0);
          expect(samePose(rest, r.pose())).toBe(true);
        }
        // A long press that wanders inside the slop is still not a drag.
        r.down([{ id: 1, x, y }]);
        for (let i = 0; i < 80; i += 1) {
          r.move([{ id: 1, x: x + Math.sin(i) * 6, y: y + Math.cos(i * 1.7) * 6 }], 16);
          r.controls.update(1 / 60);
        }
        r.up();
        expect(r.frames(60).movedForMs).toBe(0);
        expect(samePose(rest, r.pose())).toBe(true);
      }
      r.dispose();
    }
    rig = null;
  });

  it('starts a drag where the finger left the tap slop, without replaying the slop', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    const perPx = r.controls.getScreenCentreGroundPerPx().across;
    const before = r.anchor();
    r.down([{ id: 1, x: 200, y: r.centre.y }]);
    r.move([{ id: 1, x: 200 - CAMERA_TUNING.tapSlopPx - 1, y: r.centre.y }]);
    // One pixel past the slop moves one pixel of ground, not eleven.
    expect(r.groundBetween(before, r.anchor()) / perPx).toBeLessThan(1.2);
    expect(r.groundBetween(before, r.anchor()) / perPx).toBeGreaterThan(0.8);
    r.up([], 200);
  });

  it('lifting one finger of a pinch does not jump, and the finger left behind does not fling', () => {
    for (const [, screen] of SCREENS) {
      const r = open(screen);
      r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
      const y = r.centre.y;
      const a = (i: number) => ({ id: 1, x: r.centre.x - 60 - i * 5, y: y - i });
      const b = (i: number) => ({ id: 2, x: r.centre.x + 60 + i * 5, y: y + i });
      r.down([a(0)]);
      r.down([a(0), b(0)]);
      for (let i = 1; i <= 12; i += 1) r.move([a(i), b(i)], 16);
      const zoomed = r.pose();
      expect(zoomed.height).toBeLessThan(WORLD.cameraHeight * 0.6);

      // One finger lifts while the pinch is still moving.
      r.up([a(12)]);
      expect(samePose(zoomed, r.pose())).toBe(true);
      r.controls.update(1 / 60);
      expect(samePose(zoomed, r.pose())).toBe(true);

      // The finger left behind rolls a little as it lifts.
      r.move([{ id: 1, x: a(12).x + 3, y: a(12).y + 2 }], 6);
      r.move([{ id: 1, x: a(12).x + 6, y: a(12).y + 5 }], 6);
      expect(samePose(zoomed, r.pose())).toBe(true);
      r.up([], 6);
      expect(r.frames(120).movedForMs).toBe(0);
      expect(samePose(zoomed, r.pose())).toBe(true);
      r.dispose();
    }
    rig = null;
  });

  it('a pinch leaves no zoom, turn or pan running after the fingers lift', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    for (const holdMs of [0, 1000]) {
      r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
      const a = (i: number) => ({ id: 1, x: r.centre.x - 60 - i * 5, y: r.centre.y - i * 3 });
      const b = (i: number) => ({ id: 2, x: r.centre.x + 60 + i * 5, y: r.centre.y + i * 3 });
      r.down([a(0), b(0)]);
      for (let i = 1; i <= 12; i += 1) r.move([a(i), b(i)], 16);
      r.wait(holdMs);
      const atLift = r.pose();
      expect(atLift.height).toBeLessThan(WORLD.cameraHeight * 0.7);
      r.up();
      expect(r.frames(120).movedForMs, `lifted ${holdMs}ms after the pinch`).toBe(0);
      expect(samePose(atLift, r.pose())).toBe(true);
    }
  });

  it('pinch zooms about the fingers: the ground between them stays between them', () => {
    for (const [, screen] of SCREENS) {
      const r = open(screen);
      r.controls.setPose({ ...HOME, height: 24 });
      const mid = { x: screen.width * 0.36, y: screen.height * 0.66 };
      const fingers = (spread: number, shift = 0) => [
        { id: 1, x: mid.x - spread / 2 + shift, y: mid.y + shift },
        { id: 2, x: mid.x + spread / 2 + shift, y: mid.y + shift },
      ];
      r.down(fingers(80));
      r.move(fingers(80 + CAMERA_TUNING.pinch.zoomSlopPx + 2));
      const held = r.controls.groundAtClientPoint(mid.x, mid.y)!;
      const before = r.controls.getState().height;
      for (let spread = 100; spread <= 220; spread += 10) {
        r.move(fingers(spread));
        expect(r.driftPx(held, mid)).toBeLessThan(0.05);
      }
      // 90px of spread became 220px: the eye is that much closer.
      expect(r.controls.getState().height / before).toBeCloseTo(90 / 220, 2);
      // Both fingers move together: the ground goes with them.
      for (let shift = 5; shift <= 40; shift += 5) {
        r.move(fingers(220, shift));
        expect(r.driftPx(held, { x: mid.x + shift, y: mid.y + shift })).toBeLessThan(0.05);
      }
      r.up();
      expect(r.frames(60).movedForMs).toBe(0);
      r.dispose();
    }
    rig = null;
  });

  it('two resting fingers do nothing, and a small twist while pinching does not turn the view', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    const rest = r.pose();
    const pair = (spread: number, angle: number) => [
      { id: 1, x: r.centre.x - (Math.cos(angle) * spread) / 2, y: r.centre.y - (Math.sin(angle) * spread) / 2 },
      { id: 2, x: r.centre.x + (Math.cos(angle) * spread) / 2, y: r.centre.y + (Math.sin(angle) * spread) / 2 },
    ];
    r.down(pair(120, 0));
    for (let i = 0; i < 30; i += 1) {
      r.move(pair(120 + Math.sin(i) * 5, Math.sin(i * 1.3) * 0.04), 16);
      r.controls.update(1 / 60);
    }
    expect(samePose(rest, r.pose())).toBe(true);

    // A pinch whose fingers turn less than the twist slop zooms without turning.
    const slop = CAMERA_TUNING.pinch.twistSlopRad;
    for (let i = 1; i <= 10; i += 1) r.move(pair(120 + i * 10, slop * 0.08 * i), 16);
    expect(r.controls.getState().height).toBeLessThan(rest.height);
    expect(r.controls.getState().yaw).toBe(rest.yaw);

    // A deliberate twist turns the view by the twist past the point it engaged.
    for (let i = 1; i <= 10; i += 1) r.move(pair(220, slop * 0.8 + 0.1 * i), 16);
    expect(r.controls.getState().yaw - rest.yaw).toBeGreaterThan(0.6);
    expect(r.controls.getState().yaw - rest.yaw).toBeLessThanOrEqual(1.0 + 1e-9);
    r.up();
    expect(r.frames(60).movedForMs).toBe(0);
  });

  it('a second finger landing or lifting mid-drag never jumps the camera', () => {
    const r = open(PHONE_SCREENS.pixel6);
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    const one = (x: number) => ({ id: 1, x, y: r.centre.y });
    const grip = { id: 2, x: r.width - 4, y: r.height * 0.7 };
    r.down([one(300)]);
    for (let x = 290; x >= 240; x -= 10) r.move([one(x)]);
    const dragging = r.pose();
    r.down([one(240), grip]);
    expect(samePose(dragging, r.pose())).toBe(true);
    r.up([one(240)]);
    expect(samePose(dragging, r.pose())).toBe(true);
    r.up();
    expect(r.frames(60).movedForMs).toBe(0);
    expect(samePose(dragging, r.pose())).toBe(true);
  });

  it('a finger held still keeps the globe still, even while the camera eases over steep terrain', () => {
    // A ramp steeper than the view is tilted: the hardest case for a ground-anchored drag.
    const steep = (ux: number, _uy: number, uz: number) => 6 + 900 * ux - 500 * uz;
    const r = open({ ...PHONE_SCREENS.galaxyS25, controls: { getGroundHeightAtLocalDir: steep } });
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    r.drag({ x: 260, y: 500 }, { x: 110, y: 380 }, 900);
    const atStop = r.anchor();
    const eyeAtStop = r.camera.position.clone();
    let eyeTravel = 0;
    for (let i = 0; i < 180; i += 1) {
      r.wait(1000 / 60);
      r.controls.update(1 / 60);
      expect(r.groundBetween(atStop, r.anchor())).toBe(0);
      eyeTravel = Math.max(eyeTravel, r.camera.position.distanceTo(eyeAtStop));
    }
    // The camera did rise or fall over the ramp; the globe under the finger did not move.
    expect(eyeTravel).toBeGreaterThan(0);
    r.up();
    expect(r.groundBetween(atStop, r.anchor())).toBe(0);
    const settle = r.frames(180);
    expect(settle.groundRu).toBe(0);
  });

  it('moves the same ground for the same drag at home, the antipode and both poles: no seam', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    const R = WORLD.sphereRadius;
    const places = [
      { panX: 0, panZ: 0 },
      { panX: Math.PI * R - 2, panZ: 0 },
      { panX: 0, panZ: -(Math.PI / 2) * R + 2 },
      { panX: 0, panZ: (Math.PI / 2) * R - 2 },
      { panX: -(Math.PI * 0.75) * R, panZ: 3 },
    ];
    const stepsByPlace = places.map((place) => {
      r.controls.setPose({ ...place, yaw: 0, pitch: 0.54, height: WORLD.maxZoom });
      r.down([{ id: 1, x: 330, y: r.centre.y }]);
      r.move([{ id: 1, x: 315, y: r.centre.y }]);
      let last = r.anchor();
      const steps: number[] = [];
      // 300px at the widest zoom carries the view across the pole or the antipode.
      for (let x = 305; x >= 15; x -= 10) {
        r.move([{ id: 1, x, y: r.centre.y }]);
        const next = r.anchor();
        steps.push(r.groundBetween(last, next));
        expect(Number.isFinite(next.x + next.y + next.z)).toBe(true);
        last = next;
      }
      r.up([], 200);
      return steps;
    });
    const home = stepsByPlace[0]!;
    expect(Math.min(...home)).toBeGreaterThan(0.3);
    // Every 10px step moves the ground exactly as it does at home, wherever on the globe it is.
    for (const steps of stepsByPlace) {
      steps.forEach((step, i) => expect(step / home[i]!).toBeCloseTo(1, 6));
      expect(Math.max(...steps) / Math.min(...steps)).toBeLessThan(1.05);
    }
  });

  it('pointer and touch events for one finger move the camera once, not twice', () => {
    const run = (withPointerEvents: boolean) => {
      const r = createTouchRig(PHONE_SCREENS.galaxyS25);
      r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
      const before = r.anchor();
      const pointer = (type: string, x: number) => {
        if (!withPointerEvents) return;
        r.dom.emit(type, { pointerId: 5, pointerType: 'touch', clientX: x, clientY: r.centre.y, button: 0 });
        r.hostWindow.emit(type, { pointerId: 5, pointerType: 'touch', clientX: x, clientY: r.centre.y, button: 0 });
      };
      // Android WebView order: the pointer event first, then the touch event, for every step.
      pointer('pointerdown', 300);
      r.down([{ id: 0, x: 300, y: r.centre.y }]);
      for (let x = 290; x >= 100; x -= 10) {
        r.wait(8);
        pointer('pointermove', x);
        r.move([{ id: 0, x, y: r.centre.y }], 0);
      }
      r.wait(200);
      pointer('pointerup', 100);
      r.up([], 0);
      const moved = r.groundBetween(before, r.anchor());
      const after = r.frames(60).movedForMs;
      r.dispose();
      return { moved, after };
    };
    const touchOnly = run(false);
    const both = run(true);
    expect(both.moved).toBeCloseTo(touchOnly.moved, 9);
    expect(both.after).toBe(0);
  });

  it('losing the window mid-drag lets go of the finger: no glide, and no jump on the next touch', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    for (const lose of [
      () => r.hostWindow.emit('blur'),
      () => {
        r.hostDocument.visibilityState = 'hidden';
        r.hostDocument.emit('visibilitychange');
        r.hostDocument.visibilityState = 'visible';
      },
      () => r.controls.setEnabled(false),
    ]) {
      r.controls.setEnabled(true);
      r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
      r.drag({ x: 300, y: 400 }, { x: 120, y: 400 }, 2000);
      const dropped = r.pose();
      lose();
      r.controls.setEnabled(true);
      expect(r.controls.isGliding()).toBe(false);
      expect(r.frames(60).movedForMs).toBe(0);

      // The lift never arrived. The finger's next report, wherever it is, must not jump the view.
      r.move([{ id: 1, x: 40, y: 700 }]);
      expect(samePose(dropped, r.pose())).toBe(true);
      r.up();
      expect(r.frames(60).movedForMs).toBe(0);
      expect(samePose(dropped, r.pose())).toBe(true);
    }
  });

  it('never glides after a wheel scroll', () => {
    const r = open(PHONE_SCREENS.galaxyS25);
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    const before = r.anchor();
    r.dom.emit('wheel', { deltaX: 80, deltaY: -160, deltaMode: 0, ctrlKey: false });
    expect(r.groundBetween(before, r.anchor())).toBeGreaterThan(1);
    expect(r.frames(60).movedForMs).toBe(0);
  });

  it('holds still with nothing touching it, across pause, resume and a repeated play mode', () => {
    const r = open(PHONE_SCREENS.pixel6);
    const terrainFree = new THREE.Vector3();
    r.controls.setPose({ ...HOME, height: WORLD.cameraHeight });
    const rest = r.pose();
    r.controls.setEnabled(false);
    r.controls.setEnabled(true);
    r.controls.setMode('play');
    expect(r.frames(240).movedForMs).toBe(0);
    expect(samePose(rest, r.pose())).toBe(true);
    expect(r.controls.getAnchorNormal(terrainFree).distanceTo(rest.anchor)).toBe(0);
  });
});
