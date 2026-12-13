import type { LegacyBaseline, MealRecord } from '../meals/types';
import { RANKS } from './catalog';
import {
  advance,
  createProgression,
  mealLogged,
  rankIndex,
  totalRings,
  worldObserved,
} from './progressionModel';
import type { ProgressionState, WorldIdentity, WorldObservation } from './types';

export type CreditInput = {
  world: WorldIdentity;
  /** The saved meal history, in any order. */
  meals: readonly MealRecord[];
  legacyBaseline: LegacyBaseline | null;
  /** The world as it was last seen, when the save holds a reading. */
  observation: WorldObservation | null;
  /** Whole days the world has existed. */
  worldDay: number;
};

export type CreditSummary = {
  meals: number;
  steadyWeeks: number;
  worldDay: number;
  milestones: number;
  rings: number;
  rankName: string;
};

/**
 * Build a journal for a player who has history from before the Journal existed.
 *
 * The saved meals are replayed through the same rules, each at the time it was
 * logged, so the player holds exactly what they would have earned from them:
 * milestones, steady weeks and the weekly goals meals can finish. The world adds
 * its age and whatever it shows now. What the save cannot show (which days the
 * world was lively, past recoveries) is not invented and starts counting now.
 *
 * Everything granted here is marked as credited and nothing is left flagged as
 * new, so the player gets one line about it and no celebration.
 */
export function creditFromHistory(
  input: CreditInput,
  nowMs: number = Date.now(),
): { state: ProgressionState; summary: CreditSummary | null } {
  const now = Number.isFinite(nowMs) && nowMs > 0 ? nowMs : Date.now();
  const ordered = [...input.meals].filter((meal) => meal.at <= now).sort((a, b) => a.at - b.at);
  const legacyBaseline = input.legacyBaseline;

  let state = createProgression(input.world, ordered[0]?.at ?? now);
  ordered.forEach((meal, index) => {
    state = mealLogged(
      state,
      meal,
      { nowMs: meal.at, meals: ordered.slice(0, index + 1), legacyBaseline },
      { credited: true },
    ).state;
  });

  const context = { nowMs: now, meals: ordered, legacyBaseline };
  state = advance(state, context, { credited: true }).state;

  const worldDay = Number.isFinite(input.worldDay) ? Math.max(0, Math.floor(input.worldDay)) : 0;
  state = { ...state, worldRecord: { ...state.worldRecord, worldDay } };
  if (input.observation) {
    // What the save last showed of the world. Reading it is not the player opening their world.
    state = worldObserved(state, { ...input.observation, worldDay }, context, {
      credited: true,
      visit: false,
    }).state;
  } else {
    state = advance(state, context, { credited: true }).state;
  }
  state = { ...state, startedAt: now, unseen: [] };

  const milestones = Object.keys(state.milestones).length;
  const hasHistory = ordered.length > 0 || milestones > 0;
  return {
    state,
    summary: hasHistory
      ? {
          meals: state.lifetime.meals,
          steadyWeeks: state.lifetime.steadyWeeks,
          worldDay,
          milestones,
          rings: totalRings(state),
          rankName: RANKS[rankIndex(state)]!.name,
        }
      : null,
  };
}
