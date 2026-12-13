/**
 * Headless capture of a hunt, a deer browsing and a bear eating fruit off a bush, for review.
 *
 * From mobile/:
 *   node scripts/hunting-foraging-capture.mjs out-dir [hunt] [forage] [fruit]
 *
 * Names the scenes to capture, or all three when none is named.
 *
 * Stages each scene from animals already in a new world (seed 20261128, late morning),
 * with the camera kept on the scene and the inspect card open on one animal. The software
 * renderer needs seconds to hand over a frame, so the page's clock is stepped a twentieth
 * of a second for each frame captured: the world plays at its own pace however slowly it
 * is drawn, and no frame is missed. Writes the frames of each scene to out-dir/<scene>/, a list of them with their
 * durations to out-dir/<scene>/frames.ffconcat, and what happened to out-dir/log.json.
 * Turn a scene into a clip that plays at the speed of the world with:
 *   ffmpeg -f concat -i out-dir/<scene>/frames.ffconcat -vsync vfr -pix_fmt yuv420p clip.mp4
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const outDir = process.argv[2] ?? 'hunting-foraging-capture';
const wanted = process.argv.slice(3);
const port = Number(process.env.WORLD_PORT || 5196);
const cwd = new URL('..', import.meta.url).pathname;
const RENDER_PER_SIM = 2.4;
/** Milliseconds of the world's time per frame drawn. */
const STEP_MS = 50;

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
const log = {};

