/**
 * In-world screenshots of the newer land animals.
 *
 * From mobile/:
 *   node scripts/land-animals-shot.mjs out-dir [species,ids]
 *
 * Opens a new world on the first seed at midday and, for each species asked for, puts the
 * camera over one animal of it, opens its inspect card and saves a phone-sized screenshot.
 * Set CHROME_PATH to use an installed Chrome.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const dir = process.argv[2] ?? 'land-animal-shots';
const wanted = (process.argv[3] ?? 'lynx,ibex,tortoise').split(',').filter(Boolean);
const port = Number(process.env.WORLD_PORT || 5194);
const cwd = new URL('..', import.meta.url).pathname;
const RENDER_PER_SIM = 2.4;
mkdirSync(dir, { recursive: true });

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
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => window.__ecobiteWorld && window.__ecobiteDebug, null, { timeout: 90_000 });
  await page.evaluate(() => window.__ecobiteDebug.setLocalHourOverride(12.5));
  await page.waitForTimeout(2500);

  for (const speciesId of wanted) {
    const shot = await page.evaluate(
      ({ speciesId: id, scale, height }) => {
        const animals = window.__ecobiteDebug.getSession().state.entities;
        const animal = animals.find((e) => e.speciesId === id);
        if (!animal) return null;
        window.__ecobiteWorld.setPose({
          panX: animal.position.x * scale,
          panZ: animal.position.z * scale,
          height,
        });
        const near = animals
          .filter((e) => Math.hypot(e.position.x - animal.position.x, e.position.z - animal.position.z) < 5)
          .map((e) => e.speciesId);
        return { id: animal.id, near };
      },
      { speciesId, scale: RENDER_PER_SIM, height: Number(process.env.SHOT_HEIGHT || 10) },
    );
    if (!shot) {
      console.log(`${speciesId}: not in this world`);
      continue;
    }
    await page.waitForTimeout(1500);
    // Follow the animal for a moment so it is centred when the card opens.
    const card = await page.evaluate(
      ({ id, scale }) => {
        const animal = window.__ecobiteDebug.getSession().state.entities.find((e) => e.id === id);
        if (animal) window.__ecobiteWorld.setPose({ panX: animal.position.x * scale, panZ: animal.position.z * scale });
        return window.__ecobiteWorld.selectCreature(id);
      },
      { id: shot.id, scale: RENDER_PER_SIM },
    );
    await page.waitForTimeout(1200);
    const path = join(dir, `in-world-${speciesId}.png`);
    await page.screenshot({ path });
    console.log(path, JSON.stringify({ card: card?.displayName, onScreen: card?.visibleOnScreen, near: shot.near }));
  }
} finally {
  await browser.close();
  child.kill('SIGTERM');
}
