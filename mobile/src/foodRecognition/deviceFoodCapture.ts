import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

import { FOOD_MODEL_INPUT } from './preprocess';

export type MealPickResult =
  | { status: 'ok'; uri: string; width?: number; height?: number; release?: () => void }
  | { status: 'canceled' }
  | { status: 'permission_denied'; message: string }
  | { status: 'error'; message: string };

const CAMERA_DENIED = 'Enable camera access in Settings, or choose a photo from your library.';
const PICK_FAILED = 'Try opening the camera or photo library again.';

export async function captureMealPhoto(source: 'camera' | 'library'): Promise<MealPickResult> {
  try {
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        return { status: 'permission_denied', message: CAMERA_DENIED };
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
        cameraType: ImagePicker.CameraType.back,
      });
      return pickResult(result, 'camera');
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
      allowsEditing: false,
    });
    return pickResult(result, 'library');
  } catch {
    return { status: 'error', message: PICK_FAILED };
  }
}

/**
 * Resize on device to the model's 256→224 center crop, then return JPEG bytes.
 * Falls back to the original file only when it is small enough to decode safely.
 */
export async function readMealImageBytes(uri: string): Promise<Uint8Array | null> {
  if (uri.startsWith('data:')) return decodeDataUri(uri);
  try {
    const prepared = await resizeToModelJpeg(uri);
    try {
      return await readFile(prepared);
    } finally {
      deleteCachedPhoto(prepared);
    }
  } catch {
    try {
      const original = await readFile(uri);
      if (!original || original.byteLength < 16 || original.byteLength > 1_500_000) return null;
      return original;
    } catch {
      return null;
    }
  }
}

function pickResult(
  result: ImagePicker.ImagePickerResult,
  source: 'camera' | 'library',
): MealPickResult {
  if (result.canceled) return { status: 'canceled' };
  const asset = result.assets?.[0];
  if (!asset?.uri) {
    return {
      status: 'error',
      message:
        source === 'camera'
          ? 'The camera did not return a photo. Try again or enter the meal by hand.'
          : 'That photo could not be opened. Try another one or enter the meal by hand.',
    };
  }
  return {
    status: 'ok',
    uri: asset.uri,
    release: () => deleteCachedPhoto(asset.uri),
    ...(typeof asset.width === 'number' ? { width: asset.width } : {}),
    ...(typeof asset.height === 'number' ? { height: asset.height } : {}),
  };
}

/** Only remove copies that Expo created inside our own cache. */
function deleteCachedPhoto(uri: string): void {
  try {
    const cache = `${Paths.cache.uri.replace(/\/$/, '')}/`;
    if (uri.startsWith(cache)) new File(uri).delete();
  } catch {
    // A missing or OS-evicted cache file needs no further cleanup.
  }
}

async function resizeToModelJpeg(uri: string): Promise<string> {
  // Decode with a size cap so a 12MP camera photo is never fully expanded in memory.
  const loaded = await ImageManipulator.manipulate(uri, {
    maxWidth: 1600,
    maxHeight: 1600,
  }).renderAsync();
  const shortSide = 256;
  const scale = shortSide / Math.min(loaded.width, loaded.height);
  const resizedW = Math.max(FOOD_MODEL_INPUT, Math.round(loaded.width * scale));
  const resizedH = Math.max(FOOD_MODEL_INPUT, Math.round(loaded.height * scale));
  const originX = Math.max(0, Math.floor((resizedW - FOOD_MODEL_INPUT) / 2));
  const originY = Math.max(0, Math.floor((resizedH - FOOD_MODEL_INPUT) / 2));
  const rendered = await ImageManipulator.manipulate(loaded)
    .resize({ width: resizedW, height: resizedH })
    .crop({
      originX,
      originY,
      width: FOOD_MODEL_INPUT,
      height: FOOD_MODEL_INPUT,
    })
    .renderAsync();
  const saved = await rendered.saveAsync({ compress: 0.9, format: SaveFormat.JPEG });
  if (!saved.uri) throw new Error('Resized meal photo was not saved.');
  return saved.uri;
}

async function readFile(uri: string): Promise<Uint8Array | null> {
  const bytes = await new File(uri).bytes();
  if (!bytes) return null;
  return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
}

function decodeDataUri(uri: string): Uint8Array | null {
  const comma = uri.indexOf(',');
  if (comma < 0) return null;
  const meta = uri.slice(0, comma);
  const payload = uri.slice(comma + 1);
  try {
    if (/;base64/i.test(meta)) return decodeBase64(payload);
    return new TextEncoder().encode(decodeURIComponent(payload));
  } catch {
    return null;
  }
}

function decodeBase64(value: string): Uint8Array {
  const clean = value.replace(/\s/g, '');
  const bufferCtor = (globalThis as { Buffer?: { from: (v: string, enc: string) => Uint8Array } }).Buffer;
  if (bufferCtor) return new Uint8Array(bufferCtor.from(clean, 'base64'));
  const binary = globalThis.atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}
