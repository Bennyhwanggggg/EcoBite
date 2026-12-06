import { describe, expect, it } from 'vitest';

import { attributesForFoodClass } from '../foodRecognition/classMap';
import type { AttributeVector } from '../attributes/types';
import {
  appendMeal,
  BASELINE_WEIGHT,
  clearMealHistory,
  computeMealImpacts,
  createMealRecord,
  deriveEnvironment,
  deriveEnvironmentAttributes,
  LEGACY_HALF_LIFE_DAYS,
  legacyBaselineFromAttributes,
  legacyFactor,
  MAX_WEIGHTED_MEALS,
  MEAL_HALF_LIFE_DAYS,
  MEAL_HISTORY_LIMIT,
  MEAL_WINDOW_DAYS,
  mealWeight,
  NEUTRAL_ATTRIBUTES,
  removeMeal,
  replaceMealFood,
  sanitizeLegacyBaseline,
  sanitizeMealRecords,
} from './mealModel';
import type { MealDraft, MealRecord } from './types';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 6, 9, 0, 0);
const KEYS = Object.keys(NEUTRAL_ATTRIBUTES) as (keyof AttributeVector)[];

function draftFor(label: string, source: MealDraft['source'] = 'manual'): MealDraft {
  const mapped = attributesForFoodClass(label)!;
  return {
    source,
    match: source === 'photo' ? 'model' : 'picked',
    name: mapped.displayName,
    foods: [label],
    chips: mapped.chips.slice(1),
    attrs: mapped.attrs,
  };
}

function meal(label: string, at: number): MealRecord {
  return createMealRecord(draftFor(label), at);
}

