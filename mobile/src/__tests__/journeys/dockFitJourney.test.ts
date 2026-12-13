import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { fontScaleLimit, typeScale } from '../../theme';
import {
  HUD_DOCK_ITEMS,
  HUD_DOCK_LABEL_INSET,
  HUD_DOCK_LABEL_MIN_SCALE,
  hudDockSlotWidth,
} from '../../ui/hudModel';

/**
 * The dock holds five items. This measures its labels in a real browser with the
 * font the app ships, at the widths and text sizes a phone can ask for, so a
 * label that would be cut off or pushed out of its slot fails here and not on a
 * device. Light and dark draw the same glyphs, so one measurement covers both.
 */
const here = dirname(fileURLToPath(import.meta.url));
const FONT_FILE = resolve(here, '../../../assets/fonts/Nunito-Bold.ttf');

/** Layout rounds a text box up to whole points, and platforms differ a little in hinting. */
const MEASURE_MARGIN = 2;

describe('Journey: five dock labels fit from 360pt up, at the largest text size the HUD allows', () => {
  let browser: Browser;
  let widthAt: (label: string, fontSize: number) => Promise<number>;

  beforeAll(async () => {
    browser = await chromium.launch();
    const page = await browser.newPage();
    const font = readFileSync(FONT_FILE).toString('base64');
    await page.setContent('<canvas id="c"></canvas>');
    await page.evaluate(async (data) => {
      const face = new FontFace('DockLabel', `url(data:font/ttf;base64,${data})`);
      await face.load();
      document.fonts.add(face);
    }, font);
    widthAt = (label, fontSize) =>
      page.evaluate(
        ([text, size]) => {
          const ctx = (document.getElementById('c') as HTMLCanvasElement).getContext('2d')!;
          ctx.font = `${size}px DockLabel`;
          return ctx.measureText(text as string).width;
        },
        [label, fontSize] as const,
      );
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
  });

  it('measures with the bundled face, not a fallback', async () => {
    // Nunito Bold sets these five letters to a known width; a fallback face would not match.
    const width = await widthAt('Meals', 100);
    expect(width).toBeGreaterThan(250);
    expect(width).toBeLessThan(330);
    expect(typeScale.captionStrong.fontSize).toBe(12);
  });

  it('fits every label at the default text size without shrinking, on 360, 390 and 430pt phones', async () => {
    const size = typeScale.captionStrong.fontSize;
    for (const screen of [360, 390, 430]) {
      const room = hudDockSlotWidth(screen) - 2 * HUD_DOCK_LABEL_INSET;
      for (const item of HUD_DOCK_ITEMS) {
        const width = (await widthAt(item.label, size)) + MEASURE_MARGIN;
        expect(width, `${item.label} at ${screen}pt`).toBeLessThanOrEqual(room);
      }
    }
  });

  it('fits every label at the largest HUD text size once it has shrunk as far as it is allowed', async () => {
    const largest = typeScale.captionStrong.fontSize * fontScaleLimit.hud;
    for (const screen of [360, 390, 430]) {
      const room = hudDockSlotWidth(screen) - 2 * HUD_DOCK_LABEL_INSET;
      for (const item of HUD_DOCK_ITEMS) {
        const natural = (await widthAt(item.label, largest)) + MEASURE_MARGIN;
        // `adjustsFontSizeToFit` may take the label down to this share of its size.
        expect(natural * HUD_DOCK_LABEL_MIN_SCALE, `${item.label} at ${screen}pt`).toBeLessThanOrEqual(room);
        // And what it shrinks to is still no smaller than 11pt text at the default size would be.
        const shrunk = Math.max(largest * HUD_DOCK_LABEL_MIN_SCALE, Math.min(largest, (largest * room) / natural));
        expect(shrunk, `${item.label} at ${screen}pt`).toBeGreaterThanOrEqual(11);
      }
    }
  });

  it('would not have fitted the two-word labels the four-item dock used', async () => {
    // Why the labels are one word now: at the default size "Health Sync" is wider than a 360pt slot.
    const size = typeScale.captionStrong.fontSize;
    const room = hudDockSlotWidth(360) - 2 * HUD_DOCK_LABEL_INSET;
    expect((await widthAt('Health Sync', size)) + MEASURE_MARGIN).toBeGreaterThan(room);
  });
});
