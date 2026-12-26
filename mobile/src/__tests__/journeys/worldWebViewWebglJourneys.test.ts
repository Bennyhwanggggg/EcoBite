import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { WORLD_HTML } from '../../bridge/generatedWorldHtml';
import {
  buildShellDispatchScript,
  WORLD_WEBVIEW_BOOTSTRAP_JS,
} from '../../bridge/worldBridgeScripts';
import {
  parseWorldMessage,
  type ShellToWorldMessage,
  type WorldToShellMessage,
} from '../../bridge/messages';
import { categorizeCallout } from '../../events/eventLog';
import { DIET_PRESETS } from '../../attributes/types';
import { themes } from '../../theme';
import { dietToAttributes } from '../../attributes/diet';
import { CATCH_UP_PACE_REPEATS, catchUpPaceViolation } from '../../../world/src/sim/catchUpPace';

const GESTURE_JOURNEY_TIMEOUT_MS = process.env.CI ? 90_000 : 45_000;

/**
 * Headless Mobile `WorldWebView` Runtime Journey Suite (`430x932`, `hasTouch: true`).
 * Executes the compiled embedded 3D Three.js world bundle inside a mobile WebView-equivalent
 * Chromium context with real WebGL (`gl.getError() === 0`), touch gestures, and RN bridge round-trips.
 */
