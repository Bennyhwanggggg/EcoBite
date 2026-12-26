// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { InsightsSnapshot } from '../bridge/messages';
import {
  appendEvent,
  createEmptyEventLog,
  markEventLogRead,
  type EventLog,
} from '../events/eventLog';
import {
  MockAppStateController,
  mountMobileElement,
  type MountedMobileHarness,
} from '../__tests__/helpers/mobileTestHarness';
import {
  buildReactNativeMockModule,
  buildSvgMockModule,
} from '../__tests__/helpers/rnComponentMocks';

const appState = new MockAppStateController();
let windowWidth = 390;

vi.mock('react-native', () => ({
  ...buildReactNativeMockModule(appState),
  useWindowDimensions: () => ({ width: windowWidth, height: 844, scale: 3, fontScale: 1 }),
}));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('react-native-svg', () => buildSvgMockModule());

const { HudChrome } = await import('./HudChrome');
const { themes } = await import('../theme');
const { ThemeContext } = await import('../theme/ThemeContext');
const {
  HUD_DOCK_ITEMS,
  HUD_DOCK_LABEL_INSET,
  HUD_DOCK_LABEL_MIN_SCALE,
  hudDockSlotWidth,
} = await import('./hudModel');
const { touch } = await import('../theme');

const snapshot: InsightsSnapshot = {
  simTime: 360,
  populations: [
    { speciesId: 'rabbit', count: 60 },
    { speciesId: 'deer', count: 43 },
    { speciesId: 'trees', count: 95 },
  ],
  landCover: {
    forestArea: 0.34,
    treeArea: 0.29,
    waterArea: 0.24,
    dirtArea: 0.08,
    lavaArea: 0.02,
    flowerArea: 0.14,
  },
  timeSeries: [],
  callouts: [
    { id: 'lava-352', at: 352, text: 'Lava scars are spreading.' },
    { id: 'recovery-3600', at: 340, text: 'Recovery bias rose.' },
  ],
};

function logWithUnread(count: number): EventLog {
  let log = createEmptyEventLog();
  for (let i = 0; i < count; i += 1) {
    log = appendEvent(log, { category: 'ecology', text: `Shift ${i}` }, 1_800_000_000_000 + i);
  }
  return log;
}

