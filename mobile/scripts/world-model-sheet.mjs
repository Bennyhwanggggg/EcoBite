/**
 * Headless contact sheet of animal rigs.
 *
 * From mobile/:
 *   node scripts/world-model-sheet.mjs out.png [species,ids] [pose] [cols] [view]
 *
 * With no species it draws every rig in the simulation. `land-fauna` draws the land
 * animals that are sculpted and not yet species. View is side, top, front or the
 * default three-quarter. Set CHROME_PATH to use an installed Chrome.
 */
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const out = process.argv[2] ?? 'model-sheet.png';
const species = process.argv[3] ?? '';
const pose = process.argv[4] ?? 'walk';
const cols = process.argv[5] ?? '4';
const view = process.argv[6] ?? '';
const port = Number(process.env.WORLD_PORT || 5195);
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const query = new URLSearchParams({ species, pose, cols, view });
  await page.goto(`http://127.0.0.1:${port}/model-sheet.html?${query}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => window.__modelSheet?.ready, null, { timeout: 60_000 });
  const info = await page.evaluate(() => window.__modelSheet);
  await page.locator('#sheet').screenshot({ path: out });
  console.log(out, JSON.stringify(info));
} finally {
  await browser.close();
  child.kill('SIGTERM');
}
