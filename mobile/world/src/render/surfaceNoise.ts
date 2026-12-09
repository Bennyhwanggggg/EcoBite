/**
 * Detail noise for the ground material, generated once at start-up so the
 * bundle carries no image. A cube that tiles on all three axes, four looks:
 *
 *   R  soft fbm        patches and clumps
 *   G  ridged fbm      cracks, strata, ripples
 *   B  cellular blobs  pebbles and tufts
 *   A  fine speckle    grain and blades
 *
 * Every channel is centred on 0.5, so when the GPU's mip levels average the
 * noise away with distance the material falls back to its plain colour.
 */

export const SURFACE_NOISE_SIZE = 64;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One octave of gradient noise that repeats every `cells` lattice cells, written to `out`. */
function perlinOctave(size: number, cells: number, rng: () => number, out: Float32Array): void {
  const grads = new Float32Array(cells * cells * cells * 3);
  for (let i = 0; i < grads.length; i += 3) {
    const z = rng() * 2 - 1;
    const angle = rng() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    grads[i] = Math.cos(angle) * r;
    grads[i + 1] = Math.sin(angle) * r;
    grads[i + 2] = z;
  }
  const lo = new Int32Array(size);
  const hi = new Int32Array(size);
  const frac = new Float32Array(size);
  const fade = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    const t = (i * cells) / size;
    const c = Math.floor(t);
    const f = t - c;
    lo[i] = (c % cells) * 3;
    hi[i] = ((c + 1) % cells) * 3;
    frac[i] = f;
    fade[i] = f * f * f * (f * (f * 6 - 15) + 10);
  }
  const row = cells * 3;
  const slab = cells * row;
  let index = 0;
  for (let z = 0; z < size; z += 1) {
    const z0 = (lo[z]! / 3) * slab, z1 = (hi[z]! / 3) * slab, fz = frac[z]!, wz = fade[z]!;
    for (let y = 0; y < size; y += 1) {
      const y0 = (lo[y]! / 3) * row, y1 = (hi[y]! / 3) * row, fy = frac[y]!, wy = fade[y]!;
      const g00 = z0 + y0, g10 = z0 + y1, g01 = z1 + y0, g11 = z1 + y1;
      for (let x = 0; x < size; x += 1) {
        const x0 = lo[x]!, x1 = hi[x]!, fx = frac[x]!, wx = fade[x]!;
        const fx1 = fx - 1, fy1 = fy - 1, fz1 = fz - 1;
        let g = g00 + x0;
        const a = grads[g]! * fx + grads[g + 1]! * fy + grads[g + 2]! * fz;
        g = g00 + x1;
        const b = grads[g]! * fx1 + grads[g + 1]! * fy + grads[g + 2]! * fz;
        g = g10 + x0;
        const c = grads[g]! * fx + grads[g + 1]! * fy1 + grads[g + 2]! * fz;
        g = g10 + x1;
        const d = grads[g]! * fx1 + grads[g + 1]! * fy1 + grads[g + 2]! * fz;
        g = g01 + x0;
        const e = grads[g]! * fx + grads[g + 1]! * fy + grads[g + 2]! * fz1;
        g = g01 + x1;
        const f = grads[g]! * fx1 + grads[g + 1]! * fy + grads[g + 2]! * fz1;
        g = g11 + x0;
        const h = grads[g]! * fx + grads[g + 1]! * fy1 + grads[g + 2]! * fz1;
        g = g11 + x1;
        const k = grads[g]! * fx1 + grads[g + 1]! * fy1 + grads[g + 2]! * fz1;
        const ab = a + (b - a) * wx;
        const cd = c + (d - c) * wx;
        const ef = e + (f - e) * wx;
        const hk = h + (k - h) * wx;
        const front = ab + (cd - ab) * wy;
        const back = ef + (hk - ef) * wy;
        out[index] = front + (back - front) * wz;
        index += 1;
      }
    }
  }
}

