import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CAMERA_TUNING } from '../../../world/src/render/cameraTuning';
import { WORLD } from '../../../world/src/render/palette';
import {
  HEADLESS_WEBGL_ARGS,
  openEmbeddedWorld,
  type EmbeddedWorld,
  type TouchPoint,
} from '../helpers/embeddedWorldPage';

// Nothing below waits on the wall clock, so these only bound a run that has stalled.
const JOURNEY_TIMEOUT_MS = process.env.CI ? 300_000 : 120_000;
const BOOT_TIMEOUT_MS = 120_000;

/**
 * How long the camera is watched for movement it should not make, counted on the page's own
 * frame clock: at least this many rendered frames, and at least this much camera time. The
 * world advances its camera by the frame time, capped at 50ms a frame, so a slow software
 * renderer takes longer on the wall clock to show the same thing and no less of it.
 */
const WATCH_FRAMES = 6;
const WATCH_CAMERA_MS = 250;
/** A stalled glide would loop forever; the glide limit is under a second of camera time. */
const REST_FRAME_LIMIT = 2000;

/** CSS size and pixel density of the phones the pan report came from. */
const PHONES = [
  { name: 'Galaxy S25', width: 360, height: 780, deviceScaleFactor: 3 },
  { name: 'Pixel 6', width: 412, height: 915, deviceScaleFactor: 2.625 },
];

