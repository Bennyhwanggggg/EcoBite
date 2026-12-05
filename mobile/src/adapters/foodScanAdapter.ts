import { randomFoodChips, RandomAttributeProvider } from '../attributes/random';
import { mergeAttributes } from '../attributes/merge';
import { DEFAULT_ATTRIBUTES } from '../attributes/types';
import type { AttributeVector } from '../attributes/types';
import {
  attributesForFoodClass,
  foodClassDisplayName,
  MIN_FOOD_CONFIDENCE,
  UNRECOGNIZED_MEAL_CHIPS,
  unrecognizedMealAttributes,
} from '../foodRecognition/classMap';
import type { ImageRecognition } from '../foodRecognition/recognizeImage';
import type { MealPickResult } from '../foodRecognition/deviceFoodCapture';

export type FoodScanSource = 'sample' | 'camera' | 'library';

export type FoodRecognitionInfo = {
  mode: 'model' | 'fallback' | 'sample';
  label?: string;
  confidence?: number;
  fallbackReason?: 'model_unavailable' | 'low_confidence' | 'inference_failed';
};

export type FoodScanOutcome =
  | {
      status: 'ok';
      attrs: AttributeVector;
      chips: string[];
      source: FoodScanSource;
      uri?: string;
      recognition?: FoodRecognitionInfo;
      message?: string;
    }
  | {
      status: 'permission_denied';
      source: FoodScanSource;
      message: string;
    }
  | {
      status: 'canceled';
      source: FoodScanSource;
    }
  | {
      status: 'error';
      source: FoodScanSource;
      message: string;
    };

export type FoodScanAdapter = {
  scanSample: (seed?: number) => Promise<FoodScanOutcome>;
  captureCamera: (seed?: number) => Promise<FoodScanOutcome>;
  pickFromLibrary: (seed?: number) => Promise<FoodScanOutcome>;
  analyzeUri: (
    uri: unknown,
    source?: FoodScanSource,
    seed?: number,
  ) => Promise<FoodScanOutcome>;
};

export type FoodScanDependencies = {
  delayMs?: number;
  pickImage?: (source: 'camera' | 'library') => Promise<MealPickResult>;
  readImageBytes?: (uri: string) => Promise<Uint8Array | null>;
  recognizeBytes?: (bytes: Uint8Array) => Promise<ImageRecognition>;
};

const ALLOWED_URI_RE = /^(file|content|ph|assets-library|data|ecobite-mock):\/\/?[^\s]+$/i;
const READ_ERROR = 'Could not read that meal photo. Try another photo or run a sample scan.';

export function isValidPhotoUri(uri: unknown): uri is string {
  if (typeof uri !== 'string') return false;
  const trimmed = uri.trim();
  if (trimmed.length < 8 || trimmed.length > 4096) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (/corrupt|invalid|broken|truncated/i.test(trimmed)) return false;
  return ALLOWED_URI_RE.test(trimmed);
}

function buildSampleScanResult(seed: number): FoodScanOutcome {
  const safeSeed = Number.isFinite(seed) ? seed >>> 0 : 0xf00d_a11e;
  const provider = new RandomAttributeProvider('food', safeSeed);
  return {
    status: 'ok',
    attrs: mergeAttributes(DEFAULT_ATTRIBUTES, provider.reroll()),
    chips: randomFoodChips(safeSeed),
    source: 'sample',
    recognition: { mode: 'sample' },
    message: 'Sample meal — no photo was recognized.',
  };
}

function buildRecognizedResult(
  source: FoodScanSource,
  uri: string,
  label: string,
  confidence: number,
): FoodScanOutcome {
  const mapped = attributesForFoodClass(label);
  if (!mapped || confidence < MIN_FOOD_CONFIDENCE) {
    return buildFallbackResult(source, uri, 'low_confidence', label, confidence);
  }
  return {
    status: 'ok',
    attrs: mapped.attrs,
    chips: mapped.chips,
    source,
    uri,
    recognition: { mode: 'model', label, confidence },
  };
}

