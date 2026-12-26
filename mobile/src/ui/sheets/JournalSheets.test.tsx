// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NEUTRAL_ATTRIBUTES } from '../../meals/mealModel';
import type { MealRecord } from '../../meals/types';
import type { PlacedItemSnapshot } from '../../bridge/messages';
import { createProgression, mealLogged, worldObserved } from '../../progression/progressionModel';
import type { ProgressionState } from '../../progression/types';
import {
  MockAppStateController,
  mountMobileElement,
  type MountedMobileHarness,
} from '../../__tests__/helpers/mobileTestHarness';
import {
  buildReactNativeMockModule,
  buildSvgMockModule,
} from '../../__tests__/helpers/rnComponentMocks';

vi.mock('react-native', () => buildReactNativeMockModule(new MockAppStateController()));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
vi.mock('react-native-svg', () => buildSvgMockModule());

const { themes } = await import('../../theme');
const { ThemeContext } = await import('../../theme/ThemeContext');
const { JournalSheet } = await import('./JournalSheet');
const { MilestonesSheet } = await import('./MilestonesSheet');
const { FieldGuideSheet } = await import('./FieldGuideSheet');
const { PlacesSheet } = await import('./PlacesSheet');
const { MealHistorySheet } = await import('./MealHistorySheet');

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Monday 7 Dec 2026, 9am local. */
const MONDAY = new Date(2026, 11, 7, 9).getTime();
const NOW = MONDAY + 2 * DAY + HOUR;
const WORLD = { seed: 20261128, createdAt: MONDAY - 3 * DAY };
const SCHEMES = ['light', 'dark'] as const;

function meal(at: number): MealRecord {
  return {
    id: `meal-${at}`,
    at,
    source: 'manual',
    name: 'Test meal',
    foods: [],
    chips: [],
    match: 'picked',
    attrs: { ...NEUTRAL_ATTRIBUTES },
  };
}

const MEALS = [meal(MONDAY), meal(MONDAY + 2 * DAY)];

/** A player two meals in, with their world seen once. */
function playedJournal(): ProgressionState {
  let state = createProgression(WORLD, MONDAY);
  MEALS.forEach((next, index) => {
    state = mealLogged(state, next, {
      nowMs: next.at,
      meals: MEALS.slice(0, index + 1),
      legacyBaseline: null,
    }).state;
  });
  return worldObserved(
    state,
    { score: 92, wildlife: 149, forestPct: 21, pondStatus: 'Oxygenated', species: ['rabbit', 'dolphin', 'frog', 'falcon'], worldDay: 5 },
    { nowMs: NOW, meals: MEALS, legacyBaseline: null },
  ).state;
}

