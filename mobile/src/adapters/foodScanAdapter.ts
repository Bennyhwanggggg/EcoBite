import { mergeAttributes } from '../attributes/merge';
import { DEFAULT_ATTRIBUTES } from '../attributes/types';
import type { AttributeVector } from '../attributes/types';
import {
  attributesForFoodClass,
  foodClassDisplayName,
  foodClassProfileId,
  MIN_FOOD_CONFIDENCE,
  UNRECOGNIZED_MEAL_CHIPS,
  unrecognizedMealAttributes,
} from '../foodRecognition/classMap';
import type { ImageRecognition } from '../foodRecognition/recognizeImage';
import type { MealPickResult } from '../foodRecognition/deviceFoodCapture';

export type FoodScanSource = 'camera' | 'library';

export type FoodRecognitionInfo = {
  mode: 'model' | 'fallback';
  label?: string;
  confidence?: number;
  suggestions?: string[];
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
const READ_ERROR = 'Could not read that meal photo. Try another photo or enter the meal by hand.';

export function isValidPhotoUri(uri: unknown): uri is string {
  if (typeof uri !== 'string') return false;
  const trimmed = uri.trim();
  if (trimmed.length < 8 || trimmed.length > 4096) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (/corrupt|invalid|broken|truncated/i.test(trimmed)) return false;
  return ALLOWED_URI_RE.test(trimmed);
}

function buildRecognizedResult(
  source: FoodScanSource,
  uri: string,
  label: string,
  confidence: number,
  suggestions?: string[],
): FoodScanOutcome {
  const mapped = attributesForFoodClass(label);
  if (!mapped || !Number.isFinite(confidence) || confidence < MIN_FOOD_CONFIDENCE) {
    return buildFallbackResult(source, uri, 'low_confidence', { label, confidence, suggestions });
  }
  return {
    status: 'ok',
    attrs: mapped.attrs,
    chips: mapped.chips,
    source,
    uri,
    recognition: { mode: 'model', label, confidence, suggestions },
  };
}

function buildFallbackResult(
  source: FoodScanSource,
  uri: string | undefined,
  reason: NonNullable<FoodRecognitionInfo['fallbackReason']>,
  { label, confidence, suggestions }: Pick<FoodRecognitionInfo, 'label' | 'confidence' | 'suggestions'> = {},
): FoodScanOutcome {
  const closest = label ? ` Closest guess was ${foodClassDisplayName(label)}.` : '';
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
      ...(suggestions ? { suggestions } : {}),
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
      return buildRecognizedResult(source, photoUri, recognition.label, recognition.confidence, recognition.suggestions);
    }
    if (recognition.status === 'uncertain') {
      return buildFallbackResult(source, photoUri, 'low_confidence', recognition);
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
        message: 'Could not open the camera or photo library. You can enter the meal by hand instead.',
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
    captureCamera: (seed) => captureFrom('camera', seed),
    pickFromLibrary: (seed) => captureFrom('library', seed),
    analyzeUri,
  };
}

export const defaultFoodScanAdapter: FoodScanAdapter = createDefaultFoodScanAdapter();

/**
 * Execute any food scan action without ever throwing or rejecting.
 * Sanitizes attributes into `[0, 1]` and guarantees non-empty chip labels.
 * Every result comes from a photo; there is no sample or random meal.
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
    } else {
      outcome = await adapter.pickFromLibrary(seed);
    }

    if (!outcome || typeof outcome !== 'object' || typeof outcome.status !== 'string') {
      return {
        status: 'error',
        source,
        message: 'Meal scan returned an unexpected response. You can enter the meal by hand instead.',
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
      const chips = safeChips.length > 0 ? safeChips : [...UNRECOGNIZED_MEAL_CHIPS];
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
            : 'Camera or photo library access is turned off. You can still enter meals by hand.',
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
          : 'Meal scan could not complete. Try again or enter the meal by hand.',
    };
  } catch {
    return {
      status: 'error',
      source,
      message: 'Meal scan encountered a device error. You can enter the meal by hand instead.',
    };
  }
}

function sanitizeRecognition(value: FoodRecognitionInfo | undefined): FoodRecognitionInfo | undefined {
  if (!value || typeof value !== 'object') return undefined;
  if (value.mode !== 'model' && value.mode !== 'fallback') {
    return undefined;
  }
  const confidence =
    typeof value.confidence === 'number' && Number.isFinite(value.confidence)
      ? Math.min(1, Math.max(0, value.confidence))
      : undefined;
  const suggestions = Array.isArray(value.suggestions)
    ? [...new Set(value.suggestions.filter((id) => typeof id === 'string' && foodClassProfileId(id)))].slice(0, 3)
    : [];
  return {
    mode: value.mode,
    ...(typeof value.label === 'string' && value.label.trim().length > 0
      ? { label: value.label }
      : {}),
    ...(confidence !== undefined ? { confidence } : {}),
    ...(suggestions.length ? { suggestions } : {}),
    ...(value.fallbackReason === 'model_unavailable' ||
    value.fallbackReason === 'low_confidence' ||
    value.fallbackReason === 'inference_failed'
      ? { fallbackReason: value.fallbackReason }
      : {}),
  };
}
