// @vitest-environment happy-dom
import React, { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NEUTRAL_ATTRIBUTES } from '../../meals/mealModel';
import type { MealRecord } from '../../meals/types';
import { RANKS } from '../../progression/catalog';
import { createProgression, itemPlaced, mealLogged, totalRings } from '../../progression/progressionModel';
import type { ProgressionState } from '../../progression/types';
import { motion } from '../../theme';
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
const { PlacesSheet } = await import('./PlacesSheet');
const { OnboardingTour, ONBOARDING_STEP_COUNT } = await import('../OnboardingTour');
const { SettingsSheet } = await import('./SettingsSheet');

const MONDAY = new Date(2026, 11, 7, 9).getTime();
const WORLD = { seed: 20261128, createdAt: MONDAY - 3 * 86_400_000 };
const MEAL: MealRecord = {
  id: 'meal-1',
  at: MONDAY,
  source: 'manual',
  name: 'Test meal',
  foods: [],
  chips: [],
  match: 'picked',
  attrs: { ...NEUTRAL_ATTRIBUTES },
};
const CTX = { nowMs: MONDAY, meals: [MEAL], legacyBaseline: null };

/** One meal in: a first rank just reached, and nothing opened since. */
function afterFirstMeal(): ProgressionState {
  return mealLogged(createProgression(WORLD, MONDAY), MEAL, CTX).state;
}

