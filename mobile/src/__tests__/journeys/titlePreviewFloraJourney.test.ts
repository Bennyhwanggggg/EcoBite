import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PREVIEW_SHOWCASE_ATTRIBUTES } from '../../attributes/types';
import { WORLD_HTML } from '../../bridge/generatedWorldHtml';
import {
  parseWorldMessage,
  type ShellToWorldMessage,
  type WorldToShellMessage,
} from '../../bridge/messages';
import {
  buildShellDispatchScript,
  WORLD_WEBVIEW_BOOTSTRAP_JS,
} from '../../bridge/worldBridgeScripts';
import {
  SEASON_CYCLE_SEC,
  seasonNameFromPhase,
  seasonPhaseFromSimTime,
} from '../../../world/src/sim/flora';

const JOURNEY_TIMEOUT_MS = process.env.CI ? 240_000 : 120_000;
const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
const PART_KEYS = ['structure', 'foliage', 'blossom', 'fruit'] as const;
const PHONES = [
  { name: 'Pixel 6', width: 412, height: 915, deviceScaleFactor: 2.625 },
  { name: 'iPhone 13', width: 390, height: 844, deviceScaleFactor: 3 },
] as const;

type DrawnPlant = {
  id: string;
  speciesId: string;
  hasCrown: boolean;
  nearCap: boolean;
  inView: boolean;
  structure: boolean;
  foliage: boolean;
  blossom: boolean;
  fruit: boolean;
};
type CameraPose = { panX: number; panZ: number; height: number; yaw: number; pitch: number };
type WorldWindow = {
  __ecobiteWorld: {
    getMode: () => string;
    getCameraState: () => CameraPose;
    setMode: (mode: 'preview' | 'play') => void;
    setPose: (pose: CameraPose) => void;
    floraDrawnParts: () => DrawnPlant[];
  };
  __ecobiteDebug: { getSession: () => { simTime: number } };
};
type WorldReading = { mode: string; simTime: number; camera: CameraPose; plants: DrawnPlant[] };

/** A tree the camera can see, drawn with its trunk and no crown. */
const isBareTreeInView = (plant: DrawnPlant): boolean =>
  plant.inView && plant.hasCrown && !plant.foliage;

/**
 * The title screen's world preview, run from the embedded bundle in a phone-sized WebGL
 * page, against Play at the same camera and the same moment of the same saved world.
 */
