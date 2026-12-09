/** Cell lattices the ecology rules run on: the home tile torus and the globe's cube-sphere cells. */

export type Lattice = {
  count: number;
  /** Neighbours per cell in `neighbours` (8). Missing slots hold -1. */
  degree: number;
  neighbours: Int32Array;
};

const latticeCache = new Map<string, Lattice>();

/** Periodic grid with 8-neighbour contact, matching the wrapping home patch. */
export function torusLattice(width: number, height: number): Lattice {
  const key = `${width}x${height}`;
  const hit = latticeCache.get(key);
  if (hit) return hit;
  const count = width * height;
  const neighbours = new Int32Array(count * 8);
  let w = 0;
  for (let gy = 0; gy < height; gy += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = (gx + dx + width) % width;
          const ny = (gy + dy + height) % height;
          neighbours[w] = ny * width + nx;
          w += 1;
        }
      }
    }
  }
  const lattice = { count, degree: 8, neighbours };
  latticeCache.set(key, lattice);
  return lattice;
}

/**
 * Ring distance from every cell to the nearest source cell, capped at `maxRing`.
 * Sources are ring 0. Cells farther than the cap hold `maxRing + 1`.
 */
export function ringDistance(
  lattice: Lattice,
  isSource: (cell: number) => boolean,
  maxRing: number,
  out: Uint8Array = new Uint8Array(lattice.count),
): Uint8Array {
  const { count, degree, neighbours } = lattice;
  const far = maxRing + 1;
  let frontier: number[] = [];
  for (let i = 0; i < count; i += 1) {
    if (isSource(i)) {
      out[i] = 0;
      frontier.push(i);
    } else {
      out[i] = far;
    }
  }
  for (let ring = 1; ring <= maxRing && frontier.length > 0; ring += 1) {
    const next: number[] = [];
    for (const cell of frontier) {
      const base = cell * degree;
      for (let k = 0; k < degree; k += 1) {
        const n = neighbours[base + k]!;
        if (n < 0 || out[n]! <= ring) continue;
        out[n] = ring;
        next.push(n);
      }
    }
    frontier = next;
  }
  return out;
}

/** Connected components of cells for which `sameGroup(seed, cell)` holds. Returns the cells of each component. */
export function connectedComponents(
  lattice: Lattice,
  member: (cell: number) => boolean,
  sameGroup: (a: number, b: number) => boolean,
): number[][] {
  const { count, degree, neighbours } = lattice;
  const seen = new Uint8Array(count);
  const out: number[][] = [];
  for (let start = 0; start < count; start += 1) {
    if (seen[start] || !member(start)) continue;
    const cells = [start];
    seen[start] = 1;
    for (let head = 0; head < cells.length; head += 1) {
      const cell = cells[head]!;
      const base = cell * degree;
      for (let k = 0; k < degree; k += 1) {
        const n = neighbours[base + k]!;
        if (n < 0 || seen[n] || !member(n) || !sameGroup(cell, n)) continue;
        seen[n] = 1;
        cells.push(n);
      }
    }
    out.push(cells);
  }
  return out;
}
