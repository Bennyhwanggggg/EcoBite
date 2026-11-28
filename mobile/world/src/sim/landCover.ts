import type { AttributeVector } from '../attributes/types';
import type { LandCover } from './types';

export const DEFAULT_LAND_COVER: LandCover = {
  mountainArea: 0.1,
  forestArea: 0.26,
  grassArea: 0.24,
  waterArea: 0.18,
  lavaArea: 0.04,
  dirtArea: 0.18,
  treeArea: 0.22,
  flowerArea: 0.12,
};

/** Attribute-driven land-cover targets (analytic helper; live sessions compute exact tile cover). */
export function landCoverTargets(attrs: AttributeVector): LandCover {
  const mountain = 0.1;
  const forest = clamp01(0.36 - attrs.landIntensity * 0.28 + attrs.recovery * 0.22 - attrs.pollution * 0.14);
  const water = clamp01(0.2 - attrs.waterDemand * 0.1 + attrs.recovery * 0.06 - attrs.pollution * 0.08);
  const lava = clamp01(0.03 + attrs.pollution * 0.26 + attrs.landIntensity * 0.07 - attrs.recovery * 0.05);
  const flower = clamp01(0.16 + attrs.recovery * 0.2 - attrs.pollution * 0.25 - attrs.landIntensity * 0.08);
  const pasture = clamp01(0.14 + attrs.recovery * 0.1 - attrs.pollution * 0.1);
  const grass = flower + pasture;
  const dirt = clamp01(0.14 + attrs.landIntensity * 0.34 + attrs.pollution * 0.1 - attrs.recovery * 0.14);
  const tree = clamp01(forest * 0.85 + attrs.recovery * 0.05);

  return normalizeCover({
    mountainArea: mountain,
    forestArea: forest,
    grassArea: grass,
    waterArea: water,
    lavaArea: lava,
    dirtArea: dirt,
    treeArea: tree,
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
    mountainArea: approach(current.mountainArea, target.mountainArea, rate * 0.5, dt),
    forestArea: approach(current.forestArea, target.forestArea, rate, dt),
    grassArea: approach(current.grassArea, target.grassArea, rate, dt),
    waterArea: approach(current.waterArea, target.waterArea, rate, dt),
    lavaArea: approach(current.lavaArea, target.lavaArea, lavaRate, dt),
    dirtArea: approach(current.dirtArea, target.dirtArea, rate, dt),
    treeArea: approach(current.treeArea, target.treeArea, rate * 0.8, dt),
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

/** Keep cover channels in [0, 1] and unit-sum across the 6 primary land-cover partitions. */
function normalizeCover(cover: LandCover): LandCover {
  const mainSum =
    cover.mountainArea +
    cover.forestArea +
    cover.grassArea +
    cover.waterArea +
    cover.lavaArea +
    cover.dirtArea;

  if (mainSum <= 0) return { ...DEFAULT_LAND_COVER };

  const scale = 1 / mainSum;
  const grassScaled = cover.grassArea * scale;
  return {
    mountainArea: cover.mountainArea * scale,
    forestArea: cover.forestArea * scale,
    grassArea: grassScaled,
    waterArea: cover.waterArea * scale,
    lavaArea: cover.lavaArea * scale,
    dirtArea: cover.dirtArea * scale,
    treeArea: clamp01(cover.treeArea),
    flowerArea: Math.min(grassScaled, clamp01(cover.flowerArea * scale)),
  };
}
