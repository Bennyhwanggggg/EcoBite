/**
 * Headless screenshot of the title screen's world preview, from the embedded bundle.
 *
 * From mobile/:
 *   node scripts/title-preview-shot.mjs --out title.png
 *   node scripts/title-preview-shot.mjs --out play.png --mode play
 *   node scripts/title-preview-shot.mjs --out old.png --bundle /tmp/old/generatedWorldHtml.ts
 *   node scripts/title-preview-shot.mjs --out winter.png --settle 95000
 *   node scripts/title-preview-shot.mjs --out winter.png --sim-time 100
 *
 * Loads `src/bridge/generatedWorldHtml.ts` (or `--bundle`) the way `WorldWebView` does and
 * sends the messages `useGameController` sends for the title screen. `--mode play` enters
 * Play and holds the title preview's camera pose, so the two are comparable.
 * `--viewport 412x915 --dpr 2.625` is a Pixel 6; the default is an iPhone 13.
 *
 * `--settle` is how long the page runs before the shot, in ms; a comma-separated list
 * takes one shot per entry. The flora year is `SEASON_CYCLE_SEC` (120 s) long, so 95 s
 * on a new world is winter. `--sim-time` runs the simulation forward to that second
 * instead of waiting for it. Each shot prints the plants in view and how many are bare.
 */
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  args.set(process.argv[i].replace(/^--/, ''), process.argv[i + 1]);
}
const out = args.get('out') ?? 'title-preview.png';
const mode = args.get('mode') === 'play' ? 'play' : 'preview';
const [width, height] = (args.get('viewport') ?? '390x844').split('x').map(Number);
const dpr = Number(args.get('dpr') ?? 3);
const settleList = String(args.get('settle') ?? '6000').split(',').map(Number);
const simTimeTarget = args.has('sim-time') ? Number(args.get('sim-time')) : null;
const bundlePath =
  args.get('bundle') ?? new URL('../src/bridge/generatedWorldHtml.ts', import.meta.url).pathname;

const source = readFileSync(bundlePath, 'utf8');
const marker = 'export const WORLD_HTML = ';
const start = source.indexOf(marker);
if (start < 0) throw new Error(`no WORLD_HTML export in ${bundlePath}`);
const html = JSON.parse(source.slice(start + marker.length).trim().replace(/;$/, ''));

const SHOWCASE = {
  landIntensity: 0.18,
  waterDemand: 0.28,
  trophicPressure: 0.2,
  pollution: 0.06,
  recovery: 0.82,
  energy: 0.72,
};
const PREVIEW_POSE = { panX: -1.5, panZ: 2.5, height: 15.8, yaw: -0.1, pitch: 0.34 };

const launchOptions = {
  headless: true,
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--enable-webgl',
    '--disable-dev-shm-usage',
    '--no-sandbox',
  ],
};
if (process.env.CHROME_PATH) launchOptions.executablePath = process.env.CHROME_PATH;
const browser = await chromium.launch(launchOptions);
try {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    hasTouch: true,
    isMobile: true,
  });
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.setContent(
    html.replace(
      '<head>',
      '<head><script>window.ReactNativeWebView = { postMessage: function () {} };</script>',
    ),
    { waitUntil: 'load' },
  );
  await page.waitForFunction(() => window.__ecobiteWorld && window.__ecobiteDebug, null, {
    timeout: 90_000,
  });
  const post = (message) =>
    page.evaluate((raw) => {
      window.dispatchEvent(new MessageEvent('message', { data: raw }));
    }, JSON.stringify(message));

  await post({ type: 'shell:ready' });
  await post({ type: 'shell:mode', mode });
  await post({ type: 'shell:reduceMotion', reduceMotion: false });
  await post({ type: 'shell:load', session: null, environment: { seed: 20261128 } });
  await post({ type: 'shell:setAttributes', attributes: SHOWCASE, immediate: true });
  await post({ type: 'shell:resume' });
  if (mode === 'play') {
    // The preview shows a fixed morning hour. Play follows the clock unless told otherwise.
    await page.evaluate(() => window.__ecobiteDebug.setLocalHourOverride(9.5));
    await page.evaluate((pose) => window.__ecobiteWorld.setPose(pose), PREVIEW_POSE);
  }
  let waited = 0;
  for (const settleMs of settleList) {
    await page.waitForTimeout(Math.max(0, settleMs - waited));
    waited = settleMs;
    if (simTimeTarget !== null) {
      // Run the simulation forward to the asked time, then let the scene ease into it.
      for (let i = 0; i < 400; i += 1) {
        const remaining = await page.evaluate(
          (target) => target - window.__ecobiteDebug.getSession().simTime,
          simTimeTarget,
        );
        if (remaining <= 0.5) break;
        await page.evaluate(
          (sec) => window.__ecobiteDebug.advanceSeconds(sec),
          Math.min(remaining, 10),
        );
      }
      await page.waitForTimeout(3000);
    }
    const path = settleList.length === 1 ? out : out.replace(/\.png$/, `-${settleMs}ms.png`);
    await page.screenshot({ path });
    const info = await page.evaluate(() => {
      const world = window.__ecobiteWorld;
      // Older bundles have no per-plant readout.
      const plants = typeof world.floraDrawnParts === 'function' ? world.floraDrawnParts() : null;
      const inView = plants ? plants.filter((plant) => plant.inView) : [];
      const bare = inView.filter((plant) => plant.hasCrown && !plant.foliage);
      return {
        mode: world.getMode(),
        simTime: Number(window.__ecobiteDebug.getSession().simTime.toFixed(1)),
        plantsInView: plants ? inView.length : null,
        bareTreesInView: plants ? bare.length : null,
        bareTreesWithFruitInView: plants ? bare.filter((plant) => plant.fruit).length : null,
        trunkOnlyBandInView: plants ? inView.filter((plant) => !plant.nearCap).length : null,
        render: world.renderInfo(),
      };
    });
    console.log(JSON.stringify({ out: path, width, height, dpr, errors, ...info }));
  }
} finally {
  await browser.close();
}