describe('HudChrome top bar and notification bell', () => {
  let hud: MountedMobileHarness | null = null;
  const opened: string[] = [];

  async function mountHud(eventLog: EventLog, width = 390) {
    windowWidth = width;
    opened.length = 0;
    hud = await mountMobileElement(
      React.createElement(HudChrome, {
        insights: snapshot,
        eventLog,
        onControlCamera: () => undefined,
        onOpen: (sheet) => {
          opened.push(sheet);
        },
      }),
    );
    return hud;
  }

  afterEach(async () => {
    await hud?.unmount();
    hud = null;
    appState.reset();
  });

  it('puts the bell last in the top bar, after the status pill and settings', async () => {
    const app = await mountHud(createEmptyEventLog());
    const bell = app.findByLabel('Notifications, no unread events');
    expect(bell).not.toBeNull();
    expect(bell!.getAttribute('role')).toBe('button');

    const topBarLabels = Array.from(bell!.parentElement!.children).map((el) =>
      el.getAttribute('aria-label'),
    );
    expect(topBarLabels).toHaveLength(3);
    expect(topBarLabels[0]).toMatch(/^Ecosystem balance/);
    expect(topBarLabels.slice(1)).toEqual(['Settings', 'Notifications, no unread events']);

    expect(await app.pressByLabel(/^Notifications/)).toBe(true);
    expect(opened).toEqual(['events']);
  });

  it('shows an unread count on the bell and never renders an event over the world', async () => {
    const app = await mountHud(logWithUnread(3));
    const bell = app.findByLabel('Notifications, 3 unread events');
    expect(bell).not.toBeNull();
    expect(bell!.textContent).toBe('3');

    const text = app.getTextContent();
    expect(text).not.toContain('Lava scars are spreading.');
    expect(text).not.toContain('Recovery bias rose.');
    expect(text).not.toContain('Shift 0');
    expect(app.findByLabel('Dismiss notification')).toBeNull();
    expect(app.findByLabel(/^Ecological update/)).toBeNull();
  });

  it('caps the badge at 9+ and clears it once everything is read', async () => {
    const busy = await mountHud(logWithUnread(14));
    expect(busy.findByLabel('Notifications, 14 unread events')!.textContent).toBe('9+');
    await busy.unmount();

    const read = await mountHud(markEventLogRead(logWithUnread(14)));
    expect(read.findByLabel('Notifications, no unread events')!.textContent).toBe('');
  });

  it('leaves every HUD container transparent to touches so pan and pinch reach the world', async () => {
    const app = await mountHud(logWithUnread(1));
    const bell = app.findByLabel(/^Notifications/)!;

    // From the bell up to the HUD root, no wrapper may capture touches.
    let node: HTMLElement | null = bell.parentElement;
    const wrappers: (string | null)[] = [];
    while (node && node !== app.container) {
      wrappers.push(node.getAttribute('data-pointer-events'));
      node = node.parentElement;
    }
    expect(wrappers.length).toBeGreaterThanOrEqual(3);
    expect(wrappers.every((mode) => mode === 'box-none')).toBe(true);

    // The badge itself must not steal the tap from the bell.
    const badge = bell.querySelector('[data-pointer-events]');
    expect(badge?.getAttribute('data-pointer-events')).toBe('none');

    // Touch targets on the HUD are exactly the known controls: nothing new floats over the world.
    const targets = Array.from(app.container.querySelectorAll('button')).map((b) =>
      (b.getAttribute('aria-label') ?? '').replace(/^Ecosystem balance.*/, 'Status'),
    );
    expect(targets).toEqual([
      'Status',
      'Settings',
      'Notifications, 1 unread event',
      'Zoom in',
      'Zoom out',
      'Scan meal',
      'Meal history',
      'Activity',
      'Insights',
      'Journal',
    ]);
  });

  it.each(['light', 'dark'] as const)(
    'fits four dock items from 360pt up in the %s theme, the Journal last',
    async (scheme) => {
      const colors = themes[scheme];
      for (const width of [360, 390, 430]) {
        windowWidth = width;
        opened.length = 0;
        hud = await mountMobileElement(
          React.createElement(
            ThemeContext.Provider,
            { value: { scheme, colors, preference: scheme, setPreference: () => undefined } },
            React.createElement(HudChrome, {
              insights: snapshot,
              eventLog: createEmptyEventLog(),
              onControlCamera: () => undefined,
              onOpen: (sheet) => {
                opened.push(sheet);
              },
            }),
          ),
        );
        const journal = hud.findByLabel('Journal')!;
        const dock = journal.parentElement!;
        // The dock is drawn from the theme in use, and holds exactly the four items.
        expect(dock.getAttribute('data-bg')).toBe(colors.surface.hud);
        const items = Array.from(dock.children);
        expect(items.map((el) => el.getAttribute('aria-label'))).toEqual([
          'Meal history',
          'Activity',
          'Insights',
          'Journal',
        ]);
        // One word under each emblem, in the theme's ink. Screen readers keep the full name.
        expect(items.map((el) => el.textContent)).toEqual(['History', 'Activity', 'Insights', 'Journal']);
        for (const item of items) {
          expect(item.querySelector('svg')).not.toBeNull();
          expect(item.querySelector('span')!.getAttribute('data-color')).toBe(colors.text.primary);
        }
        // Each item's slot is wide enough for its emblem, which is the touch target.
        expect(hudDockSlotWidth(width)).toBeGreaterThanOrEqual(touch.min + 2 * HUD_DOCK_LABEL_INSET);

        for (const item of HUD_DOCK_ITEMS) {
          expect(await hud.pressByLabel(item.accessibilityLabel)).toBe(true);
        }
        expect(await hud.pressByLabel('Scan meal')).toBe(true);
        expect(opened).toEqual(['meals', 'activity', 'insights', 'journal', 'food']);
        await hud.unmount();
        hud = null;
      }
    },
  );

  it.each(['light', 'dark'] as const)(
    'gives the dock to the placing bar while an item is held, in the %s theme',
    async (scheme) => {
      const colors = themes[scheme];
      const pressed: string[] = [];
      const mountPlacing = async (ok: boolean, busy: boolean, line: string) =>
        mountMobileElement(
          React.createElement(
            ThemeContext.Provider,
            { value: { scheme, colors, preference: scheme, setPreference: () => undefined } },
            React.createElement(HudChrome, {
              insights: snapshot,
              eventLog: createEmptyEventLog(),
              onControlCamera: () => undefined,
              onOpen: () => undefined,
              placing: {
                name: 'Oak sapling',
                line,
                ok,
                busy,
                onCancel: () => pressed.push('cancel'),
                onConfirm: () => pressed.push('place'),
              },
            }),
          ),
        );

      windowWidth = 360;
      hud = await mountPlacing(false, false, 'An oak sapling does not grow in the desert part of your world.');
      const bar = hud.findByLabel('Placing Oak sapling')!;
      expect(bar.getAttribute('data-bg')).toBe(colors.surface.hud);
      expect(bar.textContent).toContain('Placing: Oak sapling');
      expect(bar.textContent).toContain('An oak sapling does not grow in the desert part of your world.');
      expect(bar.textContent).toContain('Pan your world to move the marker.');
      // The dock is gone while placing. The top bar and zoom stay.
      for (const label of ['Meal history', 'Scan meal', 'Activity', 'Insights', 'Journal']) {
        expect(hud.findByLabel(label)).toBeNull();
      }
      expect(hud.findByLabel('Settings')).not.toBeNull();
      expect(hud.findByLabel('Zoom in')).not.toBeNull();
      // A spot that will not take the item cannot be confirmed, only left.
      await hud.pressByLabel('Place Oak sapling here');
      expect(pressed).toEqual([]);
      expect(await hud.pressByLabel('Cancel')).toBe(true);
      expect(pressed).toEqual(['cancel']);
      await hud.unmount();

      hud = await mountPlacing(true, false, 'Good spot: meadow soil.');
      expect(hud.findByLabel('Placing Oak sapling')!.textContent).toContain('Good spot: meadow soil.');
      expect(await hud.pressByLabel('Place Oak sapling here')).toBe(true);
      expect(pressed).toEqual(['cancel', 'place']);
      await hud.unmount();

      // Asked and not yet answered: a second tap does nothing.
      hud = await mountPlacing(true, true, 'Good spot: meadow soil.');
      await hud.pressByLabel('Place Oak sapling here');
      expect(pressed).toEqual(['cancel', 'place']);
    },
  );

  it('gives each of the four dock items 79pt on a 360pt phone and lets a label shrink, never wrap', () => {
    expect(HUD_DOCK_ITEMS).toHaveLength(4);
    // The screen, less the dock's margin, padding and border on both sides, divided by four.
    expect(hudDockSlotWidth(360)).toBeCloseTo(79.25, 5);
    expect(hudDockSlotWidth(390)).toBeCloseTo(86.75, 5);
    expect(hudDockSlotWidth(430)).toBeCloseTo(96.75, 5);
    expect(hudDockSlotWidth(Number.NaN)).toBeCloseTo(86.75, 5);
    expect(HUD_DOCK_LABEL_MIN_SCALE).toBeGreaterThanOrEqual(0.7);
    expect(HUD_DOCK_LABEL_MIN_SCALE).toBeLessThan(1);
    // Every visible label is a single word: nothing to wrap.
    expect(HUD_DOCK_ITEMS.every((item) => /^[A-Z][a-z]+$/.test(item.label))).toBe(true);
  });

  it('always shows balance %, creature count, local time and elapsed days, whatever the width', async () => {
    for (const [width, showsWord] of [
      [430, true],
      [390, false],
      [360, false],
    ] as const) {
      const app = await mountHud(createEmptyEventLog(), width);
      const pill = app.findByLabel(/^Ecosystem balance/)!;
      const text = pill.textContent ?? '';
      expect(text).toMatch(/\d+%/);
      expect(text).toContain('103');
      expect(text).toMatch(/\d{1,2}:\d{2}/);
      expect(text).toMatch(/· D\d+$/);
      expect(/Thriving|Balanced|Stressed/.test(text)).toBe(showsWord);
      // The status word is never lost to assistive tech.
      expect(pill.getAttribute('aria-label')).toMatch(/Thriving|Balanced|Stressed/);
      // The clock glyph is the only decoration dropped on the narrowest phones.
      expect(pill.querySelectorAll('svg').length).toBe(width < 380 ? 1 : 2);
      await app.unmount();
      hud = null;
    }
  });
});