function buildFallbackResult(
  source: FoodScanSource,
  uri: string | undefined,
  reason: NonNullable<FoodRecognitionInfo['fallbackReason']>,
  label?: string,
  confidence?: number,
): FoodScanOutcome {
  const closest =
    label && confidence !== undefined
      ? ` Closest guess was ${foodClassDisplayName(label)} (${Math.round(confidence * 100)}%).`
      : '';
  const message =
    reason === 'low_confidence'
      ? `This photo was not confidently recognized.${closest} Showing a neutral meal estimate instead.`
      : 'The on-device food model could not run. Showing a neutral meal estimate. The photo was not uploaded.';
  return {
    status: 'ok',
    attrs: unrecognizedMealAttributes(),
    chips: [...UNRECOGNIZED_MEAL_CHIPS],
    source,
    ...(uri ? { uri } : {}),
    recognition: {
      mode: 'fallback',
      fallbackReason: reason,
      ...(label ? { label } : {}),
      ...(confidence !== undefined ? { confidence } : {}),
    },
    message,
  };
}

export function createDefaultFoodScanAdapter(
  options?: FoodScanDependencies,
): FoodScanAdapter {
  const delayMs = Math.max(0, Math.min(2_000, options?.delayMs ?? 120));
  const wait = () =>
    delayMs > 0
      ? new Promise<void>((resolve) => {
          setTimeout(resolve, delayMs);
        })
      : Promise.resolve();

  const pickImage =
    options?.pickImage ??
    (async (source: 'camera' | 'library') => {
      const device = await import('../foodRecognition/deviceFoodCapture');
      return device.captureMealPhoto(source);
    });
  const readImageBytes =
    options?.readImageBytes ??
    (async (uri: string) => {
      const device = await import('../foodRecognition/deviceFoodCapture');
      return device.readMealImageBytes(uri);
    });
  const recognizeBytes =
    options?.recognizeBytes ??
    (async (bytes: Uint8Array) => {
      const recognizer = await import('../foodRecognition/recognizeImage');
      return recognizer.recognizeImageBytes(bytes);
    });

  const analyzeUri: FoodScanAdapter['analyzeUri'] = async (
    uri,
    source = 'library',
    _seed = Date.now(),
  ) => {
    if (!isValidPhotoUri(uri)) {
      return { status: 'error', source, message: READ_ERROR };
    }
    const photoUri = uri.trim();
    await wait();

    let bytes: Uint8Array | null;
    try {
      bytes = await readImageBytes(photoUri);
    } catch {
      return { status: 'error', source, message: READ_ERROR };
    }
    if (!bytes || bytes.byteLength < 16) {
      return { status: 'error', source, message: READ_ERROR };
    }

    let recognition: ImageRecognition;
    try {
      recognition = await recognizeBytes(bytes);
    } catch {
      return buildFallbackResult(source, photoUri, 'inference_failed');
    }

    if (recognition.status === 'recognized') {
      return buildRecognizedResult(source, photoUri, recognition.label, recognition.confidence);
    }
    if (recognition.status === 'unreadable') {
      return { status: 'error', source, message: READ_ERROR };
    }
    if (recognition.status === 'inference_failed') {
      return buildFallbackResult(source, photoUri, 'inference_failed');
    }
    return buildFallbackResult(source, photoUri, 'model_unavailable');
  };

  const captureFrom = async (
    source: 'camera' | 'library',
    seed = Date.now(),
  ): Promise<FoodScanOutcome> => {
    let picked: MealPickResult;
    try {
      picked = await pickImage(source);
    } catch {
      return {
        status: 'error',
        source,
        message: 'Could not open the camera or photo library. Try a Sample Meal Scan.',
      };
    }
    if (picked.status === 'permission_denied') {
      return { status: 'permission_denied', source, message: picked.message };
    }
    if (picked.status === 'canceled') return { status: 'canceled', source };
    if (picked.status === 'error') return { status: 'error', source, message: picked.message };
    return analyzeUri(picked.uri, source, seed);
  };

  return {
    scanSample: async (seed = Date.now()) => {
      await wait();
      return buildSampleScanResult(seed);
    },
    captureCamera: (seed) => captureFrom('camera', seed),
    pickFromLibrary: (seed) => captureFrom('library', seed),
    analyzeUri,
  };
}

