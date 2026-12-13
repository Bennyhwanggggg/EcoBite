// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dietToAttributes } from '../attributes/diet';
import { DIET_PRESETS } from '../attributes/types';
import type { PlacedItemSnapshot, ShellToWorldMessage } from '../bridge/messages';
import { NEUTRAL_ATTRIBUTES } from '../meals/mealModel';
import type { MealDraft } from '../meals/types';
import { totalRings } from '../progression/progressionModel';
import {
  FaultInjectingAsyncStorage,
  MockAppStateController,
  mountMobileElement,
  type MountedMobileHarness,
} from '../__tests__/helpers/mobileTestHarness';
import {
  buildMockWebViewComponent,
  buildReactNativeMockModule,
  buildSvgMockModule,
  createMockWebViewControl,
} from '../__tests__/helpers/rnComponentMocks';

const storage = new FaultInjectingAsyncStorage();
const appState = new MockAppStateController();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => storage.setItem(key, value),
    removeItem: (key: string) => storage.removeItem(key),
  },
}));
vi.mock('react-native', () => buildReactNativeMockModule(appState));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('react-native-svg', () => buildSvgMockModule());
vi.mock('react-native-webview', () => buildMockWebViewComponent(createMockWebViewControl()));

const { flushAutosaveQueue, resetAutosaveStateForTests } = await import('../persistence/autosave');
const { flushProgressionStore, resetProgressionStoreForTests } = await import(
  '../persistence/progressionStore'
);
const { useGameController } = await import('./useGameController');

type Controller = ReturnType<typeof useGameController>;

/** Wednesday 9 Dec 2026, 9am local. */
const NOW = new Date(2026, 11, 9, 9, 0, 0).getTime();
const FRIENDLY = dietToAttributes(DIET_PRESETS['plant-forward'].shares);
const SEED_SOWER = { places: 1, kinds: ['wildflower-patch', 'stone-cairn'] };

function draft(over: Partial<MealDraft> = {}): MealDraft {
  return {
    source: 'manual',
    name: 'Garden salad',
    foods: [],
    chips: [],
    match: 'picked',
    attrs: { ...NEUTRAL_ATTRIBUTES, ...FRIENDLY },
    ...over,
  };
}

function cairn(over: Partial<PlacedItemSnapshot> = {}): PlacedItemSnapshot {
  return {
    id: 'pl-1',
    kind: 'stone-cairn',
    gridX: 10,
    gridY: 11,
    growth: 1,
    vitality: 1,
    flowering: 0,
    fruiting: 0,
    visitors: 0,
    ...over,
  };
}

