import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { contrastRatio } from './contrast';
import { colors, fontFamily, radii, spacing, touch, typeScale, type ToneName } from './index';

const here = dirname(fileURLToPath(import.meta.url));
const mobileRoot = resolve(here, '../..');

const AA_TEXT = 4.5;
const AA_GRAPHIC = 3;

const TONES: ToneName[] = ['neutral', 'good', 'warn', 'bad', 'info'];
const { surface, text } = colors;
const PAPER = [surface.sheet, surface.card, surface.inset, surface.hud];

describe('colour tokens meet WCAG AA', () => {
  it('keeps body text readable on every paper surface', () => {
    for (const background of PAPER) {
      for (const foreground of [text.primary, text.secondary, text.placeholder]) {
        expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });

  it('keeps tone text readable on its own tint and on paper', () => {
    for (const name of TONES) {
      const tone = colors.tone[name];
      for (const paper of PAPER) {
        expect(contrastRatio(tone.fg, paper), `${name} on paper`).toBeGreaterThanOrEqual(AA_TEXT);
        expect(contrastRatio(tone.fg, tone.bg, paper), `${name} on its tint`).toBeGreaterThanOrEqual(
          AA_TEXT,
        );
        expect(
          contrastRatio(text.primary, tone.bg, paper),
          `ink on ${name} tint`,
        ).toBeGreaterThanOrEqual(AA_TEXT);
      }
    }
  });

  it('keeps button and selection labels readable on their faces', () => {
    for (const [name, action] of Object.entries(colors.action)) {
      const face = name === 'ghost' ? surface.sheet : action.face;
      expect(contrastRatio(action.label, face), name).toBeGreaterThanOrEqual(AA_TEXT);
    }
    expect(contrastRatio(colors.selected.label, colors.selected.face)).toBeGreaterThanOrEqual(
      AA_TEXT,
    );
    // The unread count on the bell.
    expect(contrastRatio(text.inverse, colors.tone.bad.fg)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('keeps the wordmark and gem icons clear of their backgrounds', () => {
    expect(contrastRatio(colors.brand.eco, surface.sheet)).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrastRatio(colors.brand.bite, surface.sheet)).toBeGreaterThanOrEqual(AA_TEXT);
    for (const name of TONES) {
      const gem = colors.gem[name];
      expect(contrastRatio(gem.icon, gem.mid), `${name} gem icon`).toBeGreaterThanOrEqual(
        AA_GRAPHIC,
      );
    }
  });
});

describe('type, spacing and touch tokens', () => {
  it('sets nothing below 11pt and gives every style room for its line', () => {
    for (const [name, style] of Object.entries(typeScale)) {
      expect(style.fontSize, name).toBeGreaterThanOrEqual(11);
      expect(style.lineHeight, name).toBeGreaterThanOrEqual(style.fontSize * 1.1);
    }
  });

  it('uses only registered font roles', () => {
    const roles = new Set<string>(Object.values(fontFamily));
    for (const style of Object.values(typeScale)) {
      expect(roles.has(style.fontFamily)).toBe(true);
    }
  });

  it('keeps the 44pt touch minimum and an ascending spacing and radius scale', () => {
    expect(touch.min).toBeGreaterThanOrEqual(44);
    const steps = Object.values(spacing);
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    const corners = Object.values(radii);
    expect([...corners].sort((a, b) => a - b)).toEqual(corners);
  });
});

describe('bundled fonts', () => {
  const fontsDir = join(mobileRoot, 'assets/fonts');
  const fontAssetsSource = readFileSync(join(here, 'fontAssets.ts'), 'utf8');
  const worldFacesSource = readFileSync(join(mobileRoot, 'world/src/ui/fontFaces.ts'), 'utf8');

  it('maps every font role to a font file that ships with its licence', () => {
    for (const role of Object.keys(fontFamily)) {
      expect(fontAssetsSource, role).toContain(`[fontFamily.${role}]`);
    }
    const files = Array.from(fontAssetsSource.matchAll(/assets\/fonts\/([\w-]+\.ttf)/g)).map(
      (m) => m[1]!,
    );
    expect(files.length).toBe(Object.keys(fontFamily).length);
    for (const file of files) {
      expect(existsSync(join(fontsDir, file)), file).toBe(true);
      const typeface = file.split('-')[0]!;
      const licence = join(fontsDir, `OFL-${typeface}.txt`);
      expect(existsSync(licence), `licence for ${typeface}`).toBe(true);
      expect(readFileSync(licence, 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1');
    }
  });

  it('loads fonts from the app bundle only', () => {
    const layout = readFileSync(join(mobileRoot, 'src/app/_layout.tsx'), 'utf8');
    expect(layout).toContain("from '../theme/fontAssets'");
    expect(layout + fontAssetsSource + worldFacesSource).not.toMatch(/https?:\/\//);
  });

  it('keeps the fonts inlined in the world bundle small', () => {
    const subsets = Array.from(worldFacesSource.matchAll(/fonts\/([\w.-]+\.woff2)/g)).map(
      (m) => m[1]!,
    );
    expect(subsets.length).toBeGreaterThan(0);
    const bytes = subsets.reduce(
      (sum, file) => sum + statSync(join(mobileRoot, 'world/fonts', file)).size,
      0,
    );
    // About 2% of the world bundle once base64-encoded.
    expect(bytes).toBeLessThan(24_000);
  });
});

describe('screens use tokens, not raw values', () => {
  const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
  const RAW_TYPE = /\bfont(Family|Size|Weight)\s*[:=]\s*['"\d{]/;

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
  }

  function offences(files: string[], pattern: RegExp): string[] {
    return files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => pattern.test(line))
        .map(({ line, index }) => `${relative(mobileRoot, file)}:${index + 1} ${line.trim()}`),
    );
  }

  const shell = [
    ...sourceFiles(join(mobileRoot, 'src/ui')),
    ...sourceFiles(join(mobileRoot, 'src/app')),
    join(mobileRoot, 'src/bridge/WorldWebView.tsx'),
  ];
  const worldOverlays = [
    ...sourceFiles(join(mobileRoot, 'world/src/ui')),
    join(mobileRoot, 'world/src/render/creatureInspector.ts'),
  ];

  it('has no raw colour in the app shell or the world overlays', () => {
    expect(offences([...shell, ...worldOverlays], RAW_COLOR)).toEqual([]);
  });

  it('sets no font family, size or weight outside the type scale', () => {
    // The line chart draws its axis labels in SVG, from chart tokens.
    const screens = shell.filter((file) => !file.endsWith('SimpleLineChart.tsx'));
    expect(offences(screens, RAW_TYPE)).toEqual([]);
  });

  it('leaves the world page no fixed font of its own', () => {
    const html = readFileSync(join(mobileRoot, 'world/index.html'), 'utf8');
    expect(html).not.toMatch(/font-family/);
  });
});
