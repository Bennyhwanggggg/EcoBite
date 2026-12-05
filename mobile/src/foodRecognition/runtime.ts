import type { ConvOp, FoodModelPlan, GemmOp } from './planTypes';

export const FOOD_MODEL_MAGIC = 'EBFD';

export type PreparedComputeOp = (ConvOp | GemmOp) & {
  w: Float32Array;
  b: Float32Array;
};

export type PreparedFoodModel = {
  labels: readonly string[];
  ops: readonly (PreparedComputeOp | { op: 'save' } | { op: 'add' } | { op: 'gap' })[];
};

type Tensor = {
  data: Float32Array;
  h: number;
  w: number;
  c: number;
};

export function prepareFoodModel(fileBytes: Uint8Array, plan: FoodModelPlan): PreparedFoodModel {
  const pack = readWeightPack(fileBytes);
  const ops = plan.ops.map((op) => {
    if (op.op !== 'conv' && op.op !== 'gemm') return op;
    return { ...op, ...dequantize(pack, op) };
  });
  return { labels: plan.labels, ops };
}

export async function runFoodClassifier(
  model: PreparedFoodModel,
  input: Float32Array,
  options?: { yieldToEventLoop?: boolean },
): Promise<Float32Array> {
  if (input.length !== 3 * 224 * 224) {
    throw new Error('Food model expected a 224×224 RGB tensor.');
  }
  let tensor: Tensor = { data: input, h: 224, w: 224, c: 3 };
  const saved: Tensor[] = [];
  const yieldLoop = options?.yieldToEventLoop === true;

  for (let step = 0; step < model.ops.length; step += 1) {
    const op = model.ops[step]!;
    if (op.op === 'save') {
      saved.push(tensor);
    } else if (op.op === 'add') {
      const skip = saved.pop();
      if (!skip || skip.data.length !== tensor.data.length) {
        throw new Error('Residual add received mismatched tensors.');
      }
      const data = new Float32Array(tensor.data.length);
      for (let i = 0; i < data.length; i += 1) data[i] = tensor.data[i]! + skip.data[i]!;
      tensor = { ...tensor, data };
    } else if (op.op === 'conv') {
      tensor = conv(tensor, op);
    } else if (op.op === 'gap') {
      tensor = { data: globalAveragePool(tensor), h: 1, w: 1, c: tensor.c };
    } else if (op.op === 'gemm') {
      tensor = { data: linear(tensor.data, op.w, op.b), h: 1, w: 1, c: op.b.length };
    } else {
      throw new Error('Unsupported food-model op.');
    }
    if (yieldLoop && step % 4 === 3) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    }
  }

  if (tensor.data.length !== model.labels.length) {
    throw new Error('Food model returned an unexpected number of classes.');
  }
  return tensor.data;
}

export function softmaxTop(
  logits: ArrayLike<number>,
  labels: readonly string[],
): { index: number; label: string; confidence: number } {
  let max = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < logits.length; i += 1) {
    const value = logits[i] ?? Number.NEGATIVE_INFINITY;
    if (value > max) max = value;
  }
  let sum = 0;
  let best = 0;
  const exps = new Float32Array(logits.length);
  for (let i = 0; i < logits.length; i += 1) {
    const value = Math.exp((logits[i] ?? Number.NEGATIVE_INFINITY) - max);
    exps[i] = value;
    sum += value;
    if (value > (exps[best] ?? 0)) best = i;
  }
  const confidence = sum > 0 ? (exps[best] ?? 0) / sum : 0;
  return {
    index: best,
    label: labels[best] ?? 'unknown',
    confidence: Number.isFinite(confidence) ? confidence : 0,
  };
}

type WeightPack = {
  weights: Int8Array;
  scales: Float32Array;
  bias: Float32Array;
};

function readWeightPack(fileBytes: Uint8Array): WeightPack {
  if (fileBytes.length < 20) throw new Error('Food model file is truncated.');
  const magic = String.fromCharCode(fileBytes[0]!, fileBytes[1]!, fileBytes[2]!, fileBytes[3]!);
  if (magic !== FOOD_MODEL_MAGIC) throw new Error('Food model file is not an EcoBite weight pack.');
  const view = new DataView(fileBytes.buffer, fileBytes.byteOffset, fileBytes.byteLength);
  const version = view.getUint32(4, true);
  const weightCount = view.getUint32(8, true);
  const scaleCount = view.getUint32(12, true);
  const biasCount = view.getUint32(16, true);
  if (version !== 1) throw new Error('Unsupported food model version.');
  const weightEnd = 20 + weightCount;
  const scaleEnd = weightEnd + scaleCount * 4;
  const biasEnd = scaleEnd + biasCount * 4;
  if (biasEnd !== fileBytes.length) throw new Error('Food model file length does not match its header.');

  const weights = fileBytes.subarray(20, weightEnd);
  return {
    weights: new Int8Array(weights.buffer, weights.byteOffset, weights.byteLength),
    scales: copyFloat32(fileBytes.subarray(weightEnd, scaleEnd)),
    bias: copyFloat32(fileBytes.subarray(scaleEnd, biasEnd)),
  };
}

