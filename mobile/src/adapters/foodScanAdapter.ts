import {
  createRng,
  RandomAttributeProvider,
  randomFoodChips,
} from '../attributes/random';
import type { AttributeVector } from '../attributes/types';
import { mergeAttributes } from '../attributes/merge';
import { DEFAULT_ATTRIBUTES } from '../attributes/types';

export type FoodScanSource = 'sample' | 'camera' | 'library';

export type FoodScanOutcome =
  | {
      status: 'ok';
      attrs: AttributeVector;
      chips: string[];
      source: FoodScanSource;
      uri?: string;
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

const ALLOWED_URI_RE = /^(file|content|ph|assets-library|data|ecobite-mock):\/\/?[^\s]+$/i;

export function isValidPhotoUri(uri: unknown): uri is string {
  if (typeof uri !== 'string') return false;
  const trimmed = uri.trim();
  if (trimmed.length < 8 || trimmed.length > 2048) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (/corrupt|invalid|broken|truncated/i.test(trimmed)) return false;
  return ALLOWED_URI_RE.test(trimmed);
}

function hashStringToSeed(text: string, fallbackSeed: number): number {
  let hash = (fallbackSeed >>> 0) ^ 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function buildSimulatedScanResult(
  seed: number,
  source: FoodScanSource,
  uri?: string,
): FoodScanOutcome {
  const safeSeed = Number.isFinite(seed) ? seed >>> 0 : 0xf00d_a11e;
  const provider = new RandomAttributeProvider('food', safeSeed);
  const rawAttrs = mergeAttributes(DEFAULT_ATTRIBUTES, provider.reroll());
  const chips = randomFoodChips(safeSeed);
  return {
    status: 'ok',
    attrs: rawAttrs,
    chips,
    source,
    ...(uri ? { uri } : {}),
  };
}

export function createDefaultFoodScanAdapter(options?: {
  delayMs?: number;
}): FoodScanAdapter {
  const delayMs = Math.max(0, Math.min(2_000, options?.delayMs ?? 120));
  const wait = () =>
    delayMs > 0
      ? new Promise<void>((resolve) => {
          setTimeout(resolve, delayMs);
        })
      : Promise.resolve();

  const analyzeUri: FoodScanAdapter['analyzeUri'] = async (
    uri,
    source = 'library',
    seed = Date.now(),
  ) => {
    if (!isValidPhotoUri(uri)) {
      return {
        status: 'error',
        source,
        message:
          'Could not read that meal photo. Try another photo or run a sample scan.',
      };
    }
    await wait();
    const resolvedSeed = hashStringToSeed(uri.trim(), seed);
    return buildSimulatedScanResult(resolvedSeed, source, uri.trim());
  };

  return {
    scanSample: async (seed = Date.now()) => {
      await wait();
      return buildSimulatedScanResult(seed, 'sample');
    },
    captureCamera: async (seed = Date.now()) => {
      const rng = createRng(seed);
      const mockUri = `ecobite-mock://camera/meal-${Math.floor(rng() * 1_000_000)}.jpg`;
      return analyzeUri(mockUri, 'camera', seed);
    },
    pickFromLibrary: async (seed = Date.now()) => {
      const rng = createRng(seed ^ 0x55aa_1234);
      const mockUri = `ecobite-mock://library/plate-${Math.floor(rng() * 1_000_000)}.jpg`;
      return analyzeUri(mockUri, 'library', seed);
    },
    analyzeUri,
  };
}

export const defaultFoodScanAdapter: FoodScanAdapter =
  createDefaultFoodScanAdapter();

/**
 * Execute any food scan action without ever throwing or rejecting.
 * Sanitizes attributes into `[0, 1]` and guarantees non-empty chip labels.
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
            .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
            .slice(0, 6)
        : [];
      return {
        status: 'ok',
        attrs: safeAttrs,
        chips: safeChips.length > 0 ? safeChips : randomFoodChips(seed),
        source,
        ...(typeof outcome.uri === 'string' ? { uri: outcome.uri } : {}),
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
