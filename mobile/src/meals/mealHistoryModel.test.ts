import { describe, expect, it } from 'vitest';

import { buildManualMealDraft } from './foodCatalog';
import {
  buildEnvironmentSummary,
  buildMealHistoryRows,
  formatMealTime,
} from './mealHistoryModel';
import { createMealRecord, legacyBaselineFromAttributes, NEUTRAL_ATTRIBUTES } from './mealModel';
import { mealDraftFromScan } from './scanMeal';
import { attributesForFoodClass, unrecognizedMealAttributes } from '../foodRecognition/classMap';

const DAY = 86_400_000;
// Local-time anchor so the labels do not depend on the machine's time zone.
const NOW = new Date(2026, 11, 6, 19, 42, 0).getTime();

describe('meal time labels', () => {
  it('formats today, yesterday, earlier this year, and earlier years', () => {
    expect(formatMealTime(NOW, NOW)).toBe('Today, 7:42 PM');
    expect(formatMealTime(new Date(2026, 11, 6, 0, 5).getTime(), NOW)).toBe('Today, 12:05 AM');
    expect(formatMealTime(new Date(2026, 11, 5, 12, 10).getTime(), NOW)).toBe(
      'Yesterday, 12:10 PM',
    );
    expect(formatMealTime(new Date(2026, 10, 28, 8, 0).getTime(), NOW)).toBe('Sat 28 Nov, 8:00 AM');
    expect(formatMealTime(new Date(2025, 0, 3, 18, 30).getTime(), NOW)).toBe(
      'Fri 3 Jan 2025, 6:30 PM',
    );
    expect(formatMealTime(Number.NaN, NOW)).toBe('Today, 7:42 PM');
  });
});

describe('meal history rows', () => {
  const salmon = attributesForFoodClass('grilled_salmon')!;
  const scan = createMealRecord(
    mealDraftFromScan({
      status: 'ok',
      source: 'camera',
      attrs: salmon.attrs,
      chips: salmon.chips,
      recognition: { mode: 'model', label: 'grilled_salmon', confidence: 0.81 },
    }),
    NOW - 2 * DAY,
  );
  const typed = createMealRecord(
    buildManualMealDraft({ text: 'beef burger and fries' })!,
    NOW - 3_600_000,
  );
  const unknown = createMealRecord(buildManualMealDraft({ text: 'mystery midnight special' })!, NOW);

  it('lists newest first with time, source, what it counted as, and its effect', () => {
    const rows = buildMealHistoryRows([scan, typed, unknown], null, NOW);
    expect(rows.map((r) => r.name)).toEqual([
      'mystery midnight special',
      'beef burger and fries',
      'Grilled Salmon',
    ]);

    const [unknownRow, typedRow, scanRow] = rows;
    expect(scanRow!.sourceLabel).toBe('Photo scan');
    expect(scanRow!.countedAs).toBeNull();
    expect(scanRow!.chips).toContain('Fish');
    expect(scanRow!.impactBadges.length).toBeGreaterThan(0);
    expect(scanRow!.weightPct).toBe(63);

    expect(typedRow!.sourceLabel).toBe('Manual entry');
    expect(typedRow!.countedAs).toBe('Hamburger + French Fries');
    expect(typedRow!.timeLabel).toBe('Today, 6:42 PM');
    const land = typedRow!.impactBadges.find((b) => b.id === 'land')!;
    expect(land.deltaPct).toBeGreaterThan(0);
    expect(land.favorable).toBe(false);
    expect(typedRow!.accessibilityLabel).toContain('Land Use up');
    expect(typedRow!.accessibilityLabel).toContain('worse for your world');

    expect(unknownRow!.isNeutralEstimate).toBe(true);
    expect(unknownRow!.countedAs).toBe('a neutral estimate');
    expect(unknownRow!.weightPct).toBe(100);
  });

  it('marks meals that have left the window', () => {
    const old = createMealRecord(buildManualMealDraft({ text: 'pizza' })!, NOW - 20 * DAY);
    const [row] = buildMealHistoryRows([old], null, NOW);
    expect(row!.weightPct).toBe(0);
  });
});

describe('environment summary', () => {
  it('explains the neutral world when there are no meals', () => {
    const summary = buildEnvironmentSummary([], null, NOW);
    expect(summary.countedMeals).toBe(0);
    expect(summary.caption).toContain('No meals yet');
    expect(summary.legacyNote).toBeNull();
    expect(summary.badges.map((b) => b.id)).toEqual(['land', 'water', 'biodiversity', 'lava']);
  });

  it('counts recent meals and says when history has gone stale', () => {
    const fresh = createMealRecord(buildManualMealDraft({ text: 'lentil soup' })!, NOW - DAY);
    expect(buildEnvironmentSummary([fresh], null, NOW).caption).toContain('From 1 meal in the last 14 days');
    const stale = createMealRecord(buildManualMealDraft({ text: 'lentil soup' })!, NOW - 30 * DAY);
    expect(buildEnvironmentSummary([stale], null, NOW).caption).toContain('eased back');
  });

  it('notes a carried-over world until it has faded', () => {
    const legacy = legacyBaselineFromAttributes(
      { ...NEUTRAL_ATTRIBUTES, landIntensity: 0.8, recovery: 0.1 },
      NOW,
    );
    expect(buildEnvironmentSummary([], legacy, NOW).legacyNote).toContain('about 100%');
    expect(buildEnvironmentSummary([], legacy, NOW + 40 * DAY).legacyNote).toBeNull();
  });
});

describe('scan → meal draft', () => {
  it('logs an unrecognized photo as a neutral estimate', () => {
    const draft = mealDraftFromScan({
      status: 'ok',
      source: 'library',
      attrs: unrecognizedMealAttributes(),
      chips: ['Unrecognized meal'],
      recognition: { mode: 'fallback', fallbackReason: 'low_confidence', label: 'pizza', confidence: 0.1 },
    });
    expect(draft).toMatchObject({
      source: 'photo',
      match: 'neutral',
      name: 'Unrecognized meal',
      foods: [],
      confidence: 0.1,
    });
  });

  it('keeps the recognized class as the food id', () => {
    const pizza = attributesForFoodClass('pizza')!;
    const draft = mealDraftFromScan({
      status: 'ok',
      source: 'camera',
      attrs: pizza.attrs,
      chips: pizza.chips,
      recognition: { mode: 'model', label: 'pizza', confidence: 0.9 },
    });
    expect(draft).toMatchObject({ source: 'photo', match: 'model', name: 'Pizza', foods: ['pizza'] });
    expect(draft.chips).not.toContain('Pizza');
    expect(draft.attrs).toEqual(pizza.attrs);
  });

  it('accepts a custom adapter result without recognition details', () => {
    const draft = mealDraftFromScan({
      status: 'ok',
      source: 'library',
      attrs: { ...NEUTRAL_ATTRIBUTES, recovery: 0.7 },
      chips: ['Fish', 'Leafy greens'],
    });
    expect(draft).toMatchObject({ match: 'model', name: 'Fish', foods: [], chips: ['Leafy greens'] });
  });
});
