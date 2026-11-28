import { PATCH_HALF_SIZE, PATCH_SIZE } from './terrain';
import type { AnimalEntity } from './types';

const REGIONS_PER_AXIS = 8;
const REGION_SIZE = PATCH_SIZE / REGIONS_PER_AXIS;

/**
 * Seb Lague `Map.cs`-style regional spatial hash over the spherical patch.
 * Buckets live AnimalEntity instances into coarse 6m × 6m cells and sorts
 * candidate regions by closest-edge distance for fast sensory queries.
 */
export class SpatialEntityIndex {
  private readonly buckets: AnimalEntity[][];

  constructor(entities: readonly AnimalEntity[]) {
    this.buckets = Array.from(
      { length: REGIONS_PER_AXIS * REGIONS_PER_AXIS },
      () => [],
    );
    for (const entity of entities) {
      const { rx, ry } = this.toRegion(entity.position.x, entity.position.z);
      this.buckets[ry * REGIONS_PER_AXIS + rx]!.push(entity);
    }
  }

  private toRegion(x: number, z: number): { rx: number; ry: number } {
    const rx = Math.min(
      REGIONS_PER_AXIS - 1,
      Math.max(0, Math.floor((x + PATCH_HALF_SIZE) / REGION_SIZE)),
    );
    const ry = Math.min(
      REGIONS_PER_AXIS - 1,
      Math.max(0, Math.floor((z + PATCH_HALF_SIZE) / REGION_SIZE)),
    );
    return { rx, ry };
  }

  private regionEdgeSqrDist(x: number, z: number, rx: number, ry: number): number {
    const cx = -PATCH_HALF_SIZE + (rx + 0.5) * REGION_SIZE;
    const cz = -PATCH_HALF_SIZE + (ry + 0.5) * REGION_SIZE;
    const ox = Math.max(0, Math.abs(x - cx) - REGION_SIZE * 0.5);
    const oz = Math.max(0, Math.abs(z - cz) - REGION_SIZE * 0.5);
    return ox * ox + oz * oz;
  }

  queryInRadius(
    x: number,
    z: number,
    radius: number,
    predicate?: (entity: AnimalEntity) => boolean,
  ): AnimalEntity[] {
    const { rx: orx, ry: ory } = this.toRegion(x, z);
    const span = Math.max(1, Math.ceil(radius / REGION_SIZE));
    const rSqr = radius * radius;
    const out: AnimalEntity[] = [];

    for (let dy = -span; dy <= span; dy += 1) {
      const ry = ory + dy;
      if (ry < 0 || ry >= REGIONS_PER_AXIS) continue;
      for (let dx = -span; dx <= span; dx += 1) {
        const rx = orx + dx;
        if (rx < 0 || rx >= REGIONS_PER_AXIS) continue;
        if (this.regionEdgeSqrDist(x, z, rx, ry) > rSqr) continue;

        const bucket = this.buckets[ry * REGIONS_PER_AXIS + rx]!;
        for (const entity of bucket) {
          if (predicate && !predicate(entity)) continue;
          const ex = entity.position.x - x;
          const ez = entity.position.z - z;
          if (ex * ex + ez * ez <= rSqr) {
            out.push(entity);
          }
        }
      }
    }

    return out;
  }

  closestInRadius(
    x: number,
    z: number,
    radius: number,
    predicate?: (entity: AnimalEntity) => boolean,
  ): AnimalEntity | null {
    const { rx: orx, ry: ory } = this.toRegion(x, z);
    const span = Math.max(1, Math.ceil(radius / REGION_SIZE));
    const rSqr = radius * radius;

    const candidates: { rx: number; ry: number; edgeSqr: number }[] = [];
    for (let dy = -span; dy <= span; dy += 1) {
      const ry = ory + dy;
      if (ry < 0 || ry >= REGIONS_PER_AXIS) continue;
      for (let dx = -span; dx <= span; dx += 1) {
        const rx = orx + dx;
        if (rx < 0 || rx >= REGIONS_PER_AXIS) continue;
        const edgeSqr = this.regionEdgeSqrDist(x, z, rx, ry);
        if (edgeSqr <= rSqr) {
          candidates.push({ rx, ry, edgeSqr });
        }
      }
    }
    candidates.sort((a, b) => a.edgeSqr - b.edgeSqr);

    let best: AnimalEntity | null = null;
    let bestSqr = rSqr + 1e-6;

    for (const region of candidates) {
      if (bestSqr <= region.edgeSqr) break;
      const bucket = this.buckets[region.ry * REGIONS_PER_AXIS + region.rx]!;
      for (const entity of bucket) {
        if (predicate && !predicate(entity)) continue;
        const dx = entity.position.x - x;
        const dz = entity.position.z - z;
        const sqr = dx * dx + dz * dz;
        if (sqr < bestSqr) {
          bestSqr = sqr;
          best = entity;
        }
      }
    }

    return best;
  }
}