export const defaultFoodScanAdapter: FoodScanAdapter = createDefaultFoodScanAdapter();

/**
 * Execute any food scan action without ever throwing or rejecting.
 * Sanitizes attributes into `[0, 1]` and guarantees non-empty chip labels.
 * Photo fallbacks stay on the neutral meal estimate and do not invent foods from the URI.
 */
export async function runFoodScanSafely(
  adapter: FoodScanAdapter,
  source: FoodScanSource,
  options?: { seed?: number; uri?: unknown },
): Promise<FoodScanOutcome> {
  try {
    const seed = Number.isFinite(options?.seed) ? options!.seed! : Date.now();
    let outcome: FoodScanOutcome;
    if (options && 'uri' in options && options.uri !== undefined) {
      outcome = await adapter.analyzeUri(options.uri, source, seed);
    } else if (source === 'camera') {
      outcome = await adapter.captureCamera(seed);
    } else if (source === 'library') {
      outcome = await adapter.pickFromLibrary(seed);
    } else {
      outcome = await adapter.scanSample(seed);
    }

    if (!outcome || typeof outcome !== 'object' || typeof outcome.status !== 'string') {
      return {
        status: 'error',
        source,
        message: 'Meal scan returned an unexpected response. Try a sample scan instead.',
      };
    }

    if (outcome.status === 'ok') {
      const safeAttrs = mergeAttributes(DEFAULT_ATTRIBUTES, outcome.attrs ?? {});
      const safeChips = Array.isArray(outcome.chips)
        ? outcome.chips
            .filter((chip): chip is string => typeof chip === 'string' && chip.trim().length > 0)
            .slice(0, 6)
        : [];
      const recognition = sanitizeRecognition(outcome.recognition);
      const chips =
        safeChips.length > 0
          ? safeChips
          : recognition?.mode === 'model' || recognition?.mode === 'fallback'
            ? [...UNRECOGNIZED_MEAL_CHIPS]
            : randomFoodChips(seed);
      return {
        status: 'ok',
        attrs: safeAttrs,
        chips,
        source,
        ...(typeof outcome.uri === 'string' ? { uri: outcome.uri } : {}),
        ...(recognition ? { recognition } : {}),
        ...(typeof outcome.message === 'string' && outcome.message.trim().length > 0
          ? { message: outcome.message }
          : {}),
      };
    }

    if (outcome.status === 'permission_denied') {
      return {
        status: 'permission_denied',
        source,
        message:
          typeof outcome.message === 'string' && outcome.message.trim().length > 0
            ? outcome.message
            : 'Camera or photo library access is turned off. You can still run a Sample Meal Scan anytime.',
      };
    }

    if (outcome.status === 'canceled') {
      return { status: 'canceled', source };
    }

    return {
      status: 'error',
      source,
      message:
        typeof outcome.message === 'string' && outcome.message.trim().length > 0
          ? outcome.message
          : 'Meal scan could not complete. Try again or run a Sample Meal Scan.',
    };
  } catch {
    return {
      status: 'error',
      source,
      message: 'Meal scan encountered a device error. Try a Sample Meal Scan instead.',
    };
  }
}

function sanitizeRecognition(value: FoodRecognitionInfo | undefined): FoodRecognitionInfo | undefined {
  if (!value || typeof value !== 'object') return undefined;
  if (value.mode !== 'model' && value.mode !== 'fallback' && value.mode !== 'sample') {
    return undefined;
  }
  const confidence =
    typeof value.confidence === 'number' && Number.isFinite(value.confidence)
      ? Math.min(1, Math.max(0, value.confidence))
      : undefined;
  return {
    mode: value.mode,
    ...(typeof value.label === 'string' && value.label.trim().length > 0
      ? { label: value.label }
      : {}),
    ...(confidence !== undefined ? { confidence } : {}),
    ...(value.fallbackReason === 'model_unavailable' ||
    value.fallbackReason === 'low_confidence' ||
    value.fallbackReason === 'inference_failed'
      ? { fallbackReason: value.fallbackReason }
      : {}),
  };
}
