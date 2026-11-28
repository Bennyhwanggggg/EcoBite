import type { AttributeVector } from '../attributes/types';
import type { LandCover } from './types';

export const DEFAULT_LAND_COVER: LandCover = {
  forestArea: 0.32,
  treeArea: 0.28,
  waterArea: 0.18,
  dirtArea: 0.22,
  lavaArea: 0.04,
  flowerArea: 0.16,
};

/** Attribute-driven land-cover targets (PRD cascades). */
export function landCoverTargets(attrs: AttributeVector): LandCover {
  const forest = clamp01(0.45 - attrs.landIntensity * 0.35 + attrs.recovery * 0.25 - attrs.pollution * 0.15);
  const water = clamp01(0.22 - attrs.waterDemand * 0.12 + attrs.recovery * 0.08 - attrs.pollution * 0.1);
  const lava = clamp01(0.03 + attrs.pollution * 0.28 + attrs.landIntensity * 0.08 - attrs.recovery * 0.05);
  const flower = clamp01(0.2 + attrs.recovery * 0.25 - attrs.pollution * 0.3 - attrs.landIntensity * 0.1);
  const dirt = clamp01(0.15 + attrs.landIntensity * 0.4 + attrs.pollution * 0.1 - attrs.recovery * 0.15);
  const tree = clamp01(forest * 0.85 + attrs.recovery * 0.05);

  return normalizeCover({
    forestArea: forest,
    treeArea: tree,
    waterArea: water,
    dirtArea: dirt,
    lavaArea: lava,
    flowerArea: flower,
  });
}

/** Soft-integrate cover toward targets (lava expands faster under pollution). */
export function integrateLandCover(
  current: LandCover,
  attrs: AttributeVector,
  dt: number,
): LandCover {
  const target = landCoverTargets(attrs);
  const rate = 0.12 + attrs.energy * 0.05;
  const lavaRate = rate + attrs.pollution * 0.15;

  const next: LandCover = {
    forestArea: approach(current.forestArea, target.forestArea, rate, dt),
    treeArea: approach(current.treeArea, target.treeArea, rate * 0.8, dt),
    waterArea: approach(current.waterArea, target.waterArea, rate, dt),
    dirtArea: approach(current.dirtArea, target.dirtArea, rate, dt),
    lavaArea: approach(current.lavaArea, target.lavaArea, lavaRate, dt),
    flowerArea: approach(current.flowerArea, target.flowerArea, rate, dt),
  };

  return normalizeCover(next);
}

function approach(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/** Keep cover channels in [0,1] and roughly unit-sum for the main biomes. */
function normalizeCover(cover: LandCover): LandCover {
  const mainSum =
    cover.forestArea +
    cover.waterArea +
    cover.dirtArea +
    cover.lavaArea +
    cover.flowerArea;

  if (mainSum <= 0) return { ...DEFAULT_LAND_COVER };

  const scale = 1 / mainSum;
  return {
    forestArea: cover.forestArea * scale,
    waterArea: cover.waterArea * scale,
    dirtArea: cover.dirtArea * scale,
    lavaArea: cover.lavaArea * scale,
    flowerArea: cover.flowerArea * scale,
    treeArea: clamp01(cover.treeArea),
  };
}
