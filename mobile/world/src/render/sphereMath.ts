import * as THREE from 'three';

export type ClosedIcosphereTopology = {
  readonly subdivisions: number;
  readonly uniqueCount: number;
  readonly faceCount: number;
  /** Flat `[ux, uy, uz, ...]` unit sphere directions for `uniqueCount` welded vertices. */
  readonly uniqueDirs: Float32Array;
  /** Maps each of `faceCount * 3` non-indexed triangle corners to its welded vertex index. */
  readonly cornerToUnique: Uint32Array;
  /** Flat `[cx, cy, cz, ...]` unit sphere directions for each triangle centroid. */
  readonly faceDirs: Float32Array;
};

const PHI = (1 + Math.sqrt(5)) * 0.5;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

const ICO_VERTS: readonly [number, number, number][] = [
  [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
  [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
  [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1],
].map(([x, y, z]) => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
});

const ICO_FACES: readonly [number, number, number][] = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];

/** Build a closed, watertight subdivided icosphere (`V = 10*n^2 + 2`, `F = 20*n^2`, 0 seams/pinch). */
export function buildClosedIcosphereTopology(subdivisions = 56): ClosedIcosphereTopology {
  const n = Math.max(1, Math.floor(subdivisions));
  const faceCount = 20 * n * n;
  const uniqueDirs = new Float32Array((10 * n * n + 2) * 3);
  const cornerToUnique = new Uint32Array(faceCount * 3);
  const faceDirs = new Float32Array(faceCount * 3);
  const weldMap = new Map<string, number>();
  let uniqueCount = 0;
  let faceIdx = 0;

  const getWelded = (x: number, y: number, z: number): number => {
    const inv = 1 / Math.hypot(x, y, z);
    const ux = x * inv, uy = y * inv, uz = z * inv;
    const key = `${Math.round(ux * 1e6)},${Math.round(uy * 1e6)},${Math.round(uz * 1e6)}`;
    const hit = weldMap.get(key);
    if (hit !== undefined) return hit;
    const idx = uniqueCount++;
    weldMap.set(key, idx);
    uniqueDirs[idx * 3] = ux; uniqueDirs[idx * 3 + 1] = uy; uniqueDirs[idx * 3 + 2] = uz;
    return idx;
  };

  const emitTri = (i0: number, i1: number, i2: number) => {
    const ax = uniqueDirs[i0 * 3]!, ay = uniqueDirs[i0 * 3 + 1]!, az = uniqueDirs[i0 * 3 + 2]!;
    const bx = uniqueDirs[i1 * 3]!, by = uniqueDirs[i1 * 3 + 1]!, bz = uniqueDirs[i1 * 3 + 2]!;
    const cx = uniqueDirs[i2 * 3]!, cy = uniqueDirs[i2 * 3 + 1]!, cz = uniqueDirs[i2 * 3 + 2]!;
    const mx = ax + bx + cx, my = ay + by + cz, mz = az + bz + cz;
    const ml = Math.hypot(mx, my, mz) || 1;
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const base = faceIdx * 3;
    const ccw = nx * mx + ny * my + nz * mz >= 0;
    cornerToUnique[base] = i0;
    cornerToUnique[base + 1] = ccw ? i1 : i2;
    cornerToUnique[base + 2] = ccw ? i2 : i1;
    faceDirs[base] = mx / ml; faceDirs[base + 1] = my / ml; faceDirs[base + 2] = mz / ml;
    faceIdx += 1;
  };

  const rows: number[][] = Array.from({ length: n + 1 }, () => []);
  for (const [ia, ib, ic] of ICO_FACES) {
    const a = ICO_VERTS[ia]!, b = ICO_VERTS[ib]!, c = ICO_VERTS[ic]!;
    for (let r = 0; r <= n; r += 1) {
      const row = rows[r]!;
      row.length = n - r + 1;
      for (let k = 0; k <= n - r; k += 1) {
        const wA = (n - r - k) / n, wB = k / n, wC = r / n;
        row[k] = getWelded(
          a[0] * wA + b[0] * wB + c[0] * wC,
          a[1] * wA + b[1] * wB + c[1] * wC,
          a[2] * wA + b[2] * wB + c[2] * wC,
        );
      }
    }
    for (let r = 0; r < n; r += 1) {
      const cur = rows[r]!, nxt = rows[r + 1]!;
      for (let k = 0; k < n - r; k += 1) {
        emitTri(cur[k]!, cur[k + 1]!, nxt[k]!);
        if (k + 1 < n - r) emitTri(cur[k + 1]!, nxt[k + 1]!, nxt[k]!);
      }
    }
  }
  return { subdivisions: n, uniqueCount, faceCount, uniqueDirs, cornerToUnique, faceDirs };
}

