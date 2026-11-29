import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import type { InsightsSnapshot } from '../bridge/messages';
import {
  buildHudTopStatusModel,
  formatLocalDeviceClock,
  HUD_ZOOM_CONTROLS,
} from './hudModel';

const sampleLand = {
  forestArea: 0.28,
  treeArea: 0.24,
  meadowArea: 0.18,
  waterArea: 0.18,
  mountainArea: 0.14,
  dirtArea: 0.16,
  lavaArea: 0.06,
  flowerArea: 0.18,
};

describe('HUD top status & zoom controls model', () => {
  it('formats local device clock with Intl.DateTimeFormat and switches sun/moon by local hour', () => {
    const afternoon = new Date(2026, 10, 29, 14, 55, 0);
    const expectedAfternoon = new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    })
      .format(afternoon)
      .replace(/[\u202F\u00A0]/g, ' ')
      .trim();

    const dayClock = formatLocalDeviceClock(afternoon);
    expect(dayClock).toEqual({
      formattedTime: expectedAfternoon,
      isNight: false,
      iconKind: 'sun',
    });

    const morningEdge = formatLocalDeviceClock(new Date(2026, 10, 29, 6, 0, 0));
    expect(morningEdge.iconKind).toBe('sun');
    expect(morningEdge.isNight).toBe(false);

    const preDawn = formatLocalDeviceClock(new Date(2026, 10, 29, 5, 59, 0));
    expect(preDawn.iconKind).toBe('moon');
    expect(preDawn.isNight).toBe(true);

    const evening = formatLocalDeviceClock(new Date(2026, 10, 29, 19, 0, 0));
    expect(evening.iconKind).toBe('moon');
    expect(evening.isNight).toBe(true);
  });

  it('builds % balance, creature count, and local time + total days (D1755) with zero season labels', () => {
    const now = new Date(2026, 10, 29, 14, 55, 0);
    const snapshotD1755: InsightsSnapshot = {
      // (1755 - 1) * 15 = 26310s -> D1755
      simTime: 26_310,
      dayCycle: {
        localHour: 10.25,
        formattedClock: '10:15 AM',
        phase: 'morning',
        phaseLabel: 'Morning',
        isNight: false,
      },
      populations: [
        { speciesId: 'grass', count: 140 },
        { speciesId: 'rabbit', count: 10 },
        { speciesId: 'deer', count: 5 },
        { speciesId: 'fish', count: 7 },
        { speciesId: 'bird', count: 4 },
      ],
      landCover: sampleLand,
      timeSeries: [],
      callouts: [],
    };

    const status = buildHudTopStatusModel(snapshotD1755, now);
    expect(status.hasWorldData).toBe(true);
    expect(status.balancePercentLabel).toMatch(/^\d+%$/);
    expect(status.balanceStatusLabel).toBe('Balanced');
    expect(status.creatureCount).toBe(26);
    expect(status.creatureCountLabel).toBe('26');
    expect(status.totalDays).toBe(1755);
    expect(status.timeAndDaysLabel).toBe(`${status.localTimeLabel} · D1755`);
    expect(status.clockIcon).toBe('sun');

    // Never expose Spring / Summer / Autumn / Winter in top HUD text or accessibility label
    for (const simTime of [0, 240, 480, 720, 26_310]) {
      const s = buildHudTopStatusModel({ ...snapshotD1755, simTime }, now);
      for (const forbidden of ['Spring', 'Summer', 'Autumn', 'Winter']) {
        expect(s.timeAndDaysLabel).not.toContain(forbidden);
        expect(s.accessibilityLabel).not.toContain(forbidden);
      }
    }
  });

  it('shows live local clock without fabricated day count while world data is syncing', () => {
    const night = new Date(2026, 10, 29, 22, 15, 0);
    const loading = buildHudTopStatusModel(null, night);
    expect(loading.hasWorldData).toBe(false);
    expect(loading.balancePercentLabel).toBe('—');
    expect(loading.balanceStatusLabel).toBe('Syncing');
    expect(loading.creatureCountLabel).toBe('—');
    expect(loading.timeAndDaysLabel).toBe(loading.localTimeLabel);
    expect(loading.clockIcon).toBe('moon');
  });

  it('exposes only +/- zoom controls and keeps quick-jump area bar & compass reset out of HudChrome', () => {
    expect(HUD_ZOOM_CONTROLS.map((c) => c.action)).toEqual(['zoomIn', 'zoomOut']);
    expect(HUD_ZOOM_CONTROLS.map((c) => c.symbol)).toEqual(['+', '−']);

    const here = dirname(fileURLToPath(import.meta.url));
    const hudChromeSource = readFileSync(resolve(here, 'HudChrome.tsx'), 'utf8');

    expect(hudChromeSource).not.toContain('BIOME_CHIPS');
    expect(hudChromeSource).not.toContain('focusBiome');
    expect(hudChromeSource).not.toContain('CompassResetIcon');
    expect(hudChromeSource).not.toContain("onControlCamera('reset')");
    expect(hudChromeSource).not.toContain('.season');
    expect(hudChromeSource).toContain('MoonCrescentIcon');
    expect(hudChromeSource).toContain('SunCycleIcon');
    expect(hudChromeSource).toContain('HUD_ZOOM_CONTROLS');
  });
});
