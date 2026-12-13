/**
 * Headless world frame bench and CI budget check.
 *
 * From mobile/:
 *   node scripts/world-frame-bench.mjs
 *
 * Runs WORLD_FRAME_REPEATS times (default 3), each in a fresh page. p50
 * passes on the median. p95 passes on the best repeat, so one noisy tail
 * does not fail the job and a hitch on every repeat still does. Draw calls,
 * triangles, and liveliness must pass on every repeat. SwiftShader wall-clock
 * frame time is printed and is not a budget. Phone bars stay in the
 * EcoBitePerf logcat readout.
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

import { gateRepeats, loadBudgets, reportBlock } from './frameBudget.mjs';

const VIEW = { width: 390, height: 844, deviceScaleFactor: 2 };
const IDLE_FRAMES = 40;
/**
 * Ground the pan run covers each frame, in degrees of arc east and north. Same step the budgets
 * were measured with (about 1.22° and 5.6 render units a frame). The run keeps that step and
 * repeats it until the camera has gone once around the globe, so the p95 is taken over every
 * direction, not a 58° arc of the home patch. The run fails if it did not travel that far.
 */
const PAN_STEP_DEG = { east: -1.0297, north: 0.6509 };
const PAN_STEP_ARC_DEG = Math.hypot(PAN_STEP_DEG.east, PAN_STEP_DEG.north);
const PAN_FRAMES = Math.ceil(360 / PAN_STEP_ARC_DEG);
const PAN_ARC_RAD = (PAN_STEP_ARC_DEG * Math.PI * PAN_FRAMES) / 180;
/** Six days away. Catch-up integrates at most one day of ecology, which is the saved-world path. */
const AGED_WORLD_SEC = 6 * 24 * 60 * 60;

/**
 * WORLD_FRAME_PLACED=1 fills the player's twelve places before measuring, to price a full
 * player layer against the same budgets. The gate itself runs without it.
 */
const PLACED_KINDS =
  process.env.WORLD_FRAME_PLACED === '1'
    ? [
        'oak-sapling',
        'birch-sapling',
        'pine-sapling',
        'wildflower-patch',
        'berry-bush',
        'reed-bed',
        'willow',
        'nest-box',
        'beehive',
        'jetty',
        'lookout-hide',
        'lighthouse',
      ]
    : [];

function repeatCount() {
  const raw = process.env.WORLD_FRAME_REPEATS;
  const n = raw == null || raw === '' ? 3 : Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 7) {
    throw new Error(`WORLD_FRAME_REPEATS must be an integer from 1 to 7, got ${raw}`);
  }
  return n;
}

async function waitForUrl(url) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Vite is still booting.
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`World server did not answer ${url}`);
}