describe('Journey 7 & Full Embedded WorldWebView Runtime Journeys (430x932 Mobile Touch WebGL)', () => {
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const worldMessages: WorldToShellMessage[] = [];
  /**
   * Loads the embedded world into a fresh JS context, as a cold app start does. With
   * `noWorker` the page has no `Worker`, as on a WebView that cannot start one, so the
   * simulation stays on the main thread.
   */
  let bootWorldPage: (options?: { noWorker?: boolean }) => Promise<void> = async () => undefined;

  const postFromShell = async (msg: ShellToWorldMessage): Promise<void> => {
    await page.evaluate((script) => {
      // Matches `WorldWebView.injectJavaScript` behavior 1:1.
      (0, eval)(script);
      const debug = (window as unknown as { __ecobiteDebug?: { idle?: () => Promise<void> } })
        .__ecobiteDebug;
      return debug?.idle?.();
    }, buildShellDispatchScript(msg));
  };

  beforeAll(async () => {
    browser = await chromium.launch({
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
      ],
    });

    context = await browser.newContext({
      viewport: { width: 430, height: 932 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    });

    page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.exposeFunction('__rnBridgePostMessage', (raw: string) => {
      const parsed = parseWorldMessage(raw);
      if (parsed) {
        worldMessages.push(parsed);
      }
    });

    const beforeContentLoadedScript = `
      window.ReactNativeWebView = {
        postMessage: function(msg) {
          if (typeof window.__rnBridgePostMessage === 'function') {
            window.__rnBridgePostMessage(msg);
          }
        }
      };
      ${WORLD_WEBVIEW_BOOTSTRAP_JS}
    `;
    const htmlWithNativeBridge = WORLD_HTML.replace(
      '<head>',
      `<head><script>${beforeContentLoadedScript}</script>`,
    );

    const htmlWithoutWorker = htmlWithNativeBridge.replace(
      '<head>',
      '<head><script>window.Worker = undefined;</script>',
    );

    bootWorldPage = async (options) => {
      // Navigating away first discards the window, so nothing survives from a previous boot.
      await page.goto('about:blank');
      await page.setContent(options?.noWorker ? htmlWithoutWorker : htmlWithNativeBridge, {
        waitUntil: 'load',
      });
      await page.waitForFunction(
        () =>
          Boolean(
            (window as unknown as { __ecobiteWorld?: unknown }).__ecobiteWorld &&
              (window as unknown as { __ecobiteDebug?: unknown }).__ecobiteDebug,
          ),
        undefined,
        { timeout: 15_000 },
      );
    };
    await bootWorldPage();
  }, 30_000);

  // Closing a page that holds a software-GL world takes seconds on a slow runner, so the
  // teardown gets the same allowance as the boot. It asserts nothing about the app.
  afterAll(async () => {
    await context?.close();
    await browser?.close();
  }, 30_000);

  it('boots embedded 3D diorama cleanly at 430x932 with gl.getError() === 0, emits world:ready, and transitions into Play + 24h catch-up + gradual diet inertia', async () => {
    expect(worldMessages.some((m) => m.type === 'world:ready')).toBe(true);
    await page.waitForFunction(
      () => (window as unknown as { __ecobiteSimThread?: string }).__ecobiteSimThread === 'worker',
      undefined,
      { timeout: 20_000 },
    );
    expect(
      await page.evaluate(
        () => (window as unknown as { __ecobiteSimThreadReason?: string }).__ecobiteSimThreadReason,
      ),
    ).toBe('started');

    // 1. Preview diorama mode check
    await postFromShell({ type: 'shell:mode', mode: 'preview' });
    await postFromShell({ type: 'shell:load', session: null });

    const previewDiag = await page.evaluate(() => {
      const w = (window as unknown as { __ecobiteWorld: Record<string, unknown> })
        .__ecobiteWorld as {
        animalCount: number;
        floraCount: number;
        getMode: () => string;
      };
      const canvas = document.querySelector('canvas')!;
      const gl =
        canvas.getContext('webgl2') ||
        canvas.getContext('webgl');
      return {
        mode: w.getMode(),
        animals: w.animalCount,
        flora: w.floraCount,
        width: canvas.clientWidth,
        height: canvas.clientHeight,
        glError: gl ? gl.getError() : -1,
      };
    });

    expect(previewDiag.mode).toBe('preview');
    expect(previewDiag.width).toBe(430);
    expect(previewDiag.height).toBe(932);
    expect(previewDiag.animals).toBeGreaterThan(20);
    expect(previewDiag.flora).toBeGreaterThan(100);
    expect(previewDiag.glError).toBe(0);

    // 2. Enter Play mode. Offline catch-up pace is the median of several 24h
    // resumes against the same 80ms ceiling, plus the substep cap.
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    const catchUpSamples = await page.evaluate(async (repeats) => {
      const dbg = (
        window as unknown as {
          __ecobiteDebug: {
            simulateOfflineSeconds: (s: number) => Promise<{
              elapsedWallSec: number;
              cpuDurationMs: number;
              integratedSubsteps: number;
            }>;
          };
        }
      ).__ecobiteDebug;
      const samples = [];
      for (let repeat = 0; repeat < repeats; repeat += 1) {
        samples.push(await dbg.simulateOfflineSeconds(86_400));
      }
      return samples;
    }, CATCH_UP_PACE_REPEATS);
    expect(catchUpSamples).toHaveLength(CATCH_UP_PACE_REPEATS);
    for (const sample of catchUpSamples) {
      expect(sample.elapsedWallSec).toBe(86_400);
      expect(sample.integratedSubsteps).toBeGreaterThan(0);
    }
    expect(catchUpPaceViolation(catchUpSamples, { medianCpuMs: 80 })).toBeNull();

    // 3. Verify gradual ecological inertia (exact frame-0 delta === 0, progressive shift over 18s)
    const extractiveAttrs = dietToAttributes(DIET_PRESETS.extractive.shares);
    const dispatchExtractiveScript = buildShellDispatchScript({
      type: 'shell:setAttributes',
      attributes: extractiveAttrs,
      source: 'diet',
    });

    const inertiaDiag = await page.evaluate(async (script) => {
      const dbg = (
        window as unknown as {
          __ecobiteDebug: {
            getSession: () => {
              attributes: { pollution: number };
              effectiveAttributes: { pollution: number };
              state: { landCover: { lavaArea: number } };
            };
            advanceSeconds: (s: number) => Promise<void>;
            idle: () => Promise<void>;
          };
        }
      ).__ecobiteDebug;

      await dbg.idle();
      const before = dbg.getSession();
      const beforePollution = before.effectiveAttributes.pollution;
      const beforeLava = before.state.landCover.lavaArea;

      // The diet is applied before any later step, so frame 0 is the state the shell just set.
      (0, eval)(script);
      await dbg.idle();

      const s0 = dbg.getSession();
      const frame0Pollution = s0.effectiveAttributes.pollution;
      const frame0Target = s0.attributes.pollution;
      const frame0Lava = s0.state.landCover.lavaArea;

      await dbg.advanceSeconds(18);
      const s18 = dbg.getSession();
      return {
        beforePollution,
        beforeLava,
        frame0Target,
        frame0Pollution,
        frame0Lava,
        after18sPollution: s18.effectiveAttributes.pollution,
      };
    }, dispatchExtractiveScript);

    // Zero frame-0 snap: target attributes updated immediately, while effectiveAttributes & landCover stayed unchanged at t=0,
    // then moved smoothly upward over 18s of simulation!
    expect(inertiaDiag.frame0Target).toBeCloseTo(extractiveAttrs.pollution, 4);
    expect(Math.abs(inertiaDiag.frame0Pollution - inertiaDiag.beforePollution)).toBeLessThan(
      1e-5,
    );
    expect(Math.abs(inertiaDiag.frame0Lava - inertiaDiag.beforeLava)).toBeLessThan(
      1e-5,
    );
    expect(inertiaDiag.after18sPollution).toBeGreaterThan(
      inertiaDiag.frame0Pollution + 0.08,
    );

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  it('verifies continuous 360° single-finger touch swipes (poles & 180° antipode), pinch & +/- zoom, creature tap inspector (terrestrial, freshwater & marine), and reset', async () => {
    // Reset to a clean lush world first
    await postFromShell({ type: 'shell:reset' });
    await postFromShell({
      type: 'shell:setAttributes',
      attributes: dietToAttributes(DIET_PRESETS['plant-forward'].shares),
      source: 'diet',
    });

    // 1. Perform real mobile single-finger touch swipes across the 430x932 touchscreen!
    for (let swipe = 0; swipe < 6; swipe += 1) {
      await page.evaluate(
        ({ step }) => {
          const canvas = document.querySelector('canvas')!;
          const mkTouch = (x: number, y: number) =>
            new Touch({
              identifier: 1,
              target: canvas,
              clientX: x,
              clientY: y,
              pageX: x,
              pageY: y,
            });
          canvas.dispatchEvent(
            new TouchEvent('touchstart', {
              bubbles: true,
              cancelable: true,
              touches: [mkTouch(360, 480)],
              targetTouches: [mkTouch(360, 480)],
              changedTouches: [mkTouch(360, 480)],
            }),
          );
          for (let k = 1; k <= 5; k += 1) {
            const x = 360 - k * 56;
            const y = 480 + (step % 2 === 0 ? -k * 12 : k * 12);
            const t = mkTouch(x, y);
            canvas.dispatchEvent(
              new TouchEvent('touchmove', {
                bubbles: true,
                cancelable: true,
                touches: [t],
                targetTouches: [t],
                changedTouches: [t],
              }),
            );
          }
          const endT = mkTouch(80, 480);
          canvas.dispatchEvent(
            new TouchEvent('touchend', {
              bubbles: true,
              cancelable: true,
              touches: [],
              targetTouches: [],
              changedTouches: [endT],
            }),
          );
        },
        { step: swipe },
      );
    }

    // Also sweep exact 360° great-circle longitudes, ±90° poles, and 180° antipode and assert dense flora/fauna!
    const globeCheckpoints = await page.evaluate(() => {
      const w = (
        window as unknown as {
          __ecobiteWorld: {
            panGreatCircleDeg: (e: number, n: number) => void;
            visibleCapFloraCount: number;
            visibleCapAnimalCount: number;
            getCameraState: () => {
              height: number;
              anchorNormal: [number, number, number];
              greatCircleArcRad: number;
            };
          };
        }
      ).__ecobiteWorld;

      const stops: {
        label: string;
        eastDeg: number;
        northDeg: number;
      }[] = [
        { label: '90E', eastDeg: 90, northDeg: 0 },
        { label: '180_Antipode', eastDeg: 90, northDeg: 0 },
        { label: '270E', eastDeg: 90, northDeg: 0 },
        { label: '360_FullLoop', eastDeg: 90, northDeg: 0 },
        { label: 'NorthPole_90N', eastDeg: 0, northDeg: 90 },
        { label: 'SouthPole_90S', eastDeg: 0, northDeg: -180 },
        { label: 'ReturnHome', eastDeg: 0, northDeg: 90 },
      ];

      return stops.map((s) => {
        w.panGreatCircleDeg(s.eastDeg, s.northDeg);
        const st = w.getCameraState();
        return {
          label: s.label,
          flora: w.visibleCapFloraCount,
          animals: w.visibleCapAnimalCount,
          normalFinite: st.anchorNormal.every((n) => Number.isFinite(n)),
          arcRad: st.greatCircleArcRad,
        };
      });
    });

    for (const cp of globeCheckpoints) {
      expect(cp.normalFinite).toBe(true);
      expect(cp.flora).toBeGreaterThan(20);
      expect(cp.animals).toBeGreaterThan(3);
    }
    expect(globeCheckpoints[globeCheckpoints.length - 1]!.arcRad).toBeGreaterThan(
      Math.PI * 2,
    );

    // 2. Two-finger pinch gesture + HUD `+/-` zoom commands
    const heightBeforeZoom = await page.evaluate(() => {
      const w = (
        window as unknown as {
          __ecobiteWorld: { getCameraState: () => { height: number } };
        }
      ).__ecobiteWorld;
      return w.getCameraState().height;
    });

    await postFromShell({ type: 'shell:camera', action: 'zoomIn' });
    const heightAfterZoomIn = await page.evaluate(() => {
      const w = (
        window as unknown as {
          __ecobiteWorld: { getCameraState: () => { height: number } };
        }
      ).__ecobiteWorld;
      return w.getCameraState().height;
    });
    expect(heightAfterZoomIn).toBeLessThan(heightBeforeZoom);

    // Two-finger pinch-out (spread) & pinch-in via TouchEvents
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas')!;
      const t = (id: number, x: number, y: number) =>
        new Touch({ identifier: id, target: canvas, clientX: x, clientY: y, pageX: x, pageY: y });
      const a0 = t(1, 140, 460);
      const b0 = t(2, 290, 460);
      canvas.dispatchEvent(
        new TouchEvent('touchstart', {
          bubbles: true,
          cancelable: true,
          touches: [a0, b0],
          targetTouches: [a0, b0],
          changedTouches: [a0, b0],
        }),
      );
      const a1 = t(1, 185, 460);
      const b1 = t(2, 245, 460);
      canvas.dispatchEvent(
        new TouchEvent('touchmove', {
          bubbles: true,
          cancelable: true,
          touches: [a1, b1],
          targetTouches: [a1, b1],
          changedTouches: [a1, b1],
        }),
      );
      canvas.dispatchEvent(
        new TouchEvent('touchend', {
          bubbles: true,
          cancelable: true,
          touches: [],
          targetTouches: [],
          changedTouches: [a1, b1],
        }),
      );
    });

    await postFromShell({ type: 'shell:camera', action: 'zoomOut' });
    await postFromShell({ type: 'shell:camera', action: 'reset' });

    // 3. Creature Tap Inspector across Terrestrial, Freshwater, and Submerged Marine fauna!
    const inspectorResults = await page.evaluate(() => {
      const dbg = (
        window as unknown as {
          __ecobiteDebug: {
            getSession: () => {
              state: {
                entities: { id: string; speciesId: string }[];
              };
            };
          };
        }
      ).__ecobiteDebug;
      const w = (
        window as unknown as {
          __ecobiteWorld: {
            selectCreature: (id: string | null) => {
              entityId: string;
              speciesId: string;
              displayName: string;
              healthPercent: number;
              satietyPercent: number;
              lifespanSummary: string;
              lifespanProgressPercent: number;
            } | null;
            getSelectedCreature: () => unknown;
            handleCameraCommand: (action: string) => void;
          };
        }
      ).__ecobiteWorld;

      const entities = dbg.getSession().state.entities;
      const terrestrial = entities.find((e) =>
        ['rabbit', 'deer', 'fox', 'wolf', 'bear'].includes(e.speciesId),
      );
      const freshwater = entities.find((e) =>
        ['fish', 'turtle', 'frog', 'crocodile'].includes(e.speciesId),
      );
      const marine = entities.find((e) =>
        [
          'clownfish',
          'sardine',
          'dolphin',
          'shark',
          'humpback_whale',
          'sea_turtle',
          'manta_ray',
        ].includes(e.speciesId),
      );

      const inspectTarget = (
        focusCmd: string,
        entity: { id: string; speciesId: string } | undefined,
      ) => {
        if (!entity) return null;
        w.handleCameraCommand(focusCmd);
        const vm = w.selectCreature(entity.id);
        const cardEl = document.querySelector('.eb-creature-inspector');
        const cardText = cardEl?.textContent ?? '';
        return {
          vm,
          cardRendered: Boolean(cardEl),
          cardText,
        };
      };

      const landRes = inspectTarget('forest', terrestrial);
      const pondRes = inspectTarget('lake', freshwater);
      const seaRes = inspectTarget('ocean', marine);

      // Dismiss via inspector close button click!
      const closeBtn = document.querySelector(
        '.eb-creature-inspector__close',
      ) as HTMLButtonElement | null;
      closeBtn?.click();
      const afterDismiss = w.getSelectedCreature();
      const hiddenAttr = document
        .querySelector('.eb-creature-inspector')
        ?.getAttribute('data-hidden');

      return {
        landRes,
        pondRes,
        seaRes,
        afterDismiss,
        hiddenAttr,
      };
    });

    for (const target of [
      inspectorResults.landRes,
      inspectorResults.pondRes,
      inspectorResults.seaRes,
    ]) {
      expect(target).not.toBeNull();
      expect(target!.vm).not.toBeNull();
      expect(target!.vm!.healthPercent).toBeGreaterThan(0);
      expect(target!.vm!.healthPercent).toBeLessThanOrEqual(100);
      expect(target!.vm!.satietyPercent).toBeGreaterThanOrEqual(0);
      expect(target!.vm!.satietyPercent).toBeLessThanOrEqual(100);
      expect(target!.vm!.lifespanSummary.length).toBeGreaterThan(3);
      expect(target!.cardRendered).toBe(true);
      expect(target!.cardText).toContain('Health');
      expect(target!.cardText).toContain('Satiety');
      expect(target!.cardText).toContain('Lifespan');
    }

    expect(inspectorResults.afterDismiss).toBeNull();
    expect(inspectorResults.hiddenAttr).toBe('true');

    // Final WebGL & console health verification
    const finalGlError = await page.evaluate(() => {
      const canvas = document.querySelector('canvas')!;
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      return gl ? gl.getError() : -1;
    });
    expect(finalGlError).toBe(0);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  }, GESTURE_JOURNEY_TIMEOUT_MS);

  it('Journey 9: one environment per game instance. Diet, health and a cold restart keep it; only reset draws a new one, once', async () => {
    type Environment = {
      seed: number;
      generatorVersion: number;
      fingerprint: string;
      instanceEpoch: number;
      worldsGenerated: number;
    };
    type DebugWindow = {
      __ecobiteDebug: {
        getEnvironment: () => Environment;
        getSession: () => {
          simTime: number;
          state: { terrain: { tiles: { biome: string; elevation: number }[] } };
        };
        advanceSeconds: (seconds: number) => void;
      };
      __ecobiteWorld: { seed: number };
    };
    const environment = () =>
      page.evaluate(() => (window as unknown as DebugWindow).__ecobiteDebug.getEnvironment());
    const sceneSeed = () => page.evaluate(() => (window as unknown as DebugWindow).__ecobiteWorld.seed);
    const landforms = () =>
      page.evaluate(() =>
        (window as unknown as DebugWindow).__ecobiteDebug
          .getSession()
          .state.terrain.tiles.map((t) => (t.biome === 'lava' ? 'lava' : t.elevation.toFixed(3))),
      );
    const neutral = dietToAttributes(DIET_PRESETS.balanced.shares);
    const heavy = dietToAttributes(DIET_PRESETS['livestock-heavy'].shares);

    // A new game instance on seed 4242, the way the shell starts one.
    const generatedBefore = (await environment()).worldsGenerated;
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    await postFromShell({
      type: 'shell:load',
      session: null,
      environment: { seed: 4242 },
      attributes: neutral,
      nowMs: Date.now(),
    });
    await postFromShell({ type: 'shell:setAttributes', attributes: neutral, immediate: true });
    const first = await environment();
    expect(first.seed).toBe(4242);
    expect(first.generatorVersion).toBe(2);
    expect(await sceneSeed()).toBe(4242);
    // Generated once: the `immediate` target that follows the load finds the world already there.
    expect(first.worldsGenerated).toBe(generatedBefore + 1);

    // Everything the shell does during play: a meal target, a workout, pause and resume,
    // the periodic re-derivation, even a late `immediate`. None may rebuild the environment.
    await page.evaluate(() => (window as unknown as DebugWindow).__ecobiteDebug.advanceSeconds(4));
    await postFromShell({ type: 'shell:setAttributes', attributes: heavy, source: 'diet' });
    await postFromShell({ type: 'shell:setAttributes', attributes: neutral, source: 'health' });
    await postFromShell({ type: 'shell:pause' });
    await postFromShell({ type: 'shell:resume' });
    await postFromShell({ type: 'shell:setAttributes', attributes: heavy, source: 'diet' });
    await postFromShell({ type: 'shell:setAttributes', attributes: heavy, immediate: true });
    await page.evaluate(() => (window as unknown as DebugWindow).__ecobiteDebug.advanceSeconds(20));
    expect(await environment()).toEqual(first);
    expect(await sceneSeed()).toBe(4242);

    // Autosave, then a cold restart: a fresh JS context that is handed the save.
    const shapeBefore = await landforms();
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:requestAutosave' });
    await expect
      .poll(() => worldMessages.some((m) => m.type === 'world:autosave'), { timeout: 10_000 })
      .toBe(true);
    const saved = worldMessages.find(
      (m): m is Extract<WorldToShellMessage, { type: 'world:autosave' }> => m.type === 'world:autosave',
    )!.session;
    expect(saved.worldSeed).toBe(4242);

    await bootWorldPage();
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    const anchor = saved.lastSimulatedAtMs ?? Date.now();
    await postFromShell({
      type: 'shell:load',
      session: saved,
      environment: { seed: 4242 },
      savedAtMs: anchor,
      nowMs: anchor,
    });
    await postFromShell({ type: 'shell:setAttributes', attributes: heavy });
    const reopened = await environment();
    expect(reopened.seed).toBe(4242);
    expect(reopened.fingerprint).toBe(first.fingerprint);
    expect(reopened.generatorVersion).toBe(first.generatorVersion);
    expect(reopened.instanceEpoch).toBe(0);
    // Restored from the save, not generated again.
    expect(reopened.worldsGenerated).toBe(0);
    expect(await sceneSeed()).toBe(4242);
    // Same landforms tile for tile. A lava tile sits a little proud of its ground, so
    // compare those by presence; the water level may have eased a hair since the save.
    const shapeAfter = await landforms();
    expect(shapeAfter).toHaveLength(shapeBefore.length);
    let moved = 0;
    shapeAfter.forEach((value, i) => {
      const was = shapeBefore[i]!;
      if (value === 'lava' || was === 'lava') return;
      if (Math.abs(Number(value) - Number(was)) > 0.02) moved += 1;
    });
    expect(moved).toBe(0);

    // Reset through settings: the only thing that draws a new environment, and it does so once.
    await postFromShell({ type: 'shell:reset', seed: 9001, attributes: neutral });
    await postFromShell({ type: 'shell:setAttributes', attributes: neutral, immediate: true });
    const afterReset = await environment();
    expect(afterReset.seed).toBe(9001);
    expect(afterReset.fingerprint).not.toBe(first.fingerprint);
    expect(afterReset.instanceEpoch).toBe(1);
    expect(afterReset.worldsGenerated).toBe(1);
    expect(await sceneSeed()).toBe(9001);

    await postFromShell({ type: 'shell:setAttributes', attributes: heavy, source: 'diet' });
    await postFromShell({ type: 'shell:setAttributes', attributes: neutral, source: 'health' });
    await page.evaluate(() => (window as unknown as DebugWindow).__ecobiteDebug.advanceSeconds(10));
    expect(await environment()).toEqual(afterReset);

    const glError = await page.evaluate(() => {
      const canvas = document.querySelector('canvas')!;
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      return gl ? gl.getError() : -1;
    });
    expect(glError).toBe(0);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  }, GESTURE_JOURNEY_TIMEOUT_MS);

  it('Journey 10: every gap is caught up, and only one of ten minutes or more is reported as time away', async () => {
    type DebugWindow = {
      __ecobiteDebug: { getSession: () => { simTime: number }; advanceSeconds: (s: number) => void };
      __moveWallClock: (ms: number) => void;
    };
    const SHORT_SEC = 177;
    const LONG_SEC = 660;
    const neutral = dietToAttributes(DIET_PRESETS.balanced.shares);
    const environment = { seed: 4242 };

    // A cold start, with a wall clock the test can move forward the way a suspended app's does.
    await bootWorldPage();
    await page.evaluate(() => {
      const real = Date.now.bind(Date);
      let ahead = 0;
      Date.now = () => real() + ahead;
      (window as unknown as DebugWindow).__moveWallClock = (ms) => {
        ahead += ms;
      };
    });
    const wallNow = () => page.evaluate(() => Date.now());
    const passTime = (seconds: number) =>
      page.evaluate(
        (ms) => (window as unknown as DebugWindow).__moveWallClock(ms),
        seconds * 1000,
      );
    const simTime = () =>
      page.evaluate(() => (window as unknown as DebugWindow).__ecobiteDebug.getSession().simTime);

    /** Away notices in the first snapshot the shell receives from at or after `fromSimTime`. */
    const awayNoticesSince = async (fromSimTime: number): Promise<string[]> => {
      const fresh = () =>
        worldMessages.filter(
          (m): m is Extract<WorldToShellMessage, { type: 'world:insights' }> =>
            m.type === 'world:insights' && m.snapshot.simTime >= fromSimTime,
        );
      await expect.poll(() => fresh().length, { timeout: 10_000 }).toBeGreaterThan(0);
      return fresh()
        .at(-1)!
        .snapshot.callouts.filter((c) => categorizeCallout(c.id) === 'time')
        .map((c) => `${c.id}@${c.at}`);
    };

    // A world with a little history, saved.
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    await postFromShell({
      type: 'shell:load',
      session: null,
      environment,
      attributes: neutral,
      nowMs: await wallNow(),
    });
    await postFromShell({ type: 'shell:setAttributes', attributes: neutral, immediate: true });
    await page.evaluate(() => (window as unknown as DebugWindow).__ecobiteDebug.advanceSeconds(3));
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:requestAutosave' });
    await expect
      .poll(() => worldMessages.some((m) => m.type === 'world:autosave'), { timeout: 10_000 })
      .toBe(true);
    const saved = worldMessages.find(
      (m): m is Extract<WorldToShellMessage, { type: 'world:autosave' }> => m.type === 'world:autosave',
    )!.session;

    /** The title screen, then Continue World, on a save last simulated `gapSec` ago. */
    const continueWorld = async (gapSec: number) => {
      const nowMs = await wallNow();
      const session = { ...saved, lastSimulatedAtMs: nowMs - gapSec * 1000 };
      await postFromShell({ type: 'shell:mode', mode: 'preview' });
      await postFromShell({ type: 'shell:load', session, environment });
      await postFromShell({ type: 'shell:setAttributes', attributes: session.attributes });
      await postFromShell({ type: 'shell:resume' });
      await postFromShell({ type: 'shell:mode', mode: 'play' });
      await postFromShell({
        type: 'shell:load',
        session,
        environment,
        savedAtMs: session.lastSimulatedAtMs,
        nowMs,
      });
      await postFromShell({ type: 'shell:setAttributes', attributes: neutral });
      await postFromShell({ type: 'shell:resume' });
    };
    const background = async (seconds: number) => {
      await postFromShell({ type: 'shell:pause' });
      await passTime(seconds);
      await postFromShell({ type: 'shell:resume' });
    };

    // 1. Three minutes on the title screen: caught up, and silent.
    await continueWorld(SHORT_SEC);
    let reached = await simTime();
    expect(reached).toBeGreaterThanOrEqual(saved.simTime + SHORT_SEC);
    expect(await awayNoticesSince(reached)).toEqual([]);

    // 2. The same save opened eleven minutes after it was last simulated: reported, once.
    await continueWorld(LONG_SEC);
    reached = await simTime();
    expect(reached).toBeGreaterThanOrEqual(saved.simTime + LONG_SEC);
    const afterLongLoad = await awayNoticesSince(reached);
    expect(afterLongLoad).toHaveLength(1);

    // 3. Three minutes in the background: caught up, and silent.
    let before = await simTime();
    await background(SHORT_SEC);
    reached = await simTime();
    expect(reached).toBeGreaterThanOrEqual(before + SHORT_SEC);
    expect(await awayNoticesSince(reached)).toEqual(afterLongLoad);

    // 4. Eleven minutes in the background: reported, once.
    before = reached;
    await background(LONG_SEC);
    reached = await simTime();
    expect(reached).toBeGreaterThanOrEqual(before + LONG_SEC);
    const afterLongBackground = await awayNoticesSince(reached);
    expect(afterLongBackground).toHaveLength(2);
    expect(afterLongBackground[0]).toBe(afterLongLoad[0]);

    // 5. A page suspended without being told (no pause reaches it) follows the same rule
    // when its next frame arrives late.
    before = reached;
    await passTime(SHORT_SEC);
    await expect.poll(simTime, { timeout: 10_000 }).toBeGreaterThanOrEqual(before + SHORT_SEC);
    reached = await simTime();
    expect(await awayNoticesSince(reached)).toEqual(afterLongBackground);

    before = reached;
    await passTime(LONG_SEC);
    await expect.poll(simTime, { timeout: 10_000 }).toBeGreaterThanOrEqual(before + LONG_SEC);
    reached = await simTime();
    const afterLateFrame = await awayNoticesSince(reached);
    expect(afterLateFrame).toHaveLength(3);
    expect(afterLateFrame.slice(0, 2)).toEqual(afterLongBackground);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  }, GESTURE_JOURNEY_TIMEOUT_MS);

  it('Journey 11: the shell theme recolours the inspector card and selection ring, live, and leaves the scene\'s day and night alone', async () => {
    type ThemeWindow = {
      __ecobiteDebug: {
        getSession: () => { state: { entities: { id: string; speciesId: string }[] } };
        setLocalHourOverride: (hour: number | null) => Promise<void>;
      };
      __ecobiteWorld: {
        selectCreature: (id: string | null) => unknown;
        selectionRingColor: () => string;
        atmosphereState: () => unknown;
        dayCycleState: () => { phase: string; isNight: boolean };
      };
    };
    const hex = (color: string) => color.replace('#', '').toLowerCase();
    const cssRgb = (color: string) => {
      const value = hex(color);
      const channel = (i: number) => parseInt(value.slice(i, i + 2), 16);
      return `rgb(${channel(0)}, ${channel(2)}, ${channel(4)})`;
    };
    const read = () =>
      page.evaluate(() => {
        const w = window as unknown as ThemeWindow;
        const card = document.querySelector('.eb-creature-inspector') as HTMLElement;
        const fill = document.querySelector('.eb-creature-inspector__fill') as HTMLElement;
        const name = document.querySelector('.eb-creature-inspector__name') as HTMLElement;
        return {
          scheme: document.documentElement.getAttribute('data-eb-theme'),
          cardFill: getComputedStyle(card).backgroundColor,
          cardInk: getComputedStyle(name).color,
          healthFill: getComputedStyle(fill).backgroundColor,
          ring: w.__ecobiteWorld.selectionRingColor(),
          atmosphere: JSON.stringify(w.__ecobiteWorld.atmosphereState()),
          dayCycle: w.__ecobiteWorld.dayCycleState(),
        };
      });

    await bootWorldPage();
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    await postFromShell({ type: 'shell:load', session: null, nowMs: Date.now() });

    // Fix the scene at noon so its own lighting has nothing to do but hold still, and
    // inspect a healthy, well-fed animal that is on screen, so its card is drawn and the
    // ring and bars are in their "good" colours.
    const inspected = await page.evaluate(async () => {
      const w = window as unknown as ThemeWindow;
      // The hour is set once the sim thread has answered. Reading the sky before that
      // catches it part way to noon on a slow runner.
      await w.__ecobiteDebug.setLocalHourOverride(12);
      for (const entity of w.__ecobiteDebug.getSession().state.entities) {
        const vm = w.__ecobiteWorld.selectCreature(entity.id) as {
          visibleOnScreen: boolean;
          healthPercent: number;
          satietyBand: string;
        } | null;
        if (vm && vm.visibleOnScreen && vm.healthPercent >= 70 && vm.satietyBand === 'Well-fed') {
          return entity.speciesId;
        }
      }
      return null;
    });
    expect(inspected).not.toBeNull();
    // The bars ease to their colour; wait for the health bar to arrive.
    await expect
      .poll(async () => (await read()).healthFill, { timeout: 5_000 })
      .toBe(cssRgb(themes.light.tone.good.solid));

    // A world that is told nothing starts in the light theme.
    const light = await read();
    expect(light.scheme).toBe('light');
    expect(light.cardFill).toBe(cssRgb(themes.light.surface.card));
    expect(light.cardInk).toBe(cssRgb(themes.light.text.primary));
    expect(light.healthFill).toBe(cssRgb(themes.light.tone.good.solid));
    expect(light.ring).toBe(hex(themes.light.tone.good.solid));
    expect(light.dayCycle.isNight).toBe(false);

    // Dark arrives over the bridge: the open card and the ring repaint without a reload.
    await postFromShell({ type: 'shell:theme', scheme: 'dark' });
    // Wait for the card to repaint.
    await expect
      .poll(async () => (await read()).cardFill, { timeout: 5_000 })
      .toBe(cssRgb(themes.dark.surface.card));
    await expect
      .poll(async () => (await read()).healthFill, { timeout: 5_000 })
      .toBe(cssRgb(themes.dark.tone.good.solid));
    const dark = await read();
    expect(dark.scheme).toBe('dark');
    expect(dark.cardInk).toBe(cssRgb(themes.dark.text.primary));
    expect(dark.ring).toBe(hex(themes.dark.tone.good.solid));

    // The scene did not notice: still midday, with the same sky, sun and fog.
    expect(dark.dayCycle).toEqual(light.dayCycle);
    expect(dark.atmosphere).toBe(light.atmosphere);

    // A dark theme over a night scene, and a light theme over it: the scene's night is the clock's.
    await page.evaluate(() =>
      (window as unknown as ThemeWindow).__ecobiteDebug.setLocalHourOverride(23),
    );
    const darkAtNight = await read();
    expect(darkAtNight.dayCycle.isNight).toBe(true);
    await postFromShell({ type: 'shell:theme', scheme: 'light' });
    await expect
      .poll(async () => (await read()).cardFill, { timeout: 5_000 })
      .toBe(cssRgb(themes.light.surface.card));
    const lightAtNight = await read();
    expect(lightAtNight.dayCycle).toEqual(darkAtNight.dayCycle);
    expect(lightAtNight.atmosphere).toBe(darkAtNight.atmosphere);
    expect(lightAtNight.ring).toBe(hex(themes.light.tone.good.solid));

    // Anything that is not a theme is ignored rather than breaking the overlays.
    await postFromShell({ type: 'shell:theme', scheme: 'sepia' } as unknown as ShellToWorldMessage);
    expect((await read()).scheme).toBe('light');

    await page.evaluate(() =>
      (window as unknown as ThemeWindow).__ecobiteDebug.setLocalHourOverride(null),
    );
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  }, GESTURE_JOURNEY_TIMEOUT_MS);

  it('Journey 12: the inspector card stays whole on screen with the animal at every edge and corner, 360 to 430 wide, in both themes and with larger text', async () => {
    type CardBox = { left: number; top: number; right: number; bottom: number };
    type CardWindow = {
      __ecobiteDebug: {
        getSession: () => { state: { entities: { id: string }[] } };
      };
      __ecobiteWorld: {
        selectCreature: (id: string | null) => unknown;
        inspectorCardBoxAt: (clientX: number, clientY: number) => CardBox | null;
      };
    };
    const SIDE_MARGIN = 12;
    const TOP_BAR = 74;
    const DOCK = 108;

    await bootWorldPage();
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    await postFromShell({ type: 'shell:load', session: null, nowMs: Date.now() });

    // What an Android WebView does to the card at the largest system font: the same box, bigger type.
    await page.addStyleTag({
      content: `
        html[data-test-text="large"] .eb-creature-inspector__name { font-size: 26px !important; }
        html[data-test-text="large"] .eb-creature-inspector__sub,
        html[data-test-text="large"] .eb-creature-inspector__row-head { font-size: 20px !important; }
      `,
    });

    const measure = () =>
      page.evaluate(() => {
        const w = window as unknown as CardWindow;
        const width = window.innerWidth;
        const height = window.innerHeight;
        // Any animal will do: the card is then laid out as if it stood at each point.
        const selected = w.__ecobiteDebug
          .getSession()
          .state.entities.some((entity) => w.__ecobiteWorld.selectCreature(entity.id) !== null);
        const xs = [-40, 0, 24, width / 2, width - 24, width, width + 40];
        const ys = [-40, 0, 90, height / 2, height - 60, height, height + 40];
        const card = document.querySelector('.eb-creature-inspector') as HTMLElement;
        const boxes: (CardBox & { x: number; y: number })[] = [];
        let spills = 0;
        for (const x of xs) {
          for (const y of ys) {
            const box = w.__ecobiteWorld.inspectorCardBoxAt(x, y);
            if (box) boxes.push({ x, y, ...box });
            // Nothing inside the card may stick out of it either.
            if (card.scrollWidth > card.clientWidth) spills += 1;
          }
        }
        return { selected, width, height, boxes, spills, points: xs.length * ys.length };
      });

    for (const width of [360, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      for (const scheme of ['light', 'dark'] as const) {
        await postFromShell({ type: 'shell:theme', scheme });
        for (const text of ['default', 'large'] as const) {
          await page.evaluate(
            (value) => document.documentElement.setAttribute('data-test-text', value),
            text,
          );
          // Let the canvas take its new size before the card is placed against it.
          await page.evaluate(
            () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
          );
          const result = await measure();
          const at = `${width} wide, ${scheme}, ${text} text`;
          expect(result.selected, at).toBe(true);
          expect(result.width, at).toBe(width);
          expect(result.boxes, at).toHaveLength(result.points);
          expect(result.spills, at).toBe(0);
          for (const box of result.boxes) {
            const where = `${at}, animal at (${box.x}, ${box.y})`;
            expect(box.left, where).toBeGreaterThanOrEqual(SIDE_MARGIN);
            expect(box.right, where).toBeLessThanOrEqual(width - SIDE_MARGIN);
            expect(box.top, where).toBeGreaterThanOrEqual(TOP_BAR);
            expect(box.bottom, where).toBeLessThanOrEqual(result.height - DOCK);
          }
        }
      }
    }

    await page.evaluate(() => document.documentElement.removeAttribute('data-test-text'));
    await postFromShell({ type: 'shell:theme', scheme: 'light' });
    await page.setViewportSize({ width: 430, height: 932 });
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  }, GESTURE_JOURNEY_TIMEOUT_MS);

  it.each([
    ['on the sim worker', 'worker'],
    ['on the main thread, where no worker can start', 'main'],
  ] as const)('Journey 13: a hunt, a kill and a meal at a bush, as the inspect card and the world show them, %s', async (_where, simThread) => {
    type Entity = {
      id: string;
      speciesId: string;
      state: string;
      activity?: string;
      hunger: number;
      health: number;
      targetEntityId: string | null;
      forageStandId?: string | null;
    };
    type Card = { behaviorLabel: string; satietyPercent: number; healthPercent: number } | null;
    type HuntWindow = {
      __ecobiteDebug: {
        getSession: () => {
          state: {
            entities: Entity[];
            carcasses?: { id: string; speciesId: string }[];
            floraStands: { id: string; speciesId: string; fruiting: number }[];
          };
        };
        advanceSeconds: (s: number) => Promise<void>;
        setLocalHourOverride: (hour: number | null) => Promise<void>;
        stageHunt: (o?: { predator?: string; prey?: string; gapSim?: number }) => Promise<{
          predatorId: string;
          preyId: string;
        } | null>;
        stageForaging: (o?: { animal?: string }) => Promise<{ animalId: string; standId: string } | null>;
      };
      __ecobiteWorld: {
        selectCreature: (id: string | null) => Card;
        drawnAnimal: (id: string) => { speciesId: string; action: string } | null;
        zoomBy: (scale: number) => void;
      };
      __ecobiteSimThread?: string;
      __ecobiteSimThreadReason?: string;
    };

    await bootWorldPage({ noWorker: simThread === 'main' });
    // The step runs where this case says it does, before anything is staged.
    await page.waitForFunction(
      (reason) => (window as unknown as HuntWindow).__ecobiteSimThreadReason === reason,
      simThread === 'worker' ? 'started' : 'unavailable',
      { timeout: 20_000 },
    );
    expect(await page.evaluate(() => (window as unknown as HuntWindow).__ecobiteSimThread)).toBe(simThread);
    // The page's wall clock is held still, so the world moves only when this test passes
    // time. A slow runner then cannot let animals breed, be eaten or be caught up as time
    // away between two steps of the journey. Frames are still drawn.
    const heldNowMs = await page.evaluate(() => {
      const held = Date.now();
      Date.now = () => held;
      return held;
    });
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    await postFromShell({ type: 'shell:load', session: null, environment: { seed: 20261128 }, nowMs: heldNowMs });
    // Animals pace themselves by the hour of the day, so the hour is fixed too.
    await page.evaluate(() => (window as unknown as HuntWindow).__ecobiteDebug.setLocalHourOverride(12.5));

    /** What the card and the simulation say about one animal, after `seconds` more of play. */
    const watch = (id: string, seconds: number) =>
      page.evaluate(
        async ({ id: entityId, seconds: sec }) => {
          const w = window as unknown as HuntWindow;
          if (sec > 0) await w.__ecobiteDebug.advanceSeconds(sec);
          const state = w.__ecobiteDebug.getSession().state;
          const entity = state.entities.find((e) => e.id === entityId) ?? null;
          const card = entity ? w.__ecobiteWorld.selectCreature(entityId) : null;
          const cardText = document.querySelector('.eb-creature-inspector')?.textContent ?? '';
          const carcasses = (state.carcasses ?? []).map((c) => c.id);
          return {
            entity,
            card,
            cardText,
            carcasses,
            // What the scene draws for each kill, which reaches it only in the posted picture.
            drawnCarcasses: carcasses.map((carcassId) => w.__ecobiteWorld.drawnAnimal(carcassId)),
          };
        },
        { id, seconds },
      );

    // 1. A hungry fox a short walk from a rabbit: it hunts, and the rabbit runs.
    const hunt = await page.evaluate(() => (window as unknown as HuntWindow).__ecobiteDebug.stageHunt({ gapSim: 3.2 }));
    expect(hunt).not.toBeNull();
    const seen = { hunting: false, fleeing: false };
    let cardSaidHunting = false;
    for (let i = 0; i < 40 && !(seen.hunting && seen.fleeing); i += 1) {
      const fox = await watch(hunt!.predatorId, 0.3);
      if (fox.entity?.state === 'hunt' && fox.card?.behaviorLabel === 'Hunting') {
        seen.hunting = true;
        cardSaidHunting = cardSaidHunting || fox.cardText.includes('Hunting Wild Rabbit');
        expect(fox.entity.targetEntityId).toBe(hunt!.preyId);
      }
      const rabbit = await watch(hunt!.preyId, 0);
      if (!rabbit.entity) break;
      if (rabbit.entity.state === 'flee' && rabbit.card?.behaviorLabel === 'Fleeing') {
        seen.fleeing = true;
        expect(rabbit.cardText).toContain('Fleeing from Red Fox');
      }
      // Being chased is not being hurt.
      expect(rabbit.entity.health).toBe(1);
    }
    expect(seen).toEqual({ hunting: true, fleeing: true });
    expect(cardSaidHunting).toBe(true);

    // 2. The same fox beside a frog on open ground: it catches it, and eats it where it fell.
    const kill = await page.evaluate(() =>
      (window as unknown as HuntWindow).__ecobiteDebug.stageHunt({ prey: 'frog', gapSim: 1.2 }),
    );
    expect(kill).not.toBeNull();
    let eating: Awaited<ReturnType<typeof watch>> | null = null;
    for (let i = 0; i < 60 && !eating; i += 1) {
      const fox = await watch(kill!.predatorId, 0.25);
      if (fox.entity?.activity === 'feeding') eating = fox;
    }
    expect(eating, 'the fox caught the frog').not.toBeNull();
    expect(eating!.card?.behaviorLabel).toBe('Eating');
    expect(eating!.cardText).toContain('Eating Pond Frog');
    expect(eating!.carcasses).toContain(`carcass-${kill!.preyId}`);
    // The kill is drawn, lying where it fell.
    expect(eating!.drawnCarcasses).toEqual([{ speciesId: 'frog', action: 'dying' }]);
    const frogGone = await watch(kill!.preyId, 0);
    expect(frogGone.entity).toBeNull();
    // Satiety climbs through the meal, and the carcass is gone when it is finished. Time is
    // passed a quarter of a second at a time: a long stall would be caught up as time away,
    // which ends a meal.
    let done = eating!;
    let highestSatiety = eating!.card!.satietyPercent;
    for (let i = 0; i < 80 && done.carcasses.includes(`carcass-${kill!.preyId}`); i += 1) {
      done = await watch(kill!.predatorId, 0.25);
      highestSatiety = Math.max(highestSatiety, done.card?.satietyPercent ?? 0);
    }
    expect(done.carcasses).not.toContain(`carcass-${kill!.preyId}`);
    expect(
      await page.evaluate(
        (carcassId) => (window as unknown as HuntWindow).__ecobiteWorld.drawnAnimal(carcassId),
        `carcass-${kill!.preyId}`,
      ),
    ).toBeNull();
    expect(highestSatiety).toBeGreaterThan(eating!.card!.satietyPercent + 30);
    expect(highestSatiety).toBeGreaterThan(75);
    expect(done.entity!.state).not.toBe('hunt');

    // 3. A hungry bear beside a bush in fruit: it walks over, eats, and the fruit comes off the bush.
    const meal = await page.evaluate(() => (window as unknown as HuntWindow).__ecobiteDebug.stageForaging({ animal: 'bear' }));
    expect(meal).not.toBeNull();
    const fruit = () =>
      page.evaluate(
        (standId) =>
          (window as unknown as HuntWindow).__ecobiteDebug
            .getSession()
            .state.floraStands.find((s) => s.id === standId)?.fruiting ?? -1,
        meal!.standId,
      );
    const fruitBefore = await fruit();
    expect(fruitBefore).toBeGreaterThan(0.9);
    const labels = new Set<string>();
    let satietyAtFirstBite = -1;
    let satietyAtLastBite = -1;
    for (let i = 0; i < 80; i += 1) {
      const bear = await watch(meal!.animalId, 0.25);
      if (!bear.entity || !bear.card) break;
      labels.add(bear.card.behaviorLabel);
      if (bear.entity.state === 'eat' && bear.entity.forageStandId === meal!.standId) {
        if (satietyAtFirstBite < 0) satietyAtFirstBite = bear.card.satietyPercent;
        satietyAtLastBite = bear.card.satietyPercent;
        expect(bear.card.behaviorLabel).toBe('Eating');
        expect(bear.cardText).toContain('Eating');
      }
      if (satietyAtLastBite - satietyAtFirstBite >= 15) break;
    }
    expect(labels.has('Looking for food')).toBe(true);
    expect(satietyAtFirstBite).toBeGreaterThanOrEqual(0);
    expect(satietyAtLastBite - satietyAtFirstBite).toBeGreaterThanOrEqual(15);
    expect(await fruit()).toBeLessThan(fruitBefore - 0.15);

    const glError = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const gl = canvas?.getContext('webgl2') || canvas?.getContext('webgl');
      return gl ? gl.getError() : -1;
    });
    expect(glError).toBe(0);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  }, GESTURE_JOURNEY_TIMEOUT_MS);

  it('a reloaded world page comes back with the saved session', async () => {
    const environment = { seed: 4242 };
    const neutral = dietToAttributes(DIET_PRESETS.balanced.shares);
    await bootWorldPage();
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    await postFromShell({
      type: 'shell:load',
      session: null,
      environment,
      attributes: neutral,
      nowMs: Date.now(),
    });
    await postFromShell({ type: 'shell:setAttributes', attributes: neutral, immediate: true });
    await page.evaluate(() =>
      (
        window as unknown as { __ecobiteDebug: { advanceSeconds: (s: number) => void } }
      ).__ecobiteDebug.advanceSeconds(3),
    );
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:requestAutosave' });
    await expect
      .poll(() => worldMessages.some((m) => m.type === 'world:autosave'), { timeout: 10_000 })
      .toBe(true);
    const saved = worldMessages.find(
      (m): m is Extract<WorldToShellMessage, { type: 'world:autosave' }> => m.type === 'world:autosave',
    )!.session;
    const marker = await page.evaluate(() => {
      const session = (
        window as unknown as {
          __ecobiteDebug: {
            getSession: () => {
              worldSeed: number;
              simTime: number;
              state: { entities: { id: string }[] };
            };
          };
        }
      ).__ecobiteDebug.getSession();
      return {
        worldSeed: session.worldSeed,
        simTime: session.simTime,
        entityId: session.state.entities[0]?.id ?? null,
        entityCount: session.state.entities.length,
      };
    });
    expect(marker.worldSeed).toBe(environment.seed);
    expect(marker.entityId).not.toBeNull();
    expect(marker.entityCount).toBeGreaterThan(10);

    // The inlined document's URL is about:blank. Loading that URL again drops the page.
    await page.goto('about:blank');
    expect(
      await page.evaluate(
        () => Boolean((window as unknown as { __ecobiteWorld?: unknown }).__ecobiteWorld),
      ),
    ).toBe(false);

    // Recovery mounts the HTML again, the same document the shell WebView is given.
    await bootWorldPage();
    await page.waitForFunction(
      () => (window as unknown as { __ecobiteSimThread?: string }).__ecobiteSimThread === 'worker',
      undefined,
      { timeout: 20_000 },
    );
    const savedAt =
      typeof saved.lastSimulatedAtMs === 'number' && Number.isFinite(saved.lastSimulatedAtMs)
        ? saved.lastSimulatedAtMs
        : Date.now();
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    await postFromShell({
      type: 'shell:load',
      session: saved,
      environment,
      savedAtMs: savedAt,
      nowMs: savedAt,
    });
    await postFromShell({ type: 'shell:resume' });

    const restored = await page.evaluate((entityId) => {
      const canvas = document.querySelector('canvas');
      const gl = canvas
        ? canvas.getContext('webgl2') || canvas.getContext('webgl')
        : null;
      const session = (
        window as unknown as {
          __ecobiteDebug: {
            getSession: () => {
              worldSeed: number;
              simTime: number;
              state: { entities: { id: string }[] };
            };
          };
          __ecobiteWorld: { animalCount: number };
          __ecobiteSimThread?: string;
          __ecobiteSimThreadReason?: string;
        }
      ).__ecobiteDebug.getSession();
      const world = (window as unknown as { __ecobiteWorld: { animalCount: number } }).__ecobiteWorld;
      const thread = window as unknown as {
        __ecobiteSimThread?: string;
        __ecobiteSimThreadReason?: string;
      };
      return {
        hasCanvas: Boolean(canvas),
        width: canvas?.clientWidth ?? 0,
        height: canvas?.clientHeight ?? 0,
        glError: gl ? gl.getError() : -1,
        worldSeed: session.worldSeed,
        simTime: session.simTime,
        hasEntity: session.state.entities.some((entity) => entity.id === entityId),
        entityCount: session.state.entities.length,
        animals: world.animalCount,
        thread: thread.__ecobiteSimThread ?? null,
        reason: thread.__ecobiteSimThreadReason ?? null,
      };
    }, marker.entityId);
    expect(restored.hasCanvas).toBe(true);
    expect(restored.width).toBe(430);
    expect(restored.height).toBe(932);
    expect(restored.glError).toBe(0);
    expect(restored.thread).toBe('worker');
    expect(restored.reason).toBe('started');
    expect(restored.worldSeed).toBe(marker.worldSeed);
    expect(restored.simTime).toBeGreaterThanOrEqual(marker.simTime - 0.05);
    expect(restored.hasEntity).toBe(true);
    expect(restored.entityCount).toBeGreaterThan(10);
    expect(restored.animals).toBeGreaterThan(10);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  }, 90_000);

  it.each([
    ['on the sim worker', 'worker'],
    ['on the main thread, where no worker can start', 'main'],
  ] as const)('Journey 15: placing what was earned, from the marker to a cold restart, %s', async (_where, simThread) => {
    type Tile = { gx: number; gy: number; x: number; z: number; biome: string };
    type PlaceWindow = {
      __ecobiteDebug: {
        getSession: () => {
          state: { terrain: { width: number; tiles: Tile[] }; floraStands: { id: string }[]; entities: unknown[] };
          playerLayer?: { items: { id: string; kind: string; gridX: number; gridY: number }[] };
        };
        advanceSeconds: (s: number) => Promise<void>;
      };
      __ecobiteWorld: {
        setPose: (pose: { panX: number; panZ: number }) => void;
        tileAtScreenCentre: () => { gridX: number; gridY: number } | null;
        placedStats: () => { structures: number; visitors: number; markerVisible: boolean };
        floraDrawnParts: () => { id: string }[];
      };
      __ecobiteSimThread?: string;
      __ecobiteSimThreadReason?: string;
    };
    type Spot = Extract<WorldToShellMessage, { type: 'world:placing' }>['spot'];
    const SEED_SOWER = { places: 2, kinds: ['stone-cairn', 'wildflower-patch'] };

    await bootWorldPage({ noWorker: simThread === 'main' });
    await page.waitForFunction(
      (reason) => (window as unknown as PlaceWindow).__ecobiteSimThreadReason === reason,
      simThread === 'worker' ? 'started' : 'unavailable',
      { timeout: 20_000 },
    );
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    await postFromShell({ type: 'shell:load', session: null, environment: { seed: 20261128 }, nowMs: Date.now() });

    const stats = () => page.evaluate(() => (window as unknown as PlaceWindow).__ecobiteWorld.placedStats());
    const layer = () =>
      page.evaluate(() => (window as unknown as PlaceWindow).__ecobiteDebug.getSession().playerLayer?.items ?? []);
    const lastOf = <T extends WorldToShellMessage['type']>(type: T) =>
      [...worldMessages].reverse().find((m): m is Extract<WorldToShellMessage, { type: T }> => m.type === type);
    const tilesOf = (biome: string) =>
      page.evaluate(
        (wanted) =>
          (window as unknown as PlaceWindow).__ecobiteDebug
            .getSession()
            .state.terrain.tiles.filter((t) => t.biome === wanted)
            .map((t) => ({ gx: t.gx, gy: t.gy, x: t.x, z: t.z, biome: t.biome })),
        biome,
      );
    /** Pan so a tile sits under the marker, as a player's drag would leave it. */
    const lookAt = async (tile: Tile) => {
      const centre = await page.evaluate((t) => {
        const w = (window as unknown as PlaceWindow).__ecobiteWorld;
        w.setPose({ panX: t.x * 2.4, panZ: t.z * 2.4 });
        return w.tileAtScreenCentre();
      }, tile);
      expect(centre).toEqual({ gridX: tile.gx, gridY: tile.gy });
    };
    /** Hold `kind` over a tile and read what the world says about it. */
    const ask = async (kind: string, tile: Tile): Promise<Spot> => {
      await lookAt(tile);
      worldMessages.length = 0;
      await postFromShell({ type: 'shell:placing', kind, allowance: SEED_SOWER });
      await expect.poll(() => lastOf('world:placing')?.spot.kind, { timeout: 5_000 }).toBe(kind);
      return lastOf('world:placing')!.spot;
    };
    const firstGoodSpot = async (kind: string, skip?: Tile): Promise<Tile> => {
      for (const tile of (await tilesOf('grass')).filter((t, i) => i % 7 === 0)) {
        if (skip && tile.gx === skip.gx && tile.gy === skip.gy) continue;
        if ((await ask(kind, tile)).ok) return tile;
      }
      throw new Error(`no spot found for ${kind}`);
    };

    // Nothing is placed in a new world, and no marker is drawn until the player holds something.
    expect(await layer()).toEqual([]);
    expect(await stats()).toMatchObject({ structures: 0, markerVisible: false });

    // The sea refuses, with the reason, and the marker shows on the tile all the same.
    const sea = (await tilesOf('open_ocean'))[0]!;
    expect(await ask('stone-cairn', sea)).toMatchObject({ ok: false, reason: 'sea', region: 'marine' });
    expect((await stats()).markerVisible).toBe(true);
    // An item the Journal has not unlocked is refused whatever the ground.
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:placing', kind: 'lighthouse', allowance: SEED_SOWER });
    expect(lastOf('world:placing')?.spot).toMatchObject({ ok: false, reason: 'not-unlocked' });

    // A cairn on turf: asked for at the marker, placed by the world, drawn, and saved.
    const cairnTile = await firstGoodSpot('stone-cairn');
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:place', kind: 'stone-cairn', allowance: SEED_SOWER });
    await expect.poll(() => lastOf('world:placed')?.spot.ok, { timeout: 10_000 }).toBe(true);
    expect(lastOf('world:placed')!.item).toMatchObject({ id: 'pl-1', kind: 'stone-cairn', gridX: cairnTile.gx, gridY: cairnTile.gy });
    expect(lastOf('world:playerLayer')!.items.map((item) => item.kind)).toEqual(['stone-cairn']);
    await expect.poll(async () => (await stats()).structures, { timeout: 5_000 }).toBe(1);
    await expect.poll(() => lastOf('world:autosave') !== undefined, { timeout: 10_000 }).toBe(true);
    // The tile is taken now, and the bar would say so.
    expect(lastOf('world:placing')?.spot).toMatchObject({ ok: false, reason: 'occupied' });

    // A wildflower patch is a planting: it is drawn by the flora renderer, as one more daisy.
    const floraBefore = await page.evaluate(
      () => (window as unknown as PlaceWindow).__ecobiteDebug.getSession().state.floraStands.length,
    );
    const animalsBefore = await page.evaluate(
      () => (window as unknown as PlaceWindow).__ecobiteDebug.getSession().state.entities.length,
    );
    await firstGoodSpot('wildflower-patch', cairnTile);
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:place', kind: 'wildflower-patch', allowance: SEED_SOWER });
    await expect.poll(() => lastOf('world:placed')?.spot.ok, { timeout: 10_000 }).toBe(true);
    await expect
      .poll(
        () =>
          page.evaluate(() =>
            (window as unknown as PlaceWindow).__ecobiteWorld.floraDrawnParts().some((p) => p.id === 'placed:pl-2'),
          ),
        { timeout: 10_000 },
      )
      .toBe(true);
    // It is not one of the world's own plants, and placing made no animal.
    const session = await page.evaluate(() => {
      const s = (window as unknown as PlaceWindow).__ecobiteDebug.getSession();
      return {
        flora: s.state.floraStands.length,
        ownPlaced: s.state.floraStands.filter((f) => f.id.startsWith('placed:')).length,
        animals: s.state.entities.length,
      };
    });
    expect(session.ownPlaced).toBe(0);
    expect(Math.abs(session.flora - floraBefore)).toBeLessThanOrEqual(6);
    expect(Math.abs(session.animals - animalsBefore)).toBeLessThanOrEqual(6);

    // Both places are in use: a third is refused by the world itself.
    const elsewhere = (await tilesOf('grass')).find(
      (t) => !(t.gx === cairnTile.gx && t.gy === cairnTile.gy) && t.gx % 5 === 2,
    )!;
    expect(await ask('stone-cairn', elsewhere)).toMatchObject({ ok: false, reason: 'no-places-left' });
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:place', kind: 'stone-cairn', allowance: SEED_SOWER });
    await expect.poll(() => lastOf('world:placed')?.spot.reason, { timeout: 10_000 }).toBe('no-places-left');
    expect(await layer()).toHaveLength(2);

    // Putting the item down takes the marker away.
    await postFromShell({ type: 'shell:placing', kind: null });
    expect((await stats()).markerVisible).toBe(false);

    // A cold restart: the save carries the places, and the world draws them again.
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:requestAutosave' });
    await expect.poll(() => lastOf('world:autosave') !== undefined, { timeout: 10_000 }).toBe(true);
    const saved = lastOf('world:autosave')!.session;
    expect((saved.state as { playerLayer?: { items: unknown[] } }).playerLayer?.items).toHaveLength(2);

    await bootWorldPage({ noWorker: simThread === 'main' });
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    const anchor = saved.lastSimulatedAtMs ?? Date.now();
    await postFromShell({ type: 'shell:load', session: saved, environment: { seed: 20261128 }, savedAtMs: anchor, nowMs: anchor });
    await expect.poll(() => lastOf('world:playerLayer')?.items.length, { timeout: 10_000 }).toBe(2);
    expect((await layer()).map((item) => [item.id, item.kind, item.gridX, item.gridY])).toEqual([
      ['pl-1', 'stone-cairn', cairnTile.gx, cairnTile.gy],
      ['pl-2', 'wildflower-patch', expect.any(Number), expect.any(Number)],
    ]);
    await expect.poll(async () => (await stats()).structures, { timeout: 5_000 }).toBe(1);

    // Removing frees the place, and the cairn is no longer drawn.
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:removePlaced', id: 'pl-1' });
    await expect.poll(() => lastOf('world:playerLayer')?.items.map((i) => i.id), { timeout: 10_000 }).toEqual(['pl-2']);
    await expect.poll(async () => (await stats()).structures, { timeout: 5_000 }).toBe(0);

    // A world reset starts with nothing placed.
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:reset', seed: 9001 });
    await expect.poll(() => lastOf('world:playerLayer')?.items.length, { timeout: 10_000 }).toBe(0);
    expect(await layer()).toEqual([]);

    const glError = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const gl = canvas?.getContext('webgl2') || canvas?.getContext('webgl');
      return gl ? gl.getError() : -1;
    });
    expect(glError).toBe(0);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  }, GESTURE_JOURNEY_TIMEOUT_MS);

  it('Journey 17: the newer land animals are in a new world and on the inspect card, and reach an older world a migrant at a time', async () => {
    const NEWER = [
      'mouse', 'squirrel', 'marmot', 'hedgehog', 'stoat', 'badger', 'wolverine',
      'lynx', 'boar', 'ibex', 'bison', 'tortoise', 'adder',
    ];
    type Entity = { id: string; speciesId: string; health: number; position: { x: number; z: number } };
    type Card = {
      entityId: string;
      speciesId: string;
      displayName: string;
      healthPercent: number;
      satietyPercent: number;
      lifespanSummary: string;
      lifespanProgressPercent: number;
      visibleOnScreen: boolean;
    } | null;
    type FaunaWindow = {
      __ecobiteDebug: {
        getSession: () => { simTime: number; state: { entities: Entity[] } };
        advanceSeconds: (s: number) => void;
      };
      __ecobiteWorld: {
        selectCreature: (id: string | null) => Card;
        speciesCounts: () => Record<string, number>;
      };
    };
    const entities = () =>
      page.evaluate(() =>
        (window as unknown as FaunaWindow).__ecobiteDebug
          .getSession()
          .state.entities.map((e) => ({ id: e.id, speciesId: e.speciesId, health: e.health, x: e.position.x, z: e.position.z })),
      );
    const countOf = (list: { speciesId: string }[], id: string) => list.filter((e) => e.speciesId === id).length;

    // 1. A new world holds a pair of each, drawn, and each opens an inspect card.
    await bootWorldPage();
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    await postFromShell({ type: 'shell:load', session: null, environment: { seed: 20261128 }, nowMs: Date.now() });
    const fresh = await entities();
    expect(fresh).toHaveLength(127);
    for (const id of NEWER) expect(countOf(fresh, id), id).toBe(2);

    const cards = await page.evaluate((ids) => {
      const w = window as unknown as FaunaWindow;
      const list = w.__ecobiteDebug.getSession().state.entities;
      const drawn = w.__ecobiteWorld.speciesCounts();
      return ids.map((id) => {
        const entity = list.find((e) => e.speciesId === id)!;
        const card = w.__ecobiteWorld.selectCreature(entity.id);
        return { id, card, drawn: drawn[id] ?? 0 };
      });
    }, NEWER);
    const names: Record<string, string> = {
      mouse: 'Wood Mouse', squirrel: 'Red Squirrel', marmot: 'Alpine Marmot', hedgehog: 'European Hedgehog',
      stoat: 'Stoat', badger: 'European Badger', wolverine: 'Wolverine', lynx: 'Eurasian Lynx', boar: 'Wild Boar',
      ibex: 'Alpine Ibex', bison: 'European Bison', tortoise: "Hermann's Tortoise", adder: 'Common Adder',
    };
    for (const { id, card, drawn } of cards) {
      expect(drawn, id).toBeGreaterThanOrEqual(2);
      expect(card?.speciesId, id).toBe(id);
      expect(card?.displayName, id).toBe(names[id]);
      expect(card?.healthPercent, id).toBe(100);
      expect(card?.satietyPercent, id).toBeGreaterThan(50);
      expect(card?.lifespanSummary, id).toMatch(/^Age .+ · Typical ~\d+(\.\d)? (mo|yr)$/);
      expect(card?.lifespanProgressPercent, id).toBeGreaterThan(0);
      expect(card?.lifespanProgressPercent, id).toBeLessThan(100);
    }
    // The card is drawn for an animal that is in view. One of the newcomers is, at the
    // camera a new world opens on.
    const inView = cards.find((c) => c.card?.visibleOnScreen);
    expect(inView).toBeDefined();
    await page.evaluate((id) => {
      (window as unknown as FaunaWindow).__ecobiteWorld.selectCreature(id);
    }, inView!.card!.entityId);
    const cardText = await page.evaluate(() => {
      const card = document.querySelector('.eb-creature-inspector');
      return { text: card?.textContent ?? '', hidden: card?.getAttribute('data-hidden') };
    });
    expect(cardText.hidden).toBe('false');
    expect(cardText.text).toContain(names[inView!.id]!);
    expect(cardText.text).toContain('Health100%');
    expect(cardText.text).toContain(inView!.card!.lifespanSummary);

    // 2. The same world as an older build saved it: every animal but the newcomers.
    worldMessages.length = 0;
    await postFromShell({ type: 'shell:requestAutosave' });
    await expect
      .poll(() => worldMessages.some((m) => m.type === 'world:autosave'), { timeout: 10_000 })
      .toBe(true);
    const autosave = worldMessages.find((m) => m.type === 'world:autosave') as unknown as {
      session: {
        lastSimulatedAtMs: number;
        state: { entities: Entity[]; migrationTimers?: Record<string, number> };
      };
    };
    const older = JSON.parse(JSON.stringify(autosave.session)) as typeof autosave.session;
    older.state.entities = older.state.entities.filter((e) => !NEWER.includes(e.speciesId));
    for (const id of NEWER) delete older.state.migrationTimers?.[id];
    const heldIds = older.state.entities.map((e) => e.id).sort();
    expect(heldIds).toHaveLength(101);

    // 3. Opened with no time away, it is the world that was saved: the same animals in the
    // same places, and no newcomer yet.
    await bootWorldPage();
    await postFromShell({ type: 'shell:mode', mode: 'play' });
    // Held still while it is compared, so no animal has taken a step since the load.
    await postFromShell({ type: 'shell:pause' });
    await postFromShell({
      type: 'shell:load',
      session: older as never,
      environment: { seed: 20261128 },
      nowMs: older.lastSimulatedAtMs,
    });
    const loaded = await entities();
    expect(loaded.map((e) => e.id).sort()).toEqual(heldIds);
    for (const id of NEWER) expect(countOf(loaded, id), id).toBe(0);
    for (const was of older.state.entities) {
      const is = loaded.find((e) => e.id === was.id)!;
      expect(is.x, was.id).toBeCloseTo(was.position.x, 3);
      expect(is.z, was.id).toBeCloseTo(was.position.z, 3);
    }

    // 4. In play they come one species after another: the mouse first, then the squirrel.
    await page.evaluate(() => (window as unknown as FaunaWindow).__ecobiteDebug.advanceSeconds(15));
    const early = await entities();
    for (const id of NEWER) expect(countOf(early, id), id).toBe(0);

    await page.evaluate(() => (window as unknown as FaunaWindow).__ecobiteDebug.advanceSeconds(35));
    const later = await entities();
    expect(countOf(later, 'mouse')).toBeGreaterThanOrEqual(1);
    expect(countOf(later, 'squirrel')).toBeGreaterThanOrEqual(1);
    expect(countOf(later, 'adder')).toBe(0);
    const arrived = later.filter((e) => NEWER.includes(e.speciesId));
    expect(arrived.length).toBeLessThanOrEqual(4);
    // The newcomer is drawn and inspectable like any animal.
    const firstMouse = arrived.find((e) => e.speciesId === 'mouse')!;
    const mouseCard = await page.evaluate(
      (id) => (window as unknown as FaunaWindow).__ecobiteWorld.selectCreature(id),
      firstMouse.id,
    );
    expect(mouseCard?.displayName).toBe('Wood Mouse');
    expect(mouseCard?.healthPercent).toBe(100);
    expect(pageErrors).toEqual([]);
  }, 60_000);
});