describe.each(SCHEMES)('Journal sheets in the %s theme', (scheme) => {
  const colors = themes[scheme];
  let app: MountedMobileHarness | null = null;

  async function mount(element: React.ReactElement) {
    app = await mountMobileElement(
      React.createElement(
        ThemeContext.Provider,
        { value: { scheme, colors, preference: scheme, setPreference: () => undefined } },
        element,
      ),
    );
    return app;
  }

  afterEach(async () => {
    await app?.unmount();
    app = null;
  });

  it('draws the Journal from the theme: rank, the week, three goals and the way onward', async () => {
    const opened: string[] = [];
    const sheet = await mount(
      React.createElement(JournalSheet, {
        visible: true,
        progression: playedJournal(),
        meals: MEALS,
        nowMs: NOW,
        onClose: () => opened.push('close'),
        onOpenMilestones: () => opened.push('milestones'),
        onOpenFieldGuide: () => opened.push('field-guide'),
        onOpenPlaces: () => opened.push('places'),
        placedCount: 1,
      }),
    );

    expect(sheet.container.querySelector(`[data-bg="${colors.surface.sheet}"]`)).not.toBeNull();
    expect(sheet.container.querySelector(`[data-bg="${colors.surface.card}"]`)).not.toBeNull();
    const other = themes[scheme === 'light' ? 'dark' : 'light'];
    expect(sheet.container.querySelector(`[data-bg="${other.surface.sheet}"]`)).toBeNull();

    const text = sheet.getTextContent();
    expect(text).toContain('Journal');
    expect(text).toContain('Seed Sower');
    expect(text).toContain('THIS WEEK');
    expect(text).toContain('Steady week');
    expect(text).toContain('2 of 4 days');
    expect(text).toContain('New goals every Monday. Nothing is lost if a week is missed.');
    expect(sheet.findByLabel(/^Steward rank Seed Sower, 3 rings\./)).not.toBeNull();
    expect(sheet.findAllByLabel(/: (meal logged|no meal logged|still to come)$/)).toHaveLength(7);
    expect(sheet.findByLabel('Monday: meal logged')).not.toBeNull();
    expect(sheet.findByLabel('Wednesday, today: meal logged')).not.toBeNull();
    // A logged day is filled with the theme's primary face and carries a tick, not colour alone.
    const logged = sheet.findByLabel('Monday: meal logged')!;
    expect(logged.querySelector(`[data-bg="${colors.action.primary.face}"]`)).not.toBeNull();
    expect(logged.querySelector('svg')).not.toBeNull();
    expect(sheet.findByLabel('Tuesday: no meal logged')!.querySelector('svg')).toBeNull();

    expect(await sheet.pressByLabel(/^Milestones, \d+ of \d+ earned$/)).toBe(true);
    expect(await sheet.pressByLabel(/^Field guide, 4 species recorded, 0 settled$/)).toBe(true);
    expect(await sheet.pressByLabel('Places, 1 of 1 in use, 2 of 14 unlocked')).toBe(true);
    expect(await sheet.pressByLabel('Close')).toBe(true);
    expect(opened).toEqual(['milestones', 'field-guide', 'places', 'close']);

    // The one place diet is mentioned says what it is and is not about.
    expect(text).toContain('It is about your world, not about calories or good and bad food.');
    expect(text).not.toMatch(/streak|calorie goal|cheat|guilt/i);
  });

  it('tells a player with nothing yet how to start', async () => {
    const sheet = await mount(
      React.createElement(JournalSheet, {
        visible: true,
        progression: createProgression(WORLD, MONDAY),
        meals: [],
        nowMs: NOW,
        onClose: () => undefined,
        onOpenMilestones: () => undefined,
        onOpenFieldGuide: () => undefined,
        onOpenPlaces: () => undefined,
      }),
    );
    expect(sheet.findByLabel('Journal is empty. Log your first meal to start it.')).not.toBeNull();
    expect(sheet.getTextContent()).toContain('Your journal starts with your first meal');
    expect(sheet.getTextContent()).toContain('Visitor');
    expect(sheet.getTextContent()).toContain('Fills in when you enter your world');
  });

  it('lists milestones with what is earned, what is new and what each open one takes', async () => {
    const sheet = await mount(
      React.createElement(MilestonesSheet, {
        visible: true,
        progression: playedJournal(),
        newIds: ['lively'],
        nowMs: NOW,
        onClose: () => undefined,
      }),
    );
    const text = sheet.getTextContent();
    expect(text).toContain('Milestones');
    expect(text).toMatch(/2 of \d+ earned\. Each one is kept for good\./);
    expect(sheet.findByLabel('First meal, Earned 7 Dec, 2 rings')).not.toBeNull();
    expect(sheet.findByLabel(/^Lively world, Earned 9 Dec, 1 ring$/)).not.toBeNull();
    expect(sheet.findByLabel(/^10 meals, not yet earned, 2 of 10\. Log 10 meals\. Worth 1 ring\.$/)).not.toBeNull();
    // Exactly the milestone earned since the Journal was last opened is flagged.
    expect(text.match(/New/g)).toHaveLength(1);
    expect(sheet.container.querySelector(`[data-bg="${colors.tone.bad.bg}"]`)).not.toBeNull();
    expect(text).toContain('Logging · 1 of 6');
    expect(sheet.findByLabel(/^5 spotted, not yet earned, 0 of 5\. Find 5 species in your world and tap them\./)).not.toBeNull();
    expect(sheet.findByLabel(/^First place, not yet earned\. Place something you have earned in your world\./)).not.toBeNull();
  });

  it('shows the field guide by habitat, and an empty one before the world is entered', async () => {
    const sheet = await mount(
      React.createElement(FieldGuideSheet, {
        visible: true,
        progression: playedJournal(),
        onClose: () => undefined,
      }),
    );
    const text = sheet.getTextContent();
    for (const heading of ['Land', 'Water', 'Amphibious', 'Sky']) expect(text).toContain(heading);
    expect(sheet.findByLabel('Rabbit, Herbivore: Recorded. 1 of 7 days to settle')).not.toBeNull();
    expect(sheet.findByLabel(/^Dolphin, Marine predator: Recorded/)).not.toBeNull();
    expect(text).toContain('recorded');
    expect(text).toContain('spotted');
    expect(text).toContain('Spotted: you found one in your world and tapped it.');
    await sheet.unmount();

    const empty = await mount(
      React.createElement(FieldGuideSheet, {
        visible: true,
        progression: createProgression(WORLD, MONDAY),
        onClose: () => undefined,
      }),
    );
    expect(empty.findByLabel('Field guide is empty. Enter your world to record its species.')).not.toBeNull();
  });

  it('lists what is ready to place and what is still locked, and starts placing from a row', async () => {
    const asked: string[] = [];
    const sheet = await mount(
      React.createElement(PlacesSheet, {
        visible: true,
        progression: playedJournal(),
        placed: [],
        onClose: () => undefined,
        onPlace: (kind: string) => asked.push(kind),
        onRemove: () => undefined,
      }),
    );
    const text = sheet.getTextContent();
    expect(text).toContain('Seed Sower · 2 of 14 unlocked');
    expect(text).toContain('0 of 1 place in use.');
    expect(text).toContain('IN YOUR WORLD');
    expect(text).toContain('Nothing placed yet');
    expect(text).toContain('READY TO PLACE');
    expect(text).toContain('STILL TO EARN');
    expect(sheet.findByLabel(/^Wildflower patch, Planting, unlocked\./)).not.toBeNull();
    expect(sheet.findByLabel(/^Birch sapling, Planting, locked until Path Finder, 6 rings\./)).not.toBeNull();
    // Only what is unlocked can be placed.
    expect(sheet.findAllByLabel(/^Place .+ in your world$/)).toHaveLength(2);
    expect(await sheet.pressByLabel('Place Stone cairn in your world')).toBe(true);
    expect(asked).toEqual(['stone-cairn']);
  });

  it('shows how each placed item is doing, and removes one on a second tap', async () => {
    const removed: string[] = [];
    const asked: string[] = [];
    const placed: PlacedItemSnapshot[] = [
      { id: 'pl-1', kind: 'wildflower-patch', gridX: 4, gridY: 9, growth: 1, vitality: 0.2, flowering: 0, fruiting: 0, visitors: 0 },
    ];
    const sheet = await mount(
      React.createElement(PlacesSheet, {
        visible: true,
        progression: playedJournal(),
        placed,
        onClose: () => undefined,
        onPlace: (kind: string) => asked.push(kind),
        onRemove: (id: string) => removed.push(id),
      }),
    );
    const text = sheet.getTextContent();
    expect(text).toContain('1 of 1 place in use. Remove something to place something else.');
    expect(sheet.findByLabel('Wildflower patch: Full grown, Wilting, No butterflies yet')).not.toBeNull();
    // A wilting plant says what would help, without blaming a meal.
    expect(text).toContain('Plantings pick up as your recent meals get lighter on your world.');
    expect(text).not.toContain('Nothing placed yet');

    // With every place in use the buttons are there and do nothing.
    await sheet.pressByLabel('Place Stone cairn in your world');
    expect(asked).toEqual([]);

    expect(await sheet.pressByLabel('Remove Wildflower patch')).toBe(true);
    expect(removed).toEqual([]);
    expect(sheet.getTextContent()).toContain('Tap again to remove');
    expect(await sheet.pressByLabel('Confirm remove Wildflower patch')).toBe(true);
    expect(removed).toEqual(['pl-1']);
  });

  it('tells a player with no rank yet how the first place is earned', async () => {
    const sheet = await mount(
      React.createElement(PlacesSheet, {
        visible: true,
        progression: createProgression(WORLD, MONDAY),
        placed: [],
        onClose: () => undefined,
        onPlace: () => undefined,
        onRemove: () => undefined,
      }),
    );
    const text = sheet.getTextContent();
    expect(text).toContain('Visitor · 0 of 14 unlocked');
    expect(text).toContain('Your first rank gives you a place in your world to fill.');
    expect(text).toContain('Log a meal to earn your first rank.');
    expect(text).not.toContain('READY TO PLACE');
    expect(sheet.findAllByLabel(/^Place .+ in your world$/)).toHaveLength(0);
  });

  it('shows what a meal earned at the top of the Meals sheet, as a note and not a popup', async () => {
    const sheet = await mount(
      React.createElement(MealHistorySheet, {
        visible: true,
        meals: MEALS,
        legacyBaseline: null,
        journalNotice: { title: 'You are now a Seed Sower', body: 'First meal. +2 rings.' },
        nowMs: NOW,
        onClose: () => undefined,
        onScanMeal: () => undefined,
        onEnterMeal: () => undefined,
        onCorrectMeal: () => undefined,
        onRemoveMeal: () => undefined,
        onEditNutrition: () => undefined,
      }),
    );
    const text = sheet.getTextContent();
    expect(text).toContain('You are now a Seed Sower');
    expect(text.indexOf('You are now a Seed Sower')).toBeLessThan(text.indexOf('World summary'));
    expect(sheet.container.querySelector(`[data-bg="${colors.tone.good.bg}"]`)).not.toBeNull();
    await sheet.unmount();

    const plain = await mount(
      React.createElement(MealHistorySheet, {
        visible: true,
        meals: MEALS,
        legacyBaseline: null,
        nowMs: NOW,
        onClose: () => undefined,
        onScanMeal: () => undefined,
        onEnterMeal: () => undefined,
        onCorrectMeal: () => undefined,
        onRemoveMeal: () => undefined,
        onEditNutrition: () => undefined,
      }),
    );
    expect(plain.getTextContent()).not.toContain('Seed Sower');
  });
});