describe('game controller placing', () => {
  let harness: MountedMobileHarness | null = null;
  let ctrl: Controller;
  let posted: ShellToWorldMessage[] = [];
  let errorSpy: ReturnType<typeof vi.spyOn>;

  const placement = () => posted.filter((m) => m.type.startsWith('shell:plac') || m.type === 'shell:removePlaced');
  const journalRows = () => ctrl.eventLog.events.filter((e) => e.category === 'journal');

  async function mountController(): Promise<void> {
    posted = [];
    const bridgeRef = { current: { post: (message: ShellToWorldMessage) => posted.push(message) } };
    function Probe() {
      ctrl = useGameController({ bridgeRef: bridgeRef as never });
      return null;
    }
    harness = await mountMobileElement(React.createElement(Probe));
    await act(async () => {
      await Promise.resolve();
    });
    expect(ctrl.phase).toBe('title');
  }

  async function enterPlay(): Promise<void> {
    await act(async () => {
      ctrl.onWorldMessage({ type: 'world:ready' });
      ctrl.startPlay();
      ctrl.finishTour();
    });
    expect(ctrl.phase).toBe('play');
  }

  /** In play, one meal logged: a Seed Sower with one place, a wildflower patch and a cairn. */
  async function seedSower(): Promise<void> {
    await mountController();
    await enterPlay();
    await act(async () => {
      ctrl.logMeal(draft());
    });
    expect(totalRings(ctrl.progression)).toBe(2);
    posted.length = 0;
  }

  async function tell(message: Parameters<Controller['onWorldMessage']>[0]): Promise<void> {
    await act(async () => {
      ctrl.onWorldMessage(message);
    });
  }

  beforeEach(() => {
    storage.reset();
    appState.reset();
    resetAutosaveStateForTests();
    resetProgressionStoreForTests();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await harness?.unmount();
    harness = null;
    await flushProgressionStore();
    await flushAutosaveQueue();
    vi.useRealTimers();
    expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('closes the sheet, tells the world what is held and what the Journal allows, and waits for the spot', async () => {
    await seedSower();
    await act(async () => {
      ctrl.setSheet('places');
    });
    await act(async () => {
      ctrl.startPlacing('stone-cairn');
    });
    expect(ctrl.sheet).toBeNull();
    expect(placement()).toEqual([{ type: 'shell:placing', kind: 'stone-cairn', allowance: SEED_SOWER }]);
    expect(ctrl.placing).toEqual({
      name: 'Stone cairn',
      line: 'Finding the spot under the marker.',
      ok: false,
      busy: false,
    });
  });

  it('shows what the world says about the spot, for the item held and no other', async () => {
    await seedSower();
    await act(async () => {
      ctrl.startPlacing('stone-cairn');
    });
    await tell({ type: 'world:placing', spot: { kind: 'stone-cairn', ok: false, reason: 'sea' } });
    expect(ctrl.placing).toMatchObject({ line: 'This is the sea.', ok: false });
    await tell({ type: 'world:placing', spot: { kind: 'stone-cairn', ok: true, ground: 'turf' } });
    expect(ctrl.placing).toMatchObject({ line: 'Good spot: turf.', ok: true });
    await tell({ type: 'world:placing', spot: { kind: 'oak-sapling', ok: false, reason: 'occupied' } });
    expect(ctrl.placing).toMatchObject({ line: 'Good spot: turf.', ok: true });
  });

  it('asks the world to place only on a good spot, and only once', async () => {
    await seedSower();
    await act(async () => {
      ctrl.startPlacing('stone-cairn');
      ctrl.confirmPlace();
    });
    await tell({ type: 'world:placing', spot: { kind: 'stone-cairn', ok: false, reason: 'near-lava' } });
    await act(async () => {
      ctrl.confirmPlace();
    });
    expect(placement().filter((m) => m.type === 'shell:place')).toEqual([]);

    await tell({ type: 'world:placing', spot: { kind: 'stone-cairn', ok: true, ground: 'turf' } });
    await act(async () => {
      ctrl.confirmPlace();
      ctrl.confirmPlace();
    });
    expect(placement().filter((m) => m.type === 'shell:place')).toEqual([
      { type: 'shell:place', kind: 'stone-cairn', allowance: SEED_SOWER },
    ]);
    expect(ctrl.placing).toMatchObject({ busy: true });
    // A spot reported while the world is placing does not change the bar.
    await tell({ type: 'world:placing', spot: { kind: 'stone-cairn', ok: false, reason: 'sea' } });
    expect(ctrl.placing).toMatchObject({ line: 'Good spot: turf.', busy: true });
  });

  it('puts the item down once it is placed, earns First place, and lists it', async () => {
    await seedSower();
    await act(async () => {
      ctrl.startPlacing('stone-cairn');
    });
    await tell({ type: 'world:placing', spot: { kind: 'stone-cairn', ok: true, ground: 'turf' } });
    await act(async () => {
      ctrl.confirmPlace();
    });
    const rowsBefore = journalRows().length;
    await tell({ type: 'world:placed', spot: { kind: 'stone-cairn', ok: true, ground: 'turf' }, item: cairn() });
    await tell({ type: 'world:playerLayer', items: [cairn()] });

    expect(ctrl.placing).toBeNull();
    expect(placement()[placement().length - 1]).toEqual({ type: 'shell:placing', kind: null });
    expect(ctrl.placed).toEqual([cairn()]);
    expect(ctrl.progression.milestones['first-place']).toBeDefined();
    expect(ctrl.progression.lifetime.placed).toBe(1);
    expect(totalRings(ctrl.progression)).toBe(3);
    // One row behind the bell, and nothing over the world.
    expect(journalRows()).toHaveLength(rowsBefore + 1);
    expect(journalRows()[journalRows().length - 1]!.text).toContain('First place');
    expect(ctrl.sheet).toBeNull();
  });

  it('keeps the bar up and says why when the world refuses', async () => {
    await seedSower();
    await act(async () => {
      ctrl.startPlacing('stone-cairn');
    });
    await tell({ type: 'world:placing', spot: { kind: 'stone-cairn', ok: true, ground: 'turf' } });
    await act(async () => {
      ctrl.confirmPlace();
    });
    await tell({ type: 'world:placed', spot: { kind: 'stone-cairn', ok: false, reason: 'occupied' } });
    expect(ctrl.placing).toEqual({
      name: 'Stone cairn',
      line: 'Something is already placed here.',
      ok: false,
      busy: false,
    });
    expect(ctrl.progression.lifetime.placed).toBe(0);
    expect(ctrl.progression.milestones['first-place']).toBeUndefined();
  });

  it('puts the item down on Cancel, and when any sheet is opened', async () => {
    await seedSower();
    await act(async () => {
      ctrl.startPlacing('wildflower-patch');
    });
    await act(async () => {
      ctrl.cancelPlacing();
      ctrl.cancelPlacing();
    });
    expect(ctrl.placing).toBeNull();
    expect(placement().filter((m) => m.type === 'shell:placing' && m.kind === null)).toHaveLength(1);

    await act(async () => {
      ctrl.startPlacing('wildflower-patch');
    });
    await act(async () => {
      ctrl.setSheet('events');
    });
    expect(ctrl.placing).toBeNull();
    expect(placement()[placement().length - 1]).toEqual({ type: 'shell:placing', kind: null });
  });

  it('does not start placing from the title screen, or for something that is not an item', async () => {
    await mountController();
    await act(async () => {
      ctrl.startPlacing('stone-cairn');
    });
    expect(ctrl.placing).toBeNull();
    await enterPlay();
    posted.length = 0;
    await act(async () => {
      ctrl.startPlacing('castle');
    });
    expect(ctrl.placing).toBeNull();
    expect(placement()).toEqual([]);
  });

  it('asks the world to remove an item and shows what is left when the world says so', async () => {
    await seedSower();
    await tell({ type: 'world:playerLayer', items: [cairn()] });
    await act(async () => {
      ctrl.removePlaced('pl-1');
    });
    expect(placement()).toEqual([{ type: 'shell:removePlaced', id: 'pl-1' }]);
    // The list is the world's: it changes when the world reports it.
    expect(ctrl.placed).toEqual([cairn()]);
    await tell({ type: 'world:playerLayer', items: [] });
    expect(ctrl.placed).toEqual([]);
  });

  it('earns Full grown and Visitors from what the world reports of the places', async () => {
    await seedSower();
    const patch = cairn({ kind: 'wildflower-patch', growth: 0.6 });
    await tell({ type: 'world:playerLayer', items: [patch] });
    expect(ctrl.progression.lifetime).toMatchObject({ fullGrown: false, visitorsSeen: false });
    await tell({ type: 'world:playerLayer', items: [{ ...patch, growth: 1, visitors: 2 }] });
    expect(ctrl.progression.milestones['full-grown']).toBeDefined();
    expect(ctrl.progression.milestones.visitors).toBeDefined();
    // Both in one row behind the bell.
    expect(journalRows()[journalRows().length - 1]!.text).toMatch(/Full grown.*Visitors|Visitors.*Full grown/);
  });

  it('stamps a tapped animal Spotted, once', async () => {
    await seedSower();
    await tell({ type: 'world:spotted', speciesId: 'fox' });
    const at = ctrl.progression.worldRecord.species.fox?.spottedAt;
    expect(at).toBe(NOW);
    const before = ctrl.progression;
    await tell({ type: 'world:spotted', speciesId: 'fox' });
    expect(ctrl.progression).toBe(before);
  });

  it('takes nothing from the title preview, which is not the player’s world', async () => {
    await mountController();
    await tell({ type: 'world:playerLayer', items: [cairn()] });
    await tell({ type: 'world:spotted', speciesId: 'fox' });
    await tell({ type: 'world:placed', spot: { kind: 'stone-cairn', ok: true }, item: cairn() });
    expect(ctrl.placed).toEqual([]);
    expect(ctrl.progression.worldRecord.species.fox).toBeUndefined();
    expect(ctrl.progression.lifetime.placed).toBe(0);
  });

  it('lets go of the item when the world restarts', async () => {
    await seedSower();
    await act(async () => {
      ctrl.startPlacing('stone-cairn');
    });
    await tell({ type: 'world:ready' });
    expect(ctrl.placing).toBeNull();
  });

  it('empties the places on a world reset and keeps what placing earned', async () => {
    await seedSower();
    await tell({ type: 'world:placed', spot: { kind: 'stone-cairn', ok: true }, item: cairn() });
    await tell({ type: 'world:playerLayer', items: [cairn()] });
    await act(async () => {
      ctrl.startPlacing('wildflower-patch');
    });
    await act(async () => {
      await ctrl.resetWorld();
    });
    expect(ctrl.placed).toEqual([]);
    expect(ctrl.placing).toBeNull();
    expect(ctrl.progression.milestones['first-place']).toBeDefined();
    expect(totalRings(ctrl.progression)).toBe(3);
  });
});