describe('meal history → environment attributes', () => {
  it('is the neutral balanced world when there is no history', () => {
    const env = deriveEnvironment([], NOW);
    expect(env.attributes).toEqual(NEUTRAL_ATTRIBUTES);
    expect(env.mealCount).toBe(0);
    expect(env.mealShare).toBe(0);
    expect(env.legacyShare).toBe(0);
  });

  it('moves one fresh meal a third of the way from neutral (baseline counts as two meals)', () => {
    const steak = meal('steak', NOW);
    const attrs = deriveEnvironmentAttributes([steak], NOW);
    for (const key of KEYS) {
      const expected =
        (BASELINE_WEIGHT * NEUTRAL_ATTRIBUTES[key] + steak.attrs[key]) / (BASELINE_WEIGHT + 1);
      expect(attrs[key]).toBeCloseTo(expected, 10);
    }
    expect(attrs.landIntensity).toBeGreaterThan(NEUTRAL_ATTRIBUTES.landIntensity);
    expect(attrs.recovery).toBeLessThan(NEUTRAL_ATTRIBUTES.recovery);
  });

  it('halves a meal every half-life and drops it after the window', () => {
    expect(mealWeight({ at: NOW }, NOW)).toBe(1);
    expect(mealWeight({ at: NOW - MEAL_HALF_LIFE_DAYS * DAY }, NOW)).toBeCloseTo(0.5, 10);
    expect(mealWeight({ at: NOW - 2 * MEAL_HALF_LIFE_DAYS * DAY }, NOW)).toBeCloseTo(0.25, 10);
    expect(mealWeight({ at: NOW - MEAL_WINDOW_DAYS * DAY }, NOW)).toBeGreaterThan(0);
    expect(mealWeight({ at: NOW - (MEAL_WINDOW_DAYS + 0.01) * DAY }, NOW)).toBe(0);
    // A meal stamped in the future (clock rollback) never counts more than a fresh one.
    expect(mealWeight({ at: NOW + DAY }, NOW)).toBe(1);
  });

  it('weights a newer meal more than an older one', () => {
    const oldSteakNewSalad = deriveEnvironmentAttributes(
      [meal('steak', NOW - 6 * DAY), meal('greek_salad', NOW)],
      NOW,
    );
    const oldSaladNewSteak = deriveEnvironmentAttributes(
      [meal('greek_salad', NOW - 6 * DAY), meal('steak', NOW)],
      NOW,
    );
    expect(oldSteakNewSalad.recovery).toBeGreaterThan(oldSaladNewSteak.recovery);
    expect(oldSteakNewSalad.landIntensity).toBeLessThan(oldSaladNewSteak.landIntensity);
  });

  it('eases back to neutral as the history goes stale', () => {
    const history = [meal('steak', NOW), meal('hamburger', NOW)];
    const distance = (attrs: AttributeVector) =>
      Math.max(...KEYS.map((key) => Math.abs(attrs[key] - NEUTRAL_ATTRIBUTES[key])));
    const fresh = distance(deriveEnvironmentAttributes(history, NOW));
    const weekLater = distance(deriveEnvironmentAttributes(history, NOW + 7 * DAY));
    const monthLater = distance(deriveEnvironmentAttributes(history, NOW + 30 * DAY));
    expect(fresh).toBeGreaterThan(weekLater);
    expect(weekLater).toBeGreaterThan(0);
    expect(monthLater).toBe(0);
  });

  it('counts at most the newest MAX_WEIGHTED_MEALS meals', () => {
    const many: MealRecord[] = [];
    for (let i = 0; i < MAX_WEIGHTED_MEALS + 10; i += 1) {
      many.push(meal(i < 10 ? 'steak' : 'greek_salad', NOW - (MAX_WEIGHTED_MEALS + 10 - i) * 60_000));
    }
    const env = deriveEnvironment(many, NOW);
    expect(env.mealCount).toBe(MAX_WEIGHTED_MEALS);
    const saladsOnly = deriveEnvironment(many.slice(10), NOW);
    expect(env.attributes).toEqual(saladsOnly.attributes);
  });

  it('stays finite and inside [0, 1] for hostile attribute values', () => {
    const hostile = createMealRecord(
      {
        source: 'photo',
        match: 'model',
        name: 'Glitch',
        foods: [],
        chips: [],
        attrs: {
          landIntensity: Number.NaN,
          waterDemand: Number.POSITIVE_INFINITY,
          trophicPressure: -4,
          pollution: 9,
          recovery: 0.5,
          energy: 0.5,
        },
      },
      NOW,
    );
    expect(hostile.attrs.landIntensity).toBe(NEUTRAL_ATTRIBUTES.landIntensity);
    expect(hostile.attrs.waterDemand).toBe(NEUTRAL_ATTRIBUTES.waterDemand);
    expect(hostile.attrs.trophicPressure).toBe(0);
    expect(hostile.attrs.pollution).toBe(1);
    const attrs = deriveEnvironmentAttributes([hostile], NOW);
    for (const key of KEYS) {
      expect(Number.isFinite(attrs[key])).toBe(true);
      expect(attrs[key]).toBeGreaterThanOrEqual(0);
      expect(attrs[key]).toBeLessThanOrEqual(1);
    }
    expect(deriveEnvironmentAttributes([hostile], Number.NaN)).toBeTruthy();
  });
});

describe('per-meal impact', () => {
  it('reports how each meal moved the world when it was logged', () => {
    const salad = meal('greek_salad', NOW - 2 * 3_600_000);
    const steak = meal('steak', NOW - 3_600_000);
    const impacts = computeMealImpacts([steak, salad]);

    const saladImpact = impacts.get(salad.id)!;
    const steakImpact = impacts.get(steak.id)!;
    expect(saladImpact.attributeDelta.recovery).toBeGreaterThan(0);
    expect(saladImpact.attributeDelta.landIntensity).toBeLessThan(0);
    expect(steakImpact.attributeDelta.landIntensity).toBeGreaterThan(0);
    expect(steakImpact.attributeDelta.trophicPressure).toBeGreaterThan(0);

    const saladLand = saladImpact.badges.find((b) => b.id === 'land')!;
    expect(saladLand.deltaPct).toBeLessThan(0);
    expect(saladLand.favorable).toBe(true);
    const steakLand = steakImpact.badges.find((b) => b.id === 'land')!;
    expect(steakLand.deltaPct).toBeGreaterThan(0);
    expect(steakLand.favorable).toBe(false);
    const steakBio = steakImpact.badges.find((b) => b.id === 'biodiversity')!;
    expect(steakBio.deltaPct).toBeLessThan(0);
    expect(steakBio.favorable).toBe(false);
  });

  it('shows no badges for a neutral estimate on a neutral world', () => {
    const neutral = createMealRecord(
      {
        source: 'manual',
        match: 'neutral',
        name: 'mystery stew',
        foods: [],
        chips: [],
        attrs: { ...NEUTRAL_ATTRIBUTES },
      },
      NOW,
    );
    const impact = computeMealImpacts([neutral]).get(neutral.id)!;
    expect(impact.badges).toEqual([]);
    expect(deriveEnvironmentAttributes([neutral], NOW)).toEqual(NEUTRAL_ATTRIBUTES);
  });
});

