/**
 * Headless world frame bench and CI budget check.
 *
 * From mobile/:
 *   node scripts/world-frame-bench.mjs
 *
 * SwiftShader wall-clock frame time is printed and is not a budget. The phone
 * bars stay in the EcoBitePerf logcat readout. Budgets live in
 * world/perf-budgets.json.
 */
import { readFileSync } from 'node:fs';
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
  const warmed = samples.slice(Math.min(5, Math.max(0, samples.length - 8)));
  const js = series(warmed, 'jsMs');
  const frame = series(warmed, 'frameMs');
  const calls = series(warmed, 'calls');
  const triangles = series(warmed, 'triangles');
  const creatures = series(warmed, 'creatures');
  const flora = series(warmed, 'flora');
  return {
    name,
    n: warmed.length,
    jsMs: { p50: round(js.p50), p95: round(js.p95), mean: round(js.mean) },
    frameMs: { p50: round(frame.p50), p95: round(frame.p95), mean: round(frame.mean) },
    calls: { p50: round(calls.p50), p95: round(calls.p95), max: round(calls.p95 == null ? null : Math.max(...warmed.map((s) => s.calls))) },
    triangles: { p50: round(triangles.p50), p95: round(triangles.p95), max: warmed.length ? Math.max(...warmed.map((s) => s.triangles)) : null },
    creatures: { p50: round(creatures.p50), min: warmed.length ? Math.min(...warmed.map((s) => s.creatures)) : null },
    flora: { p50: round(flora.p50), min: warmed.length ? Math.min(...warmed.map((s) => s.flora)) : null },
    snapMs: { p50: round(series(warmed, 'snapMs').p50), p95: round(series(warmed, 'snapMs').p95) },
  };
}

function loadBudgets() {
  const raw = readFileSync(new URL('../world/perf-budgets.json', import.meta.url), 'utf8');
  return JSON.parse(raw);
}

function violations(result, budgets) {
  const problems = [];
  const over = (label, value, max) => {
    if (value == null || value > max) problems.push(`${label} ${value} exceeds ${max}`);
  };
  const under = (label, value, min) => {
    if (value == null || value < min) problems.push(`${label} ${value} is below ${min}`);
  };
  for (const phase of ['idle', 'pan']) {
    const block = result[phase];
    const cap = budgets[phase];
    over(`${phase} jsMs p50`, block.jsMs.p50, cap.jsMsP50Max);
    over(`${phase} jsMs p95`, block.jsMs.p95, cap.jsMsP95Max);
    over(`${phase} snapshot ms p50`, block.snapMs.p50, cap.snapMsP50Max);
    over(`${phase} snapshot ms p95`, block.snapMs.p95, cap.snapMsP95Max);
    over(`${phase} draw calls p95`, block.calls.p95, cap.callsP95Max);
    over(`${phase} triangles p95`, block.triangles.p95, cap.trianglesP95Max);
  }
  const live = budgets.liveliness;
  under('animal count', result.counts.animals, live.animalsMin);
  under('in-cap flora', result.counts.capFlora, live.capFloraMin);
  under('creatures visible while panning', result.counts.capAnimals, live.capAnimalsMin);
  return problems;
}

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
    note: 'frameMs is SwiftShader wall-clock and is not gated. Phone bars stay on the EcoBitePerf logcat readout. Budgets are world/perf-budgets.json.',
    idle: reportBlock('idle', idle),
    pan: reportBlock('pan', pan),
    counts,
  };
  const problems = violations(result, loadBudgets());
  result.ok = problems.length === 0;
  result.violations = problems;
  console.log(JSON.stringify(result, null, 2));
  if (problems.length > 0) {
    console.error(problems.map((line) => `budget: ${line}`).join('\n'));
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  server.stop();
}
