import type { LegacyBaseline, MealRecord } from '../meals/types';
import type { DayKey } from './calendar';

export const PROGRESSION_VERSION = 1;

export type GoalId =
  | 'steady-week'
  | 'friendly-plates'
  | 'wide-menu'
  | 'full-days'
  | 'lively-days'
  | 'green-days'
  | 'field-visits'
  | 'turn-the-tide';

/** The world a journal's world-bound record belongs to. */
export type WorldIdentity = {
  seed: number;
  createdAt: number;
};

export type SpeciesRecord = {
  /** Day the species was first recorded in this world. */
  first: DayKey;
  /** Days the player visited and found it present. */
  days: number;
  /** Last day counted in `days`. */
  last: DayKey;
  /** When the player first tapped one in the world. */
  spottedAt?: number;
};

export type EarnedMilestone = {
  at: number;
  /** Filled in from history that predates the journal, not earned in front of the player. */
  credited?: true;
};

export type ProgressionState = {
  version: typeof PROGRESSION_VERSION;
  world: WorldIdentity;
  startedAt: number;
  /** Carries across a world reset: what the player has done. */
  lifetime: {
    /** Meals logged and kept. Removing a meal takes it back out. */
    meals: number;
    photoMeals: number;
    manualMeals: number;
    friendlyMeals: number;
    /** Distinct food ids logged, oldest first. */
    foods: string[];
    /** Days with at least one meal logged. */
    logDays: number;
    lastLogAt: number | null;
    steadyWeeks: number;
    /** Days the meal history as a whole was lighter than the balanced baseline. */
    lighterDays: number;
    lastLighterDay: DayKey | null;
    goalsDone: number;
    goalsOffered: number;
    /** Days the world was opened. */
    visitDays: number;
    lastVisitDay: DayKey | null;
    /** Items the player has placed in a world, counting ones since removed. */
    placed: number;
    /** A planting of theirs has been seen at full size. */
    fullGrown: boolean;
    /** Visitors have been seen at one of their places. */
    visitorsSeen: boolean;
  };
  week: {
    /** The Monday that starts this week. */
    key: DayKey;
    /** The goal in the world slot. Fixed for the week once the world has been seen. */
    worldGoal: GoalId;
    /** Balance score the first time the world was seen this week. */
    startBalance: number | null;
    /** Most the balance has been seen above `startBalance` this week, in whole points. */
    bestGain: number;
    visitDays: DayKey[];
    /** Days this week the world was seen feeding at least a balanced plate's animals. */
    livelyDays: DayKey[];
    /** Days this week the forest was seen holding its ground. */
    greenDays: DayKey[];
    /** Goals already finished and rewarded this week. */
    done: GoalId[];
  };
  /** Belongs to one world. A reset starts it again. */
  worldRecord: {
    /** A meal has been logged in this world, so what the world does is the player's doing. */
    mealsLogged: boolean;
    /** Whole days the world has existed, as last seen. */
    worldDay: number;
    /** Days the world was seen with at least `LIVELY_ANIMALS` alive. */
    livelyDays: number;
    lastLivelyDay: DayKey | null;
    /** Days the world was seen with at least `TEEMING_ANIMALS` alive. */
    teemingDays: number;
    lastTeemingDay: DayKey | null;
    /** The world has been seen thinned out and has not yet been seen lively again. */
    wasThin: boolean;
    recovered: boolean;
    /** The pond has been seen low on oxygen and has not yet been seen clear. */
    pondWasLow: boolean;
    pondCleared: boolean;
    /** Most animals seen alive at once. */
    peakWildlife: number;
    species: Record<string, SpeciesRecord>;
  };
  milestones: Record<string, EarnedMilestone>;
  /** Rings from weekly goals. Milestone rings are worked out from `milestones`. */
  weeklyRings: number;
  /** Earned since the Journal was last opened. */
  unseen: string[];
};

/** What the meal-driven reducers need besides the journal itself. */
export type ProgressContext = {
  nowMs: number;
  meals: readonly MealRecord[];
  legacyBaseline: LegacyBaseline | null;
};

/** One reading of the world, taken while the player has it open. */
export type WorldObservation = {
  /** Balance score, 0 to 100. */
  score: number;
  /** Null when the world did not report its pond. */
  pondStatus: 'Oxygenated' | 'Low O₂ Watch' | 'Hypoxia Risk' | null;
  /** Animals alive. */
  wildlife: number;
  /** Forest cover of the home patch, 0 to 100. */
  forestPct: number;
  /** Ids of the animal species present. */
  species: readonly string[];
  /** Whole days the world has existed. */
  worldDay: number;
};

/** What the journal reads from one placed item. */
export type PlacedReading = {
  kind: string;
  growth: number;
  visitors: number;
};

export type Earned =
  | { kind: 'milestone'; id: string; rings: number }
  | { kind: 'goal'; id: GoalId; rings: number }
  | { kind: 'rank'; rank: number }
  | { kind: 'week-closed'; week: DayKey; done: number; offered: number }
  | { kind: 'welcome-back'; daysAway: number };

export type ProgressResult = {
  state: ProgressionState;
  earned: Earned[];
};