describe('meal records', () => {
  it('appends, corrects, removes, and clears without mutating the input', () => {
    const first = meal('pizza', NOW - 1000);
    const history = appendMeal([], first);
    const second = meal('sushi', NOW);
    const two = appendMeal(history, second);
    expect(history).toHaveLength(1);
    expect(two.map((m) => m.name)).toEqual(['Pizza', 'Sushi']);

    const salad = attributesForFoodClass('greek_salad')!;
    const corrected = replaceMealFood(two, first.id, {
      name: salad.displayName,
      foods: ['greek_salad'],
      chips: salad.chips.slice(1),
      attrs: salad.attrs,
      match: 'picked',
    });
    const fixed = corrected.find((m) => m.id === first.id)!;
    expect(fixed.name).toBe('Greek Salad');
    expect(fixed.foods).toEqual(['greek_salad']);
    expect(fixed.at).toBe(first.at);
    expect(fixed.source).toBe(first.source);
    expect(fixed.match).toBe('picked');
    expect(fixed.attrs).toEqual(salad.attrs);
    expect(two.find((m) => m.id === first.id)!.name).toBe('Pizza');

    // A meal typed in the player's own words keeps its name; only what it counts as changes.
    const typed = createMealRecord(
      { ...draftFor('pizza'), name: 'friday treat', note: 'friday treat', match: 'neutral', foods: [] },
      NOW + 1,
    );
    const typedFixed = replaceMealFood([typed], typed.id, {
      name: salad.displayName,
      foods: ['greek_salad'],
      chips: [],
      attrs: salad.attrs,
      match: 'picked',
    })[0]!;
    expect(typedFixed.name).toBe('friday treat');
    expect(typedFixed.foods).toEqual(['greek_salad']);
    expect(typedFixed.match).toBe('picked');

    expect(removeMeal(corrected, second.id).map((m) => m.id)).toEqual([first.id]);
    expect(clearMealHistory()).toEqual([]);
  });

  it('caps the stored history at the newest records', () => {
    let history: MealRecord[] = [];
    for (let i = 0; i < MEAL_HISTORY_LIMIT + 15; i += 1) {
      history = appendMeal(history, meal('ramen', NOW - (MEAL_HISTORY_LIMIT + 15 - i) * 1000));
    }
    expect(history).toHaveLength(MEAL_HISTORY_LIMIT);
    expect(history[history.length - 1]!.at).toBe(NOW - 1000);
    expect(new Set(history.map((m) => m.id)).size).toBe(MEAL_HISTORY_LIMIT);
  });

  it('cleans names, notes, chips, and confidence when stamping a record', () => {
    const record = createMealRecord(
      {
        source: 'manual',
        match: 'text',
        name: '  Lentil\u0000 soup\n\n ',
        note: 'x'.repeat(500),
        foods: ['lentils', 'lentils', '', 'beans', 'rice', 'tofu', 'fish'],
        chips: ['Legumes', 'Legumes', '   ', 'A', 'B', 'C', 'D'],
        confidence: 7,
        attrs: { ...NEUTRAL_ATTRIBUTES },
      },
      NOW,
    );
    expect(record.name).toBe('Lentil soup');
    expect(Array.from(record.note ?? '').length).toBe(120);
    expect(record.foods).toEqual(['lentils', 'beans', 'rice', 'tofu']);
    expect(record.chips).toEqual(['Legumes', 'A', 'B', 'C']);
    expect(record.confidence).toBe(1);
    expect(record.at).toBe(NOW);
  });

  it('sanitizes persisted records and never throws on junk', () => {
    const good = meal('pizza', NOW - 5000);
    const cleaned = sanitizeMealRecords(
      [
        null,
        42,
        'meal',
        { at: 'yesterday' },
        { ...good },
        { ...good },
        { id: 'future', at: NOW + 10 * DAY, name: 'Time traveller', source: 'photo', attrs: {} },
        { id: '__proto__', at: NOW - 1, name: 5, source: 'telepathy', match: 'vibes', attrs: 'no' },
      ],
      NOW,
    );
    expect(cleaned).toHaveLength(4);
    expect(new Set(cleaned.map((m) => m.id)).size).toBe(4);
    for (const record of cleaned) {
      expect(record.at).toBeLessThanOrEqual(NOW);
      expect(['photo', 'manual']).toContain(record.source);
      expect(['model', 'picked', 'text', 'neutral']).toContain(record.match);
      expect(record.name.length).toBeGreaterThan(0);
      for (const key of KEYS) {
        expect(record.attrs[key]).toBeGreaterThanOrEqual(0);
        expect(record.attrs[key]).toBeLessThanOrEqual(1);
      }
    }
    expect(sanitizeMealRecords('nope', NOW)).toEqual([]);
    expect(sanitizeMealRecords(undefined, NOW)).toEqual([]);
  });
});

