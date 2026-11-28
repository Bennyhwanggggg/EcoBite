import type { AttributeVector } from '../attributes/types';
import type { InsightCallout, LandCover, PopulationStock } from '../bridge/messages';

const RATE_LIMIT_MS = 12_000;

/** Merge shell + world callouts by id; keep chronological order, cap at 20. */
export function mergeCallouts(
  existing: InsightCallout[],
  incoming: InsightCallout[],
): InsightCallout[] {
  const byId = new Map<string, InsightCallout>();
  for (const c of existing) byId.set(c.id, c);
  for (const c of incoming) byId.set(c.id, c);
  return [...byId.values()].sort((a, b) => a.at - b.at).slice(-20);
}

export type CalloutContext = {
  prevAttrs: AttributeVector | null;
  nextAttrs: AttributeVector;
  populations: PopulationStock[];
  landCover: LandCover;
  simTime: number;
  recent: InsightCallout[];
};

/** Rate-limited plain-language explanations for major attribute / land swings. */
export function maybeBuildCallout(ctx: CalloutContext): InsightCallout | null {
  const last = ctx.recent[ctx.recent.length - 1];
  if (last && ctx.simTime - last.at < RATE_LIMIT_MS / 1000) {
    return null;
  }

  const { prevAttrs, nextAttrs, landCover, populations, simTime } = ctx;
  if (!prevAttrs) return null;

  const deltas: { key: keyof AttributeVector; delta: number }[] = (
    Object.keys(nextAttrs) as (keyof AttributeVector)[]
  ).map((key) => ({ key, delta: nextAttrs[key] - prevAttrs[key] }));

  deltas.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const top = deltas[0];
  if (!top || Math.abs(top.delta) < 0.12) {
    if (landCover.lavaArea > 0.28) {
      return {
        id: `lava-${Math.floor(simTime)}`,
        at: simTime,
        text: 'Lava scars are spreading — pollution and extractive pressure are stressing habitat.',
      };
    }
    const rabbits = populations.find((p) => p.speciesId === 'rabbit')?.count ?? 0;
    const wolves = populations.find((p) => p.speciesId === 'wolf')?.count ?? 0;
    if (rabbits > 30 && wolves < 8) {
      return {
        id: `prey-${Math.floor(simTime)}`,
        at: simTime,
        text: 'Herbivores are booming while predators stay low — plants may thin next.',
      };
    }
    return null;
  }

  const textByKey: Record<keyof AttributeVector, (up: boolean) => string> = {
    landIntensity: (up) =>
      up
        ? 'Pasture and cropland demand rose — forest cover is likely to shrink.'
        : 'Land pressure eased — forests and meadows can reclaim ground.',
    waterDemand: (up) =>
      up
        ? 'Water demand climbed — lakes may shrink under stress.'
        : 'Water demand fell — shorelines and fish habitat can recover.',
    trophicPressure: (up) =>
      up
        ? 'Hunting and livestock pressure increased — predator–prey balance is shifting.'
        : 'Trophic pressure eased — food-web links can restabilize.',
    pollution: (up) =>
      up
        ? 'Pollution rose — flowers fade and lava scars can expand.'
        : 'Pollution dropped — clearer water and denser blooms follow.',
    recovery: (up) =>
      up
        ? 'Recovery bias rose — plants and canopy are primed to rebound.'
        : 'Recovery slowed — the biosphere needs more plant-forward choices.',
    energy: (up) =>
      up
        ? 'Activity energy rose — wellness framing nudges recovery upward.'
        : 'Energy dipped — the world responds more slowly for now.',
  };

  return {
    id: `${top.key}-${Math.floor(simTime * 10)}`,
    at: simTime,
    text: textByKey[top.key](top.delta > 0),
  };
}

export function deriveLandCover(attrs: AttributeVector): LandCover {
  const forest = clamp01(0.45 * attrs.recovery - 0.25 * attrs.landIntensity);
  const lava = clamp01(0.05 + attrs.pollution * 0.45);
  const water = clamp01(0.22 + attrs.waterDemand * 0.15 - attrs.pollution * 0.1);
  const flower = clamp01(0.12 + attrs.recovery * 0.25 - attrs.pollution * 0.2);
  const dirt = clamp01(0.15 + attrs.landIntensity * 0.35);
  const tree = forest * 0.85;
  const sum = forest + lava + water + flower + dirt + tree * 0.15;
  const scale = sum > 0 ? 1 / sum : 1;
  return {
    forestArea: forest * scale,
    treeArea: tree * scale,
    waterArea: water * scale,
    dirtArea: dirt * scale,
    lavaArea: lava * scale,
    flowerArea: flower * scale,
  };
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}
