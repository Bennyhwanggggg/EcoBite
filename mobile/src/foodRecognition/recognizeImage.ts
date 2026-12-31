import { decode as decodeJpeg } from 'jpeg-js';

import { requireOptionalNativeModule } from 'expo';
import { predictMeal, type MealEncoders, type MealPrediction } from './ensemble';
import { FOOD_MODEL_INPUT, mealCrop, rgbaToModelInput } from './preprocess';
import { loadBundledFoodModel } from './modelBundle';
import { runFoodClassifier, softmaxTop } from './runtime';

export type ImageRecognition =
  | MealPrediction
  | { status: 'unreadable' }
  | { status: 'model_unavailable' }
  | { status: 'inference_failed' };

/** All classifiers see the same pixels. Only their scores leave the native module. */
export async function recognizeImageBytes(bytes: Uint8Array): Promise<ImageRecognition> {
  let crop: Uint8Array;
  try {
    const decoded = decodeJpeg(bytes, {
      useTArray: true,
      formatAsRGBA: true,
      maxResolutionInMP: 4,
    });
    if (!decoded || decoded.width < 8 || decoded.height < 8 || !decoded.data) {
      return { status: 'unreadable' };
    }
    crop = mealCrop(decoded.data, decoded.width, decoded.height);
  } catch {
    return { status: 'unreadable' };
  }

  const encoders = requireOptionalNativeModule<MealEncoders>('EcoBiteMealRecognition');
  if (encoders) {
    const prediction = await predictMeal(encoders, crop);
    if (prediction) return prediction;
  }

  // Expo Go and older native builds still support the bundled Food-101 model.
  let model;
  try {
    model = await loadBundledFoodModel();
  } catch {
    return { status: 'model_unavailable' };
  }

  try {
    const input = rgbaToModelInput(crop, FOOD_MODEL_INPUT, FOOD_MODEL_INPUT);
    const logits = await runFoodClassifier(model, input, { yieldToEventLoop: true });
    if (logits.some((value) => !Number.isFinite(value))) {
      return { status: 'inference_failed' };
    }
    const top = softmaxTop(logits, model.labels);
    return { status: 'recognized', label: top.label, confidence: top.confidence };
  } catch {
    return { status: 'inference_failed' };
  }
}
