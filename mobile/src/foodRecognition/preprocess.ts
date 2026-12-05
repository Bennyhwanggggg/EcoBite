/** ImageNet normalization used by the torchvision Food-101 checkpoint. */
export const IMAGENET_MEAN = [0.485, 0.456, 0.406] as const;
export const IMAGENET_STD = [0.229, 0.224, 0.225] as const;
export const FOOD_MODEL_INPUT = 224;

/**
 * Center-crop the shorter side, resize to 224×224, and pack NCHW floats.
 * Pixel reads come from RGBA bytes, not from a URI string.
 */
export function rgbaToModelInput(
  rgba: Uint8Array,
  width: number,
  height: number,
): Float32Array {
  if (width < 1 || height < 1 || rgba.length < width * height * 4) {
    throw new Error('Image bytes are too small to decode.');
  }
  const side = Math.min(width, height);
  const x0 = (width - side) / 2;
  const y0 = (height - side) / 2;
  const out = new Float32Array(3 * FOOD_MODEL_INPUT * FOOD_MODEL_INPUT);
  const plane = FOOD_MODEL_INPUT * FOOD_MODEL_INPUT;

  for (let y = 0; y < FOOD_MODEL_INPUT; y += 1) {
    const srcY = y0 + ((y + 0.5) * side) / FOOD_MODEL_INPUT - 0.5;
    for (let x = 0; x < FOOD_MODEL_INPUT; x += 1) {
      const srcX = x0 + ((x + 0.5) * side) / FOOD_MODEL_INPUT - 0.5;
      const [r, g, b] = sampleRgb(rgba, width, height, srcX, srcY);
      const dst = y * FOOD_MODEL_INPUT + x;
      out[dst] = (r / 255 - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
      out[plane + dst] = (g / 255 - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
      out[2 * plane + dst] = (b / 255 - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
    }
  }
  return out;
}

function sampleRgb(
  rgba: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
): [number, number, number] {
  const x0 = clampIndex(Math.floor(x), width);
  const y0 = clampIndex(Math.floor(y), height);
  const x1 = clampIndex(x0 + 1, width);
  const y1 = clampIndex(y0 + 1, height);
  const tx = Math.min(1, Math.max(0, x - Math.floor(x)));
  const ty = Math.min(1, Math.max(0, y - Math.floor(y)));
  const c00 = pixel(rgba, width, x0, y0);
  const c10 = pixel(rgba, width, x1, y0);
  const c01 = pixel(rgba, width, x0, y1);
  const c11 = pixel(rgba, width, x1, y1);
  return [
    lerp2(c00[0], c10[0], c01[0], c11[0], tx, ty),
    lerp2(c00[1], c10[1], c01[1], c11[1], tx, ty),
    lerp2(c00[2], c10[2], c01[2], c11[2], tx, ty),
  ];
}

function pixel(rgba: Uint8Array, width: number, x: number, y: number): [number, number, number] {
  const i = (y * width + x) * 4;
  return [rgba[i] ?? 0, rgba[i + 1] ?? 0, rgba[i + 2] ?? 0];
}

function clampIndex(value: number, limit: number): number {
  if (value < 0) return 0;
  if (value >= limit) return limit - 1;
  return value;
}

function lerp2(a: number, b: number, c: number, d: number, tx: number, ty: number): number {
  const ab = a + (b - a) * tx;
  const cd = c + (d - c) * tx;
  return ab + (cd - ab) * ty;
}
