/**
 * Turns a raw cover map into one that obeys the ecology rules, and reports
 * where a map breaks them. Works on any lattice.
 */
import { BIOME_TYPES, type BiomeType } from '../sim/types';
import { connectedComponents, ringDistance, type Lattice } from './lattice';
import {
  ADJACENCY,
  BIOME_COUNT,
  BIOME_INDEX,
  isWaterIndex,
  type EnvironmentRules,
} from './rules';

const B = BIOME_INDEX;
const MAX_LAVA_RING = 4;

export type EcologyViolation =
  | { kind: 'adjacency'; cell: number; neighbour: number; a: BiomeType; b: BiomeType }
  | { kind: 'lava-distance'; cell: number; cover: BiomeType; ring: number; required: number }
  | { kind: 'orphan-patch'; cell: number; cover: BiomeType; size: number; required: number };

function minLavaRingTable(rules: EnvironmentRules): Uint8Array {
  const table = new Uint8Array(BIOME_COUNT);
  for (const b of BIOME_TYPES) table[B[b]] = rules.minLavaDistance[b];
  return table;
}

function isMarineIndex(b: number): boolean {
  return b === B.coastal_shelf || b === B.coral_reef || b === B.kelp_forest || b === B.open_ocean;
}

function shallowOf(b: number): number {
  if (b === B.water_deep) return B.water_shallow;
  if (b === B.open_ocean) return B.coastal_shelf;
  return b;
}

/**
 * Connected patches of `cover` smaller than `minCells`. A patch that reaches
 * the minimum is abandoned as soon as that is known, so the cost stays close
 * to one visit per cell however large the map.
 */
function smallPatches(
  lattice: Lattice,
  biome: Uint8Array,
  cover: number,
  minCells: number,
  state: Uint8Array,
): number[][] {
  const { count, degree, neighbours } = lattice;
  const out: number[][] = [];
  if (minCells <= 1) return out;
  // 0 unseen, 1 in a patch already known to be large enough, 2 in a small patch.
  state.fill(0);
  for (let start = 0; start < count; start += 1) {
    if (biome[start] !== cover || state[start] !== 0) continue;
    const cells = [start];
    state[start] = 2;
    let large = false;
    for (let head = 0; head < cells.length && !large; head += 1) {
      const base = cells[head]! * degree;
      for (let k = 0; k < degree; k += 1) {
        const n = neighbours[base + k]!;
        if (n < 0 || biome[n] !== cover) continue;
        if (state[n] === 1) {
          large = true;
          break;
        }
        if (state[n] !== 0) continue;
        state[n] = 2;
        cells.push(n);
        if (cells.length >= minCells) {
          large = true;
          break;
        }
      }
    }
    if (large) {
      for (const c of cells) state[c] = 1;
    } else {
      out.push(cells);
    }
  }
  return out;
}

/** Regions of non-lava ground walled in by lava and smaller than `maxCells`. */
function enclosedByLava(
  lattice: Lattice,
  biome: Uint8Array,
  maxCells: number,
  state: Uint8Array,
): number[][] {
  const { count, degree, neighbours } = lattice;
  let lava = 0;
  let first = -1;
  for (let i = 0; i < count; i += 1) {
    if (biome[i] === B.lava) lava += 1;
    else if (first < 0) first = i;
  }
  const out: number[][] = [];
  if (lava === 0 || first < 0) return out;

  // Flood the open ground from one cell. Whatever it cannot reach is cut off by lava.
  state.fill(0);
  const flood = (start: number): number[] => {
    const cells = [start];
    state[start] = 1;
    for (let head = 0; head < cells.length; head += 1) {
      const base = cells[head]! * degree;
      for (let k = 0; k < degree; k += 1) {
        const n = neighbours[base + k]!;
        if (n < 0 || state[n] !== 0 || biome[n] === B.lava) continue;
        state[n] = 1;
        cells.push(n);
      }
    }
    return cells;
  };
  const regions = [flood(first)];
  if (regions[0]!.length + lava === count) return out;
  for (let i = 0; i < count; i += 1) {
    if (state[i] === 0 && biome[i] !== B.lava) regions.push(flood(i));
  }
  let largest = 0;
  for (const cells of regions) largest = Math.max(largest, cells.length);
  for (const cells of regions) {
    if (cells.length !== largest && cells.length < maxCells) out.push(cells);
  }
  return out;
}

/** Rings from open lava for every cell: 0 on lava, 1 touching it, capped one past `MAX_LAVA_RING`. */
export function lavaRings(lattice: Lattice, biome: Uint8Array, out?: Uint8Array): Uint8Array {
  return ringDistance(lattice, (i) => biome[i] === B.lava, MAX_LAVA_RING, out);
}

