/**
 * Headless world screenshots for ecology review.
 *
 * From mobile/:
 *   CHROME_PATH=/usr/local/bin/google-chrome node scripts/world-ecology-shot.mjs out.png [more.json]
 *
 * Poses default to the home caldera and one far-side vent, the two places where
 * volcanic ground meets vegetation.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const out = process.argv[2] ?? 'world-ecology.png';
const poses = process.argv[3]
  ? JSON.parse(readFileSync(process.argv[3], 'utf8'))
  : [{ panX: -31.7, panZ: 29.3, height: 46, yaw: 0.42, pitch: 0.95 }];
const port = Number(process.env.WORLD_PORT || 5197);
const cwd = new URL('..', import.meta.url).pathname;

const child = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--config', 'world/vite.config.ts', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
  { cwd, stdio: 'ignore' },
);
const deadline = Date.now() + 20_000;
for (;;) {
  try {
    if ((await fetch(`http://127.0.0.1:${port}/`)).ok) break;
  } catch {
    // Vite is still booting.
  }
  if (Date.now() > deadline) throw new Error('world server did not start');
  await new Promise((r) => setTimeout(r, 200));
}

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
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  await page.goto(`http://127.0.0.1:${port}/${process.env.WORLD_QUERY ?? ''}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => window.__ecobiteWorld && window.__ecobiteDebug, null, { timeout: 90_000 });
  await page.evaluate(() => window.__ecobiteDebug.setLocalHourOverride(12.5));
  if (process.env.WORLD_DIET) {
    await page.evaluate((attrs) => {
      window.__ecobiteDebug.applyDiet(attrs);
    }, JSON.parse(process.env.WORLD_DIET));
    await page.evaluate((sec) => window.__ecobiteDebug.advanceSeconds(sec), Number(process.env.WORLD_ADVANCE ?? 600));
  }
  for (let i = 0; i < poses.length; i += 1) {
    await page.evaluate((pose) => window.__ecobiteWorld.setPose(pose), poses[i]);
    await page.waitForTimeout(Number(process.env.WORLD_SETTLE_MS ?? 6000));
    const path = poses.length === 1 ? out : out.replace(/\.png$/, `-${i + 1}.png`);
    await page.screenshot({ path });
    console.log(path);
  }
} finally {
  await browser.close();
  child.kill('SIGTERM');
}
