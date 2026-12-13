import headingFontUrl from '../../fonts/Fredoka-SemiBold.subset.woff2';
import bodyBoldFontUrl from '../../fonts/Nunito-Bold.subset.woff2';

import { fontFamily } from '../../../src/theme';
import { WORLD_BASE_CSS, worldThemeVariablesCss, type ColorScheme } from './worldTheme';

/**
 * The faces the world draws text with, under the same family names the app
 * shell registers in `src/theme/fontAssets.ts`. The files are subsets made by
 * `scripts/subset-world-fonts.py`; Vite inlines them into the bundle, so the
 * world never fetches a font.
 */
const WORLD_FACES: { family: string; url: string }[] = [
  { family: fontFamily.heading, url: headingFontUrl },
  { family: fontFamily.bodyBold, url: bodyBoldFontUrl },
];

const FONT_FACE_CSS = WORLD_FACES.map(
  (face) =>
    `@font-face { font-family: '${face.family}'; src: url(${face.url}) format('woff2'); font-weight: normal; font-style: normal; font-display: swap; }`,
).join('\n');

const BASE_STYLE_ID = 'eb-theme';
const COLOR_STYLE_ID = 'eb-theme-colors';

/** Sets the colours of one theme. Called again whenever the shell changes theme. */
export function applyWorldScheme(doc: Document, scheme: ColorScheme): void {
  if (!doc.head) return;
  let style = doc.getElementById(COLOR_STYLE_ID);
  if (!style) {
    style = doc.createElement('style');
    style.id = COLOR_STYLE_ID;
    doc.head.appendChild(style);
  }
  style.textContent = worldThemeVariablesCss(scheme);
  doc.documentElement.setAttribute('data-eb-theme', scheme);
}

/** Registers the fonts and base text styles once, in `scheme`, and decodes the fonts before first use. */
export function installWorldTheme(doc: Document, scheme: ColorScheme): void {
  if (!doc.head) return;
  applyWorldScheme(doc, scheme);
  if (doc.getElementById(BASE_STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = BASE_STYLE_ID;
  style.textContent = `${FONT_FACE_CSS}\n${WORLD_BASE_CSS}`;
  doc.head.appendChild(style);
  for (const face of WORLD_FACES) {
    doc.fonts?.load(`12px '${face.family}'`).catch(() => undefined);
  }
}