/**
 * Rewrites `biome` in place until no rule is broken. Water is set by the
 * terrain and never moves. Pinned cells belong to another authority and are
 * left alone; their neighbours adapt instead.
 */
export function enforceEcologyRules(
  lattice: Lattice,
  biome: Uint8Array,
  rules: EnvironmentRules,
  pinned?: Uint8Array,
): void {
  const { count, degree, neighbours } = lattice;
  const minRing = minLavaRingTable(rules);
  const waterGap = rules.minLavaDistance.water_shallow;
  const fixed = (i: number) => pinned !== undefined && pinned[i] === 1;
  const waterDist = new Uint8Array(count);
  const lavaDist = new Uint8Array(count);
  const scratch = new Uint8Array(count);

  const legalAt = (cell: number, cover: number, skip?: Set<number>): boolean => {
    if (lavaDist[cell]! < minRing[cover]!) return false;
    const base = cell * degree;
    for (let k = 0; k < degree; k += 1) {
      const n = neighbours[base + k]!;
      if (n < 0 || (skip && skip.has(n))) continue;
      if (ADJACENCY[cover * BIOME_COUNT + biome[n]!] !== 1) return false;
    }
    return true;
  };

  for (let pass = 0; pass < 10; pass += 1) {
    let changed = false;
    const set = (cell: number, cover: number) => {
      if (biome[cell] !== cover) {
        biome[cell] = cover;
        changed = true;
      }
    };

    // Depth zones step down from the bank: no deep water or open ocean against land.
    for (let i = 0; i < count; i += 1) {
      const b = biome[i]!;
      if (!isWaterIndex(b) || b === B.water_shallow || b === B.coastal_shelf || fixed(i)) continue;
      const base = i * degree;
      for (let k = 0; k < degree; k += 1) {
        const n = neighbours[base + k]!;
        if (n < 0 || ADJACENCY[b * BIOME_COUNT + biome[n]!] === 1) continue;
        set(i, b === B.water_deep ? B.water_shallow : B.coastal_shelf);
        break;
      }
    }

    // Lava keeps its distance from water, and a vent smaller than a real flow field is just hot ground.
    ringDistance(lattice, (i) => isWaterIndex(biome[i]!), waterGap, waterDist);
    for (let i = 0; i < count; i += 1) {
      if (biome[i] === B.lava && waterDist[i]! < waterGap && !fixed(i)) set(i, B.dirt);
    }
    const lavaMin = rules.minPatchCells.lava ?? 1;
    for (const cells of smallPatches(lattice, biome, B.lava, lavaMin, scratch)) {
      if (cells.some(fixed)) continue;
      for (const c of cells) set(c, B.dirt);
    }

    // A small island left inside a flow field is overrun.
    for (const cells of enclosedByLava(lattice, biome, rules.kipukaMinCells, scratch)) {
      if (cells.some((c) => fixed(c) || isWaterIndex(biome[c]!) || waterDist[c]! < waterGap)) continue;
      for (const c of cells) set(c, B.lava);
    }

    // Succession by distance from lava: basalt and ash first, pioneer grass next, forest last.
    lavaRings(lattice, biome, lavaDist);
    for (let i = 0; i < count; i += 1) {
      const b = biome[i]!;
      const ring = lavaDist[i]!;
      if (b === B.lava || ring >= minRing[b]! || fixed(i) || isWaterIndex(b)) continue;
      if (b === B.snow_peak) set(i, B.mountain);
      else if (ring <= 2) set(i, B.dirt);
      else set(i, B.grass);
    }

    // Snow sits inside an alpine belt. Closed vegetation does not meet bare ground without grass between.
    for (let i = 0; i < count; i += 1) {
      const b = biome[i]!;
      if (b === B.snow_peak) {
        const base = i * degree;
        for (let k = 0; k < degree; k += 1) {
          const n = neighbours[base + k]!;
          if (n < 0) continue;
          const nb = biome[n]!;
          if (nb === B.snow_peak || nb === B.mountain) continue;
          if (!fixed(n) && !isWaterIndex(nb) && nb !== B.lava) {
            set(n, B.mountain);
          } else if (!fixed(i)) {
            set(i, B.mountain);
            break;
          }
        }
      } else if (b === B.forest || b === B.flower_meadow) {
        const base = i * degree;
        for (let k = 0; k < degree; k += 1) {
          const n = neighbours[base + k]!;
          if (n < 0 || biome[n] !== B.dirt) continue;
          if (!fixed(i)) {
            set(i, B.grass);
            break;
          }
          if (!fixed(n) && lavaDist[n]! >= minRing[B.grass]!) set(n, B.grass);
        }
      } else if (b === B.lava && !fixed(i)) {
        // Only reachable beside a pinned cell that cannot take the apron.
        const base = i * degree;
        for (let k = 0; k < degree; k += 1) {
          const n = neighbours[base + k]!;
          if (n < 0 || ADJACENCY[b * BIOME_COUNT + biome[n]!] === 1) continue;
          if (fixed(n)) {
            set(i, B.dirt);
            break;
          }
        }
      }
    }

    // Patches below a sensible size merge into what surrounds them.
    lavaRings(lattice, biome, lavaDist);
    for (const cover of [B.forest, B.flower_meadow, B.dirt, B.grass]) {
      const required = rules.minPatchCells[BIOME_TYPES[cover]!] ?? 1;
      if (required <= 1) continue;
      for (const cells of smallPatches(lattice, biome, cover, required, scratch)) {
        if (cells.some(fixed)) continue;
        // The ash apron is as wide as the rules make it, however few cells that is.
        if (cover === B.dirt && cells.some((c) => lavaDist[c]! <= 2)) continue;
        const inside = new Set(cells);
        const tally = new Map<number, number>();
        for (const c of cells) {
          const base = c * degree;
          for (let k = 0; k < degree; k += 1) {
            const n = neighbours[base + k]!;
            if (n < 0 || inside.has(n)) continue;
            const nb = biome[n]!;
            if (nb === B.grass || nb === B.forest || nb === B.flower_meadow || nb === B.dirt) {
              tally.set(nb, (tally.get(nb) ?? 0) + 1);
            }
          }
        }
        const ranked = [...tally.entries()].sort((x, y) => y[1] - x[1] || x[0] - y[0]).map((e) => e[0]);
        if (cover !== B.grass && !ranked.includes(B.grass)) ranked.push(B.grass);
        const pick = ranked.find((candidate) => cells.every((c) => legalAt(c, candidate, inside)));
        if (pick === undefined) continue;
        for (const c of cells) set(c, pick);
      }
    }

    if (!changed) break;
  }
}