/** Nearness to the closest of one jittered point per cell, repeating every `cells` cells. */
function cellularField(size: number, cells: number, rng: () => number, out: Float32Array): void {
  const points = new Float32Array(cells * cells * cells * 3);
  for (let i = 0; i < points.length; i += 1) points[i] = 0.15 + rng() * 0.7;
  const scale = cells / size;
  const wrap = (n: number) => ((n % cells) + cells) % cells;
  let index = 0;
  for (let z = 0; z < size; z += 1) {
    const pz = z * scale;
    const cz = Math.floor(pz);
    for (let y = 0; y < size; y += 1) {
      const py = y * scale;
      const cy = Math.floor(py);
      for (let x = 0; x < size; x += 1) {
        const px = x * scale;
        const cx = Math.floor(px);
        let best = 9;
        for (let oz = -1; oz <= 1; oz += 1) {
          const nz = cz + oz;
          const dzBase = nz - pz;
          const zAt = wrap(nz) * cells;
          for (let oy = -1; oy <= 1; oy += 1) {
            const ny = cy + oy;
            const dyBase = ny - py;
            const yAt = (zAt + wrap(ny)) * cells;
            for (let ox = -1; ox <= 1; ox += 1) {
              const nx = cx + ox;
              const p = (yAt + wrap(nx)) * 3;
              const dx = nx - px + points[p]!;
              const dy = dyBase + points[p + 1]!;
              const dz = dzBase + points[p + 2]!;
              const d = dx * dx + dy * dy + dz * dz;
              if (d < best) best = d;
            }
          }
        }
        out[index] = 1 - Math.sqrt(best);
        index += 1;
      }
    }
  }
}

/** Writes `field` into one byte channel, centred on 0.5 with the given spread. */
function writeChannel(field: Float32Array, data: Uint8Array, channel: number, spread: number): void {
  let mean = 0;
  for (let i = 0; i < field.length; i += 1) mean += field[i]!;
  mean /= field.length;
  let variance = 0;
  for (let i = 0; i < field.length; i += 1) variance += (field[i]! - mean) ** 2;
  const gain = spread / (Math.sqrt(variance / field.length) || 1);
  for (let i = 0; i < field.length; i += 1) {
    const v = 0.5 + (field[i]! - mean) * gain;
    data[i * 4 + channel] = Math.round(Math.min(1, Math.max(0, v)) * 255);
  }
}

/** RGBA bytes for a `size`³ cube. `size` must be a multiple of 32. */
export function buildSurfaceNoise(size = SURFACE_NOISE_SIZE, seed = 20261207): Uint8Array {
  if (size % 32 !== 0) throw new Error(`Surface noise size ${size} must be a multiple of 32.`);
  const rng = mulberry32(seed);
  const count = size * size * size;
  const soft = new Float32Array(count);
  const ridged = new Float32Array(count);
  const speckle = new Float32Array(count);
  const cellular = new Float32Array(count);

  const octave = new Float32Array(count);
  const octaves: [cells: number, softGain: number, speckleGain: number][] = [
    [4, 1, 0],
    [8, 0.5, 0],
    [16, 0.25, 0.6],
    [32, 0, 1],
  ];
  for (const [cells, softGain, speckleGain] of octaves) {
    perlinOctave(size, cells, rng, octave);
    for (let i = 0; i < count; i += 1) {
      const v = octave[i]!;
      if (softGain > 0) {
        soft[i]! += v * softGain;
        const r = 1 - Math.min(1, Math.abs(v) * 1.6);
        ridged[i]! += r * r * softGain;
      }
      if (speckleGain > 0) speckle[i]! += v * speckleGain;
    }
  }
  cellularField(size, 8, rng, cellular);

  const data = new Uint8Array(count * 4);
  writeChannel(soft, data, 0, 0.17);
  writeChannel(ridged, data, 1, 0.19);
  writeChannel(cellular, data, 2, 0.19);
  writeChannel(speckle, data, 3, 0.2);
  return data;
}