/** Area-preserving Fibonacci unit-sphere sample (`index` in `[0, count)`). */
export function fibonacciSphereDirection(
  index: number,
  count: number,
  phaseRad = 0,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const total = Math.max(1, count);
  const uy = 1 - (2 * (index + 0.5)) / total;
  const r = Math.sqrt(Math.max(0, 1 - uy * uy));
  const phi = index * GOLDEN_ANGLE + phaseRad;
  return out.set(Math.cos(phi) * r, uy, Math.sin(phi) * r).normalize();
}

/** Exponential map from geodesic tangent `(rx, rz)` onto unit sphere (`(0,1,0)` = home pole). */
export function coordsToSphereDirection(
  rx: number,
  rz: number,
  sphereRadius: number,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const d = Math.hypot(rx, rz);
  if (d < 1e-9) return out.set(0, 1, 0);
  const alpha = d / sphereRadius;
  const k = Math.sin(alpha) / d;
  return out.set(rx * k, Math.cos(alpha), rz * k).normalize();
}

/** Inverse geodesic map from unit sphere direction `(ux, uy, uz)` to principal `(rx, rz)`. */
export function sphereDirectionToCoords(
  ux: number,
  uy: number,
  uz: number,
  sphereRadius: number,
): { x: number; z: number } {
  const inv = 1 / (Math.hypot(ux, uy, uz) || 1);
  const nx = ux * inv;
  const ny = Math.min(1, Math.max(-1, uy * inv));
  const nz = uz * inv;
  const alpha = Math.acos(ny);
  const horiz = Math.hypot(nx, nz);
  if (horiz < 1e-8) {
    return alpha > Math.PI * 0.5 ? { x: Math.PI * sphereRadius, z: 0 } : { x: 0, z: 0 };
  }
  const s = (alpha * sphereRadius) / horiz;
  return { x: nx * s, z: nz * s };
}

/** Position in `localRoot` space where sphere center is `(0, -sphereRadius, 0)`. */
export function directionToSpherePoint(
  ux: number,
  uy: number,
  uz: number,
  sphereRadius: number,
  elevation: number,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  const r = sphereRadius + elevation;
  return out.set(ux * r, uy * r - sphereRadius, uz * r);
}

/**
 * Singularity-free right-handed orthonormal tangent frame `(east, up, south)` at ANY unit
 * sphere direction `(ux, uy, uz)` — including both poles and the exact `(0, -1, 0)` antipode!
 */
export function computeSphereTangentBasis(
  ux: number,
  uy: number,
  uz: number,
  outEast: THREE.Vector3,
  outUp: THREE.Vector3,
  outSouth: THREE.Vector3,
): void {
  const inv = 1 / (Math.hypot(ux, uy, uz) || 1);
  const nx = ux * inv, ny = uy * inv, nz = uz * inv;
  outUp.set(nx, ny, nz);

  if (ny > -0.9995) {
    const denom = 1 + ny;
    outEast.set(1 - (nx * nx) / denom, -nx, -(nx * nz) / denom).normalize();
    outSouth.crossVectors(outEast, outUp).normalize();
  } else {
    // Smooth right-handed basis right at the exact `(0, -1, 0)` antipode (`det([east, up, south]) = +1`).
    outEast.set(-1, 0, nx).normalize();
    outSouth.crossVectors(outEast, outUp).normalize();
  }
}

const _east = new THREE.Vector3(), _south = new THREE.Vector3(), _up = new THREE.Vector3();
const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _basisMat = new THREE.Matrix4();

/** Singularity-free orientation directly from unit sphere direction `(ux, uy, uz)` + `heading`. */
export function orientOnSphereDirection(
  ux: number,
  uy: number,
  uz: number,
  heading: number,
  outQuat = new THREE.Quaternion(),
  upOverride?: THREE.Vector3,
): THREE.Quaternion {
  computeSphereTangentBasis(ux, uy, uz, _east, _up, _south);
  const sh = Math.sin(heading), ch = Math.cos(heading);
  _fwd.set(
    _east.x * sh + _south.x * ch,
    _east.y * sh + _south.y * ch,
    _east.z * sh + _south.z * ch,
  );
  if (upOverride) _up.copy(upOverride).normalize();
  _fwd.addScaledVector(_up, -_fwd.dot(_up));
  if (_fwd.lengthSq() < 1e-10) {
    _fwd.copy(_south).addScaledVector(_up, -_south.dot(_up));
  }
  _fwd.normalize();
  _right.crossVectors(_up, _fwd).normalize();
  return outQuat.setFromRotationMatrix(_basisMat.makeBasis(_right, _up, _fwd));
}

/**
 * Chart-free orientation from unit radial `(ux, uy, uz)` and 3D tangent forward `(fx, fy, fz)`.
 * Zero yaw twist and zero speed/metric distortion across poles and `180°` antipode!
 */
