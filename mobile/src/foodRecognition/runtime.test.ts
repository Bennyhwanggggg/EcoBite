import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { FoodModelPlan } from './planTypes';
import { prepareFoodModel, runFoodClassifier, softmaxTop, FOOD_MODEL_MAGIC } from './runtime';

const modelDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../assets/models/food101',
);

function patternInput(): Float32Array {
  const data = new Float32Array(3 * 224 * 224);
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  for (let c = 0; c < 3; c += 1) {
    for (let y = 0; y < 224; y += 1) {
      for (let x = 0; x < 224; x += 1) {
        const pixel = ((x * 13 + y * 7 + c * 17) % 255) / 255;
        data[(c * 224 + y) * 224 + x] = (pixel - mean[c]!) / std[c]!;
      }
    }
  }
  return data;
}

describe('bundled Food-101 runtime', () => {
  it('loads the quantized weight pack and classifies a fixed tensor', async () => {
    const bytes = new Uint8Array(readFileSync(path.join(modelDir, 'food101-mobilenet-v2.bin')));
    const plan = JSON.parse(readFileSync(path.join(modelDir, 'plan.json'), 'utf8')) as FoodModelPlan;
    expect(String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!)).toBe(FOOD_MODEL_MAGIC);
    expect(bytes.byteLength).toBeLessThan(3_000_000);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      'fb0f3f840369e0b8176258c86e6c88ca95d03c315fe1f03067575a8e97b99efb',
    );

    const model = prepareFoodModel(bytes, plan);
    const logits = await runFoodClassifier(model, patternInput());
    const top = softmaxTop(logits, model.labels);
    expect(logits).toHaveLength(101);
    expect(logits.every((value) => Number.isFinite(value))).toBe(true);
    expect(top.label).toBe('macarons');
    expect(top.confidence).toBeCloseTo(0.0508, 3);
  }, 20_000);
});
