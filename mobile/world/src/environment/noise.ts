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
  const x1 = ix + 1, y1 = iy + 1, z1 = iz + 1;
  const c000 = hash3(ix, iy, iz, seed);
  const c100 = hash3(x1, iy, iz, seed);
  const c010 = hash3(ix, y1, iz, seed);
  const c110 = hash3(x1, y1, iz, seed);
  const c001 = hash3(ix, iy, z1, seed);
  const c101 = hash3(x1, iy, z1, seed);
  const c011 = hash3(ix, y1, z1, seed);
  const c111 = hash3(x1, y1, z1, seed);
  const c00 = c000 + (c100 - c000) * fx;
  const c10 = c010 + (c110 - c010) * fx;
  const c01 = c001 + (c101 - c001) * fx;
  const c11 = c011 + (c111 - c011) * fx;
  const c0 = c00 + (c10 - c00) * fy;
  const c1 = c01 + (c11 - c01) * fy;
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