type Ground = { direction: [number, number, number]; radius: number };
type Pose = { anchor: [number, number, number]; height: number; yaw: number; eye: [number, number, number] };
type WorldHooks = {
  getCameraState: () => { anchorNormal: [number, number, number]; height: number; yaw: number };
  cameraPos: [number, number, number];
  setPose: (pose: { panX?: number; panZ?: number; height?: number; yaw?: number; pitch?: number }) => void;
  handleCameraCommand: (action: string) => void;
  groundAtClient: (x: number, y: number) => Ground | null;
  clientOfGround: (direction: [number, number, number], radius: number) => { x: number; y: number };
  screenCentreGroundPerPx: () => { across: number; along: number };
  selectCreature: (id: string | null) => {
    entityId: string;
    visibleOnScreen: boolean;
    occludedBehindGlobe: boolean;
    screenX: number;
    screenY: number;
  } | null;
  getSelectedCreature: () => { entityId: string } | null;
  isGliding: () => boolean;
};
type WorldWindow = {
  __ecobiteWorld: WorldHooks;
  __ecobiteDebug: { getSession: () => { attributes: Record<string, number>; state: { entities: { id: string }[] } } };
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function groundBetween(a: Pose, b: Pose): number {
  const dot = a.anchor[0] * b.anchor[0] + a.anchor[1] * b.anchor[1] + a.anchor[2] * b.anchor[2];
  return Math.acos(Math.min(1, Math.max(-1, dot))) * WORLD.sphereRadius;
}

/** Largest difference between two poses: ground moved, eye moved, zoom and heading changed. */
function poseChange(a: Pose, b: Pose) {
  return {
    ground: groundBetween(a, b),
    eye: Math.hypot(a.eye[0] - b.eye[0], a.eye[1] - b.eye[1], a.eye[2] - b.eye[2]),
    height: Math.abs(a.height - b.height),
    yaw: Math.abs(a.yaw - b.yaw),
  };
}

const STILL = { ground: 0, eye: 0, height: 0, yaw: 0 };

describe.each(PHONES)('Journey 11: pan, tap and pinch on a $name screen', (phone) => {
  let browser: Browser;
  let world: EmbeddedWorld;
  const centre = { x: phone.width / 2, y: phone.height / 2 };

  const pose = (): Promise<Pose> =>
    world.page.evaluate(() => {
      const w = (window as unknown as WorldWindow).__ecobiteWorld;
      const s = w.getCameraState();
      return { anchor: s.anchorNormal, height: s.height, yaw: s.yaw, eye: w.cameraPos };
    });

  /** Let the page render this many frames. */
  const renderFrames = (count: number) =>
    world.page.evaluate(
      (frames) =>
        new Promise<void>((resolve) => {
          let seen = 0;
          const tick = () => {
            seen += 1;
            if (seen > frames) resolve();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
      count,
    );

  /**
   * Watch the camera on every rendered frame and report the most it moved from where it was.
   * It watches by frames and camera time, never by the wall clock.
   */
  const watch = async () => {
    const poses = await world.page.evaluate(
      ({ minFrames, minCameraMs }) =>
        new Promise<Pose[]>((resolve) => {
          const w = (window as unknown as WorldWindow).__ecobiteWorld;
          const seen: Pose[] = [];
          let cameraMs = 0;
          let last = performance.now();
          const tick = () => {
            const now = performance.now();
            cameraMs += Math.min(now - last, 50);
            last = now;
            const s = w.getCameraState();
            seen.push({ anchor: s.anchorNormal, height: s.height, yaw: s.yaw, eye: w.cameraPos });
            if (seen.length > minFrames && cameraMs >= minCameraMs) resolve(seen);
            else requestAnimationFrame(tick);
          };
          tick();
        }),
      { minFrames: WATCH_FRAMES, minCameraMs: WATCH_CAMERA_MS },
    );
    const worst = { ...STILL };
    for (const p of poses) {
      const change = poseChange(poses[0]!, p);
      worst.ground = Math.max(worst.ground, change.ground);
      worst.eye = Math.max(worst.eye, change.eye);
      worst.height = Math.max(worst.height, change.height);
      worst.yaw = Math.max(worst.yaw, change.yaw);
    }
    return worst;
  };

  /** Put the camera over open water, where the ground is level, at a zoom. */
  const overWater = async (height: number) => {
    await world.page.evaluate((h) => {
      const w = (window as unknown as WorldWindow).__ecobiteWorld;
      w.handleCameraCommand('ocean');
      // Setting the pose ends the eased move to the ocean, so the camera is at rest at once.
      w.setPose({ height: h, yaw: 0, pitch: 0.54 });
    }, height);
    await renderFrames(2);
  };

  /** Let any glide run out, frame by frame. Resolves false only if it never ends. */
  const comeToRest = () =>
    world.page.evaluate(
      (frameLimit) =>
        new Promise<boolean>((resolve) => {
          const w = (window as unknown as WorldWindow).__ecobiteWorld;
          let seen = 0;
          const tick = () => {
            if (!w.isGliding()) resolve(true);
            else if (seen >= frameLimit) resolve(false);
            else {
              seen += 1;
              requestAnimationFrame(tick);
            }
          };
          tick();
        }),
      REST_FRAME_LIMIT,
    );

  const groundAt = (p: TouchPoint) =>
    world.page.evaluate(
      (at) => (window as unknown as WorldWindow).__ecobiteWorld.groundAtClient(at.x, at.y),
      { x: p.x, y: p.y },
    );
  const drawnAt = (ground: Ground) =>
    world.page.evaluate(
      (g) => (window as unknown as WorldWindow).__ecobiteWorld.clientOfGround(g.direction, g.radius),
      ground,
    );

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true, args: HEADLESS_WEBGL_ARGS });
    world = await openEmbeddedWorld(browser, phone);
    await world.postFromShell({ type: 'shell:mode', mode: 'play' });
    await world.postFromShell({ type: 'shell:load', session: null, environment: { seed: 4242 }, nowMs: Date.now() });
    await world.postFromShell({ type: 'shell:resume' });
    await renderFrames(3);
  }, BOOT_TIMEOUT_MS);

  afterAll(async () => {
    await world?.close();
    await browser?.close();
  }, 30_000);

  it('a tap that rolls a few pixels inspects the animal and leaves the camera exactly where it was', async () => {
    /** An animal drawn well inside the screen right now, and where. */
    const findAnimalOnScreen = () =>
      world.page.evaluate(
        ({ width, height }) => {
          const win = window as unknown as WorldWindow;
          const w = win.__ecobiteWorld;
          for (const e of win.__ecobiteDebug.getSession().state.entities) {
            const vm = w.selectCreature(e.id);
            if (
              vm &&
              vm.visibleOnScreen &&
              !vm.occludedBehindGlobe &&
              vm.screenX > 40 &&
              vm.screenX < width - 40 &&
              vm.screenY > 140 &&
              vm.screenY < height - 160
            ) {
              w.selectCreature(null);
              return { id: e.id, x: vm.screenX, y: vm.screenY };
            }
          }
          w.selectCreature(null);
          return null;
        },
        { width: phone.width, height: phone.height },
      );

    // Find an animal that is on screen from one of a few vantage points.
    let target: { id: string; x: number; y: number } | null = null;
    for (const place of ['default', 'forest', 'lake', 'ocean']) {
      await world.page.evaluate(
        ({ p, height }) => {
          const w = (window as unknown as WorldWindow).__ecobiteWorld;
          w.handleCameraCommand(p);
          w.setPose({ height, pitch: 0.54 });
        },
        { p: place, height: WORLD.cameraHeight },
      );
      // The animals around a new vantage point are placed over the next few frames.
      for (let round = 0; round < 4 && !target; round += 1) {
        await renderFrames(3);
        target = await findAnimalOnScreen();
      }
      if (target) break;
    }
    expect(target, 'an animal on screen to tap').not.toBeNull();
    const { x, y } = target!;

    // 1. A real touch through the browser's input pipeline, with a few pixels of finger roll.
    // Whether it counts as a tap depends on how long the browser took to deliver it, so this
    // part asserts only what must hold however long that was: the camera does not move.
    const before = await pose();
    await Promise.all([
      world.touch('touchStart', [{ x, y }]),
      world.touch('touchMove', [{ x: x + 4, y: y + 3 }]),
      world.touch('touchEnd', []),
    ]);
    expect(poseChange(before, await pose())).toEqual(STILL);
    expect(await watch()).toEqual(STILL);

    // 2. The same tap delivered in one go, so it is a tap by any clock: it opens the inspector.
    // The simulation runs on real time, so the animals are looked up again at the moment of
    // the tap rather than trusted to be where they were.
    const tapAnAnimal = () =>
      world.page.evaluate(
        ({ width, height }) => {
          const win = window as unknown as WorldWindow;
          const w = win.__ecobiteWorld;
          const canvas = document.querySelector('canvas')!;
          const send = (type: string, px: number, py: number, down: boolean) => {
            const touch = new Touch({ identifier: 7, target: canvas, clientX: px, clientY: py, pageX: px, pageY: py });
            canvas.dispatchEvent(
              new TouchEvent(type, {
                bubbles: true,
                cancelable: true,
                touches: down ? [touch] : [],
                targetTouches: down ? [touch] : [],
                changedTouches: [touch],
              }),
            );
          };
          for (const e of win.__ecobiteDebug.getSession().state.entities) {
            const vm = w.selectCreature(e.id);
            w.selectCreature(null);
            if (
              !vm ||
              !vm.visibleOnScreen ||
              vm.occludedBehindGlobe ||
              vm.screenX < 40 ||
              vm.screenX > width - 40 ||
              vm.screenY < 140 ||
              vm.screenY > height - 160
            ) {
              continue;
            }
            send('touchstart', vm.screenX, vm.screenY, true);
            send('touchmove', vm.screenX + 4, vm.screenY + 3, true);
            send('touchend', vm.screenX + 4, vm.screenY + 3, false);
            const selected = w.getSelectedCreature()?.entityId ?? null;
            if (selected) return selected;
          }
          return null;
        },
        { width: phone.width, height: phone.height },
      );
    let selected: string | null = null;
    for (let round = 0; round < 4 && !selected; round += 1) {
      selected = await tapAnAnimal();
      if (!selected) await renderFrames(3);
    }
    expect(selected, 'a tap on an animal opens its inspector').not.toBeNull();
    expect(poseChange(before, await pose())).toEqual(STILL);

    // With the inspector open, the camera neither follows the animal nor drifts.
    expect(await watch()).toEqual(STILL);
    expect(poseChange(before, await pose())).toEqual(STILL);

    // Tapping empty ground, again without moving the camera.
    await world.page.evaluate(() => (window as unknown as WorldWindow).__ecobiteWorld.selectCreature(null));
    await Promise.all([
      world.touch('touchStart', [{ x: 30, y: phone.height - 60 }]),
      world.touch('touchMove', [{ x: 34, y: phone.height - 57 }]),
      world.touch('touchEnd', []),
    ]);
    expect(await watch()).toEqual(STILL);
    expect(poseChange(before, await pose())).toEqual(STILL);
  }, JOURNEY_TIMEOUT_MS);

  it('a drag keeps the ground under the finger at every zoom, and a finger that stops leaves no glide', async () => {
    const zooms = [WORLD.minZoom, WORLD.cameraHeight, WORLD.maxZoom];
    const gains: number[] = [];
    for (const height of zooms) {
      await overWater(height);
      const rate = await world.page.evaluate(() =>
        (window as unknown as WorldWindow).__ecobiteWorld.screenCentreGroundPerPx(),
      );

      const drags: { from: TouchPoint; to: TouchPoint; expectRate?: number }[] = [
        { from: { x: centre.x + 80, y: centre.y }, to: { x: centre.x - 80, y: centre.y }, expectRate: rate.across },
      ];
      if (height === WORLD.cameraHeight) {
        drags.push({
          from: { x: centre.x - 70, y: phone.height * 0.62 },
          to: { x: centre.x + 60, y: phone.height * 0.84 },
        });
      }
      for (const drag of drags) {
        const { from, to } = drag;
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        const at = (px: number) => ({
          x: from.x + ((to.x - from.x) * px) / length,
          y: from.y + ((to.y - from.y) * px) / length,
        });
        const start = await pose();
        await world.touch('touchStart', [at(0)]);
        await world.touch('touchMove', [at(CAMERA_TUNING.tapSlopPx + 2)]);
        const held = await groundAt(at(CAMERA_TUNING.tapSlopPx + 2));
        expect(held, `ground under the finger at zoom ${height}`).not.toBeNull();

        const steps = 6;
        for (let i = 1; i <= steps; i += 1) {
          const finger = at(12 + ((length - 12) * i) / steps);
          await world.touch('touchMove', [finger]);
          const drawn = await drawnAt(held!);
          expect(
            Math.hypot(drawn.x - finger.x, drawn.y - finger.y),
            `ground slipped from under the finger at zoom ${height}`,
          ).toBeLessThan(1);
        }

        // The finger stops, then lifts: the camera must stay exactly where the drag left it.
        // The pause is the gesture itself, a finger at rest before it lifts. It only has to be
        // longer than the 40ms the camera allows, and a slow runner can only make it longer.
        const stopped = await pose();
        await sleep(250);
        expect(poseChange(stopped, await pose())).toEqual(STILL);
        await world.touch('touchEnd', []);
        expect(await watch()).toEqual(STILL);
        expect(poseChange(stopped, await pose())).toEqual(STILL);

        if (drag.expectRate) {
          const perPx = groundBetween(start, stopped) / (length - CAMERA_TUNING.tapSlopPx);
          expect(perPx / drag.expectRate).toBeGreaterThan(0.95);
          expect(perPx / drag.expectRate).toBeLessThan(1.05);
          gains.push(perPx);
        }
      }
    }
    // Ground per finger pixel follows the zoom and nothing else.
    expect(gains[0]! / gains[1]!).toBeCloseTo(zooms[0]! / zooms[1]!, 1);
    expect(gains[2]! / gains[1]!).toBeCloseTo(zooms[2]! / zooms[1]!, 1);
    // The old mapping moved about 0.3 render units per pixel at the default zoom.
    expect(gains[1]!).toBeLessThan(0.03);
  }, JOURNEY_TIMEOUT_MS);

  it('a flick coasts only a little and comes to rest, and a cancelled touch does not coast', async () => {
    await overWater(WORLD.cameraHeight);
    const rate = await world.page.evaluate(() =>
      (window as unknown as WorldWindow).__ecobiteWorld.screenCentreGroundPerPx(),
    );
    const tune = CAMERA_TUNING.glide;
    const ceilingRu =
      ((tune.carry * tune.maxReleaseSpeedPxPerSec) / tune.decayPerSec) *
      rate.along *
      CAMERA_TUNING.drag.maxGainVsScreenCentre;

    await world.touch('touchStart', [{ x: centre.x + 110, y: centre.y }]);
    for (let i = 1; i <= 6; i += 1) {
      await world.touch('touchMove', [{ x: centre.x + 110 - i * 36, y: centre.y }]);
    }
    await world.touch('touchEnd', []);
    const atLift = await pose();
    expect(await comeToRest(), 'the glide ends').toBe(true);
    const rested = await pose();
    expect(groundBetween(atLift, rested)).toBeLessThanOrEqual(ceilingRu);
    expect(await watch()).toEqual(STILL);

    await world.touch('touchStart', [{ x: centre.x + 110, y: centre.y }]);
    for (let i = 1; i <= 6; i += 1) {
      await world.touch('touchMove', [{ x: centre.x + 110 - i * 36, y: centre.y }]);
    }
    await world.touch('touchCancel', []);
    const atCancel = await pose();
    expect(await watch()).toEqual(STILL);
    expect(poseChange(atCancel, await pose())).toEqual(STILL);
  }, JOURNEY_TIMEOUT_MS);

  it('a pinch zooms about the fingers, and lifting one finger and then the other moves nothing', async () => {
    await overWater(WORLD.cameraHeight);
    const mid = { x: centre.x - 40, y: phone.height * 0.62 };
    const pair = (spread: number): TouchPoint[] => [
      { id: 0, x: mid.x - spread / 2, y: mid.y },
      { id: 1, x: mid.x + spread / 2, y: mid.y },
    ];
    await world.touch('touchStart', [pair(100)[0]!]);
    await world.touch('touchStart', pair(100));
    await world.touch('touchMove', pair(100 + CAMERA_TUNING.pinch.zoomSlopPx + 2));
    const held = await groundAt(mid);
    expect(held).not.toBeNull();
    for (const spread of [130, 160, 190, 220]) {
      await world.touch('touchMove', pair(spread));
      const drawn = await drawnAt(held!);
      expect(Math.hypot(drawn.x - mid.x, drawn.y - mid.y)).toBeLessThan(1);
    }
    const pinched = await pose();
    expect(pinched.height).toBeLessThan(WORLD.cameraHeight * 0.6);

    // One finger lifts; the other rolls a little, then lifts too.
    const [stay, lift] = pair(220);
    await world.touch('touchEnd', [lift!]);
    expect(poseChange(pinched, await pose())).toEqual(STILL);
    await world.touch('touchMove', [{ ...stay!, x: stay!.x + 3, y: stay!.y + 2 }]);
    await world.touch('touchMove', [{ ...stay!, x: stay!.x + 6, y: stay!.y + 4 }]);
    expect(poseChange(pinched, await pose())).toEqual(STILL);
    await world.touch('touchEnd', []);
    expect(await watch()).toEqual(STILL);
    expect(poseChange(pinched, await pose())).toEqual(STILL);
  }, JOURNEY_TIMEOUT_MS);

  it('nothing but a gesture moves the camera: pause, resume, a new target and an autosave leave it still', async () => {
    await overWater(WORLD.cameraHeight);
    const before = await pose();
    const attributes = await world.page.evaluate(
      () => (window as unknown as WorldWindow).__ecobiteDebug.getSession().attributes,
    );
    await world.postFromShell({ type: 'shell:pause' });
    await world.postFromShell({ type: 'shell:resume' });
    await world.postFromShell({ type: 'shell:mode', mode: 'play' });
    await world.postFromShell({
      type: 'shell:setAttributes',
      attributes: attributes as never,
      source: 'diet',
    });
    await world.postFromShell({ type: 'shell:requestAutosave' });
    expect(await watch()).toEqual(STILL);
    expect(poseChange(before, await pose())).toEqual(STILL);

    expect(world.consoleErrors).toEqual([]);
    expect(world.pageErrors).toEqual([]);
  }, JOURNEY_TIMEOUT_MS);
});
