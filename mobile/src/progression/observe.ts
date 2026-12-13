import type { InsightsSnapshot } from '../bridge/messages';
import {
  computeEcosystemHealth,
  extractPondViewModel,
  FLORA_SPECIES_IDS,
  SECONDS_PER_WORLD_DAY,
  toExactCount,
} from '../insights/insightsModel';
import type { WorldObservation } from './types';

/**
 * Read from a world snapshot what the Journal looks at: the same balance score,
 * animal count and forest share the HUD and Insights show the player.
 */
export function observeWorld(snapshot: InsightsSnapshot): WorldObservation {
  const bySpecies = new Map<string, number>();
  for (const stock of snapshot.populations ?? []) {
    if (!stock || typeof stock.speciesId !== 'string' || FLORA_SPECIES_IDS.has(stock.speciesId)) {
      continue;
    }
    const count = typeof stock.count === 'number' && Number.isFinite(stock.count) ? stock.count : 0;
    bySpecies.set(stock.speciesId, (bySpecies.get(stock.speciesId) ?? 0) + count);
  }
  let wildlife = 0;
  const species: string[] = [];
  for (const [id, raw] of bySpecies) {
    const count = toExactCount(raw);
    wildlife += count;
    if (count > 0) species.push(id);
  }

  const land = snapshot.landCover;
  const forest = Number.isFinite(land?.forestArea) ? land.forestArea : (land?.treeArea ?? 0);
  const pond = extractPondViewModel(snapshot.pond);
  const simTime = Number.isFinite(snapshot.simTime) && snapshot.simTime > 0 ? snapshot.simTime : 0;

  return {
    score: computeEcosystemHealth(land, wildlife, species.length).score,
    wildlife,
    forestPct: Math.max(0, Math.min(100, (Number.isFinite(forest) ? forest : 0) * 100)),
    pondStatus: pond.reported ? pond.statusLabel : null,
    species,
    worldDay: Math.floor(simTime / SECONDS_PER_WORLD_DAY),
  };
}
