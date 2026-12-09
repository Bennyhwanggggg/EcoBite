import type {
  GameSessionSnapshot,
  InsightCallout,
  InsightsSnapshot,
  TimeSeriesSample,
} from '../bridge/messages';
import type { EventLog } from '../events/eventLog';
import type { LegacyBaseline, MealRecord } from '../meals/types';

export type AppSettings = {
  audioEnabled: boolean;
  reduceMotion: boolean;
};

/** Shell save schema. Version 3 replaced the diet shares with a meal history. */
export const SHELL_SAVE_VERSION = 3;

export type ShellSave = {
  version: typeof SHELL_SAVE_VERSION;
  onboardingComplete: boolean;
  tourStep: number;
  settings: AppSettings;
  /** Logged meals, oldest first. The only input to the environment attributes. */
  meals: MealRecord[];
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