function copyFloat32(bytes: Uint8Array): Float32Array {
  const aligned = new Uint8Array(bytes.byteLength);
  aligned.set(bytes);
  return new Float32Array(aligned.buffer);
}

function dequantize(
  pack: WeightPack,
  op: ConvOp | GemmOp,
): { w: Float32Array; b: Float32Array } {
  const count = op.wShape.reduce((total, dim) => total * dim, 1);
  const outC = op.wShape[0] ?? 0;
  if (outC < 1 || count % outC !== 0) throw new Error('Food model weight shape is invalid.');
  const inner = count / outC;
  const w = new Float32Array(count);
  for (let oc = 0; oc < outC; oc += 1) {
    const scale = pack.scales[op.scaleOffset + oc];
    if (scale === undefined) throw new Error('Food model is missing a weight scale.');
    const src = op.wOffset + oc * inner;
    const dst = oc * inner;
    for (let i = 0; i < inner; i += 1) {
      w[dst + i] = (pack.weights[src + i] ?? 0) * scale;
    }
  }
  const b = pack.bias.slice(op.bOffset, op.bOffset + op.bLen);
  if (b.length !== op.bLen) throw new Error('Food model bias table is truncated.');
  return { w, b };
}

function conv(input: Tensor, op: ConvOp & { w: Float32Array; b: Float32Array }): Tensor {
  const relu = op.act === 'relu6';
  if (op.k === 1 && op.groups === 1 && op.stride === 1 && op.pad === 0) {
    return {
      data: conv1x1(input.data, input.h * input.w, input.c, op.outC, op.w, op.b, relu),
      h: input.h,
      w: input.w,
      c: op.outC,
    };
  }
  if (op.k === 3 && op.groups === input.c && op.outC === input.c) {
    return depthwise3(input, op.w, op.b, op.stride, relu);
  }
  if (op.k === 3 && op.stride === 2 && input.c === 3 && op.outC === 32) {
    return conv3x3Stride2(input, op.w, op.b, relu);
  }
  throw new Error('Unsupported convolution in the food model.');
}

function conv1x1(
  input: Float32Array,
  spatial: number,
  inC: number,
  outC: number,
  weight: Float32Array,
  bias: Float32Array,
  relu: boolean,
): Float32Array {
  const out = new Float32Array(outC * spatial);
  for (let oc = 0; oc < outC; oc += 1) {
    const dstOff = oc * spatial;
    const base = bias[oc] ?? 0;
    for (let i = 0; i < spatial; i += 1) out[dstOff + i] = base;
    const wOff = oc * inC;
    for (let ic = 0; ic < inC; ic += 1) {
      const scale = weight[wOff + ic] ?? 0;
      if (scale === 0) continue;
      const srcOff = ic * spatial;
      for (let i = 0; i < spatial; i += 1) {
        out[dstOff + i] = (out[dstOff + i] ?? 0) + (input[srcOff + i] ?? 0) * scale;
      }
    }
    if (relu) relu6Range(out, dstOff, spatial);
  }
  return out;
}