describe.each(['light', 'dark'] as const)('what is new in the Journal, in the %s theme', (scheme) => {
  const colors = themes[scheme];
  let sheet: MountedMobileHarness | null = null;

  const mount = async (element: React.ReactElement) => {
    sheet = await mountMobileElement(
      React.createElement(
        ThemeContext.Provider,
        { value: { scheme, colors, preference: scheme, setPreference: () => undefined } },
        element,
      ),
    );
    return sheet;
  };

  const journal = (
    state: ProgressionState,
    over: Partial<React.ComponentProps<typeof JournalSheet>> = {},
  ) =>
    React.createElement(JournalSheet, {
      visible: true,
      progression: state,
      meals: [MEAL],
      nowMs: MONDAY + 3_600_000,
      onClose: () => undefined,
      onOpenMilestones: () => undefined,
      onOpenFieldGuide: () => undefined,
      onOpenPlaces: () => undefined,
      ...over,
    });

  afterEach(async () => {
    await sheet?.unmount();
    sheet = null;
    vi.useRealTimers();
  });

  it('says what was earned since the Journal was last opened, in a card drawn from the theme', async () => {
    const state = afterFirstMeal();
    const opened: string[] = [];
    const app = await mount(
      journal(state, { newIds: state.unseen, reduceMotion: true, onOpenPlaces: () => opened.push('places') }),
    );
    const text = app.getTextContent();
    expect(text).toContain(`You are now a ${RANKS[1]!.name}`);
    expect(text).toContain('New to place: Wildflower patch and Stone cairn.');
    expect(text).toContain('Milestone: First meal.');
    expect(text).toContain('+2 rings since you last looked');
    expect(app.findByLabel(/^Since you last looked: You are now a /)).not.toBeNull();
    expect(app.container.querySelector(`[data-bg="${colors.tone.good.bg}"]`)).not.toBeNull();
    // A place is free, so the card leads straight to it.
    expect(await app.pressByLabel('Open Places to put something in your world')).toBe(true);
    expect(opened).toEqual(['places']);
  });

  it('shows the card without the way to Places when every place is in use, or no rank was reached', async () => {
    const state = afterFirstMeal();
    const full = await mount(journal(state, { newIds: state.unseen, reduceMotion: true, placedCount: 1 }));
    expect(full.getTextContent()).toContain(`You are now a ${RANKS[1]!.name}`);
    expect(full.findByLabel('Open Places to put something in your world')).toBeNull();
    await full.unmount();

    const placed = itemPlaced({ ...state, unseen: [] }, CTX).state;
    const app = await mount(journal(placed, { newIds: placed.unseen, reduceMotion: true }));
    const text = app.getTextContent();
    expect(text).toContain('1 new ring');
    expect(text).toContain('Milestone: First place.');
    expect(text).toContain('+1 ring since you last looked');
    expect(app.findByLabel('Open Places to put something in your world')).toBeNull();
  });

  it('shows no card when nothing is new', async () => {
    const app = await mount(journal({ ...afterFirstMeal(), unseen: [] }, { newIds: [] }));
    expect(app.getTextContent()).not.toContain('since you last looked');
    expect(app.findByLabel(/^Since you last looked/)).toBeNull();
  });

  it('counts the rings up once to show the gain, and not again on coming back from another sheet', async () => {
    vi.useFakeTimers();
    const state = afterFirstMeal();
    const newIds = state.unseen.slice();
    const total = totalRings(state);
    const ringsShown = (app: MountedMobileHarness) =>
      Number(app.findByLabel(/^Steward rank /)!.textContent!.match(/(\d+)rings?/)?.[1]);

    const app = await mount(journal(state, { newIds }));
    // The count starts where it stood before the meal, and the label reads the true figure throughout.
    expect(ringsShown(app)).toBe(0);
    expect(app.findByLabel(new RegExp(`^Steward rank ${RANKS[1]!.name}, ${total} rings\\.`))).not.toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(motion.duration.reveal + 100);
    });
    expect(ringsShown(app)).toBe(total);
    await app.unmount();

    // Back from Milestones: the same news, already shown moving once.
    const again = await mount(journal(state, { newIds }));
    expect(again.getTextContent()).toContain(`You are now a ${RANKS[1]!.name}`);
    expect(ringsShown(again)).toBe(total);
  });

  it('shows the gain in place, without the count moving, when motion is reduced', async () => {
    vi.useFakeTimers();
    const state = afterFirstMeal();
    const app = await mount(journal(state, { newIds: state.unseen.slice(), reduceMotion: true }));
    expect(app.findByLabel(/^Steward rank /)!.textContent).toContain(`${totalRings(state)}rings`);
  });

  it('tells a player with no milestone yet how the first is earned, and stops once one is', async () => {
    const none = await mount(
      React.createElement(MilestonesSheet, {
        visible: true,
        progression: createProgression(WORLD, MONDAY),
        newIds: [],
        onClose: () => undefined,
      }),
    );
    expect(none.getTextContent()).toContain('None earned yet');
    expect(none.getTextContent()).toContain('Your first meal earns the first one.');
    await none.unmount();
    const some = await mount(
      React.createElement(MilestonesSheet, {
        visible: true,
        progression: afterFirstMeal(),
        newIds: [],
        onClose: () => undefined,
      }),
    );
    expect(some.getTextContent()).not.toContain('None earned yet');
  });

  it('flags what a newly reached rank unlocked in the Places sheet', async () => {
    const state = afterFirstMeal();
    const app = await mount(
      React.createElement(PlacesSheet, {
        visible: true,
        progression: state,
        placed: [],
        newIds: state.unseen,
        onClose: () => undefined,
        onPlace: () => undefined,
        onRemove: () => undefined,
      }),
    );
    expect(app.findByLabel(/^New\. Wildflower patch, Planting, unlocked\./)).not.toBeNull();
    expect(app.findByLabel(/^New\. Stone cairn, Structure, unlocked\./)).not.toBeNull();
    expect(app.findAllByLabel(/^New\. /)).toHaveLength(2);
    await app.unmount();

    // A later rank's items are listed ahead of what was already there.
    const warden = { ...state, weeklyRings: 18, unseen: ['rank:4'] };
    const more = await mount(
      React.createElement(PlacesSheet, {
        visible: true,
        progression: warden,
        placed: [],
        newIds: warden.unseen,
        onClose: () => undefined,
        onPlace: () => undefined,
        onRemove: () => undefined,
      }),
    );
    const order = more.findAllByLabel(/^Place .+ in your world$/).map((el) => el.getAttribute('aria-label'));
    expect(order.slice(0, 2)).toEqual(['Place Reed bed in your world', 'Place Jetty in your world']);
    expect(order[2]).toBe('Place Wildflower patch in your world');
    expect(order).toHaveLength(8);
    expect(more.findAllByLabel(/^New\. /)).toHaveLength(2);
    await more.unmount();
    // Seen once, they are not new the next time.
    const later = await mount(
      React.createElement(PlacesSheet, {
        visible: true,
        progression: state,
        placed: [],
        newIds: [],
        onClose: () => undefined,
        onPlace: () => undefined,
        onRemove: () => undefined,
      }),
    );
    expect(later.findAllByLabel(/^New\. /)).toHaveLength(0);
  });

  it('ends the tour on the Journal, and Settings names the tour by what it is', async () => {
    expect(ONBOARDING_STEP_COUNT).toBe(4);
    const tour = await mount(
      React.createElement(OnboardingTour, {
        visible: true,
        step: ONBOARDING_STEP_COUNT - 1,
        onNext: () => undefined,
        onSkip: () => undefined,
      }),
    );
    const text = tour.getTextContent();
    expect(text).toContain('QUICK TOUR · 4/4');
    expect(text).toContain('Keep a journal');
    expect(text).toContain('Nothing you earn is ever taken away.');
    expect(tour.findByLabel('Onboarding step 4 of 4')).not.toBeNull();
    expect(tour.findByLabel('Start playing')).not.toBeNull();
    await tour.unmount();

    const settings = await mount(
      React.createElement(SettingsSheet, {
        visible: true,
        settings: { audioEnabled: true, reduceMotion: false },
        onChange: () => undefined,
        onClose: () => undefined,
        onReplayTour: () => undefined,
        onResetWorld: () => undefined,
      }),
    );
    expect(settings.findByLabel('Replay the Tour')).not.toBeNull();
    // The Journal's field guide is the only thing called a field guide now.
    expect(settings.getTextContent()).not.toMatch(/Field Guide/);
  });
});
