/**
 * Headless frame bench for the EcoBite world page.
 *
 * Reports main-thread JS time separately from SwiftShader frame time.
 * SwiftShader frame milliseconds are not a Pixel 6 result. The phone gate is
 * `EcoBitePerf` in `adb logcat` while panning (`?perf=1`).
 *
 * Usage (from mobile/):
 *   node scripts/world-frame-bench.mjs
 *   WORLD_URL=http://127.0.0.1:5173 node scripts/world-frame-bench.mjs
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const VIEW = { width: 390, height: 844, deviceScaleFactor: 2 };
const IDLE_FRAMES = 40;
const PAN_FRAMES = 48;

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function series(samples, key) {
  const values = samples.map((s) => s[key]).filter((n) => Number.isFinite(n));
  return {
    n: values.length,
    mean: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
    p50: percentile(values, 50),
    p95: percentile(values, 95),
  };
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

function round(n) {
  return n == null ? null : Math.round(n * 10) / 10;
}

function reportBlock(name, samples) {
  const js = series(samples, 'jsMs');
  const frame = series(samples, 'frameMs');
  const render = series(samples, 'renderMs');
  const last = samples[samples.length - 1] ?? {};
  return {
    name,
    jsMs: { p50: round(js.p50), p95: round(js.p95), mean: round(js.mean) },
    frameMs: { p50: round(frame.p50), p95: round(frame.p95), mean: round(frame.mean) },
    renderMs: { p50: round(render.p50), p95: round(render.p95) },
    calls: last.calls ?? null,
    triangles: last.triangles ?? null,
    creatures: last.creatures ?? null,
    flora: last.flora ?? null,
    partsMs: {
      camera: round(series(samples, 'cameraMs').p50),
      atmo: round(series(samples, 'atmoMs').p50),
      biome: round(series(samples, 'biomeMs').p50),
      flora: round(series(samples, 'floraMs').p50),
      animals: round(series(samples, 'animalMs').p50),
      inspector: round(series(samples, 'inspectorMs').p50),
      sim: round(series(samples, 'simMs').p50),
      snap: round(series(samples, 'snapMs').p50),
      snapLand: round(series(samples, 'snapLand').p50),
      snapFlora: round(series(samples, 'snapFlora').p50),
      snapAnimals: round(series(samples, 'snapAnimals').p50),
    },
    jsGoal: js.p50 != null && js.p50 <= 6 && js.p95 != null && js.p95 <= 10,
  };
}

const server = await ensureServer();
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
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
});

try {
  const page = await browser.newPage({
    viewport: { width: VIEW.width, height: VIEW.height },
    deviceScaleFactor: VIEW.deviceScaleFactor,
    hasTouch: true,
    isMobile: true,
  });
  await page.goto(server.url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => window.__ecobiteWorld && window.__ecobitePerf, null, { timeout: 90_000 });
  await page.evaluate(() => window.__ecobitePerf.setEnabled(true));
  await page.waitForTimeout(800);

  async function collect(run) {
    const mark = await page.evaluate(() => window.__ecobitePerf.read().length);
    await run();
    await page.waitForFunction(
      (start) => window.__ecobitePerf.read().length >= start + 8,
      mark,
      { timeout: 60_000 },
    );
    return page.evaluate((start) => window.__ecobitePerf.read().slice(start), mark);
  }

  const idle = await collect(async () => {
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

  const pan = await collect(async () => {
    await page.evaluate(
      (frames) =>
        new Promise((resolve) => {
          let n = 0;
          const step = () => {
            window.__ecobiteWorld.panBy(16, 7);
            n += 1;
            if (n >= frames) resolve();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
      PAN_FRAMES,
    );
  });

  const counts = await page.evaluate(() => ({
    animals: window.__ecobiteWorld.animalCount,
    flora: window.__ecobiteWorld.floraCount,
    capAnimals: window.__ecobiteWorld.visibleCapAnimalCount,
    capFlora: window.__ecobiteWorld.visibleCapFloraCount,
    simEntities: window.__ecobiteDebug.getSession().state.entities.length,
  }));

  const result = {
    viewport: VIEW,
    note: 'frameMs includes SwiftShader raster and is not the Pixel 6 gate. jsMs is the main-thread work before and excluding GPU draw. Phone goal is EcoBitePerf frame p50 <= 16.7 and floor p50 <= 33 / p95 <= 50.',
    idle: reportBlock('idle', idle),
    pan: reportBlock('pan', pan),
    counts,
    headlessJsGoal: false,
  };
  result.headlessJsGoal = Boolean(result.idle.jsGoal && result.pan.jsGoal);
  result.creaturesHeld = counts.animals >= 200 && counts.capAnimals >= 140 && counts.flora >= 1500;
  console.log(JSON.stringify(result, null, 2));
  if (!result.headlessJsGoal || !result.creaturesHeld) process.exitCode = 2;
} finally {
  await browser.close();
  server.stop();
}
