import headingFontUrl from '../../fonts/Fredoka-SemiBold.subset.woff2';
import bodyBoldFontUrl from '../../fonts/Nunito-Bold.subset.woff2';

import { fontFamily } from '../../../src/theme';
import { WORLD_BASE_CSS } from './worldTheme';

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

const THEME_STYLE_ID = 'eb-theme';

/** Registers the fonts and base text styles once, and decodes the fonts before first use. */
export function installWorldTheme(doc: Document): void {
  if (!doc.head || doc.getElementById(THEME_STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = THEME_STYLE_ID;
  style.textContent = `${FONT_FACE_CSS}\n${WORLD_BASE_CSS}`;
  doc.head.appendChild(style);
  for (const face of WORLD_FACES) {
    doc.fonts?.load(`12px '${face.family}'`).catch(() => undefined);
  }
}
