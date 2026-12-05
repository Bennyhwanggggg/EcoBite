import { decode as decodeJpeg } from 'jpeg-js';

import { rgbaToModelInput } from './preprocess';
import { loadBundledFoodModel } from './modelBundle';
import { runFoodClassifier, softmaxTop } from './runtime';

export type ImageRecognition =
  | { status: 'recognized'; label: string; confidence: number }
  | { status: 'unreadable' }
  | { status: 'model_unavailable' }
  | { status: 'inference_failed' };

/**
 * Classify JPEG bytes with the bundled Food-101 MobileNetV2.
 * Callers must pass image bytes. The URI string is never used as a feature.
 */
export async function recognizeImageBytes(bytes: Uint8Array): Promise<ImageRecognition> {
  let input: Float32Array;
  try {
    const decoded = decodeJpeg(bytes, {
      useTArray: true,
      formatAsRGBA: true,
      maxResolutionInMP: 4,
    });
    if (!decoded || decoded.width < 8 || decoded.height < 8 || !decoded.data) {
      return { status: 'unreadable' };
    }
    input = rgbaToModelInput(decoded.data, decoded.width, decoded.height);
  } catch {
    return { status: 'unreadable' };
  }

  let model;
  try {
    model = await loadBundledFoodModel();
  } catch {
    return { status: 'model_unavailable' };
  }

  try {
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