describe('Title preview flora journey (embedded world bundle, phone viewports)', () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch({
      headless: true,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
    });
  }, 30_000);

  afterAll(async () => {
    await browser?.close();
  }, 30_000);

  it.each(PHONES)(
    'shows a crown on every tree in view and every plant part Play draws at that camera, in all four seasons ($name)',
    async ({ width, height, deviceScaleFactor }) => {
      const context: BrowserContext = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor,
        isMobile: true,
        hasTouch: true,
      });
      try {
        const page: Page = await context.newPage();
        const pageErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));
        const worldMessages: WorldToShellMessage[] = [];
        await page.exposeFunction('__rnBridgePostMessage', (raw: string) => {
          const parsed = parseWorldMessage(raw);
          if (parsed) worldMessages.push(parsed);
        });
        const bridgeScript = `
          window.ReactNativeWebView = {
            postMessage: function(msg) {
              if (typeof window.__rnBridgePostMessage === 'function') {
                window.__rnBridgePostMessage(msg);
              }
            }
          };
          ${WORLD_WEBVIEW_BOOTSTRAP_JS}
        `;
        await page.setContent(
          WORLD_HTML.replace('<head>', `<head><script>${bridgeScript}</script>`),
          { waitUntil: 'load' },
        );
        await page.waitForFunction(
          () => {
            const w = window as unknown as Partial<WorldWindow>;
            return Boolean(w.__ecobiteWorld && w.__ecobiteDebug);
          },
          undefined,
          { timeout: 30_000 },
        );

        const postFromShell = async (msg: ShellToWorldMessage): Promise<void> => {
          await page.evaluate((script) => {
            (0, eval)(script);
            const debug = (window as unknown as { __ecobiteDebug?: { idle?: () => Promise<void> } })
              .__ecobiteDebug;
            return debug?.idle?.();
          }, buildShellDispatchScript(msg));
        };
        /** Lets the scene draw, so the camera, streamed plants and every species have caught up. */
        const drawFrames = (frames: number): Promise<void> =>
          page.evaluate(
            (count) =>
              new Promise<void>((resolve) => {
                let left = count;
                const step = () => {
                  left -= 1;
                  if (left <= 0) resolve();
                  else requestAnimationFrame(step);
                };
                requestAnimationFrame(step);
              }),
            frames,
          );
        /**
         * Reads the title preview, then switches the same scene to Play at the preview's
         * camera and reads again. Both readings are taken in one step, so no simulation
         * time passes between them and the two modes are compared on the same plants.
         */
        const readPreviewThenPlay = (): Promise<{ preview: WorldReading; play: WorldReading }> =>
          page.evaluate(() => {
            const w = window as unknown as WorldWindow;
            const read = (): WorldReading => {
              const camera = w.__ecobiteWorld.getCameraState();
              return {
                mode: w.__ecobiteWorld.getMode(),
                simTime: w.__ecobiteDebug.getSession().simTime,
                camera: {
                  panX: camera.panX,
                  panZ: camera.panZ,
                  height: camera.height,
                  yaw: camera.yaw,
                  pitch: camera.pitch,
                },
                plants: w.__ecobiteWorld.floraDrawnParts(),
              };
            };
            const preview = read();
            w.__ecobiteWorld.setMode('play');
            w.__ecobiteWorld.setPose(preview.camera);
            return { preview, play: read() };
          });
        const seasonAt = (simTime: number) => seasonNameFromPhase(seasonPhaseFromSimTime(simTime));

        // The title screen of a fresh install, as `useGameController` sets it up.
        await postFromShell({ type: 'shell:mode', mode: 'preview' });
        await postFromShell({ type: 'shell:reduceMotion', reduceMotion: false });
        await postFromShell({ type: 'shell:load', session: null, environment: { seed: 20261128 } });
        await postFromShell({
          type: 'shell:setAttributes',
          attributes: PREVIEW_SHOWCASE_ATTRIBUTES,
          immediate: true,
        });
        await postFromShell({ type: 'shell:resume' });

        await postFromShell({ type: 'shell:requestAutosave' });
        await expect
          .poll(() => worldMessages.some((m) => m.type === 'world:autosave'), { timeout: 15_000 })
          .toBe(true);
        const saved = worldMessages.find(
          (m): m is Extract<WorldToShellMessage, { type: 'world:autosave' }> =>
            m.type === 'world:autosave',
        )!.session;
        const environment = { seed: saved.worldSeed };

        for (const [index, season] of SEASONS.entries()) {
          // The same world, saved a few seconds into this season.
          const session = {
            ...saved,
            simTime: (index / SEASONS.length) * SEASON_CYCLE_SEC + 2,
          };

          // The title screen of a returning player.
          await postFromShell({ type: 'shell:mode', mode: 'preview' });
          await postFromShell({ type: 'shell:load', session, environment });
          await postFromShell({ type: 'shell:setAttributes', attributes: session.attributes });
          await postFromShell({ type: 'shell:resume' });
          await drawFrames(12);
          const { preview, play } = await readPreviewThenPlay();
          expect(preview.mode).toBe('preview');
          expect(seasonAt(preview.simTime), 'title preview season').toBe(season);
          expect(play.mode).toBe('play');
          expect(play.simTime).toBe(preview.simTime);
          for (const key of ['panX', 'panZ', 'height', 'yaw', 'pitch'] as const) {
            expect(play.camera[key], `Play camera ${key}`).toBeCloseTo(preview.camera[key], 6);
          }

          const previewTreesInView = preview.plants.filter(
            (plant) => plant.inView && plant.hasCrown,
          );
          expect(previewTreesInView.length, `${season} trees in view`).toBeGreaterThan(10);
          expect(
            preview.plants.filter(isBareTreeInView).map((plant) => plant.speciesId),
            `${season}: trees in the title preview drawn without a crown`,
          ).toEqual([]);

          const previewById = new Map(preview.plants.map((plant) => [plant.id, plant]));
          const dropped: string[] = [];
          let inViewInPlay = 0;
          for (const inPlay of play.plants) {
            if (!inPlay.inView) continue;
            inViewInPlay += 1;
            const inPreview = previewById.get(inPlay.id);
            if (!inPreview) {
              dropped.push(`${inPlay.speciesId} ${inPlay.id}: whole plant`);
              continue;
            }
            for (const key of PART_KEYS) {
              if (inPlay[key] && !inPreview[key]) {
                dropped.push(`${inPlay.speciesId} ${inPlay.id}: ${key}`);
              }
            }
          }
          expect(inViewInPlay, `${season} plants in view in Play`).toBeGreaterThan(20);
          expect(dropped, `${season}: drawn in Play, missing from the title preview`).toEqual([]);
          if (season === 'winter') {
            // Play sheds its deciduous crowns in winter. Seeing that here shows the second
            // reading really is Play, not the preview read twice.
            expect(play.plants.filter(isBareTreeInView).length).toBeGreaterThan(10);
          }
        }

        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    },
    JOURNEY_TIMEOUT_MS,
  );
});
