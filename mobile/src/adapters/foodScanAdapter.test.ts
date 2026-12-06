import { describe, expect, it, vi } from 'vitest';

import { attributesForFoodClass, unrecognizedMealAttributes } from '../foodRecognition/classMap';
import {
  createDefaultFoodScanAdapter,
  isValidPhotoUri,
  runFoodScanSafely,
} from './foodScanAdapter';

const JPEG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

function photoAdapter(recognize: (bytes: Uint8Array) => Promise<
  | { status: 'recognized'; label: string; confidence: number }
  | { status: 'unreadable' }
  | { status: 'model_unavailable' }
  | { status: 'inference_failed' }
>) {
  return createDefaultFoodScanAdapter({
    delayMs: 0,
    readImageBytes: async () => JPEG_BYTES,
    recognizeBytes: recognize,
  });
}

describe('on-device food scan adapter', () => {
  it('rejects unreadable URIs without calling recognition', async () => {
    const recognizeBytes = vi.fn();
    const adapter = createDefaultFoodScanAdapter({
      delayMs: 0,
      recognizeBytes,
      readImageBytes: async () => JPEG_BYTES,
    });
    expect(isValidPhotoUri('corrupt://meal.jpg')).toBe(false);
    const outcome = await adapter.analyzeUri('corrupt://meal.jpg', 'library', 7);
    expect(outcome.status).toBe('error');
    expect(recognizeBytes).not.toHaveBeenCalled();
  });

  it('maps a confident class from image bytes, not from the URI', async () => {
    const seen: Uint8Array[] = [];
    const adapter = photoAdapter(async (bytes) => {
      seen.push(bytes);
      return { status: 'recognized', label: 'pizza', confidence: 0.86 };
    });
    const outcome = await adapter.analyzeUri('file:///plates/pizza-a.jpg', 'camera', 1);
    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok') return;
    expect(seen[0]).toBe(JPEG_BYTES);
    expect(outcome.chips).toEqual(attributesForFoodClass('pizza')?.chips);
    expect(outcome.attrs).toEqual(attributesForFoodClass('pizza')?.attrs);
    expect(outcome.recognition).toMatchObject({ mode: 'model', label: 'pizza' });
    expect(outcome.uri).toBe('file:///plates/pizza-a.jpg');
  });

  it('uses the same neutral fallback for different URIs when the model fails', async () => {
    const adapter = photoAdapter(async () => ({ status: 'model_unavailable' }));
    const first = await adapter.analyzeUri('file:///meals/one.jpg', 'library', 11);
    const second = await adapter.analyzeUri('file:///meals/two-completely-different.jpg', 'camera', 99);
    expect(first.status).toBe('ok');
    expect(second.status).toBe('ok');
    if (first.status !== 'ok' || second.status !== 'ok') return;
    expect(first.attrs).toEqual(unrecognizedMealAttributes());
    expect(second.attrs).toEqual(first.attrs);
    expect(second.chips).toEqual(first.chips);
    expect(first.chips).toEqual(['Unrecognized meal']);
    expect(first.recognition?.mode).toBe('fallback');
    expect(first.recognition?.fallbackReason).toBe('model_unavailable');
    expect(first.attrs).not.toEqual(attributesForFoodClass('hamburger')?.attrs);
  });

  it('does not treat a low-confidence class as a recognized meal', async () => {
    const adapter = photoAdapter(async () => ({
      status: 'recognized',
      label: 'pizza',
      confidence: 0.12,
    }));
    const outcome = await adapter.analyzeUri('file:///meals/blur.jpg', 'library', 3);
    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok') return;
    expect(outcome.recognition).toMatchObject({
      mode: 'fallback',
      fallbackReason: 'low_confidence',
      label: 'pizza',
    });
    expect(outcome.chips).toEqual(['Unrecognized meal']);
    expect(outcome.attrs).toEqual(unrecognizedMealAttributes());
    expect(outcome.message).toContain('not confidently recognized');
  });

  it('returns a read error when the bytes cannot be decoded', async () => {
    const adapter = photoAdapter(async () => ({ status: 'unreadable' }));
    const missing = await adapter.analyzeUri('file:///meals/gone.jpg', 'library');
    expect(missing.status).toBe('error');

    const empty = createDefaultFoodScanAdapter({
      delayMs: 0,
      readImageBytes: async () => null,
      recognizeBytes: async () => {
        throw new Error('should not run');
      },
    });
    const unread = await empty.analyzeUri('file:///meals/empty.jpg', 'camera');
    expect(unread.status).toBe('error');
  });

  it('falls back when inference throws instead of hashing the URI', async () => {
    const adapter = createDefaultFoodScanAdapter({
      delayMs: 0,
      readImageBytes: async () => JPEG_BYTES,
      recognizeBytes: async () => {
        throw new Error('runtime failed');
      },
    });
    const outcome = await runFoodScanSafely(adapter, 'library', {
      uri: 'file:///meals/crash.jpg',
      seed: 123,
    });
    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok') return;
    expect(outcome.recognition?.fallbackReason).toBe('inference_failed');
    expect(outcome.attrs).toEqual(unrecognizedMealAttributes());
  });

  it('keeps camera permission and cancel handling', async () => {
    const denied = createDefaultFoodScanAdapter({
      delayMs: 0,
      pickImage: async () => ({ status: 'permission_denied', message: 'Camera access was denied.' }),
    });
    expect(await denied.captureCamera()).toEqual({
      status: 'permission_denied',
      source: 'camera',
      message: 'Camera access was denied.',
    });

    const canceled = createDefaultFoodScanAdapter({
      delayMs: 0,
      pickImage: async () => ({ status: 'canceled' }),
    });
    expect(await canceled.pickFromLibrary()).toEqual({ status: 'canceled', source: 'library' });
  });

  it('has no sample or random meal path', async () => {
    const recognizeBytes = vi.fn();
    const pickImage = vi.fn(async () => ({ status: 'canceled' as const }));
    const adapter = createDefaultFoodScanAdapter({ delayMs: 0, recognizeBytes, pickImage });
    expect(Object.keys(adapter).sort()).toEqual(['analyzeUri', 'captureCamera', 'pickFromLibrary']);

    // An unknown source can only reach the photo library picker, never an invented meal.
    const outcome = await runFoodScanSafely(adapter, 'sample' as never);
    expect(outcome).toEqual({ status: 'canceled', source: 'sample' });
    expect(pickImage).toHaveBeenCalledWith('library');
    expect(recognizeBytes).not.toHaveBeenCalled();
  });

  it('labels a result with no chips as unrecognized instead of inventing foods', async () => {
    const adapter = createDefaultFoodScanAdapter({ delayMs: 0 });
    const outcome = await runFoodScanSafely(
      {
        ...adapter,
        pickFromLibrary: async () => ({
          status: 'ok',
          source: 'library',
          chips: [],
          attrs: unrecognizedMealAttributes(),
        }),
      },
      'library',
    );
    expect(outcome.status).toBe('ok');
    if (outcome.status !== 'ok') return;
    expect(outcome.chips).toEqual(['Unrecognized meal']);
  });
});
