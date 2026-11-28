/**
 * World → shell insights payload helpers.
 * Keeps populationCounts as the single 1:1 source of truth for Insights UI.
 */

import {
  ALL_SPECIES,
  populationCounts,
  type EcosystemState,
  type GameSession,
  type SpeciesId,
} from '../sim';

export type InsightCallout = {
  id: string;
  at: number;
  text: string;
};

export type WorldInsightsSnapshot = {
  simTime: number;
  populations: { speciesId: SpeciesId; count: number }[];
  landCover: GameSession['state']['landCover'];
  timeSeries: {
    t: number;
    populations: Record<string, number>;
    land: {
      treeArea: number;
      waterArea: number;
      lavaArea: number;
      mountainArea: number;
      forestArea: number;
      grassArea: number;
      dirtArea: number;
    };
  }[];
  callouts: InsightCallout[];
};

/** Map ecosystem stocks via populationCounts (exact integer entity counts for animals). */
export function populationsForInsights(
  sessionOrState: GameSession | EcosystemState,
): { speciesId: SpeciesId; count: number }[] {
  const counts = populationCounts(sessionOrState);
  return ALL_SPECIES.map((speciesId) => ({
    speciesId,
    count: counts[speciesId] ?? 0,
  }));
}

/** Build the world:insights snapshot the RN shell persists into InsightsSheet. */
export function buildWorldInsightsSnapshot(
  session: GameSession,
  callouts: InsightCallout[],
): WorldInsightsSnapshot {
  return {
    simTime: session.simTime,
    populations: populationsForInsights(session),
    landCover: { ...session.state.landCover },
    timeSeries: session.samples.map((s) => ({
      t: s.simTime,
      populations: s.populations,
      land: {
        treeArea: s.landCover.treeArea,
        waterArea: s.landCover.waterArea,
        lavaArea: s.landCover.lavaArea,
        mountainArea: s.landCover.mountainArea,
        forestArea: s.landCover.forestArea,
        grassArea: s.landCover.grassArea,
        dirtArea: s.landCover.dirtArea,
      },
    })),
    callouts: [...callouts],
  };
}
