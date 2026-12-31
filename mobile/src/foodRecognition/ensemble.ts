import labels from './encoderLabels.json';
import { MIN_FOOD_CONFIDENCE } from './classMap';

// Each encoder has its own cosine range. Normalize over the same vocabulary
// before pooling, with more weight on SigLIP 2's finer dish distinctions.
const ENCODERS = {
  siglip2: { scale: 100, weight: 0.8, floor: 0.10 },
  tinyclip: { scale: 80, weight: 0.2, floor: 0.36 },
} as const;

type Encoder = keyof typeof ENCODERS;
export type MealEncoders = {
  score(model: Encoder, rgba: Uint8Array): Promise<number[]>;
};

export type MealPrediction =
  | { status: 'recognized'; label: string; confidence: number; suggestions?: string[] }
  | { status: 'uncertain'; suggestions: string[] };

/** A missing encoder gets no vote. A real rejection must survive the fallback path. */
export async function predictMeal(
  encoders: MealEncoders,
  rgba: Uint8Array,
): Promise<MealPrediction | null> {
  const pooled = new Float64Array(labels.length);
  let totalWeight = 0;
  let primary: { scores: number[]; floor: number } | undefined;
  const votes = new Set<number>();

  // Limit peak working memory while the world is still rendering.
  for (const model of Object.keys(ENCODERS) as Encoder[]) {
    let scores: number[];
    try {
      scores = await encoders.score(model, rgba);
    } catch {
      continue;
    }
    if (
      !Array.isArray(scores) || scores.length !== labels.length ||
      !scores.every((score) => Number.isFinite(score) && Math.abs(score) <= 1.0001)
    ) {
      continue;
    }

    const { scale, weight, floor } = ENCODERS[model];
    primary ??= { scores, floor };
    const max = Math.max(...scores);
    votes.add(scores.indexOf(max));
    const exp = scores.map((score) => Math.exp((score - max) * scale));
    const sum = exp.reduce((acc, value) => acc + value, 0);
    exp.forEach((value, i) => { pooled[i] += weight * value / sum; });
    totalWeight += weight;
  }

  if (!primary) return null;
  const ranked = labels.map((label, index) => ({
    index, label, score: pooled[index]! / totalWeight,
  })).sort((a, b) => b.score - a.score);
  const best = ranked[0]!;
  if (best.label.startsWith('_') || primary.scores[best.index]! < primary.floor) {
    return { status: 'uncertain', suggestions: [] };
  }
  const suggestions = ranked.slice(0, 3)
    .map(({ label }) => label)
    .filter((label) => !label.startsWith('_'));
  // Relative support is only used for ranking and deciding when to ask.
  const minimum = votes.size > 1 ? 0.5 : MIN_FOOD_CONFIDENCE;
  if (best.score < minimum || best.score - ranked[1]!.score < 0.08) {
    return { status: 'uncertain', suggestions };
  }
  return { status: 'recognized', label: best.label, confidence: best.score, suggestions };
}
