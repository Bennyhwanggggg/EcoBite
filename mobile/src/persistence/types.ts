import type {
  GameSessionSnapshot,
  InsightCallout,
  InsightsSnapshot,
  TimeSeriesSample,
} from '../bridge/messages';
import type { EventLog } from '../events/eventLog';
import type { LegacyBaseline, MealRecord } from '../meals/types';
import type { Workout } from '../activity/workouts';

export type AppSettings = {
  audioEnabled: boolean;
  reduceMotion: boolean;
};

/** Shell save schema. Version 3 replaced the diet shares with a meal history. */
export const SHELL_SAVE_VERSION = 3;

/** Seed of the first environment on a device. Only a reset draws another. */
export const DEFAULT_WORLD_SEED = 20261128;

/**
 * The environment of one game instance. Written when the instance starts and
 * never changed until the player resets; the world is rebuilt from `seed`.
 */
export type EnvironmentRecord = {
  seed: number;
  createdAt: number;
};

export type ShellSave = {
  version: typeof SHELL_SAVE_VERSION;
  environment: EnvironmentRecord;
  onboardingComplete: boolean;
  tourStep: number;
  settings: AppSettings;
  /** Logged meals, oldest first. The only input to the environment attributes. */
  meals: MealRecord[];
  workouts?: Workout[];
  /** World carried over from a save made before meal history. Fades out. */
  legacyBaseline: LegacyBaseline | null;
  session: GameSessionSnapshot | null;
  insightsHistory: TimeSeriesSample[];
  callouts: InsightCallout[];
  lastInsights: InsightsSnapshot | null;
  /** Event history behind the top-bar notification bell. */
  eventLog: EventLog;
  savedAt: number;
};

export const DEFAULT_SETTINGS: AppSettings = {
  audioEnabled: true,
  reduceMotion: false,
};
