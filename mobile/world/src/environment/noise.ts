/** Seamless lattice noise on unit-sphere directions. No renderer dependency, so rules and tests can use it. */

function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(iz, 2147483647) ^ Math.imul(seed, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Seamless 3D lattice value noise in `[-1, 1]` on unit-sphere directions `(ux, uy, uz)`. */
export function noise3D(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const tx = x - ix, ty = y - iy, tz = z - iz;
  const fx = tx * tx * (3 - 2 * tx), fy = ty * ty * (3 - 2 * ty), fz = tz * tz * (3 - 2 * tz);
  const lerpX = (yOff: number, zOff: number) => {
    const a = hash3(ix, iy + yOff, iz + zOff, seed);
    return a + (hash3(ix + 1, iy + yOff, iz + zOff, seed) - a) * fx;
  };
  const c0 = lerpX(0, 0) + (lerpX(1, 0) - lerpX(0, 0)) * fy;
  const c1 = lerpX(0, 1) + (lerpX(1, 1) - lerpX(0, 1)) * fy;
  return (c0 + (c1 - c0) * fz) * 2 - 1;
}

export function fbm3D(x: number, y: number, z: number, seed: number, octaves = 3): number {
  let sum = 0, amp = 0.5, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * (noise3D(x * freq, y * freq, z * freq, seed + i * 997) * 0.5 + 0.5);
    norm += amp; amp *= 0.5; freq *= 2.07;
  }
  return norm > 0 ? sum / norm : 0.5;
}

export function ridgedFbm3D(x: number, y: number, z: number, seed: number, octaves = 3): number {
  let sum = 0, amp = 0.55, freq = 1, norm = 0, weight = 1;
  for (let i = 0; i < octaves; i += 1) {
    const r = 1 - Math.abs(noise3D(x * freq, y * freq, z * freq, seed + i * 1301));
    const sharp = r * r * weight;
    weight = Math.min(1, Math.max(0.25, sharp * 1.6));
    sum += amp * sharp; norm += amp; amp *= 0.5; freq *= 2.13;
  }
  return norm > 0 ? sum / norm : 0.5;
}
