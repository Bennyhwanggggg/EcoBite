import type { Browser, BrowserContext, CDPSession, Page } from 'playwright';

import { WORLD_HTML } from '../../bridge/generatedWorldHtml';
import { parseWorldMessage, type ShellToWorldMessage, type WorldToShellMessage } from '../../bridge/messages';
import { buildShellDispatchScript, WORLD_WEBVIEW_BOOTSTRAP_JS } from '../../bridge/worldBridgeScripts';

export const HEADLESS_WEBGL_ARGS = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-webgl',
  '--ignore-gpu-blocklist',
];

export type TouchPoint = { x: number; y: number; id?: number };

export type EmbeddedWorld = {
  context: BrowserContext;
  page: Page;
  cdp: CDPSession;
  consoleErrors: string[];
  pageErrors: string[];
  worldMessages: WorldToShellMessage[];
  postFromShell: (message: ShellToWorldMessage) => Promise<void>;
  /**
   * Real touch input through the browser's input pipeline, so the page receives pointer and
   * touch events in the order a phone WebView delivers them. `touchStart` and `touchMove`
   * list every finger now on the screen; `touchEnd` and `touchCancel` list the fingers that
   * lift, or none for all of them.
   */
  touch: (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', points: TouchPoint[]) => Promise<void>;
  close: () => Promise<void>;
};

/**
 * Load the embedded world bundle the way `WorldWebView` does, in a touch context of the given
 * CSS size and pixel density, and wait for the world to come up.
 */
export async function openEmbeddedWorld(
  browser: Browser,
  screen: { width: number; height: number; deviceScaleFactor: number },
): Promise<EmbeddedWorld> {
  const context = await browser.newContext({
    viewport: { width: screen.width, height: screen.height },
    deviceScaleFactor: screen.deviceScaleFactor,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const worldMessages: WorldToShellMessage[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  await page.exposeFunction('__rnBridgePostMessage', (raw: string) => {
    const parsed = parseWorldMessage(raw);
    if (parsed) worldMessages.push(parsed);
  });

  const beforeContentLoaded = `
    window.ReactNativeWebView = {
      postMessage: function(msg) {
        if (typeof window.__rnBridgePostMessage === 'function') window.__rnBridgePostMessage(msg);
      }
    };
    ${WORLD_WEBVIEW_BOOTSTRAP_JS}
  `;
  await page.setContent(WORLD_HTML.replace('<head>', `<head><script>${beforeContentLoaded}</script>`), {
    waitUntil: 'load',
  });
  await page.waitForFunction(
    () =>
      Boolean(
        (window as unknown as { __ecobiteWorld?: unknown }).__ecobiteWorld &&
          (window as unknown as { __ecobiteDebug?: unknown }).__ecobiteDebug,
      ),
    undefined,
    { timeout: 30_000 },
  );

  const cdp = await context.newCDPSession(page);
  return {
    context,
    page,
    cdp,
    consoleErrors,
    pageErrors,
    worldMessages,
    postFromShell: async (message) => {
      await page.evaluate((script) => {
        (0, eval)(script);
        const debug = (window as unknown as { __ecobiteDebug?: { idle?: () => Promise<void> } })
          .__ecobiteDebug;
        return debug?.idle?.();
      }, buildShellDispatchScript(message));
    },
    touch: async (type, points) => {
      await cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id ?? 0, radiusX: 8, radiusY: 8, force: 1 })),
      });
    },
    close: () => context.close(),
  };
}