export function orientOnSphereWithForward(
  ux: number,
  uy: number,
  uz: number,
  fx: number,
  fy: number,
  fz: number,
  outQuat = new THREE.Quaternion(),
  upOverride?: THREE.Vector3,
): THREE.Quaternion {
  const invU = 1 / (Math.hypot(ux, uy, uz) || 1);
  if (upOverride) {
    _up.copy(upOverride).normalize();
  } else {
    _up.set(ux * invU, uy * invU, uz * invU);
  }
  _fwd.set(fx, fy, fz).addScaledVector(_up, -(fx * _up.x + fy * _up.y + fz * _up.z));
  if (_fwd.lengthSq() < 1e-10) {
    computeSphereTangentBasis(ux, uy, uz, _east, _right, _south);
    _fwd.copy(_south).addScaledVector(_up, -_south.dot(_up));
  }
  _fwd.normalize();
  _right.crossVectors(_up, _fwd).normalize();
  return outQuat.setFromRotationMatrix(_basisMat.makeBasis(_right, _up, _fwd));
}

/** Singularity-free Rodrigues parallel-transport orientation on the full 360° sphere. */
export function orientOnSphere(
  rx: number,
  rz: number,
  sphereRadius: number,
  heading: number,
  outQuat = new THREE.Quaternion(),
  upOverride?: THREE.Vector3,
): THREE.Quaternion {
  const d = Math.hypot(rx, rz);
  if (d < 1e-8) {
    _east.set(1, 0, 0); _up.set(0, 1, 0); _south.set(0, 0, 1);
  } else {
    const alpha = d / sphereRadius;
    const ca = Math.cos(alpha), sa = Math.sin(alpha), omc = 1 - ca;
    const kx = rz / d, kz = -rx / d;
    _east.set(ca + kx * kx * omc, -kz * sa, kx * kz * omc);
    _up.set((rx / d) * sa, ca, (rz / d) * sa);
    _south.set(kx * kz * omc, kx * sa, ca + kz * kz * omc);
  }
  const sh = Math.sin(heading), ch = Math.cos(heading);
  _fwd.set(_east.x * sh + _south.x * ch, _east.y * sh + _south.y * ch, _east.z * sh + _south.z * ch);
  if (upOverride) _up.copy(upOverride).normalize();
  _fwd.addScaledVector(_up, -_fwd.dot(_up)).normalize();
  _right.crossVectors(_up, _fwd).normalize();
  return outQuat.setFromRotationMatrix(_basisMat.makeBasis(_right, _up, _fwd));
}

/** Advance unit `(dir, fwd)` along a great-circle geodesic by `arcDistance` render units. */
export function stepAlongGreatCircle(
  dir: THREE.Vector3,
  fwd: THREE.Vector3,
  arcDistance: number,
  sphereRadius: number,
): void {
  if (!Number.isFinite(arcDistance) || Math.abs(arcDistance) < 1e-9) return;
  dir.normalize();
  fwd.addScaledVector(dir, -fwd.dot(dir));
  if (fwd.lengthSq() < 1e-10) {
    computeSphereTangentBasis(dir.x, dir.y, dir.z, _east, _up, _south);
    fwd.copy(_south);
  } else {
    fwd.normalize();
  }
  const theta = arcDistance / sphereRadius;
  const ct = Math.cos(theta), st = Math.sin(theta);
  const dx = dir.x, dy = dir.y, dz = dir.z;
  const fx = fwd.x, fy = fwd.y, fz = fwd.z;
  dir.set(dx * ct + fx * st, dy * ct + fy * st, dz * ct + fz * st).normalize();
  fwd.set(-dx * st + fx * ct, -dy * st + fy * ct, -dz * st + fz * ct);
  fwd.addScaledVector(dir, -fwd.dot(dir)).normalize();
}

/** Rotate tangent vector `fwd` around unit normal `dir` by `angleRad` (positive = clockwise/right turn). */
export function rotateTangentAroundNormal(
  dir: THREE.Vector3,
  fwd: THREE.Vector3,
  angleRad: number,
): void {
  if (!Number.isFinite(angleRad) || Math.abs(angleRad) < 1e-9) return;
  dir.normalize();
  fwd.addScaledVector(dir, -fwd.dot(dir)).normalize();
  // Right-hand tangent perpendicular `right = dir × fwd` (points East when dir=up, fwd=south; check!)
  // Wait: at dir=(0,1,0), fwd=(0,0,1)[south], heading increases toward +X[east] = up × fwd!
  _right.crossVectors(dir, fwd).normalize();
  const ca = Math.cos(angleRad), sa = Math.sin(angleRad);
  const fx = fwd.x, fy = fwd.y, fz = fwd.z;
  fwd.set(
    fx * ca + _right.x * sa,
    fy * ca + _right.y * sa,
    fz * ca + _right.z * sa,
  ).normalize();
}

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