async function ensureServer() {
  if (process.env.WORLD_URL) return { url: process.env.WORLD_URL, stop() {} };
  const port = Number(process.env.WORLD_PORT || 5198);
  const url = `http://127.0.0.1:${port}/?perf=1`;
  const cwd = new URL('..', import.meta.url).pathname;
  const child = spawn(
    process.execPath,
    ['node_modules/vite/bin/vite.js', '--config', 'world/vite.config.ts', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { cwd, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let bootLog = '';
  child.stdout?.on('data', (chunk) => {
    bootLog += chunk.toString();
  });
  child.stderr?.on('data', (chunk) => {
    bootLog += chunk.toString();
  });
  child.on('exit', (code) => {
    if (code) bootLog += `\nvite exited ${code}\n`;
  });
  try {
    await waitForUrl(`http://127.0.0.1:${port}/`);
  } catch (error) {
    child.kill('SIGTERM');
    throw new Error(`${error instanceof Error ? error.message : error}\n${bootLog}`);
  }
  return {
    url,
    stop() {
      child.kill('SIGTERM');
    },
  };
}

async function collect(page, run) {
  const mark = await page.evaluate(() => window.__ecobitePerf.read().length);
  await run();
  await page.waitForFunction(
    (start) => window.__ecobitePerf.read().length >= start + 8,
    mark,
    { timeout: 180_000 },
  );
  return page.evaluate((start) => window.__ecobitePerf.read().slice(start), mark);
}

async function measure(page, url) {
  page.setDefaultTimeout(180_000);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(
    () => window.__ecobiteWorld && window.__ecobitePerf && window.__ecobiteDebug,
    null,
    { timeout: 90_000 },
  );
  await page.evaluate(() => window.__ecobitePerf.setEnabled(true));
  await page.evaluate((seconds) => window.__ecobiteDebug.simulateOfflineSeconds(seconds), AGED_WORLD_SEC);
  if (PLACED_KINDS.length > 0) {
    // Not part of the gate: measures a world with the player's places full.
    const placed = await page.evaluate((kinds) => window.__ecobiteDebug.furnish(kinds), PLACED_KINDS);
    console.error(`frame-budget placed ${placed.length} items: ${placed.map((item) => item.kind).join(', ')}`);
  }
  await page.waitForTimeout(800);

  const idle = await collect(page, async () => {
    await page.evaluate(
      (frames) =>
        new Promise((resolve) => {
          let n = 0;
          const step = () => {
            n += 1;
            if (n >= frames) resolve();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
      IDLE_FRAMES,
    );
  });

  const arcBefore = await page.evaluate(() => window.__ecobiteWorld.getCameraState().greatCircleArcRad);
  const pan = await collect(page, async () => {
    await page.evaluate(
      ({ frames, stepDeg }) =>
        new Promise((resolve) => {
          let n = 0;
          const step = () => {
            window.__ecobiteWorld.panGreatCircleDeg(stepDeg.east, stepDeg.north);
            n += 1;
            if (n >= frames) resolve();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
      { frames: PAN_FRAMES, stepDeg: PAN_STEP_DEG },
    );
  });
  const panArcRad =
    (await page.evaluate(() => window.__ecobiteWorld.getCameraState().greatCircleArcRad)) - arcBefore;
  if (!(panArcRad >= PAN_ARC_RAD * 0.98)) {
    throw new Error(
      `Pan run travelled ${panArcRad.toFixed(3)} rad of arc, expected ${PAN_ARC_RAD.toFixed(3)}: the pan phase is not panning.`,
    );
  }

  const counts = await page.evaluate(() => ({
    animals: window.__ecobiteWorld.animalCount,
    flora: window.__ecobiteWorld.floraCount,
    capAnimals: window.__ecobiteWorld.visibleCapAnimalCount,
    capFlora: window.__ecobiteWorld.visibleCapFloraCount,
    simEntities: window.__ecobiteDebug.getSession().state.entities.length,
  }));

  return {
    idle: reportBlock('idle', idle),
    pan: reportBlock('pan', pan),
    panArcRad: Math.round(panArcRad * 1000) / 1000,
    counts,
  };
}

function nums(repeats, phase, group, stat) {
  return repeats.map((result) => result[phase][group][stat]).join(', ');
}

const repeatsWanted = repeatCount();
const server = await ensureServer();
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
  const repeats = [];
  for (let i = 0; i < repeatsWanted; i += 1) {
    const page = await browser.newPage({
      viewport: { width: VIEW.width, height: VIEW.height },
      deviceScaleFactor: VIEW.deviceScaleFactor,
      hasTouch: true,
      isMobile: true,
    });
    try {
      repeats.push(await measure(page, server.url));
    } finally {
      await page.close();
    }
  }

  const budgets = loadBudgets();
  const { gated, violations } = gateRepeats(repeats, budgets);
  const result = {
    viewport: VIEW,
    note: 'Gated p50 is the median across repeats. Gated p95 is the best repeat. frameMs is SwiftShader wall-clock and is not a budget. Draw calls, triangles, and liveliness are checked on every repeat. Phone bars stay on the EcoBitePerf logcat readout.',
    repeats,
    gated,
    ok: violations.length === 0,
    violations,
  };
  console.log(JSON.stringify(result, null, 2));
  console.error(
    [
      `frame-budget repeats ${repeats.length}`,
      `idle js p50 [${nums(repeats, 'idle', 'jsMs', 'p50')}] median ${gated.idle.jsMsP50} worst ${gated.idle.jsMsP50Worst}`,
      `idle js p95 [${nums(repeats, 'idle', 'jsMs', 'p95')}] best ${gated.idle.jsMsP95}`,
      `idle snap p50 [${nums(repeats, 'idle', 'snapMs', 'p50')}] median ${gated.idle.snapMsP50}`,
      `idle snap p95 [${nums(repeats, 'idle', 'snapMs', 'p95')}] best ${gated.idle.snapMsP95}`,
      `pan js p50 [${nums(repeats, 'pan', 'jsMs', 'p50')}] median ${gated.pan.jsMsP50}`,
      `pan js p95 [${nums(repeats, 'pan', 'jsMs', 'p95')}] best ${gated.pan.jsMsP95}`,
      `pan snap p50 [${nums(repeats, 'pan', 'snapMs', 'p50')}] median ${gated.pan.snapMsP50}`,
      `pan snap p95 [${nums(repeats, 'pan', 'snapMs', 'p95')}] best ${gated.pan.snapMsP95}`,
      `pan frames ${PAN_FRAMES} arc rad [${repeats.map((r) => r.panArcRad).join(', ')}]`,
    ].join('; '),
  );
  if (violations.length > 0) {
    console.error(violations.map((line) => `budget: ${line}`).join('\n'));
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  server.stop();
}