try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true,
    isMobile: true,
  });
  // One step of the page's clock per frame drawn, once stepping is switched on.
  await page.addInitScript((stepMs) => {
    const realNow = Date.now.bind(Date);
    const nativeRaf = window.requestAnimationFrame.bind(window);
    let virtual = 0;
    let stepping = false;
    let lastStamp = -1;
    const clock = {
      frame: 0,
      /** Frames the clock may still step for. The capture grants one after each shot. */
      granted: 0,
      start() {
        virtual = realNow();
        stepping = true;
      },
    };
    window.__captureClock = clock;
    Date.now = () => (stepping ? virtual : realNow());
    window.requestAnimationFrame = (callback) =>
      nativeRaf((stamp) => {
        if (stamp !== lastStamp) {
          lastStamp = stamp;
          if (stepping && clock.granted > 0) {
            clock.granted -= 1;
            virtual += stepMs;
            clock.frame += 1;
          }
        }
        callback(stamp);
      });
  }, STEP_MS);
  await page.goto(`http://127.0.0.1:${port}/?mode=play`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForFunction(() => window.__ecobiteWorld && window.__ecobiteDebug, null, { timeout: 90_000 });
  await page.evaluate(() => window.__ecobiteDebug.setLocalHourOverride(11.5));
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.__captureClock.start());

  /**
   * Plays one scene: `stage` sets it up in the page and returns the ids to follow, and
   * frames are taken until `done` says so or `maxSec` has passed.
   */
  async function capture(name, { stage, height, maxSec, selectId, done }) {
    if (wanted.length > 0 && !wanted.includes(name)) return;
    const dir = join(outDir, name);
    mkdirSync(dir, { recursive: true });
    const staged = await page.evaluate(stage);
    if (!staged) throw new Error(`${name}: nothing to stage`);
    const ids = Object.values(staged).filter((v) => typeof v === 'string');
    await page.evaluate((h) => window.__ecobiteWorld.setPose({ height: h }), height);
    const events = [];
    const shots = [];
    const started = Date.now();
    let firstFrame = null;
    let lastFrame = -1;
    let finishedAt = null;
    let last = '';
    for (;;) {
      const seen = await page.evaluate(
        ({ follow, select, scale }) => {
          const state = window.__ecobiteDebug.getSession().state;
          const animals = follow.map((id) => state.entities.find((e) => e.id === id)).filter(Boolean);
          const stand = state.floraStands.find((s) => follow.includes(s.id));
          const points = animals.map((e) => e.position);
          if (stand) points.push(stand);
          if (points.length > 0) {
            // Keep the camera on the middle of the scene.
            const x = points.reduce((a, p) => a + p.x, 0) / points.length;
            const z = points.reduce((a, p) => a + p.z, 0) / points.length;
            window.__ecobiteWorld.setPose({ panX: x * scale, panZ: z * scale });
          }
          const card = select ? window.__ecobiteWorld.selectCreature(select) : null;
          if (window.__captureClock.granted === 0 && window.__captureClock.frame === window.__captureLastShot) {
            window.__captureClock.granted = 1;
          }
          return {
            frame: window.__captureClock.frame,
            animals: animals.map((e) => ({
              id: e.id,
              state: e.state,
              activity: e.activity,
              satiety: Math.round((1 - e.hunger) * 100),
              health: Math.round(e.health * 100),
            })),
            fruit: stand ? Math.round(stand.fruiting * 100) : null,
            carcasses: (state.carcasses ?? []).map((c) => c.id),
            card: card ? card.behaviorLabel : null,
          };
        },
        { follow: ids, select: staged[selectId] ?? null, scale: RENDER_PER_SIM },
      );
      if (seen.frame === lastFrame) {
        await page.waitForTimeout(40);
        continue;
      }
      lastFrame = seen.frame;
      if (firstFrame === null) firstFrame = seen.frame;
      const t = ((seen.frame - firstFrame) * STEP_MS) / 1000;
      const file = `frame-${String(shots.length + 1).padStart(4, '0')}.jpg`;
      await page.screenshot({ path: join(dir, file), type: 'jpeg', quality: 88 });
      // Shot taken: let the clock step to the next frame.
      await page.evaluate((frame) => {
        window.__captureLastShot = frame;
      }, seen.frame);
      shots.push({ file, t });
      const { frame: _frame, ...what } = seen;
      void _frame;
      const summary = JSON.stringify({
        ...what,
        animals: what.animals.map((a) => ({ ...a, satiety: Math.round(a.satiety / 10) })),
        fruit: what.fruit === null ? null : Math.round(what.fruit / 10),
      });
      if (summary !== last) {
        events.push({ t: Number(t.toFixed(2)), file, ...what });
        last = summary;
      }
      if (finishedAt === null && done(seen, t)) finishedAt = t;
      // A second and a half more after the scene is over, then stop.
      if ((finishedAt !== null && t > finishedAt + 1.5) || t > maxSec) break;
    }
    const concat = ['ffconcat version 1.0'];
    shots.forEach((shot, i) => {
      const next = shots[i + 1];
      concat.push(`file ${shot.file}`, `duration ${(next ? next.t - shot.t : STEP_MS / 1000).toFixed(3)}`);
    });
    concat.push(`file ${shots[shots.length - 1].file}`);
    writeFileSync(join(dir, 'frames.ffconcat'), `${concat.join('\n')}\n`);
    const worldSeconds = shots[shots.length - 1].t;
    log[name] = {
      staged,
      frames: shots.length,
      worldSeconds: Number(worldSeconds.toFixed(1)),
      captureSeconds: Number(((Date.now() - started) / 1000).toFixed(1)),
      finished: finishedAt !== null,
      events,
    };
    await page.evaluate(() => window.__ecobiteWorld.selectCreature(null));
  }

  // A wolf a short walk from a rabbit: it charges, the rabbit runs, the wolf catches it and eats.
  await capture('hunt', {
    stage: () => window.__ecobiteDebug.stageHunt({ predator: 'wolf', prey: 'rabbit', gapSim: 2.2 }),
    height: 24,
    maxSec: 12,
    selectId: 'predatorId',
    // Over once the wolf has been at the kill for three seconds, or has given up.
    done: (() => {
      let feedingSince = null;
      return (seen, t) => {
        const wolf = seen.animals.find((a) => a.id.startsWith('wolf'));
        if (!wolf) return true;
        if (wolf.activity === 'feeding' && feedingSince === null) feedingSince = t;
        if (feedingSince !== null) return t - feedingSince >= 3;
        return t > 3 && wolf.state !== 'hunt';
      };
    })(),
  });

  // A deer beside a bramble in fruit: it walks over and eats the fruit off it.
  await capture('forage', {
    stage: () => window.__ecobiteDebug.stageForaging({ animal: 'deer', gapSim: 1.5 }),
    height: 15,
    maxSec: 11,
    selectId: 'animalId',
    // Over once it has eaten for six seconds, or is full.
    done: (() => {
      let eatingSince = null;
      return (seen, t) => {
        const deer = seen.animals[0];
        if (!deer) return true;
        if (deer.state === 'eat' && eatingSince === null) eatingSince = t;
        return (eatingSince !== null && t - eatingSince >= 6) || deer.satiety >= 90;
      };
    })(),
  });

  // A bear beside the same kind of bush: it eats the fruit, and the fruit comes off the bush.
  await capture('fruit', {
    stage: () => window.__ecobiteDebug.stageForaging({ animal: 'bear', gapSim: 1.6 }),
    height: 15,
    maxSec: 12,
    selectId: 'animalId',
    done: (() => {
      let eatingSince = null;
      return (seen, t) => {
        const bear = seen.animals[0];
        if (!bear) return true;
        if (bear.state === 'eat' && eatingSince === null) eatingSince = t;
        return (eatingSince !== null && t - eatingSince >= 7) || bear.satiety >= 90;
      };
    })(),
  });
} finally {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `log${wanted.length > 0 ? `-${wanted.join('-')}` : ''}.json`), JSON.stringify(log, null, 2));
  await browser.close();
  child.kill('SIGTERM');
}

for (const [name, entry] of Object.entries(log)) {
  console.log(
    `${name}: ${entry.frames} frames of ${entry.worldSeconds}s of play, captured in ${entry.captureSeconds}s, finished ${entry.finished}`,
  );
}
