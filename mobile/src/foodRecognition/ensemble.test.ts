import { describe, expect, it, vi } from 'vitest';

import labels from './encoderLabels.json';
import { predictMeal, type MealEncoders } from './ensemble';

function similarities(peaks: Partial<Record<string, number>>): number[] {
  return labels.map((label) => peaks[label] ?? 0.01);
}

const crop = new Uint8Array(224 * 224 * 4);

describe('on-device meal ranking', () => {
  it('runs both encoders on the same crop and pools normalized scores across all labels', async () => {
    const score = vi.fn<MealEncoders['score']>()
      .mockResolvedValueOnce(similarities({ mapo_tofu: 0.16, congee: 0.12 }))
      .mockResolvedValueOnce(similarities({ japanese_curry_rice: 0.45, congee: 0.44 }));
    const result = await predictMeal({ score }, crop);
    expect(score.mock.calls.map(([name]) => name)).toEqual(['siglip2', 'tinyclip']);
    expect(score.mock.calls.every(([, pixels]) => pixels === crop)).toBe(true);
    expect(result).toMatchObject({
      status: 'recognized', label: 'mapo_tofu',
      suggestions: ['mapo_tofu', 'japanese_curry_rice', 'congee'],
    });
  });

  it('offers tied dishes for review and keeps non-food classes out of suggestions', async () => {
    const score = async () => similarities({ udon: 0.45, soba: 0.45, _object: 0.44 });
    expect(await predictMeal({ score }, crop)).toEqual({
      status: 'uncertain', suggestions: ['udon', 'soba'],
    });
  });

  it('asks for a choice if the encoders disagree without a majority', async () => {
    const score = vi.fn<MealEncoders['score']>()
      .mockResolvedValueOnce(similarities({ udon: 0.154, soba: 0.15 }))
      .mockResolvedValueOnce(similarities({ ramen: 0.47 }));
    expect(await predictMeal({ score }, crop)).toEqual({
      status: 'uncertain', suggestions: ['udon', 'soba', 'ramen'],
    });
  });

  it('declines non-food and weak matches without asking Food-101 to guess again', async () => {
    for (const peaks of [{ _object: 0.6 }, { ramen: 0.08 }]) {
      const score = async () => similarities(peaks);
      expect(await predictMeal({ score }, crop)).toEqual({ status: 'uncertain', suggestions: [] });
    }
  });

  it('renormalizes a surviving vote and falls back only when neither can run', async () => {
    const score = vi.fn<MealEncoders['score']>()
      .mockRejectedValueOnce(new Error('Unavailable'))
      .mockResolvedValueOnce(similarities({ omurice: 0.5 }))
      .mockResolvedValueOnce(similarities({ ramen: NaN }))
      .mockResolvedValueOnce([1]);
    expect(await predictMeal({ score }, crop)).toMatchObject({ status: 'recognized', label: 'omurice' });
    expect(await predictMeal({ score }, crop)).toBeNull();
  });
});
