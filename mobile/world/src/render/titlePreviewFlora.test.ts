import { describe, expect, it } from 'vitest';

import type { FloraSeason } from '../flora';
import { createSession } from '../sim';
import {
  createFloraSystem,
  showcaseFloraSeason,
  type FloraDrawnParts,
} from './floraSystem';
import { createTerrainField } from './terrain';

const SEASONS: readonly FloraSeason[] = ['spring', 'summer', 'autumn', 'winter'];
const PART_KEYS = ['structure', 'foliage', 'blossom', 'fruit'] as const;

/** A tree drawn with its trunk and no crown. */
function isBareTree(parts: FloraDrawnParts): boolean {
  return parts.nearCap && parts.hasCrown && !parts.foliage;
}

function countParts(drawn: readonly FloraDrawnParts[]): number {
  let total = 0;
  for (const parts of drawn) {
    for (const key of PART_KEYS) {
      if (parts[key]) total += 1;
    }
  }
  return total;
}

describe('title preview flora', () => {
  it('draws the season of the world, and the spring after it while the world is in winter', () => {
    expect(SEASONS.map(showcaseFloraSeason)).toEqual(['spring', 'summer', 'autumn', 'spring']);
  });

  it('draws every plant part Play draws and no bare tree, in every season, at no more cost', () => {
    const session = createSession(20261128);
    const terrain = createTerrainField(session.worldSeed, session.state.terrain);
    // Every stand in bloom and in fruit, so each part a season can drop is asked for.
    const stands = session.state.floraStands.map((stand) => ({
      ...stand,
      growth: 1,
      health: 1,
      flowering: 0.8,
      fruiting: 0.8,
    }));
    const drawnIn = (season: FloraSeason): FloraDrawnParts[] => {
      const flora = createFloraSystem({
        seed: session.worldSeed,
        terrain,
        enableGlobalBiosphere: true,
      });
      flora.syncStands(stands, { season, immediate: true });
      const drawn = flora.getDrawnParts();
      flora.dispose();
      return drawn;
    };
    const playBySeason = new Map(SEASONS.map((season) => [season, drawnIn(season)]));

    for (const season of SEASONS) {
      const play = playBySeason.get(season)!;
      const preview = drawnIn(showcaseFloraSeason(season));
      const previewById = new Map(preview.map((parts) => [parts.id, parts]));

      expect(preview.length, season).toBe(play.length);
      expect(preview.filter(isBareTree), season).toEqual([]);
      for (const inPlay of play) {
        const inPreview = previewById.get(inPlay.id)!;
        for (const key of PART_KEYS) {
          if (inPlay[key]) {
            expect(inPreview[key], `${season} ${inPlay.id} ${key}`).toBe(true);
          }
        }
      }

      const costliestPlay = Math.max(...SEASONS.map((s) => countParts(playBySeason.get(s)!)));
      expect(countParts(preview), season).toBeLessThanOrEqual(costliestPlay);
    }

    // Play does shed its deciduous crowns in winter, which is what the preview must not show.
    expect(playBySeason.get('winter')!.filter(isBareTree).length).toBeGreaterThan(50);
  });
});