describe('carried-over world from before meal history', () => {
  const legacyAttrs: AttributeVector = {
    landIntensity: 0.7,
    waterDemand: 0.55,
    trophicPressure: 0.5,
    pollution: 0.4,
    recovery: 0.2,
    energy: 0.6,
  };

  it('keeps the world exactly where it was on the day of the upgrade', () => {
    const legacy = legacyBaselineFromAttributes(legacyAttrs, NOW)!;
    expect(legacyFactor(legacy, NOW)).toBe(1);
    const env = deriveEnvironment([], NOW, legacy);
    for (const key of KEYS) expect(env.attributes[key]).toBeCloseTo(legacyAttrs[key], 10);
    expect(env.legacyShare).toBe(1);
  });

  it('fades toward neutral with its half-life and then disappears', () => {
    const legacy = legacyBaselineFromAttributes(legacyAttrs, NOW)!;
    const half = deriveEnvironmentAttributes([], NOW + LEGACY_HALF_LIFE_DAYS * DAY, legacy);
    for (const key of KEYS) {
      expect(half[key]).toBeCloseTo((legacyAttrs[key] + NEUTRAL_ATTRIBUTES[key]) / 2, 10);
    }
    expect(deriveEnvironmentAttributes([], NOW + 60 * DAY, legacy)).toEqual(NEUTRAL_ATTRIBUTES);
    expect(sanitizeLegacyBaseline(legacy, NOW + 60 * DAY)).toBeNull();
    expect(sanitizeLegacyBaseline(legacy, NOW + DAY)).toEqual(legacy);
  });

  it('lets logged meals take over from the carried-over world', () => {
    const legacy = legacyBaselineFromAttributes(legacyAttrs, NOW)!;
    const salads = [0, 1, 2, 3, 4, 5].map((i) => meal('greek_salad', NOW + i * 3_600_000));
    const env = deriveEnvironment(salads, NOW + 6 * 3_600_000, legacy);
    expect(env.attributes.recovery).toBeGreaterThan(legacyAttrs.recovery);
    expect(env.attributes.landIntensity).toBeLessThan(legacyAttrs.landIntensity);
    expect(env.legacyShare).toBeLessThan(0.3);
    expect(env.mealShare).toBeGreaterThan(0.7);
  });

  it('carries nothing over when the old world already matched neutral', () => {
    expect(legacyBaselineFromAttributes({ ...NEUTRAL_ATTRIBUTES }, NOW)).toBeNull();
    expect(sanitizeLegacyBaseline({ attributes: 'x' }, NOW)).toBeNull();
    expect(sanitizeLegacyBaseline(null, NOW)).toBeNull();
  });
});