function depthwise3(
  input: Tensor,
  weight: Float32Array,
  bias: Float32Array,
  stride: number,
  relu: boolean,
): Tensor {
  const { h: H, w: W, c: C, data } = input;
  const outH = Math.floor((H + 2 - 3) / stride) + 1;
  const outW = Math.floor((W + 2 - 3) / stride) + 1;
  const out = new Float32Array(C * outH * outW);
  for (let c = 0; c < C; c += 1) {
    const srcBase = c * H * W;
    const dstBase = c * outH * outW;
    const wbase = c * 9;
    const bv = bias[c] ?? 0;
    const k0 = weight[wbase] ?? 0;
    const k1 = weight[wbase + 1] ?? 0;
    const k2 = weight[wbase + 2] ?? 0;
    const k3 = weight[wbase + 3] ?? 0;
    const k4 = weight[wbase + 4] ?? 0;
    const k5 = weight[wbase + 5] ?? 0;
    const k6 = weight[wbase + 6] ?? 0;
    const k7 = weight[wbase + 7] ?? 0;
    const k8 = weight[wbase + 8] ?? 0;
    for (let oy = 0; oy < outH; oy += 1) {
      const iy0 = oy * stride - 1;
      for (let ox = 0; ox < outW; ox += 1) {
        const ix0 = ox * stride - 1;
        let acc = bv;
        acc += at(data, srcBase, W, H, ix0, iy0) * k0;
        acc += at(data, srcBase, W, H, ix0 + 1, iy0) * k1;
        acc += at(data, srcBase, W, H, ix0 + 2, iy0) * k2;
        acc += at(data, srcBase, W, H, ix0, iy0 + 1) * k3;
        acc += at(data, srcBase, W, H, ix0 + 1, iy0 + 1) * k4;
        acc += at(data, srcBase, W, H, ix0 + 2, iy0 + 1) * k5;
        acc += at(data, srcBase, W, H, ix0, iy0 + 2) * k6;
        acc += at(data, srcBase, W, H, ix0 + 1, iy0 + 2) * k7;
        acc += at(data, srcBase, W, H, ix0 + 2, iy0 + 2) * k8;
        if (relu) {
          if (acc < 0) acc = 0;
          else if (acc > 6) acc = 6;
        }
        out[dstBase + oy * outW + ox] = acc;
      }
    }
  }
  return { data: out, h: outH, w: outW, c: C };
}

function conv3x3Stride2(
  input: Tensor,
  weight: Float32Array,
  bias: Float32Array,
  relu: boolean,
): Tensor {
  const { h: H, w: W, data } = input;
  const outC = 32;
  const outH = Math.floor((H + 2 - 3) / 2) + 1;
  const outW = Math.floor((W + 2 - 3) / 2) + 1;
  const out = new Float32Array(outC * outH * outW);
  for (let oc = 0; oc < outC; oc += 1) {
    const bv = bias[oc] ?? 0;
    const wbase = oc * 27;
    for (let oy = 0; oy < outH; oy += 1) {
      const iy0 = oy * 2 - 1;
      for (let ox = 0; ox < outW; ox += 1) {
        const ix0 = ox * 2 - 1;
        let acc = bv;
        let wi = wbase;
        for (let ic = 0; ic < 3; ic += 1) {
          const srcBase = ic * H * W;
          for (let ky = 0; ky < 3; ky += 1) {
            for (let kx = 0; kx < 3; kx += 1) {
              acc += at(data, srcBase, W, H, ix0 + kx, iy0 + ky) * (weight[wi] ?? 0);
              wi += 1;
            }
          }
        }
        if (relu) {
          if (acc < 0) acc = 0;
          else if (acc > 6) acc = 6;
        }
        out[(oc * outH + oy) * outW + ox] = acc;
      }
    }
  }
  return { data: out, h: outH, w: outW, c: outC };
}

function globalAveragePool(input: Tensor): Float32Array {
  const spatial = input.h * input.w;
  const out = new Float32Array(input.c);
  const inv = spatial > 0 ? 1 / spatial : 0;
  for (let c = 0; c < input.c; c += 1) {
    const off = c * spatial;
    let sum = 0;
    for (let i = 0; i < spatial; i += 1) sum += input.data[off + i] ?? 0;
    out[c] = sum * inv;
  }
  return out;
}

function linear(input: Float32Array, weight: Float32Array, bias: Float32Array): Float32Array {
  const outC = bias.length;
  const inC = input.length;
  const out = new Float32Array(outC);
  for (let oc = 0; oc < outC; oc += 1) {
    const wOff = oc * inC;
    let acc = bias[oc] ?? 0;
    for (let i = 0; i < inC; i += 1) acc += (input[i] ?? 0) * (weight[wOff + i] ?? 0);
    out[oc] = acc;
  }
  return out;
}

function at(
  data: Float32Array,
  srcBase: number,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  if (x < 0 || y < 0 || x >= width || y >= height) return 0;
  return data[srcBase + y * width + x] ?? 0;
}

function relu6Range(data: Float32Array, offset: number, length: number): void {
  for (let i = 0; i < length; i += 1) {
    let value = data[offset + i] ?? 0;
    if (value < 0) value = 0;
    else if (value > 6) value = 6;
    data[offset + i] = value;
  }
}
