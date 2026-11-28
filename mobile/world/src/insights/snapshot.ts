/**
 * World → shell insights payload helpers.
 * Keeps populationCounts as the single stock source for Insights UI.
 */

import {
  ALL_SPECIES,
  populationCounts,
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
    };
  }[];
  callouts: InsightCallout[];
};

/** Map ecosystem stocks via populationCounts (not a parallel visual placeholder). */
export function populationsForInsights(
  state: GameSession['state'],
): { speciesId: SpeciesId; count: number }[] {
  const counts = populationCounts(state);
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
    populations: populationsForInsights(session.state),
    landCover: { ...session.state.landCover },
    timeSeries: session.samples.map((s) => ({
      t: s.simTime,
      populations: s.populations,
      land: {
        treeArea: s.landCover.treeArea,
        waterArea: s.landCover.waterArea,
        lavaArea: s.landCover.lavaArea,
      },
    })),
    callouts: [...callouts],
  };
}
