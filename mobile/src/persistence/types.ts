import type { DietShares } from '../attributes/types';
import type {
  GameSessionSnapshot,
  InsightCallout,
  InsightsSnapshot,
  TimeSeriesSample,
} from '../bridge/messages';

export type AppSettings = {
  audioEnabled: boolean;
  reduceMotion: boolean;
};

export type ShellSave = {
  version: 1;
  onboardingComplete: boolean;
  tourStep: number;
  settings: AppSettings;
  diet: DietShares;
  session: GameSessionSnapshot | null;
  insightsHistory: TimeSeriesSample[];
  callouts: InsightCallout[];
  lastInsights: InsightsSnapshot | null;
  savedAt: number;
};

export const DEFAULT_SETTINGS: AppSettings = {
  audioEnabled: true,
  reduceMotion: false,
};