/** Every place `biome` breaks the rules. An empty list is a legal map. */
export function findEcologyViolations(
  lattice: Lattice,
  biome: Uint8Array,
  rules: EnvironmentRules,
  options?: { patches?: boolean; pinned?: Uint8Array },
): EcologyViolation[] {
  const { count, degree, neighbours } = lattice;
  const out: EcologyViolation[] = [];
  const minRing = minLavaRingTable(rules);
  const lavaDist = lavaRings(lattice, biome);
  const pinned = options?.pinned;
  const fixed = (i: number) => pinned !== undefined && pinned[i] === 1;

  for (let i = 0; i < count; i += 1) {
    const b = biome[i]!;
    const base = i * degree;
    for (let k = 0; k < degree; k += 1) {
      const n = neighbours[base + k]!;
      if (n <= i) continue;
      // Two pinned cells are a coarse sample of another map, which is checked on its own lattice.
      if (fixed(i) && fixed(n)) continue;
      // Deep water pinned at a seam counts as its shallow margin; depth zoning is the pinned map's business.
      const a = fixed(i) ? shallowOf(b) : b;
      const c = fixed(n) ? shallowOf(biome[n]!) : biome[n]!;
      if (ADJACENCY[a * BIOME_COUNT + c] !== 1) {
        out.push({ kind: 'adjacency', cell: i, neighbour: n, a: BIOME_TYPES[b]!, b: BIOME_TYPES[biome[n]!]! });
      }
    }
    if (b !== B.lava && !fixed(i) && lavaDist[i]! < minRing[b]!) {
      out.push({
        kind: 'lava-distance',
        cell: i,
        cover: BIOME_TYPES[b]!,
        ring: lavaDist[i]!,
        required: minRing[b]!,
      });
    }
  }

  if (options?.patches) {
    for (const cover of [B.lava, B.forest, B.flower_meadow, B.dirt]) {
      const required = rules.minPatchCells[BIOME_TYPES[cover]!] ?? 1;
      for (const cells of connectedComponents(lattice, (i) => biome[i] === cover, () => true)) {
        if (cells.length >= required || cells.some(fixed)) continue;
        if (cover === B.dirt && cells.some((c) => lavaDist[c]! <= 2)) continue;
        out.push({
          kind: 'orphan-patch',
          cell: cells[0]!,
          cover: BIOME_TYPES[cover]!,
          size: cells.length,
          required,
        });
      }
    }
  }
  return out;
}

export { isMarineIndex };
